-- The privacy switch (Part 4B, OPEN-DECISIONS §43): chronicle_branch_set_private, asked as the seeded
-- owner, friend and stranger, through the four readers that decide what anybody else sees.
--
-- ⛔ NEEDS docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql AND
-- docs/applied/2026-12-21-chronicle-branch-set-private.DRAFT.sql APPLIED FIRST, and refuses to run otherwise.
-- It runs only on a throwaway database (the `db guards` job) and rolls back. NEVER against
-- production: it writes branches, activities, sittings and goals, and suspends a member.
--
-- WHAT IT ASKS:
--   A  opening a branch that holds shared things asks first, counts exactly the activities and goals
--      filed directly in it whose own level reaches people, and changes nothing unasked
--   B  confirmed, the friend sees those things in the friends log, the Feed and the card (time
--      totals, top five, goals strip), and still not: an Only me thing in it, or the branch inside
--      it, which stays private. Own levels are untouched; the stranger sees nothing
--   C  the branch inside asks for its own opening, and then shows its things
--   D  closing the top is immediate and closes everything inside it: the friend loses it all
--   E  under a private parent nothing opens, unasked or confirmed
--   F  no-ops, and opening a branch of Only me things asks nothing
--   G  archiving is not asked about, either way (§34a)
--   H  the 4A writers with open branches about: out of an open branch asks nothing, from a private
--      one into an open one asks, moving under a private branch closes it, moving out never opens
--   I  refusals: no session, suspended, somebody else's branch, a missing one, no answer; anon none
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
create temp table ids(k text primary key, v uuid);
create temp table seen(k text primary key, v jsonb);
grant select, insert on fails to authenticated, anon;
grant select, insert on ids to authenticated, anon;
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
\set be_nobody 'reset role; select set_config(''request.jwt.claims'', json_build_object(''role'', ''authenticated'')::text, true) is not null as as_nobody; set local role authenticated;'

create or replace function pg_temp.mentions(p jsonb, p_name text) returns boolean
language sql immutable as $$ select position(p_name in coalesce(p, 'null'::jsonb)::text) > 0 $$;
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
grant execute on function pg_temp.mentions(jsonb, text) to authenticated, anon;
grant execute on function pg_temp.id(text) to authenticated, anon;
grant execute on function pg_temp.refused(text, text, text) to authenticated, anon;

/* what the friend sees, read in one go and kept under a name */
create or replace function pg_temp.friend_view(p_k text) returns void
language plpgsql as $$
begin
  insert into seen values
    (p_k || '_log',  public.chronicle_friends_log((select since from who), null)),
    (p_k || '_feed', public.feed_recent((select since from who), null, 40, 'you_and_friends')),
    (p_k || '_card', public.get_member_chronicle('seedowner', 7));
end $$;
grant execute on function pg_temp.friend_view(text) to authenticated;

/* the friend's view under p_k: every name in p_show is there; every name in p_hide (held back by a
   branch) is nowhere at all; every name in p_own (held back by its own Only me level) is in neither
   the friends log nor the Feed. The card is not asked about p_own: its time totals, top five and
   "now" have no per-activity level check at all (OPEN-DECISIONS §34c, Evan's call), so an Only me
   activity in an OPEN branch is on it exactly as an unfiled one is today, and nothing here changes
   that in either direction. */
create or replace function pg_temp.expect_view(p_label text, p_k text, p_show text[], p_hide text[],
                                               p_own text[] default '{}') returns void
language plpgsql as $$
declare n text; v_all text; v_log_feed text;
begin
  v_all := (select string_agg(v::text, ' ') from seen where k in (p_k || '_log', p_k || '_feed', p_k || '_card'));
  v_log_feed := (select string_agg(v::text, ' ') from seen where k in (p_k || '_log', p_k || '_feed'));
  foreach n in array p_show loop
    if position(n in coalesce((select v::text from seen where k = p_k || '_log'), '')) = 0
       and position(n in coalesce((select (v->'goals')::text from seen where k = p_k || '_card'), '')) = 0 then
      insert into fails values (p_label || ': the friend does not see ' || n, '');
    end if;
  end loop;
  foreach n in array p_hide loop
    if position(n in coalesce(v_all, '')) > 0 then
      insert into fails values (p_label || ': the friend sees ' || n || ', which a branch holds back', '');
    end if;
  end loop;
  foreach n in array p_own loop
    if position(n in coalesce(v_log_feed, '')) > 0 then
      insert into fails values (p_label || ': the friend''s log or Feed shows ' || n || ', which is Only me', '');
    end if;
  end loop;
