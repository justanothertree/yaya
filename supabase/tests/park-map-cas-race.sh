#!/usr/bin/env bash
# Two writes of one map from the same read, at once, with real sessions: what park-map-cas.sql,
# being one transaction, cannot ask.
#
#   supabase/tests/park-map-cas-race.sh "$DB_URL"
#
# Needs a THROWAWAY database holding park_map_put_expecting
# (supabase/migrations/20261211201305_park_map_put_expecting.sql), because a race needs committed
# rows and a function both sessions can see. db-guards.yml runs it on the stack it builds and
# throws away, after `supabase db reset` has made the function. The script deletes seedowner's maps named "Race …" at the end, pass or fail.
#
# ⚠️ NOT A HOPE THAT TWO CALLS COLLIDE. The first session holds its transaction open for two seconds
# after writing, and the second does not start until the first is seen asleep in it
# (pg_stat_activity, wait_event PgSleep), so the second ALWAYS arrives while the first is
# uncommitted. That is the moment a check made in one statement and a write made in another both
# pass:
#   1. two writes naming the same copy: exactly one lands, and the other is refused PT409;
#   2. two writes expecting no copy: exactly one lands, as one row, and the other is refused PT409.
set -euo pipefail
DB_URL="${1:?usage: park-map-cas-race.sh <database url>}"
case "$DB_URL" in *127.0.0.1*|*localhost*) ;; *) echo "refusing: not a local database" >&2; exit 2 ;; esac
OWNER='00000000-0000-4000-a000-000000000001'
q() { psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 "$@"; }
WORK="$(mktemp -d)"
clean() {
  q -c "delete from public.park_maps where owner = '$OWNER' and name like 'Race %'" >/dev/null || true
  rm -rf "$WORK"
}
trap clean EXIT

fails=0
fail() { echo "FAIL: $*"; fails=$((fails + 1)); }

# one write as seedowner, inside its own transaction: $1 the name, $2 a word the body carries,
# $3 the expected stamp as SQL (null, or a quoted literal), $4 seconds to hold the transaction open
put_sql() {
  cat <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"$OWNER","role":"authenticated"}', true);
set local role authenticated;
select public.park_map_put_expecting('$1', '{"who":"$2"}'::jsonb, $3);
select pg_sleep($4);
commit;
SQL
}
# block until a session is asleep inside its transaction, i.e. has written and holds its locks
asleep() {
  for _ in $(seq 1 100); do
    [ "$(q -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep' and datname = current_database()")" -ge 1 ] && return 0
    sleep 0.1
  done
  fail "the first session never reached its write: $(cat "$WORK/a.out")"
  return 1
}
holds() { q -c "select coalesce(string_agg(body->>'who', ','), 'nothing') from public.park_maps where owner = '$OWNER' and name = '$1'"; }

# race <name> <expected stamp as SQL> <what the case is called>
race() {
  put_sql "$1" first "$2" 2 >"$WORK/a.sql"
  put_sql "$1" second "$2" 0 >"$WORK/b.sql"
  psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$WORK/a.sql" >"$WORK/a.out" 2>&1 &
  A=$!
  asleep || true
  if psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$WORK/b.sql" >"$WORK/b.out" 2>&1; then
    fail "$3: the second write went through as well"
  elif ! grep -q 'PT409' "$WORK/b.out"; then
    fail "$3: the second write failed, but not as a lost race: $(cat "$WORK/b.out")"
  fi
  wait "$A" || fail "$3: the first write failed: $(cat "$WORK/a.out")"
  local got
  got="$(holds "$1")"
  [ "$got" = first ] || fail "$3: the account holds '$got', not the first write alone"
  echo "$3: the account holds '$got'"
}

q -c "delete from public.park_maps where owner = '$OWNER' and name like 'Race %'" >/dev/null

# ── 1. two writes naming the same copy: one lands ────────────────────────────────────────────
q -c "insert into public.park_maps (owner, name, body, updated_at)
      values ('$OWNER', 'Race named', '{\"who\":\"seed\"}', '2026-12-01 09:00:00.123456+00')" >/dev/null
race 'Race named' "'2026-12-01 09:00:00.123456+00'" '1. two writes naming the same copy'

# ── 2. two writes expecting no copy: one lands, as one row ───────────────────────────────────
race 'Race new' null '2. two writes expecting no copy'
n="$(q -c "select count(*) from public.park_maps where owner = '$OWNER' and name = 'Race new'")"
[ "$n" = 1 ] || fail "2. two writes expecting no copy left $n rows, not 1"

if [ "$fails" -gt 0 ]; then
  echo "park map race: $fails failure(s)"
  exit 1
fi
echo "park map race: both hold"
