-- The branches at their ceiling (Wave 2, Part 1): a member's tree built to 100 branches 4 deep,
-- 600 things filed through the real writers, some branches opened, some archived and some moved
-- under private ones, then asked of every reader a friend and a stranger use.
--
-- ⛔ NEEDS THE BRANCH MIGRATIONS (move fix, 4A writers, 4B switch, 4E travel) IN PLACE, and refuses
-- to run otherwise. It runs only on a throwaway database (the `db guards` job) and rolls back.
-- NEVER against production: it writes 100 branches, 180 activities and their sittings, 420 goals
-- and day notes for the seeded owner.
--
-- WHAT IT ASKS:
--   A  the tree goes up through chronicle_branch_save to exactly 100, nested 6/18/36/40 at the four
--      depths, and the 101st and a fifth level are refused in the writers' own words
--   B  opening top-down through chronicle_branch_set_private: a branch under a private one stays
--      private (§35g), so no branch anywhere is open under a private one
--   C  600 things filed through chronicle_file across every branch; archiving 8 of them, private and
--      open, changes nobody's privacy (§34a)
--   D  moving open branches with branches inside under a private one closes all of them (the move
--      fix, at scale), moving one back out opens nothing, and still nothing is open under private
--   E  the friend's friends log, Feed and card name NOTHING filed under a hidden branch (archived
--      or not, moved there or made there), and do name things in open branches, so the check is
--      about something; the stranger and anon see none of it
--   F  the owner's own reads hold the whole tree: 100 branches, hidden exactly where the server's
--      walk says, every filing, and a copy carrying all of it
--   G  how long the reads take at this size, printed (not asserted) for the record
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
create temp table ids(k text primary key, v uuid);
create temp table seen(k text primary key, v jsonb);
create temp table took(k text primary key, ms numeric);
grant select, insert on fails to authenticated, anon;
grant select, insert on ids to authenticated, anon;
grant select, insert, update on seen to authenticated, anon;
grant select, insert on took to authenticated, anon;

create temp table who as
  select '00000000-0000-4000-a000-000000000001'::uuid as owner,
         '00000000-0000-4000-a000-000000000002'::uuid as friend,
         '00000000-0000-4000-a000-000000000003'::uuid as stranger,
         clock_timestamp() - interval '1 day' as since;
grant select on who to authenticated, anon;

\set be_owner 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select owner from who), ''role'', ''authenticated'')::text, true) is not null as as_owner; set local role authenticated;'
\set be_friend 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select friend from who), ''role'', ''authenticated'')::text, true) is not null as as_friend; set local role authenticated;'
\set be_stranger 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select stranger from who), ''role'', ''authenticated'')::text, true) is not null as as_stranger; set local role authenticated;'

create or replace function pg_temp.id(p text) returns uuid
language sql stable as $$ select v from ids where k = p $$;
create or replace function pg_temp.refused(p_label text, p_sql text, p_want text) returns void
language plpgsql as $$
declare m text;
begin
  begin
    execute p_sql;
  exception when others then
    m := sqlerrm;
  end;
  if m is null then
    insert into fails values (p_label, 'went through');
  elsif m !~* p_want then
    insert into fails values (p_label, 'refused for another reason: ' || m);
  end if;
end $$;
/* what one person sees, read in one go and kept under a name, with how long each read took */
create or replace function pg_temp.view_as(p_k text) returns void
language plpgsql as $$
declare t timestamptz;
begin
  t := clock_timestamp();
  insert into seen values (p_k || '_log', public.chronicle_friends_log((select since from who), null));
  insert into took values (p_k || '_log', extract(epoch from clock_timestamp() - t) * 1000);
  t := clock_timestamp();
  insert into seen values (p_k || '_feed', public.feed_recent((select since from who), null, 40, 'you_and_friends'));
  insert into took values (p_k || '_feed', extract(epoch from clock_timestamp() - t) * 1000);
  t := clock_timestamp();
  insert into seen values (p_k || '_card', coalesce(public.get_member_chronicle('seedowner', 7), 'null'::jsonb));
  insert into took values (p_k || '_card', extract(epoch from clock_timestamp() - t) * 1000);
end $$;
grant execute on function pg_temp.id(text) to authenticated, anon;
grant execute on function pg_temp.refused(text, text, text) to authenticated, anon;
grant execute on function pg_temp.view_as(text) to authenticated;

