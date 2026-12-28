-- The branch migrations rolled back IN ORDER and put on again, with a member's tree in the way
-- (Wave 2, Part 3). Each rollback already has its own step in `db guards`, run alone on a tree
-- nobody has touched. This asks what those cannot: the whole way back, in the order the release
-- checklist gives (docs/2026-12-22-chronicle-branches-release-and-rollback.md), on a database
-- where a member has made branches, opened some and filed things, and then the whole way forward
-- again over the same rows.
--
-- ⛔ A THROWAWAY DATABASE ONLY (the `db guards` job), NEVER PRODUCTION: it runs the four ROLLBACK
-- files and re-runs four applied migrations. It rolls everything back at the end.
-- Run it from the repository root: the `\i` paths below are relative to where psql was started.
--
-- WHAT IT ASKS:
--   0  the four migrations are in place, and the member's tree is built through the real writers
--   1  the move fix rolled back ALONE, with the writers still on, lets an open branch sit inside a
--      private one again (the reason the checklist says "4A first, or not at all"), and the same
--      move with the fix on leaves none. Both inside savepoints: nothing of it is kept.
--   2  4E back: only the export and the import change, to exactly what they were before 4E
--   3  4B back: only the switch goes. An opened branch STAYS open
--   4  4A back: the nine writers go and three helper grants return; the readers are untouched
--   5  the move fix back: only the downhill trigger changes
--   after EVERY step: the member's branches and filings are the same rows, and the friend sees
--      exactly the same things in the friends log, the Feed and the card (what was hidden stays
--      hidden with no writers and no switch, because the readers never went)
--   6  with all four back, the catalogue is what 20261220065946 left (the md5s of Check A)
--   7  forward again in the applied order, over the member's rows: every chronicle function and
--      both triggers come back byte for byte with the same grants, the rows are still the same,
--      and the writers work: filing something into the private branch hides it from the friend
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
create temp table ids(k text primary key, v uuid);
create temp table seen(k text primary key, v jsonb);
create temp table cat(at text, what text, sig text);
create temp table stage(k text primary key, sightings text, member_rows text);
create temp table names(name text primary key);
grant select, insert on fails to authenticated, anon;
grant select, insert on ids to authenticated, anon;
grant select, insert on seen to authenticated, anon;

create temp table who as
  select '00000000-0000-4000-a000-000000000001'::uuid as owner,
         '00000000-0000-4000-a000-000000000002'::uuid as friend,
         clock_timestamp() - interval '1 day' as since;
grant select on who to authenticated, anon;

\set be_owner 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select owner from who), ''role'', ''authenticated'')::text, true) is not null as as_owner; set local role authenticated;'
\set be_friend 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select friend from who), ''role'', ''authenticated'')::text, true) is not null as as_friend; set local role authenticated;'

create or replace function pg_temp.id(p text) returns uuid
language sql stable as $$ select v from ids where k = p $$;

/* what the friend is shown, kept under a stage's name (called as the friend) */
create or replace function pg_temp.look(p_stage text) returns void
language plpgsql as $$
begin
  insert into seen values
    (p_stage || '_log',  public.chronicle_friends_log((select since from who), null)),
    (p_stage || '_feed', public.feed_recent((select since from who), null, 40, 'you_and_friends')),
    (p_stage || '_card', coalesce(public.get_member_chronicle('seedowner', 7), 'null'::jsonb));
end $$;

/* every chronicle function (body and who may call it) and both branch triggers, under a name.
   prokind = 'f' because pg_get_functiondef raises on an aggregate */
create or replace function pg_temp.snap(p_at text) returns void
language sql as $$
  insert into cat
  select p_at, p.proname::text,
         md5(pg_get_functiondef(p.oid))
         || ' anon=' || has_function_privilege('anon', p.oid, 'execute')
         || ' member=' || has_function_privilege('authenticated', p.oid, 'execute')
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
     and (p.proname like 'chronicle%' or p.proname in ('feed_recent', 'get_member_chronicle'))
  union all
  select p_at, 'trigger ' || t.tgname, pg_get_triggerdef(t.oid)
    from pg_trigger t
   where t.tgrelid = 'public.chronicle_branches'::regclass and not t.tgisinternal;
$$;

/* the names of whatever differs between two snapshots, in a fixed order */
create or replace function pg_temp.changed(p_a text, p_b text) returns text[]
language sql stable as $$
  select coalesce(array_agg(distinct d.what order by d.what), '{}')
    from ((select what, sig from cat where at = p_a except select what, sig from cat where at = p_b)
          union all
          (select what, sig from cat where at = p_b except select what, sig from cat where at = p_a)) d;
