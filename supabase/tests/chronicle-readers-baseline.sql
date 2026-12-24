-- The behavioural baseline for docs/applied/2026-12-16-chronicle-branches-and-readers.DRAFT.sql (CLAUDE.md
-- §4): with no branch in use, every reader must say exactly what it said before the draft.
--
-- ⛔ RUN IT TWICE IN ONE psql SESSION, around the draft, and NEVER against production:
--      psql -f chronicle-readers-baseline.sql -f <the draft> -f chronicle-readers-baseline.sql
-- The first pass opens a transaction, builds a fixture and records md5s; the second records them
-- again, compares, and rolls everything back, the draft included. One transaction is the point:
-- now() and the fixture are the same on both sides, so any difference is the draft's.
--
-- WHAT IT RECORDS, each as an md5 of the reader's whole answer:
--   the friend:   chronicle_friends_log, feed_recent, get_member_chronicle of the owner
--   the owner:    feed_recent, get_member_chronicle of themselves, chronicle_sharing_mine
--   the stranger: get_member_chronicle of the owner
-- chronicle_sharing_mine gains two keys per row (`branch`, `heldByBranch`), so it is compared with
-- those two taken out; everything else is compared whole.
--
-- THE FIXTURE, as the seeded owner, who is friends with the seeded friend and not the stranger: the
-- timeline shared and a card visible to friends asking for live and goals; an activity shared with
-- friends with an hour's sitting and one running now; an Only me activity with a sitting (the card's
-- top five shows it today, OPEN-DECISIONS §34c, and must keep doing so); a goal shared with friends
-- and linked to the shared activity, and an Only me goal. A baseline taken over nothing passes
-- whatever happens, so the first pass refuses to go on unless the friend's answers have something
-- in them.

select to_regclass('pg_temp.baseline_md5') is null as baseline_first \gset

\if :baseline_first
begin;
create temp table baseline_md5(phase text, k text, v text, primary key (phase, k));
create temp table baseline_ids(k text primary key, v uuid);
create temp table baseline_at as select clock_timestamp() - interval '1 day' as since;
grant select, insert on baseline_md5, baseline_ids to authenticated;
grant select on baseline_at to authenticated;

insert into public.profile_blocks (user_id, block_type, position, size, config, visibility)
values ('00000000-0000-4000-a000-000000000001', 'chronicle', 9, 'medium',
        '{"timeline": true, "live": true, "goals": true}', 'friends');

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-a000-000000000001', 'role', 'authenticated')::text,
  true) is not null as as_owner;
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.chronicle_activity_save(null, 'Baseline: guitar', 'life', null, null, null, null);
  insert into baseline_ids values ('shared', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
  v := public.chronicle_activity_save(null, 'Baseline: diary', 'free', null, null, null, null);
  insert into baseline_ids values ('only_me', v);
end $$;
reset role;

insert into public.chronicle_entries (owner, activity, started_at, ended_at) values
  ('00000000-0000-4000-a000-000000000001', (select v from baseline_ids where k = 'shared'),
   clock_timestamp() - interval '3 hours', clock_timestamp() - interval '2 hours'),
  ('00000000-0000-4000-a000-000000000001', (select v from baseline_ids where k = 'only_me'),
   clock_timestamp() - interval '5 hours', clock_timestamp() - interval '4 hours 30 minutes'),
  -- running now, 10m20s in, so "now" rounds to 10 minutes for the next ten seconds and longer
  ('00000000-0000-4000-a000-000000000001', (select v from baseline_ids where k = 'shared'),
   clock_timestamp() - interval '10 minutes 20 seconds', null);
-- `life` needs neither a repeat nor an anchor (chronicle_goal_window); a goal linked to an activity
-- needs a target, and a target needs a unit (chronicle_goal_source_needs_target, _unit_with_target)
insert into public.chronicle_goals (owner, title, scope, activity, target, unit, visibility, shared) values
  ('00000000-0000-4000-a000-000000000001', 'Baseline: practise', 'life',
   (select v from baseline_ids where k = 'shared'), 60, 'min', 'friends', true),
  ('00000000-0000-4000-a000-000000000001', 'Baseline: private goal', 'life', null, null, null, 'private', false);

\set baseline_phase before
\else
\set baseline_phase after
do $$
begin
  if to_regprocedure('public.chronicle_branch_is_hidden(uuid)') is null then
    raise exception 'the second pass found no draft applied, so it would compare before with before';
  end if;
end $$;
\endif

-- ── the readers, as the friend ─────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-a000-000000000002', 'role', 'authenticated')::text,
  true) is not null as as_friend;