-- ── 0. THE MIGRATIONS MUST BE IN PLACE ─────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.chronicle_file(text, uuid, uuid, boolean)') is null
     or to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is null
     or position('''branches'', coalesce((' in pg_get_functiondef('public.chronicle_export()'::regprocedure)) = 0
     /* only that the trigger is there: WHAT it fires on is section D's question, and the workflow
        runs this file once against the trigger as it was before the move fix to see D say so */
     or not exists (select 1 from pg_trigger where tgrelid = 'public.chronicle_branches'::regclass
                     and tgname = 'chronicle_branches_private_down') then
    raise exception 'apply the move fix, 4A, 4B and 4E before this file';
  end if;
  if exists (select 1 from public.chronicle_branches where owner = (select owner from who)) then
    raise exception 'the owner already has branches: this file needs a clean tree';
  end if;
end $$;

insert into public.profile_blocks (user_id, block_type, position, size, config, visibility)
values ((select owner from who), 'chronicle', 9, 'medium',
        '{"timeline": true, "live": true, "goals": true}', 'friends');

-- ── A. 100 BRANCHES, 4 DEEP, THROUGH THE WRITER ────────────────────────────────────────────────
:be_owner
do $$
declare
  v uuid;
  parents uuid[] := '{}';
  made uuid[];
  shape int[] := array[6, 18, 36, 40];
  lvl int;
  k int;
  i int := 0;
  words text[];
begin
  for lvl in 1..4 loop
    made := '{}';
    for k in 0..shape[lvl] - 1 loop
      words := array(select format('stress%s word%s', i, w) from generate_series(1, 20) w);
      /* the fifth level is asked at 99 branches: at 100 the writer refuses for the count first,
         and a refusal for the wrong reason proves nothing about depth */
      if i = 99 then
        begin
          perform public.chronicle_branch_save(null, made[1], 'Too deep');
          insert into fails values ('A a fifth level', 'went through');
        exception when others then
          if sqlerrm !~* 'nest at most 4' then
            insert into fails values ('A a fifth level', 'refused for another reason: ' || sqlerrm);
          end if;
        end;
      end if;
      v := public.chronicle_branch_save(
        null,
        case when lvl = 1 then null else parents[1 + k % array_length(parents, 1)] end,
        format('Stress branch #%s.', lpad(i::text, 3, '0')),
        /* exactly the 500 characters a description may be */
        rpad('', 500, 'A life area at its ceiling. '),
        words, words, array(select format('root%s', w) from generate_series(1, 20) w),
        '#3a7d44', (i % 5) * 10);
      insert into ids values ('b' || i, v);
      made := made || v;
      i := i + 1;
    end loop;
    parents := made;
  end loop;
end $$;
select pg_temp.refused('A a 101st branch', format('select public.chronicle_branch_save(null, null, %L)', 'One too many'), '100 branches');
reset role;
insert into fails select 'A the tree is not 100 branches', count(*)::text
  from public.chronicle_branches where owner = (select owner from who) having count(*) <> 100;
with recursive d as (
  select id, 1 as depth from public.chronicle_branches where owner = (select owner from who) and parent_id is null
  union all
  select b.id, d.depth + 1 from public.chronicle_branches b join d on b.parent_id = d.id
)
insert into fails select 'A the depths are not 6/18/36/40', string_agg(depth || ':' || n, ' ' order by depth)
  from (select depth, count(*) as n from d group by depth) x
having string_agg(depth || ':' || n, ' ' order by depth) <> '1:6 2:18 3:36 4:40';
insert into fails select 'A a branch did not start private', count(*)::text
  from public.chronicle_branches where owner = (select owner from who) and not private having count(*) > 0;

-- ── B. OPENING, TOP DOWN ───────────────────────────────────────────────────────────────────────
:be_owner
do $$
declare i int;
begin
  for i in 0..99 loop
    if i % 3 <> 0 then
      perform public.chronicle_branch_set_private(pg_temp.id('b' || i), false, true);
    end if;
  end loop;
end $$;
reset role;
insert into fails select 'B nothing opened', '' where not exists
  (select 1 from public.chronicle_branches where owner = (select owner from who) and not private);
insert into fails select 'B a branch under a private one opened', count(*)::text
  from public.chronicle_branches c join public.chronicle_branches p on p.id = c.parent_id
 where c.owner = (select owner from who) and p.private and not c.private having count(*) > 0;

-- ── C. 600 THINGS FILED, THEN 8 BRANCHES ARCHIVED ──────────────────────────────────────────────
:be_owner
do $$
declare v uuid; j int;
begin
  /* 180, not 300: chronicle_activity_save stops a member at 200 activities, and the goals make
     the 600 up (they have no writer-side ceiling to meet here) */
  for j in 0..179 loop
    v := public.chronicle_activity_save(null, format('Stress act #%s.', lpad(j::text, 3, '0')), 'life', null, null, null, null);
    insert into ids values ('a' || j, v);
    /* two in three reach friends on their own level */
    if j % 3 <> 2 then perform public.chronicle_activity_set_visibility(v, 'friends'); end if;
  end loop;
end $$;
reset role;
insert into public.chronicle_entries (owner, activity, started_at, ended_at)
select (select owner from who), i.v,
       clock_timestamp() - make_interval(mins => 30 + (substr(i.k, 2)::int) * 3),
       clock_timestamp() - make_interval(mins => 20 + (substr(i.k, 2)::int) * 3)
  from ids i where i.k ~ '^a\d+$';
insert into public.chronicle_goals (owner, title, scope, activity, target, unit, visibility, shared)
select (select owner from who), format('Stress goal #%s.', lpad(j::text, 3, '0')), 'life', null, null, null,
       (case when j % 3 <> 2 then 'friends' else 'private' end)::public.visibility_tier, j % 3 <> 2
  from generate_series(0, 419) j;
insert into ids select 'g' || substr(title, 14, 3)::int, id from public.chronicle_goals
 where owner = (select owner from who) and title like 'Stress goal #%';
:be_owner
do $$
declare j int;
begin
  /* every tenth thing stays unfiled, in the Root Bed; the rest spread over all 100 branches */
  for j in 0..419 loop
    if j % 10 <> 9 then
      if j < 180 then
        perform public.chronicle_file('activity', pg_temp.id('a' || j), pg_temp.id('b' || ((j * 37) % 100)), true);
      end if;
      perform public.chronicle_file('goal', pg_temp.id('g' || j), pg_temp.id('b' || ((j * 53 + 11) % 100)), true);
    end if;
  end loop;
  foreach j in array array[3, 10, 30, 64, 72, 80, 88, 96] loop
    perform public.chronicle_branch_archive(pg_temp.id('b' || j), true);
  end loop;
end $$;
reset role;
insert into fails select 'C not 540 things filed', count(*)::text
  from (select branch_id from public.chronicle_activities where owner = (select owner from who) and branch_id is not null
        union all
        select branch_id from public.chronicle_goals where owner = (select owner from who) and branch_id is not null) f
having count(*) <> 540;
insert into fails select 'C archiving changed privacy', b.name
  from public.chronicle_branches b
 where b.owner = (select owner from who) and b.archived_at is not null
   and b.private <> ((substr(b.name, 16, 3)::int) % 3 = 0
                     or exists (select 1 from public.chronicle_branches p where p.id = b.parent_id and p.private));
insert into fails select 'C no archived branch is open, so archiving open ones was not asked about', ''
 where not exists (select 1 from public.chronicle_branches where owner = (select owner from who)
                    and archived_at is not null and not private);

-- ── D. MOVES UNDER A PRIVATE BRANCH, WITH BRANCHES INSIDE ──────────────────────────────────────
/* b0 is private on the trunk; the open second-level branches that are not archived and have
   branches inside move under it, and one comes back out */
create temp table moved as
  select b.id, b.name from public.chronicle_branches b
   where b.owner = (select owner from who) and b.parent_id in (select v from ids where k in ('b1', 'b2', 'b4', 'b5'))
     and not b.private and b.archived_at is null
     and exists (select 1 from public.chronicle_branches c where c.parent_id = b.id and not c.private)
   order by b.name limit 4;
grant select on moved to authenticated;
:be_owner
do $$
declare m record;
begin
  for m in select id from moved loop
    perform public.chronicle_branch_move(m.id, pg_temp.id('b0'));
  end loop;
  perform public.chronicle_branch_move((select id from moved order by name limit 1), null);
end $$;
reset role;
insert into fails select 'D fewer than 3 open branches with open branches inside were moved', count(*)::text
  from moved having count(*) < 3;
with recursive inside as (
  select id from moved
  union all
  select c.id from public.chronicle_branches c join inside i on c.parent_id = i.id
)
insert into fails select 'D a moved branch or one inside it is still open', b.name
  from public.chronicle_branches b where b.id in (select id from inside) and not b.private;
insert into fails select 'D anything is open under a private branch', count(*)::text
  from public.chronicle_branches c join public.chronicle_branches p on p.id = c.parent_id
 where c.owner = (select owner from who) and p.private and not c.private having count(*) > 0;
insert into fails select 'D the one moved back out is not on the trunk', ''
 where (select parent_id from public.chronicle_branches where id = (select id from moved order by name limit 1)) is not null;

-- ── E. WHAT THE FRIEND, THE STRANGER AND ANON SEE ──────────────────────────────────────────────
create temp table things as
  select 'activity' as kind, a.name as name, a.visibility as level, a.branch_id as branch
    from public.chronicle_activities a where a.owner = (select owner from who) and a.name like 'Stress act #%'
  union all
  select 'goal', g.title, g.visibility, g.branch_id
    from public.chronicle_goals g where g.owner = (select owner from who) and g.title like 'Stress goal #%';
alter table things add column hidden boolean;
update things set hidden = branch is not null and public.chronicle_branch_is_hidden(branch);
:be_friend
select pg_temp.view_as('friend');
:be_stranger
select pg_temp.view_as('stranger');
reset role;
create temp table said as
  select t.*, s.k as reader
    from things t join seen s on position(t.name in s.v::text) > 0;
insert into fails select 'E the friend sees something filed under a hidden branch', reader || ': ' || name
  from said where reader like 'friend%' and hidden;
insert into fails select 'E the friend''s log or Feed shows an Only me thing', reader || ': ' || name
  from said where reader in ('friend_log', 'friend_feed') and level = 'private';
insert into fails select 'E the stranger sees ' || name, reader from said where reader like 'stranger%';
insert into fails select 'E the friend''s log shows no activity in an open branch, so the check is empty', ''
 where not exists (select 1 from said where reader = 'friend_log' and kind = 'activity' and branch is not null and not hidden);
insert into fails select 'E the friend''s card shows no goal in an open branch, so the check is empty', ''
 where not exists (select 1 from said where reader = 'friend_card' and kind = 'goal' and branch is not null and not hidden);
insert into fails select 'E the friend sees nothing unfiled, so the check is empty', ''
 where not exists (select 1 from said where reader like 'friend%' and branch is null);
insert into fails select 'E nothing hidden was filed, so the check is empty', ''
 where (select count(*) from things where hidden and level <> 'private') < 50;
insert into fails select 'E nothing archived and hidden holds a shared thing, so the check is empty', ''
 where not exists (select 1 from things t join public.chronicle_branches b on b.id = t.branch
                    where t.hidden and t.level <> 'private' and b.archived_at is not null);
set local role anon;
select pg_temp.refused('E anon reads the log', format('select public.chronicle_friends_log(%L, null)', (select since from who)), 'permission denied|not authenticated');
reset role;

-- ── F. THE OWNER'S OWN READS HOLD ALL OF IT ────────────────────────────────────────────────────
:be_owner
do $$
declare t timestamptz;
begin
  t := clock_timestamp();
  insert into seen values ('owner_tree', public.chronicle_branches_mine());
  insert into took values ('owner_tree', extract(epoch from clock_timestamp() - t) * 1000);
  t := clock_timestamp();
  insert into seen values ('owner_filed', public.chronicle_filed_mine());
  insert into took values ('owner_filed', extract(epoch from clock_timestamp() - t) * 1000);
  t := clock_timestamp();
  insert into seen values ('owner_copy', public.chronicle_export());
  insert into took values ('owner_copy', extract(epoch from clock_timestamp() - t) * 1000);
end $$;
reset role;
insert into fails select 'F the owner''s tree is not 100 branches', jsonb_array_length(v)::text
  from seen where k = 'owner_tree' and jsonb_array_length(v) <> 100;
insert into fails select 'F the tree says hidden where the walk does not', b->>'name'
  from seen s, jsonb_array_elements(s.v) b
 where s.k = 'owner_tree' and (b->>'hidden')::boolean <> public.chronicle_branch_is_hidden((b->>'id')::uuid);
insert into fails select 'F the owner''s filings are not the 540 filed', (select jsonb_array_length(v) from seen where k = 'owner_filed')::text
 where (select count(*) from seen s, jsonb_array_elements(s.v) f
         where s.k = 'owner_filed' and f->>'kind' in ('activity', 'goal')) <> 540;
insert into fails select 'F the copy does not carry the 100 branches', ''
 where jsonb_array_length((select v->'branches' from seen where k = 'owner_copy')) <> 100;

-- ── G. HOW LONG, AT THIS SIZE ──────────────────────────────────────────────────────────────────
select string_agg(k || ' ' || round(ms, 1) || 'ms', ', ' order by k) as "reads at 100 branches and 600 things"
  from took;

-- ── the report ─────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'chronicle branch stress: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), '; ') from fails);
  end if;
end $$;
select format('chronicle branch stress: all checks passed (100 branches, %s things, %s hidden from the friend)',
              (select count(*) from things), (select count(*) from things where hidden)) as result;

rollback;