$$;
create or replace function pg_temp.same(p_a text[], p_b text[]) returns boolean
language sql immutable as $$
  select coalesce((select array_agg(x order by x collate "C") from unnest(p_a) x), '{}')
       = coalesce((select array_agg(x order by x collate "C") from unnest(p_b) x), '{}');
$$;

/* one stage's two readings: who sees which named thing where, and the member's own rows */
create or replace function pg_temp.keep(p_stage text) returns void
language sql as $$
  insert into stage
  select p_stage,
         coalesce((select string_agg(substr(s.k, length(p_stage) + 2) || ':' || n.name, ' | '
                                     order by s.k collate "C", n.name collate "C")
                     from seen s join names n on position(n.name in s.v::text) > 0
                    where s.k in (p_stage || '_log', p_stage || '_feed', p_stage || '_card')), '(nothing)'),
         md5(coalesce((select string_agg(format('%s|%s|%s|%s|%s|%s', b.id, b.parent_id, b.name, b.private,
                                                b.archived_at is not null, b.sort), ';' order by b.id)
                         from public.chronicle_branches b where b.owner = (select owner from who)), '')
             || ' // ' ||
             coalesce((select string_agg(format('%s>%s:%s', a.id, a.branch_id, a.visibility), ';' order by a.id)
                         from public.chronicle_activities a where a.owner = (select owner from who)), '')
             || ' // ' ||
             coalesce((select string_agg(format('%s>%s:%s', g.id, g.branch_id, g.visibility), ';' order by g.id)
                         from public.chronicle_goals g where g.owner = (select owner from who)), ''));
$$;
grant execute on function pg_temp.id(text) to authenticated, anon;
grant execute on function pg_temp.look(text) to authenticated;