set local role authenticated;
insert into baseline_md5
select :'baseline_phase', k, md5(v::text) from (values
  ('friend friends_log', public.chronicle_friends_log((select since from baseline_at), null)),
  ('friend feed_recent', public.feed_recent((select since from baseline_at), null, 40, 'you_and_friends')),
  ('friend card',        public.get_member_chronicle('seedowner', 7))) as x(k, v);
\if :baseline_first
do $$
declare v_log jsonb; v_card jsonb;
begin
  v_log := public.chronicle_friends_log((select since from baseline_at), null);
  v_card := public.get_member_chronicle('seedowner', 7);
  if jsonb_array_length(coalesce(v_log, '[]')) = 0 or v_card is null
     or v_card->'now' is null or jsonb_array_length(coalesce(v_card->'goals', '[]')) = 0
     or jsonb_array_length(coalesce(v_card->'top', '[]')) < 2 then
    raise exception 'FIXTURE: the friend sees too little to compare (log %, card %)', v_log, v_card;
  end if;
end $$;
\endif
reset role;

-- ── as the stranger ────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-a000-000000000003', 'role', 'authenticated')::text,
  true) is not null as as_stranger;
set local role authenticated;
insert into baseline_md5
select :'baseline_phase', 'stranger card', md5(coalesce(public.get_member_chronicle('seedowner', 7)::text, 'null'));
reset role;

-- ── as the owner ───────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-a000-000000000001', 'role', 'authenticated')::text,
  true) is not null as as_owner;
set local role authenticated;
insert into baseline_md5
select :'baseline_phase', k, md5(v::text) from (values
  ('owner feed_recent', public.feed_recent((select since from baseline_at), null, 40, 'you_and_friends')),
  ('owner card',        public.get_member_chronicle('seedowner', 7)),
  ('owner sharing_mine without the two new keys', (
     select s || jsonb_build_object(
       'activities', coalesce((select jsonb_agg(a - 'branch' - 'heldByBranch' order by o)
                                 from jsonb_array_elements(s->'activities') with ordinality as t(a, o)), '[]'),
       'goals',      coalesce((select jsonb_agg(g - 'branch' - 'heldByBranch' order by o)
                                 from jsonb_array_elements(s->'goals') with ordinality as t(g, o)), '[]'))
       from (select public.chronicle_sharing_mine() as s) x))) as x(k, v);
reset role;

\if :baseline_first
\else
do $$
declare v_bad text;
begin
  select string_agg(b.k || ' ' || b.v || ' -> ' || coalesce(a.v, 'missing'), '; ' order by b.k)
    into v_bad
    from baseline_md5 b
    left join baseline_md5 a on a.k = b.k and a.phase = 'after'
   where b.phase = 'before' and a.v is distinct from b.v;
  if v_bad is not null then
    raise exception 'a reader answers differently with no branch in use: %', v_bad;
  end if;
  if (select count(*) from baseline_md5 where phase = 'after') <> 7 then
    raise exception 'expected 7 readings after, got %', (select count(*) from baseline_md5 where phase = 'after');
  end if;
end $$;
select k as reading, v as md5_before_and_after from baseline_md5 where phase = 'after' order by k;
rollback;
\endif
