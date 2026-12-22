#!/usr/bin/env bash
# The branch writers' two races, with real sessions — what chronicle-branch-writers.sql, being one
# transaction, cannot ask.
#
#   supabase/tests/chronicle-branch-race.sh "$DB_URL"
#
# Needs a THROWAWAY database with docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql applied.
# db-guards.yml runs it on the stack it builds and throws away. It commits — a race needs committed
# rows — and takes away every branch it made at the end, pass or fail.
#
# ⚠️ NOT A HOPE THAT TWO CALLS COLLIDE. The first session holds its transaction open for two
# seconds after writing, and the second does not start until the first is seen asleep in it
# (pg_stat_activity, wait_event PgSleep), so the second ALWAYS arrives while the first is
# uncommitted. Without the per-member lock that is exactly when both checks pass:
#   0. two moves crossing (A under B, B under A): each finds no cycle in the tree it can see, and
#      the two rows they update are different rows, so nothing else makes them wait — both commit
#      and A and B are each other's parent, a loop no reader's walk was written for;
#   1. two creates at 99 branches: each counts 99, and the member ends with 101.
#
# And three the per-member lock does NOT cover, because the level setters never take it (the 4F
# review): another tab makes a thing in a private branch friends while this one counts what would
# start showing. The first session here IS that tab — chronicle_activity_set_visibility, held open.
# Without a row lock the count reads Only me, the unfiling waits for the setter, and the thing
# comes out at friends with nobody asked:
#   2. dropping the branch it is filed in;
#   3. unfiling it (chronicle_file to nothing);
#   4. opening the branch it is filed in — only once 4B's chronicle_branch_set_private exists.
set -euo pipefail
DB_URL="${1:?usage: chronicle-branch-race.sh <database url>}"
case "$DB_URL" in *127.0.0.1*|*localhost*) ;; *) echo "refusing: not a local database" >&2; exit 2 ;; esac
OWNER='00000000-0000-4000-a000-000000000001'
FRIEND='00000000-0000-4000-a000-000000000002'
q() { psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 "$@"; }
WORK="$(mktemp -d)"

cleanup() {
  q -c "delete from public.chronicle_activities where name like 'Race:%';
        delete from public.chronicle_branches where name like 'Race:%';" >/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT
cleanup_now() {
  q -c "delete from public.chronicle_activities where name like 'Race:%';
        delete from public.chronicle_branches where name like 'Race:%';" >/dev/null
}

# one call as $1, inside its own transaction, held open $3 seconds after it
as_sql() {
  cat <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"$1","role":"authenticated"}', true);
set local role authenticated;
select $2;
select pg_sleep($3);
commit;
SQL
}
asleep() {
  for _ in $(seq 1 100); do
    [ "$(q -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep' and datname = current_database()")" -ge 1 ] && return 0
    sleep 0.1
  done
  fail "the first session never reached its write: $(cat "$WORK/a.out")"
  return 1
}
fails=0
fail() { echo "FAIL: $*"; fails=$((fails + 1)); }

cleanup_now
# made directly, as the database owner: the race is about the second write, not the setup
q -c "insert into public.chronicle_branches (owner, name) values ('$OWNER', 'Race: A'), ('$OWNER', 'Race: B');" >/dev/null
RA="$(q -c "select id from public.chronicle_branches where owner = '$OWNER' and name = 'Race: A'")"
RB="$(q -c "select id from public.chronicle_branches where owner = '$OWNER' and name = 'Race: B'")"

# ── 0. two moves crossing: one lands, the other is refused, and there is no loop ──────────────
as_sql "$OWNER" "public.chronicle_branch_move('$RA', '$RB')" 2 >"$WORK/a.sql"
as_sql "$OWNER" "public.chronicle_branch_move('$RB', '$RA')" 0 >"$WORK/b.sql"
psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 -f "$WORK/a.sql" >"$WORK/a.out" 2>&1 &
A=$!
asleep || true
b_ok=1
psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 -f "$WORK/b.sql" >"$WORK/b.out" 2>&1 || b_ok=0
wait "$A" || fail "the first move failed: $(cat "$WORK/a.out")"
loop="$(q -c "select count(*) from public.chronicle_branches a join public.chronicle_branches b
               on a.parent_id = b.id and b.parent_id = a.id where a.name like 'Race:%'")"
[ "$loop" = 0 ] || fail "two crossing moves both landed: A and B are each other's parent (a cycle)"
if [ "$b_ok" = 1 ]; then
  fail "the second, crossing move went through"
elif ! grep -q 'inside itself' "$WORK/b.out"; then
  fail "the crossing move failed, but not as a cycle: $(cat "$WORK/b.out")"
fi
echo "0. crossing moves: $([ "$loop" = 0 ] && echo 'no cycle' || echo 'A CYCLE'); the second said: $(grep -o 'cannot go inside itself' "$WORK/b.out" | head -1)"

# ── 1. two creates at 99: exactly one lands ─────────────────────────────────────────────────
q -c "insert into public.chronicle_branches (owner, name)
      select '$FRIEND', 'Race: ' || g from generate_series(1, 99) g;" >/dev/null