end $$;

-- ── 0. BOTH DRAFTS MUST BE APPLIED ─────────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is null
     or to_regprocedure('public.chronicle_file(text, uuid, uuid, boolean)') is null then
    raise exception 'apply the 4A and 4B drafts before this file';
  end if;
end $$;

-- ── fixtures ───────────────────────────────────────────────────────────────────────────────────
-- P (top) holds a shared run, a certain-friends reading with the friend on its list, an Only me
-- journal and a shared goal; PC (inside P) holds a shared walk; Q (top) holds only an Only me thing.
insert into public.profile_blocks (user_id, block_type, position, size, config, visibility)
values ((select owner from who), 'chronicle', 9, 'medium',
        '{"timeline": true, "live": true, "goals": true}', 'friends');
:be_owner
do $$
declare v uuid;
begin
  insert into ids values ('P', public.chronicle_branch_save(null, null, 'Private test: P'));
  insert into ids values ('PC', public.chronicle_branch_save(null, pg_temp.id('P'), 'Private test: PC'));
  insert into ids values ('Q', public.chronicle_branch_save(null, null, 'Private test: Q'));
  v := public.chronicle_activity_save(null, 'Private: shared run', 'life', null, null, null, null);
  insert into ids values ('a_run', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
  v := public.chronicle_activity_save(null, 'Private: certain reading', 'life', null, null, null, null);
  insert into ids values ('a_certain', v);
  perform public.chronicle_activity_set_visibility(v, 'certain');
  v := public.chronicle_activity_save(null, 'Private: own journal', 'life', null, null, null, null);
  insert into ids values ('a_journal', v);
  v := public.chronicle_activity_save(null, 'Private: child walk', 'life', null, null, null, null);
  insert into ids values ('a_walk', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
  v := public.chronicle_activity_save(null, 'Private: q sketch', 'life', null, null, null, null);
  insert into ids values ('a_sketch', v);
  v := public.chronicle_activity_save(null, 'Private: loose swim', 'life', null, null, null, null);
  insert into ids values ('a_swim', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
end $$;
reset role;
insert into public.visibility_certain (owner, item_kind, item_id, friend)
values ((select owner from who), 'chronicle_activity', pg_temp.id('a_certain')::text, (select friend from who));
insert into public.chronicle_entries (owner, activity, started_at, ended_at)
select (select owner from who), i.v,
       clock_timestamp() - make_interval(hours => 2 + row_number() over (order by i.k)::int),
       clock_timestamp() - make_interval(hours => 1 + row_number() over (order by i.k)::int)
  from ids i where i.k like 'a\_%';
insert into public.chronicle_goals (owner, title, scope, visibility, shared)
values ((select owner from who), 'Private: shared goal', 'life', 'friends', true);
insert into ids select 'g', id from public.chronicle_goals where title = 'Private: shared goal';
:be_owner
do $$
begin
  perform public.chronicle_file('activity', pg_temp.id('a_run'), pg_temp.id('P'));
  perform public.chronicle_file('activity', pg_temp.id('a_certain'), pg_temp.id('P'));
  perform public.chronicle_file('activity', pg_temp.id('a_journal'), pg_temp.id('P'));
  perform public.chronicle_file('goal', pg_temp.id('g'), pg_temp.id('P'));
  perform public.chronicle_file('activity', pg_temp.id('a_walk'), pg_temp.id('PC'));
  perform public.chronicle_file('activity', pg_temp.id('a_sketch'), pg_temp.id('Q'));
end $$;
:be_friend
select pg_temp.friend_view('start');
reset role;
select pg_temp.expect_view('FIXTURE all private', 'start', array['Private: loose swim'],
  array['Private: shared run', 'Private: certain reading', 'Private: own journal', 'Private: shared goal',
        'Private: child walk', 'Private: q sketch']);

-- ── A. opening asks first ──────────────────────────────────────────────────────────────────────
:be_owner
insert into seen values ('open_p_asked', public.chronicle_branch_set_private(pg_temp.id('P'), false));
:be_friend
select pg_temp.friend_view('asked');
reset role;
insert into fails select 'A opening P answered ' || (select v from seen where k = 'open_p_asked')::text,
                         'wanted ok false, private true, widens 3 (the run, the reading, the goal)'
 where (select v from seen where k = 'open_p_asked') <> '{"ok": false, "private": true, "widens": 3}'::jsonb;
insert into fails select 'A an unconfirmed opening opened P', '' where not (select private from public.chronicle_branches where id = pg_temp.id('P'));
select pg_temp.expect_view('A unconfirmed', 'asked', array[]::text[],
  array['Private: shared run', 'Private: certain reading', 'Private: shared goal', 'Private: child walk']);

-- ── B. confirmed: exactly what P holds directly, at its own level ─────────────────────────────
:be_owner
insert into seen values ('open_p', public.chronicle_branch_set_private(pg_temp.id('P'), false, true));
-- its own statement: the panel is STABLE, so in the same statement it reads the snapshot from
-- before the switch ran
insert into seen values ('sharing_open_p', public.chronicle_sharing_mine());
:be_friend
select pg_temp.friend_view('opened');
:be_stranger
insert into seen values ('stranger_card', coalesce(public.get_member_chronicle('seedowner', 7), 'null'::jsonb)),
                        ('stranger_log', public.chronicle_friends_log((select since from who), null));
reset role;
insert into fails select 'B opening P answered ' || (select v from seen where k = 'open_p')::text, ''
 where (select v from seen where k = 'open_p') <> '{"ok": true, "private": false, "widens": 3}'::jsonb;
insert into fails select 'B opening P opened ' || name, '' from public.chronicle_branches
 where id = pg_temp.id('PC') and not private;
select pg_temp.expect_view('B opened', 'opened',
  array['Private: shared run', 'Private: certain reading', 'Private: shared goal'],
  array['Private: child walk', 'Private: q sketch'], array['Private: own journal']);
insert into fails select 'B the Feed lacks the shared run once P is open', ''
 where not pg_temp.mentions((select v from seen where k = 'opened_feed'), 'Private: shared run');
insert into fails select 'B opening P changed an item''s own level', a.name || ' ' || a.visibility
  from public.chronicle_activities a
 where (a.id = pg_temp.id('a_journal') and a.visibility <> 'private')
    or (a.id = pg_temp.id('a_certain') and a.visibility <> 'certain')
    or (a.id = pg_temp.id('a_run') and a.visibility <> 'friends');
insert into fails select 'B the stranger sees something', ''
 where (select v from seen where k = 'stranger_card') <> 'null'::jsonb
    or pg_temp.mentions((select v from seen where k = 'stranger_log'), 'Private: ');
insert into fails select 'B the sharing panel says ' || x.k || ' ' || coalesce(r::text, 'is missing'), ''
  from (values ('a_run', false), ('a_walk', true)) as x(k, held)
  left join lateral (
    select e as r from jsonb_array_elements((select v from seen where k = 'sharing_open_p')->'activities') e
     where e->>'id' = pg_temp.id(x.k)::text) y on true
 where y.r is null
    or (y.r->>'heldByBranch')::boolean is distinct from x.held
    or (y.r->>'reaches')::boolean is distinct from not x.held;

-- ── C. the branch inside asks for itself ───────────────────────────────────────────────────────
:be_owner
insert into seen values ('open_pc_asked', public.chronicle_branch_set_private(pg_temp.id('PC'), false)),
                        ('open_pc', public.chronicle_branch_set_private(pg_temp.id('PC'), false, true));
:be_friend
select pg_temp.friend_view('pc');
reset role;
insert into fails select 'C opening PC answered ' || (select v from seen where k = x.k)::text, 'wanted ' || x.want::text
  from (values ('open_pc_asked', '{"ok": false, "private": true, "widens": 1}'::jsonb),
               ('open_pc', '{"ok": true, "private": false, "widens": 1}'::jsonb)) as x(k, want)
 where (select v from seen where k = x.k) <> x.want;
select pg_temp.expect_view('C PC open', 'pc', array['Private: child walk', 'Private: shared run'],
  array['Private: q sketch'], array['Private: own journal']);

-- ── D. closing is immediate and runs downhill ─────────────────────────────────────────────────
:be_owner
insert into seen values ('close_p', public.chronicle_branch_set_private(pg_temp.id('P'), true));
:be_friend
select pg_temp.friend_view('closed');
reset role;
insert into fails select 'D closing P answered ' || (select v from seen where k = 'close_p')::text, ''
 where (select v from seen where k = 'close_p') <> '{"ok": true, "private": true, "widens": 0}'::jsonb;
insert into fails select 'D closing P left PC open', '' where not (select private from public.chronicle_branches where id = pg_temp.id('PC'));
select pg_temp.expect_view('D closed', 'closed', array['Private: loose swim'],
  array['Private: shared run', 'Private: certain reading', 'Private: shared goal', 'Private: child walk']);

-- ── E. under a private parent nothing opens ────────────────────────────────────────────────────
:be_owner
insert into seen values ('pc_under_private', public.chronicle_branch_set_private(pg_temp.id('PC'), false)),
                        ('pc_under_private_confirmed', public.chronicle_branch_set_private(pg_temp.id('PC'), false, true));
:be_friend
select pg_temp.friend_view('under');
reset role;
insert into fails select 'E opening PC under a private P answered ' || (select v from seen where k = x)::text, ''
  from unnest(array['pc_under_private', 'pc_under_private_confirmed']) x
 where (select v from seen where k = x) <> '{"ok": true, "private": true, "widens": 0}'::jsonb;
insert into fails select 'E PC opened under a private P', '' where not (select private from public.chronicle_branches where id = pg_temp.id('PC'));
select pg_temp.expect_view('E under', 'under', array[]::text[], array['Private: child walk']);

-- ── F. no-ops, and nothing to ask about ────────────────────────────────────────────────────────
:be_owner
insert into seen values ('close_q_again', public.chronicle_branch_set_private(pg_temp.id('Q'), true)),
                        ('open_q', public.chronicle_branch_set_private(pg_temp.id('Q'), false)),
                        ('open_q_again', public.chronicle_branch_set_private(pg_temp.id('Q'), false));
:be_friend
select pg_temp.friend_view('q');
reset role;
insert into fails select 'F ' || x.k || ' answered ' || coalesce((select v from seen where k = x.k)::text, 'nothing'), 'wanted ' || x.want::text
  from (values ('close_q_again', '{"ok": true, "private": true, "widens": 0}'::jsonb),
               ('open_q', '{"ok": true, "private": false, "widens": 0}'::jsonb),
               ('open_q_again', '{"ok": true, "private": false, "widens": 0}'::jsonb)) as x(k, want)
 where (select v from seen where k = x.k) is distinct from x.want;
select pg_temp.expect_view('F Q open', 'q', array[]::text[],
  array['Private: shared run', 'Private: child walk'], array['Private: q sketch']);

-- ── G. archiving is not asked about (§34a) ─────────────────────────────────────────────────────
:be_owner
select public.chronicle_branch_archive(pg_temp.id('Q'), true);
insert into seen values ('close_archived_q', public.chronicle_branch_set_private(pg_temp.id('Q'), true)),
                        ('open_archived_q', public.chronicle_branch_set_private(pg_temp.id('Q'), false));
select public.chronicle_branch_archive(pg_temp.id('Q'), false);
reset role;
insert into fails select 'G an archived branch could not be closed and opened', ''
 where (select v from seen where k = 'close_archived_q') <> '{"ok": true, "private": true, "widens": 0}'::jsonb
    or (select v from seen where k = 'open_archived_q') <> '{"ok": true, "private": false, "widens": 0}'::jsonb;
insert into fails select 'G archiving and bringing back changed Q''s privacy', ''
 where (select private from public.chronicle_branches where id = pg_temp.id('Q'));

-- ── H. the 4A writers with an open branch about ────────────────────────────────────────────────
:be_owner
insert into seen values
  -- loose swim into the open Q: hidden by nothing, so nothing narrows
  ('swim_into_q',  public.chronicle_file('activity', pg_temp.id('a_swim'), pg_temp.id('Q'))),
  -- out of an open branch: it reached people already, so nothing to ask
  ('swim_out_of_q', public.chronicle_file('activity', pg_temp.id('a_swim'), null)),
  -- the run, from a private P into an open Q: it would start showing, so it asks
  ('run_p_to_q',   public.chronicle_file('activity', pg_temp.id('a_run'), pg_temp.id('Q'))),
  -- an open Q moved under a private P closes it; moved back to the top it stays closed
  ('q_under_p',    to_jsonb(public.chronicle_branch_move(pg_temp.id('Q'), pg_temp.id('P')))),
  ('q_back_top',   to_jsonb(public.chronicle_branch_move(pg_temp.id('Q'), null)));
reset role;
insert into fails select 'H ' || x.k || ' answered ' || coalesce((select v from seen where k = x.k)::text, 'nothing'), 'wanted ' || x.want::text
  from (values ('swim_into_q',   jsonb_build_object('ok', true, 'narrowed', false, 'widens', 0, 'branch', pg_temp.id('Q'))),
               ('swim_out_of_q', '{"ok": true, "narrowed": false, "widens": 0, "branch": null}'::jsonb),
               ('run_p_to_q',    jsonb_build_object('ok', false, 'widens', 1, 'branch', pg_temp.id('P'))),
               ('q_under_p',     'true'::jsonb),
               ('q_back_top',    'true'::jsonb)) as x(k, want)
 where not coalesce((select v from seen where k = x.k) @> x.want, false);
insert into fails select 'H moving Q out from under P opened it', '' where not (select private from public.chronicle_branches where id = pg_temp.id('Q'));

-- ── I. refusals and grants ─────────────────────────────────────────────────────────────────────
:be_owner
select pg_temp.refused('I no answer', format('select public.chronicle_branch_set_private(%L, null)', pg_temp.id('Q')), 'say whether');
select pg_temp.refused('I a branch that does not exist', format('select public.chronicle_branch_set_private(%L, false, true)', gen_random_uuid()), 'no such branch');
:be_friend
select pg_temp.refused('I the friend opens the owner''s branch', format('select public.chronicle_branch_set_private(%L, false, true)', pg_temp.id('P')), 'no such branch');
:be_nobody
select pg_temp.refused('I no session', format('select public.chronicle_branch_set_private(%L, false, true)', pg_temp.id('P')), 'not authenticated');
reset role;
update public.profiles set suspended = true where user_id = (select owner from who);
:be_owner
select pg_temp.refused('I suspended', format('select public.chronicle_branch_set_private(%L, false, true)', pg_temp.id('P')), 'suspended');
reset role;
update public.profiles set suspended = false where user_id = (select owner from who);
set local role anon;
select pg_temp.refused('I anon', format('select public.chronicle_branch_set_private(%L, false, true)', pg_temp.id('P')), 'permission denied');
reset role;
insert into fails select 'I the refusals opened P', '' where not (select private from public.chronicle_branches where id = pg_temp.id('P'));
insert into fails select 'I ' || r || ' execute is wrong', ''
  from (values ('anon', false), ('authenticated', true)) as x(r, want)
 where has_function_privilege(x.r, 'public.chronicle_branch_set_private(uuid, boolean, boolean)', 'execute') <> x.want;

-- ── the report ─────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'chronicle branch privacy switch: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), '; ') from fails);
  end if;
end $$;
select 'chronicle branch privacy switch: all checks passed' as result;

rollback;
