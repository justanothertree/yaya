-- A private branch always wins over an item's own sharing level, and never reaches the friends log,
-- the Feed or a profile card (OPEN-DECISIONS §34). Asked of the real readers as the seeded owner,
-- friend and stranger.
--
-- ⛔ NEEDS docs/applied/2026-12-16-chronicle-branches-and-readers.DRAFT.sql APPLIED FIRST, and refuses to
-- run otherwise. It runs only where a throwaway database has been built and the readers brought up
-- to production's text (the `db guards` job replays every migration after the dump), and it rolls
-- back. NEVER against production: it writes branches, sittings and goals.
--
-- WHAT IT ASKS:
--   A  as the friend: the friends log, the Feed and the owner's card leave out everything filed in a
--      private branch (time totals, top five, "now", the goals strip and its counts), and keep
--      everything unfiled or in an open branch. A goal follows only its own branch: one linked to a
--      hidden activity but unfiled stays. A certain-friends activity with the friend on its list is
--      hidden by its branch all the same. A branch made open under a private parent is private, and
--      an archived branch is exactly as private as it was. A stranger sees no card at all.
--   B  as the owner: their own record and their own card still have everything; their own Feed
--      leaves out what reaches nobody, and shows it again once it is unfiled; the sharing panel says
--      which branch holds a thing back.
--   C  the helper and the table: unfiled reads as open, a missing branch as hidden, and the walk up
--      the tree still says hidden with the downhill trigger switched off; un-privating a parent
--      leaves its child private; nobody can execute the helper or touch the table.
-- A ends in a report of its own, so run against the readers as they were it names each leak. On
-- failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
create temp table ids(k text primary key, v uuid);
create temp table seen(k text primary key, v jsonb);
grant select, insert on fails to authenticated, anon;
grant select on ids to authenticated, anon;
grant select, insert, update on seen to authenticated, anon;

create temp table who as
  select '00000000-0000-4000-a000-000000000001'::uuid as owner,
         '00000000-0000-4000-a000-000000000002'::uuid as friend,
         '00000000-0000-4000-a000-000000000003'::uuid as stranger,
         clock_timestamp() - interval '1 day' as since;
grant select on who to authenticated, anon;

\set be_owner 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select owner from who), ''role'', ''authenticated'')::text, true) is not null as as_owner; set local role authenticated;'
\set be_friend 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select friend from who), ''role'', ''authenticated'')::text, true) is not null as as_friend; set local role authenticated;'
\set be_stranger 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select stranger from who), ''role'', ''authenticated'')::text, true) is not null as as_stranger; set local role authenticated;'

/* a name is in an answer when it appears anywhere in it: every fixture name is unique */
create or replace function pg_temp.mentions(p jsonb, p_name text) returns boolean
language sql immutable as $$ select position(p_name in coalesce(p, 'null'::jsonb)::text) > 0 $$;

-- ── 0. THE DRAFT MUST BE APPLIED, OR EVERY CHECK BELOW IS ABOUT THE OLD READERS ───────────────
do $$
begin
  if to_regprocedure('public.chronicle_branch_is_hidden(uuid)') is null
     or to_regclass('public.chronicle_branches') is null then
    raise exception 'apply docs/applied/2026-12-16-chronicle-branches-and-readers.DRAFT.sql before this file';
  end if;
end $$;

-- ── fixtures ───────────────────────────────────────────────────────────────────────────────────
-- Branches, as the database owner (no member can write them until the writers ship):
--   P  private, top level           C  made OPEN, under P: the trigger must make it private
--   O  open, top level, archived     PA private, top level, archived
insert into public.chronicle_branches (id, owner, parent_id, name, private, archived_at)
select v.id, (select owner from who), v.parent, v.name, v.private, v.archived
  from (values (gen_random_uuid(), null::uuid, 'Check: private', true, null::timestamptz),
               (gen_random_uuid(), null, 'Check: open archived', false, now()),
               (gen_random_uuid(), null, 'Check: private archived', true, now())) as v(id, parent, name, private, archived);
insert into ids select 'P', id from public.chronicle_branches where name = 'Check: private';
insert into ids select 'O', id from public.chronicle_branches where name = 'Check: open archived';
insert into ids select 'PA', id from public.chronicle_branches where name = 'Check: private archived';
insert into public.chronicle_branches (owner, parent_id, name, private)
values ((select owner from who), (select v from ids where k = 'P'), 'Check: child', false);
insert into ids select 'C', id from public.chronicle_branches where name = 'Check: child';