as_sql "$FRIEND" "public.chronicle_branch_save(null, null, 'Race: first')" 2 >"$WORK/a.sql"
as_sql "$FRIEND" "public.chronicle_branch_save(null, null, 'Race: second')" 0 >"$WORK/b.sql"
psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 -f "$WORK/a.sql" >"$WORK/a.out" 2>&1 &
A=$!
asleep || true
b_ok=1
psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 -f "$WORK/b.sql" >"$WORK/b.out" 2>&1 || b_ok=0
wait "$A" || fail "the first create failed: $(cat "$WORK/a.out")"
n="$(q -c "select count(*) from public.chronicle_branches where owner = '$FRIEND'")"
[ "$n" = 100 ] || fail "two creates at 99 left $n branches, not 100 (the cap was passed)"
if [ "$b_ok" = 1 ]; then
  fail "the second create at 99 went through"
elif ! grep -q 'that is 100 branches' "$WORK/b.out"; then
  fail "the second create failed, but not at the cap: $(cat "$WORK/b.out")"
fi
echo "1. two creates at 99: $n branches; the second said: $(grep -o 'that is 100 branches' "$WORK/b.out" | head -1)"

# ── 2–4. a level changed in another tab while this one counts ─────────────────────────────────
# A private branch holding one Only me activity, made as the owner (the setter needs a real one).
shut_with_run() { # $1 a name for both; prints "<branch id> <activity id>"
  local b a
  b="$(q -c "insert into public.chronicle_branches (owner, name) values ('$OWNER', 'Race: $1') returning id")"
  # one -c each: psql prints only the LAST result of a -c holding several statements
  a="$(q -c "begin" \
         -c "select set_config('request.jwt.claims', '{\"sub\":\"$OWNER\",\"role\":\"authenticated\"}', true) is null" \
         -c "set local role authenticated" \
         -c "select public.chronicle_activity_save(null, 'Race: $1 run', 'life', null, null, null, null)" \
         -c "commit" | tail -n 1)"
  [ -n "$a" ] || { echo "could not make the activity for $1" >&2; return 1; }
  q -c "update public.chronicle_activities set branch_id = '$b' where id = '$a' and owner = '$OWNER';" >/dev/null
  echo "$b $a"
}
# $1 what, $2 the call that counts, $3 branch, $4 activity, $5 the answer that asks first
counted_while_shared() {
  as_sql "$OWNER" "public.chronicle_activity_set_visibility('$4', 'friends')" 2 >"$WORK/a.sql"
  as_sql "$OWNER" "$2" 0 >"$WORK/b.sql"
  psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 -f "$WORK/a.sql" >"$WORK/a.out" 2>&1 &
  A=$!
  asleep || true
  psql "$DB_URL" -qXAt -v ON_ERROR_STOP=1 -f "$WORK/b.sql" >"$WORK/b.out" 2>&1 || fail "$1: the call failed: $(cat "$WORK/b.out")"
  wait "$A" || fail "$1: the other tab's change failed: $(cat "$WORK/a.out")"
  local filed shown
  filed="$(q -c "select coalesce(branch_id::text, 'nothing') from public.chronicle_activities where id = '$4'")"
  shown="$(q -c "select not public.chronicle_branch_is_hidden(branch_id) and visibility <> 'private'
                   from public.chronicle_activities where id = '$4'")"
  if [ "$shown" = t ]; then
    fail "$1: a thing made friends in another tab came out showing, and nobody was asked (filed in $filed)"
  fi
  grep -qF "$5" "$WORK/b.out" || fail "$1: did not ask first: $(grep -v '^$' "$WORK/b.out" | tail -n 1)"
  echo "$1: $(grep -oF "$5" "$WORK/b.out" | head -1); the thing is filed in $([ "$filed" = "$3" ] && echo 'the same branch' || echo "$filed")"
}

# set-up made in a subshell, so its failure is checked here rather than lost there
made() { [ -n "${ACT:-}" ] || { fail "$1: the set-up made no activity"; return 1; }; }
read -r RS ACT <<<"$(shut_with_run 'drop shut')"
made "2. dropping its branch" &&
counted_while_shared "2. dropping its branch" "public.chronicle_branch_drop('$RS')" "$RS" "$ACT" '"widens": 1'
read -r RS ACT <<<"$(shut_with_run 'file shut')"
made "3. unfiling it" &&
counted_while_shared "3. unfiling it" "public.chronicle_file('activity', '$ACT', null)" "$RS" "$ACT" '"widens": 1'
if [ "$(q -c "select to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is not null")" = t ]; then
  read -r RS ACT <<<"$(shut_with_run 'open shut')"
  made "4. opening its branch" &&
  counted_while_shared "4. opening its branch" "public.chronicle_branch_set_private('$RS', false)" "$RS" "$ACT" '"widens": 1'
else
  echo "4. opening its branch: not asked (chronicle_branch_set_private is 4B, not here)"
fi

if [ "$fails" -gt 0 ]; then
  echo "CHRONICLE BRANCH RACE FAILED -- $fails check(s)"
  exit 1
fi
echo "chronicle branch race holds"