-- ── 0. THE MIGRATIONS ARE IN PLACE, AND A MEMBER BUILDS A TREE ─────────────────────────────────
do $$
begin
  if to_regprocedure('public.chronicle_file(text, uuid, uuid, boolean)') is null
     or to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is null
     or position('''branches'', coalesce((' in pg_get_functiondef('public.chronicle_export()'::regprocedure)) = 0
     or not exists (select 1 from pg_trigger where tgrelid = 'public.chronicle_branches'::regclass
                     and tgname = 'chronicle_branches_private_down'
                     and pg_get_triggerdef(oid) ~* 'update of parent_id, private') then
    raise exception 'apply the move fix, 4A, 4B and 4E before this file';
  end if;
  if exists (select 1 from public.chronicle_branches where owner = (select owner from who)) then
    raise exception 'the owner already has branches: this file needs a clean tree';
  end if;
end $$;

insert into public.profile_blocks (user_id, block_type, position, size, config, visibility)
values ((select owner from who), 'chronicle', 9, 'medium',
        '{"timeline": true, "live": true, "goals": true}', 'friends');
insert into names values
  ('Rehearsal: seen run'), ('Rehearsal: hidden run'), ('Rehearsal: loose walk'),
  ('Rehearsal: seen goal'), ('Rehearsal: hidden goal');

:be_owner
do $$
declare v uuid; o uuid; oc uuid; p uuid; pc uuid;
begin
  o  := public.chronicle_branch_save(null, null, 'Rehearsal: open');
  oc := public.chronicle_branch_save(null, o, 'Rehearsal: open child');
  p  := public.chronicle_branch_save(null, null, 'Rehearsal: private');
  pc := public.chronicle_branch_save(null, p, 'Rehearsal: private child');
  insert into ids values ('open', o), ('open_child', oc), ('private', p), ('private_child', pc);
  perform public.chronicle_branch_set_private(o, false, true);
  perform public.chronicle_branch_set_private(oc, false, true);

  v := public.chronicle_activity_save(null, 'Rehearsal: seen run', 'life', null, null, null, null);
  insert into ids values ('a_seen', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
  perform public.chronicle_file('activity', v, oc, true);
  v := public.chronicle_activity_save(null, 'Rehearsal: hidden run', 'life', null, null, null, null);
  insert into ids values ('a_hidden', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
  perform public.chronicle_file('activity', v, pc, true);
  v := public.chronicle_activity_save(null, 'Rehearsal: loose walk', 'life', null, null, null, null);
  insert into ids values ('a_loose', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
end $$;
reset role;
insert into public.chronicle_entries (owner, activity, started_at, ended_at)
select (select owner from who), i.v,
       clock_timestamp() - make_interval(hours => 2 + row_number() over (order by i.k)::int),
       clock_timestamp() - make_interval(hours => 1 + row_number() over (order by i.k)::int)
  from ids i where i.k in ('a_seen', 'a_hidden', 'a_loose');
insert into public.chronicle_goals (owner, title, scope, activity, target, unit, visibility, shared) values
  ((select owner from who), 'Rehearsal: seen goal', 'life', null, null, null, 'friends', true),
  ((select owner from who), 'Rehearsal: hidden goal', 'life', null, null, null, 'friends', true);
insert into ids select 'g_seen', id from public.chronicle_goals where title = 'Rehearsal: seen goal';
insert into ids select 'g_hidden', id from public.chronicle_goals where title = 'Rehearsal: hidden goal';
:be_owner
select public.chronicle_file('goal', pg_temp.id('g_seen'), pg_temp.id('open'), true) is not null as filed_seen_goal;
select public.chronicle_file('goal', pg_temp.id('g_hidden'), pg_temp.id('private'), true) is not null as filed_hidden_goal;
:be_friend
select pg_temp.look('now');
reset role;
select pg_temp.snap('now');
select pg_temp.keep('now');

/* the fixture is about something: two open branches, and the friend shown the open and the
   unfiled things and neither hidden one */
insert into fails select '0 the tree is not two open branches and two private ones',
       (select string_agg(name || '=' || private, ', ' order by name) from public.chronicle_branches
         where owner = (select owner from who))
 where (select count(*) filter (where not private) || '/' || count(*) from public.chronicle_branches
         where owner = (select owner from who)) <> '2/4';
insert into fails select '0 the friend is not shown ' || x.k || ': ' || x.n, ''
  from (values ('now_log', 'Rehearsal: seen run'), ('now_log', 'Rehearsal: loose walk'),
               ('now_card', 'Rehearsal: seen goal')) as x(k, n)
 where position(x.n in (select v::text from seen where k = x.k)) = 0;
insert into fails select '0 the friend is shown a hidden thing before anything is rolled back', sightings
  from stage where k = 'now' and sightings like '%hidden%';

-- ── 1. THE MOVE FIX BACK ALONE, WITH THE WRITERS ON: THE GAP RETURNS ───────────────────────────
/* the checklist's one ordering rule that is not enforced by a guard. Shown here once, in a
   savepoint, so the rule is a measurement: an open branch with an open one inside it, moved under
   a private branch, leaves the inner one open */
savepoint fix_alone;
\i docs/2026-12-22-chronicle-branch-move-closes-down.ROLLBACK.sql
:be_owner
select public.chronicle_branch_move(pg_temp.id('open'), pg_temp.id('private')) is not null as moved_without_the_fix;
reset role;
select count(*) as gap_without
  from public.chronicle_branches c join public.chronicle_branches p on p.id = c.parent_id
 where c.owner = (select owner from who) and not c.private and public.chronicle_branch_is_hidden(p.id) \gset
rollback to savepoint fix_alone;
reset role;
savepoint fix_on;
:be_owner
select public.chronicle_branch_move(pg_temp.id('open'), pg_temp.id('private')) is not null as moved_with_the_fix;
reset role;
select count(*) as gap_with
  from public.chronicle_branches c join public.chronicle_branches p on p.id = c.parent_id
 where c.owner = (select owner from who) and not c.private and public.chronicle_branch_is_hidden(p.id) \gset
rollback to savepoint fix_on;
reset role;
insert into fails select '1 the move fix rolled back alone no longer leaves a branch open inside a private one: the checklist''s ordering rule is stale',
       :'gap_without' where :gap_without <> 1;
insert into fails select '1 with the move fix on, a move left a branch open inside a private one',
       :'gap_with' where :gap_with <> 0;
insert into fails select '1 a savepoint kept something of the two moves', ''
 where (select member_rows from stage where k = 'now') is distinct from (
   select md5(coalesce((select string_agg(format('%s|%s|%s|%s|%s|%s', b.id, b.parent_id, b.name, b.private,
                                                  b.archived_at is not null, b.sort), ';' order by b.id)
                           from public.chronicle_branches b where b.owner = (select owner from who)), '')
              || ' // ' ||
              coalesce((select string_agg(format('%s>%s:%s', a.id, a.branch_id, a.visibility), ';' order by a.id)
                          from public.chronicle_activities a where a.owner = (select owner from who)), '')
              || ' // ' ||
              coalesce((select string_agg(format('%s>%s:%s', g.id, g.branch_id, g.visibility), ';' order by g.id)
                          from public.chronicle_goals g where g.owner = (select owner from who)), '')));

-- ── 2. 4E BACK: THE EXPORT AND THE IMPORT ──────────────────────────────────────────────────────
\i docs/2026-12-22-chronicle-branches-travel.ROLLBACK.sql
:be_friend
select pg_temp.look('no4e');
reset role;
select pg_temp.snap('no4e');
select pg_temp.keep('no4e');
insert into fails select '2 4E''s rollback changed something other than the export and the import',
       array_to_string(pg_temp.changed('now', 'no4e'), ', ')
 where not pg_temp.same(pg_temp.changed('now', 'no4e'), array['chronicle_export', 'chronicle_import']);

-- ── 3. 4B BACK: THE SWITCH ─────────────────────────────────────────────────────────────────────
\i docs/2026-12-21-chronicle-branch-set-private.ROLLBACK.sql
-- <<a wrong rollback goes here>>
:be_friend
select pg_temp.look('no4b');
reset role;
select pg_temp.snap('no4b');
select pg_temp.keep('no4b');
insert into fails select '3 4B''s rollback changed something other than the switch',
       array_to_string(pg_temp.changed('no4e', 'no4b'), ', ')
 where not pg_temp.same(pg_temp.changed('no4e', 'no4b'), array['chronicle_branch_set_private']);
insert into fails select '3 the switch is still there', ''
 where to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is not null;
insert into fails select '3 a branch a member opened did not stay open', count(*)::text
  from public.chronicle_branches where owner = (select owner from who) and not private
having count(*) <> 2;

-- ── 4. 4A BACK: THE WRITERS ────────────────────────────────────────────────────────────────────
\i docs/2026-12-21-chronicle-branch-writers.ROLLBACK.sql
:be_friend
select pg_temp.look('no4a');
reset role;
select pg_temp.snap('no4a');
select pg_temp.keep('no4a');
insert into fails select '4 4A''s rollback changed something other than its nine functions and three grants',
       array_to_string(pg_temp.changed('no4b', 'no4a'), ', ')
 where not pg_temp.same(pg_temp.changed('no4b', 'no4a'),
         array['chronicle_branches_mine', 'chronicle_filed_mine', 'chronicle_terms_clean',
               'chronicle_branch_is_archived', 'chronicle_branch_save', 'chronicle_branch_move',
               'chronicle_branch_archive', 'chronicle_branch_drop', 'chronicle_file',
               'chronicle_terms_ok', 'chronicle_branch_private_sync', 'chronicle_branch_private_down']);
insert into fails select '4 a writer is still there: ' || p.proname, ''
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('chronicle_branches_mine', 'chronicle_filed_mine', 'chronicle_terms_clean',
                     'chronicle_branch_is_archived', 'chronicle_branch_save', 'chronicle_branch_move',
                     'chronicle_branch_archive', 'chronicle_branch_drop', 'chronicle_file');

-- ── 5. THE MOVE FIX BACK, LAST ─────────────────────────────────────────────────────────────────
\i docs/2026-12-22-chronicle-branch-move-closes-down.ROLLBACK.sql
:be_friend
select pg_temp.look('nofix');
reset role;
select pg_temp.snap('nofix');
select pg_temp.keep('nofix');
insert into fails select '5 the move fix''s rollback changed something other than the downhill trigger',
       array_to_string(pg_temp.changed('no4a', 'nofix'), ', ')
 where not pg_temp.same(pg_temp.changed('no4a', 'nofix'), array['trigger chronicle_branches_private_down']);

-- ── 6. ALL FOUR BACK: WHAT 20261220065946 LEFT ─────────────────────────────────────────────────
/* the md5s of 4A's Check A and 4E's Check A, as production read on 20 and 22 Dec 2026 */
insert into fails select '6 not what 20261220065946 left: ' || x.fn, coalesce(md5(pg_get_functiondef(p.oid)), 'missing')
  from (values ('chronicle_branch_is_hidden', 'ab824061ccc56bad2cfee7a524c4bc80'),
               ('chronicle_friends_log',      '2b19f7c6f90260b119c640f318447255'),
               ('chronicle_sharing_mine',     'd933d0c64d6aecdb80884d7008acfedb'),
               ('feed_recent',                'cfa59aaed478322ec2b983f583fe341c'),
               ('get_member_chronicle',       '6639e3616423d2bc152e689f69f10631'),
               ('chronicle_export',           '9bb2b52fbccc5879ead3e617f101f627'),
               ('chronicle_import',           'e8b9c4d5cf0c62f9a45a3a584f2de66a')) as x(fn, want)
  left join pg_proc p on p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname = x.fn
 where p.oid is null or md5(pg_get_functiondef(p.oid)) <> x.want;
insert into fails select '6 the downhill trigger does not fire on private alone', ''
 where not exists (select 1 from pg_trigger t where t.tgrelid = 'public.chronicle_branches'::regclass
                    and t.tgname = 'chronicle_branches_private_down'
                    and array(select a.attname::text from unnest(t.tgattr::int2[]) k
                                join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = k) = array['private']);

/* the two readings, after every step: the same rows, and the friend shown the same things */
insert into fails select 'after ' || s.k || ' a member''s branches or filings are not the rows they were', ''
  from stage s where s.k <> 'now' and s.member_rows is distinct from (select member_rows from stage where k = 'now');
insert into fails select 'after ' || s.k || ' the friend is shown something different', s.sightings
  from stage s where s.k <> 'now' and s.sightings is distinct from (select sightings from stage where k = 'now');
insert into fails select 'a stage was not read: ' || x, ''
  from unnest(array['now', 'no4e', 'no4b', 'no4a', 'nofix']) x
 where not exists (select 1 from stage where k = x);

-- ── 7. FORWARD AGAIN, IN THE APPLIED ORDER, OVER THE MEMBER'S ROWS ─────────────────────────────
\i supabase/migrations/20261222102728_chronicle_branch_move_closes_down.sql
\i supabase/migrations/20261222102935_chronicle_branch_writers.sql
\i supabase/migrations/20261222103006_chronicle_branch_set_private.sql
\i supabase/migrations/20261222103111_chronicle_branches_travel.sql
:be_friend
select pg_temp.look('again');
reset role;
select pg_temp.snap('again');
select pg_temp.keep('again');
insert into fails select '7 put on again, this is not what it was', array_to_string(pg_temp.changed('now', 'again'), ', ')
 where cardinality(pg_temp.changed('now', 'again')) > 0;
insert into fails select '7 put on again, a member''s branches or filings are not the rows they were', ''
 where (select member_rows from stage where k = 'again') is distinct from (select member_rows from stage where k = 'now');
insert into fails select '7 put on again, the friend is shown something different', (select sightings from stage where k = 'again')
 where (select sightings from stage where k = 'again') is distinct from (select sightings from stage where k = 'now');
/* and it works, not only matches: the member files the unfiled walk under the private branch,
   and the friend stops being shown it */
:be_owner
select public.chronicle_file('activity', pg_temp.id('a_loose'), pg_temp.id('private_child'), true) is not null as filed_again;
insert into seen values ('again_copy', public.chronicle_export());
:be_friend
select pg_temp.look('live');
reset role;
insert into fails select '7 put on again, filing under a private branch does not hide it from the friend', ''
 where position('Rehearsal: loose walk' in (select v::text from seen where k = 'live_log')) > 0;
insert into fails select '7 put on again, the friend lost the thing in the open branch', ''
 where position('Rehearsal: seen run' in (select v::text from seen where k = 'live_log')) = 0;
insert into fails select '7 put on again, the copy does not carry the four branches',
       coalesce(jsonb_array_length((select v->'branches' from seen where k = 'again_copy'))::text, 'no branches key')
 where coalesce(jsonb_array_length((select v->'branches' from seen where k = 'again_copy')), 0) <> 4;

-- ── the report ─────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'chronicle branch rollback rehearsal: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), '; ') from fails);
  end if;
end $$;
select format('chronicle branch rollback rehearsal: all checks passed (4 rollbacks in order and 4 migrations on again, over %s branches and %s filings; the friend shown [%s] throughout)',
              (select count(*) from public.chronicle_branches where owner = (select owner from who)),
              (select count(*) from public.chronicle_activities where owner = (select owner from who) and branch_id is not null)
              + (select count(*) from public.chronicle_goals where owner = (select owner from who) and branch_id is not null),
              (select sightings from stage where k = 'now')) as result;

rollback;