insert into public.profile_blocks (user_id, block_type, position, size, config, visibility)
values ((select owner from who), 'chronicle', 9, 'medium',
        '{"timeline": true, "live": true, "goals": true}', 'friends');

-- Activities, as the owner, all shared with friends except the certain one. Everything hidden is in
-- category `free` and everything visible in `life`, so the card's time totals can be read too.
:be_owner
do $$
declare v uuid;
begin
  v := public.chronicle_activity_save(null, 'Check: hidden gym', 'free', null, null, null, null);
  insert into seen values ('a_hidden', to_jsonb(v));
  v := public.chronicle_activity_save(null, 'Check: open guitar', 'life', null, null, null, null);
  insert into seen values ('a_open', to_jsonb(v));
  v := public.chronicle_activity_save(null, 'Check: child walk', 'free', null, null, null, null);
  insert into seen values ('a_child', to_jsonb(v));
  v := public.chronicle_activity_save(null, 'Check: certain reading', 'free', null, null, null, null);
  insert into seen values ('a_certain', to_jsonb(v));
  v := public.chronicle_activity_save(null, 'Check: archived open', 'life', null, null, null, null);
  insert into seen values ('a_arch_open', to_jsonb(v));
  v := public.chronicle_activity_save(null, 'Check: archived private', 'free', null, null, null, null);
  insert into seen values ('a_arch_private', to_jsonb(v));
end $$;
reset role;
insert into ids select k, (v #>> '{}')::uuid from seen where k like 'a\_%';

:be_owner
do $$
declare r record;
begin
  for r in select k, v from ids where k like 'a\_%' loop
    perform public.chronicle_activity_set_visibility(
      r.v, (case when r.k = 'a_certain' then 'certain' else 'friends' end)::public.visibility_tier);
  end loop;
end $$;
reset role;
insert into public.visibility_certain (owner, item_kind, item_id, friend)
values ((select owner from who), 'chronicle_activity', (select v from ids where k = 'a_certain')::text,
        (select friend from who));

update public.chronicle_activities set branch_id = (select v from ids where k = 'P')
 where id in (select v from ids where k in ('a_hidden', 'a_certain'));
update public.chronicle_activities set branch_id = (select v from ids where k = 'C')
 where id = (select v from ids where k = 'a_child');
update public.chronicle_activities set branch_id = (select v from ids where k = 'O')
 where id = (select v from ids where k = 'a_arch_open');
update public.chronicle_activities set branch_id = (select v from ids where k = 'PA')
 where id = (select v from ids where k = 'a_arch_private');

-- An hour's sitting on each, at its own time, and the one running now on the hidden activity, so the
-- card's "now" has exactly one candidate and it is hidden.
insert into public.chronicle_entries (owner, activity, started_at, ended_at)
select (select owner from who), i.v,
       clock_timestamp() - make_interval(hours => 2 + row_number() over (order by i.k)::int),
       clock_timestamp() - make_interval(hours => 1 + row_number() over (order by i.k)::int)
  from ids i where i.k like 'a\_%';
insert into public.chronicle_entries (owner, activity, started_at, ended_at)
values ((select owner from who), (select v from ids where k = 'a_hidden'),
        clock_timestamp() - interval '12 minutes', null);

-- Goals, all shared with friends and open: one filed in P, one unfiled but linked to the hidden
-- activity (it must stay: a goal follows only its own branch), one plain.
-- (`life` needs neither a repeat nor an anchor; a linked goal needs a target, and a target a unit)
insert into public.chronicle_goals (owner, title, scope, activity, target, unit, visibility, shared, branch_id) values
  ((select owner from who), 'Check: goal in private', 'life', null, null, null, 'friends', true, (select v from ids where k = 'P')),
  ((select owner from who), 'Check: goal linked', 'life', (select v from ids where k = 'a_hidden'), 60, 'min', 'friends', true, null),
  ((select owner from who), 'Check: goal plain', 'life', null, null, null, 'friends', true, null);

insert into fails select 'FIXTURE: the child branch was stored open under a private parent', ''
where not (select private from public.chronicle_branches where id = (select v from ids where k = 'C'));

-- ── A. as the friend ───────────────────────────────────────────────────────────────────────────
:be_friend
insert into seen values
  ('friend_log',  public.chronicle_friends_log((select since from who), null)),
  ('friend_feed', public.feed_recent((select since from who), null, 40, 'you_and_friends')),
  ('friend_card', public.get_member_chronicle('seedowner', 7)),
  ('friend_may_see_certain', to_jsonb(public.can_see_item((select owner from who), 'certain',
                                       'chronicle_activity', (select v from ids where k = 'a_certain')::text)));
:be_stranger
insert into seen values ('stranger_card', coalesce(public.get_member_chronicle('seedowner', 7), 'null'::jsonb));
reset role;

insert into fails select 'A ' || x.reader || ' shows ' || h.name, ''
  from (values ('friends log', 'friend_log'), ('Feed', 'friend_feed'), ('card', 'friend_card')) as x(reader, k),
       (values ('Check: hidden gym'), ('Check: child walk'), ('Check: certain reading'),
               ('Check: archived private')) as h(name)
 where pg_temp.mentions((select v from seen where k = x.k), h.name);
insert into fails select 'A ' || x.reader || ' lost ' || x.name, ''
  from (values ('friends log', 'friend_log', 'Check: open guitar'), ('friends log', 'friend_log', 'Check: archived open'),
               ('Feed', 'friend_feed', 'Check: open guitar'), ('card', 'friend_card', 'Check: open guitar'),
               ('card', 'friend_card', 'Check: archived open')) as x(reader, k, name)
 where not pg_temp.mentions((select v from seen where k = x.k), x.name);
insert into fails select 'A the card''s time totals count a hidden activity', (select v from seen where k = 'friend_card')->>'time'
 where (select v from seen where k = 'friend_card') ? 'time'
   and ((select v from seen where k = 'friend_card')->'time') ? 'free';
insert into fails select 'A the card''s time totals lost the visible ones', (select v from seen where k = 'friend_card')->>'time'
 where not coalesce(((select v from seen where k = 'friend_card')->'time') ? 'life', false);
insert into fails select 'A the card''s "now" shows a hidden sitting', (select v from seen where k = 'friend_card')->>'now'
 where jsonb_typeof((select v from seen where k = 'friend_card')->'now') = 'object';
insert into fails select 'A the goals strip shows the goal in a private branch', ''
 where pg_temp.mentions((select v from seen where k = 'friend_card')->'goals', 'Check: goal in private');
insert into fails select 'A the goals strip lost ' || g, ''
  from (values ('Check: goal linked'), ('Check: goal plain')) as x(g)
 where not pg_temp.mentions((select v from seen where k = 'friend_card')->'goals', g);
insert into fails select 'A the open count includes the hidden goal', (select v from seen where k = 'friend_card')->>'open'
 where ((select v from seen where k = 'friend_card')->>'open')::int <> 2;
insert into fails select 'FIXTURE: the friend is not on the certain list, so the certain check proves nothing', ''
 where (select v from seen where k = 'friend_may_see_certain') <> 'true'::jsonb;
insert into fails select 'A the stranger sees the card', (select v from seen where k = 'stranger_card')::text
 where (select v from seen where k = 'stranger_card') <> 'null'::jsonb;

do $$
begin
  if exists (select 1 from fails) then
    raise exception 'chronicle branches, what the friend sees: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), '; ') from fails);
  end if;
end $$;

-- ── B. as the owner ────────────────────────────────────────────────────────────────────────────
:be_owner
insert into seen values
  ('owner_record',  public.chronicle_entries_between((select since from who), clock_timestamp())),
  ('owner_card',    public.get_member_chronicle('seedowner', 7)),
  ('owner_feed',    public.feed_recent((select since from who), null, 40, 'you_and_friends')),
  ('owner_sharing', public.chronicle_sharing_mine());
reset role;

insert into fails select 'B the owner''s own record lost the hidden sitting', ''
 where not exists (select 1 from jsonb_array_elements((select v from seen where k = 'owner_record')) e
                    where e->>'activity' = (select v from ids where k = 'a_hidden')::text);
insert into fails select 'B the owner''s own card lost ' || n, ''
  from (values ('Check: hidden gym'), ('Check: goal in private')) as x(n)
 where not pg_temp.mentions((select v from seen where k = 'owner_card'), n);
insert into fails select 'B the owner''s own card counts ' || ((select v from seen where k = 'owner_card')->>'open') || ' open goals, not 3', ''
 where ((select v from seen where k = 'owner_card')->>'open')::int <> 3;
insert into fails select 'B the owner''s own card lost "now"', ''
 where not pg_temp.mentions((select v from seen where k = 'owner_card')->'now', 'Check: hidden gym');
insert into fails select 'B the owner''s own Feed shows a sitting that reaches nobody', ''
 where pg_temp.mentions((select v from seen where k = 'owner_feed'), 'Check: hidden gym');
insert into fails select 'B the owner''s own Feed lost ' || n, ''
  from (values ('Check: open guitar')) as x(n)
 where not pg_temp.mentions((select v from seen where k = 'owner_feed'), n);

insert into fails select 'B the sharing panel says ' || x.k || ' ' || coalesce(r::text, 'is missing'), ''
  from (values ('a_hidden', 'activities', true), ('a_open', 'activities', false),
               ('g', 'goals', true)) as x(k, list, held)
  left join lateral (
    select e as r from jsonb_array_elements((select v from seen where k = 'owner_sharing')->x.list) e
     where (x.k = 'g' and e->>'title' = 'Check: goal in private')
        or (x.k <> 'g' and e->>'id' = (select v from ids where k = x.k)::text)) y on true
 where y.r is null
    or (y.r->>'heldByBranch')::boolean is distinct from x.held
    or (y.r->>'reaches')::boolean is distinct from not x.held
    or (x.held and y.r->>'branch' is null)
    or (not x.held and y.r->'branch' <> 'null'::jsonb);

-- unfiled, it reaches friends again, and the owner's own Feed says so
update public.chronicle_activities set branch_id = null where id = (select v from ids where k = 'a_hidden');
:be_owner
insert into seen values ('owner_feed_unfiled', public.feed_recent((select since from who), null, 40, 'you_and_friends'));
reset role;
insert into fails select 'B unfiled, the owner''s own Feed still leaves the sitting out', ''
 where not pg_temp.mentions((select v from seen where k = 'owner_feed_unfiled'), 'Check: hidden gym');
update public.chronicle_activities set branch_id = (select v from ids where k = 'P')
 where id = (select v from ids where k = 'a_hidden');

-- ── C. the helper and the table ────────────────────────────────────────────────────────────────
insert into fails select 'C ' || x.what, coalesce(public.chronicle_branch_is_hidden(x.b)::text, 'null')
  from (values ('unfiled reads as hidden', null::uuid, false),
               ('a missing branch reads as open', gen_random_uuid(), true),
               ('the private branch reads as open', (select v from ids where k = 'P'), true),
               ('the archived open branch reads as hidden', (select v from ids where k = 'O'), false),
               ('the archived private branch reads as open', (select v from ids where k = 'PA'), true)) as x(what, b, want)
 where public.chronicle_branch_is_hidden(x.b) is distinct from x.want;

-- the second lock: with the downhill trigger off, force the child open; the walk still says hidden
alter table public.chronicle_branches disable trigger chronicle_branches_private_sync;
update public.chronicle_branches set private = false where id = (select v from ids where k = 'C');
insert into fails select 'C forced open under a private parent, the child reads as open', ''
 where (select private from public.chronicle_branches where id = (select v from ids where k = 'C')) = false
   and public.chronicle_branch_is_hidden((select v from ids where k = 'C')) = false;
insert into fails select 'C the child could not be forced open, so the walk was not tested', ''
 where (select private from public.chronicle_branches where id = (select v from ids where k = 'C'));
alter table public.chronicle_branches enable trigger chronicle_branches_private_sync;
update public.chronicle_branches set private = true where id = (select v from ids where k = 'C');

-- un-privating a parent leaves its child private (the safe direction only)
update public.chronicle_branches set private = false where id = (select v from ids where k = 'P');
insert into fails select 'C un-privating the parent un-privated the child', ''
 where not (select private from public.chronicle_branches where id = (select v from ids where k = 'C'));
update public.chronicle_branches set private = true where id = (select v from ids where k = 'P');

insert into fails select 'C ' || r || ' can execute chronicle_branch_is_hidden', ''
  from unnest(array['anon', 'authenticated']) r
 where has_function_privilege(r, 'public.chronicle_branch_is_hidden(uuid)', 'execute');
insert into fails select 'C ' || r || ' holds ' || pr || ' on chronicle_branches', ''
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) pr
 where has_table_privilege(r, 'public.chronicle_branches', pr);
insert into fails select 'C chronicle_branches has RLS off or a policy', ''
 where not (select relrowsecurity from pg_class where oid = 'public.chronicle_branches'::regclass)
    or exists (select 1 from pg_policy where polrelid = 'public.chronicle_branches'::regclass);

-- ── the report ─────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'chronicle branches: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), '; ') from fails);
  end if;
end $$;
select 'chronicle branches: all checks passed' as result;

rollback;
