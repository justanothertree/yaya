-- The branch writers (Part 4A, OPEN-DECISIONS §35): asked of the real functions as the seeded owner,
-- friend and stranger, and of the four readers that already hide a private branch's things.
--
-- ⛔ NEEDS docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql APPLIED FIRST, and refuses to run
-- otherwise. It runs only where a throwaway database has been built with every migration after the
-- dump replayed (the `db guards` job), and it rolls back. NEVER against production: it writes
-- branches, activities, sittings, goals and notes, suspends a member and deletes an account.
--
-- WHAT IT ASKS:
--   A  save: private by default, word lists tidied, every cap and its sentence (name, description,
--      colour, order, 20 words, 32 characters, 4 deep, 100 a member counting archived ones),
--      sibling names in any case, null leaves a field alone, an edit cannot move, nothing new
--      under an archived branch, nobody edits or builds inside somebody else's tree
--   B  move: not into itself or anything under it, not past 4 deep, not onto a sibling's name, not
--      into an archived or somebody else's branch; under a private branch it becomes private
--   C  archive: privacy unchanged both ways (§34a) — an archived private branch still hides its
--      things from the friend, and an archived open one hides nothing
--   D  file: what it narrows happens at once and says so; what would widen asks first and changes
--      nothing until confirmed, for an activity, a goal and a certain-friends activity; a goal
--      follows only its own branch (§34b); routines and day notes file, a session's note does not
--   E  drop: refuses with branches inside; asks first when it would start showing something, and
--      unfiles everything in it once confirmed
--   F  a suspended member is refused by every writer, and can still read their own tree
--   G  no session is refused by all seven; anon executes none; members exactly the seven, no
--      helper; the table is still deny-all; no writer made anything less private
--   H  deleting an account takes its whole tree and its filings with it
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
         '00000000-0000-4000-a000-0000000000b4'::uuid as leaver,
         clock_timestamp() - interval '1 day' as since;
grant select on who to authenticated, anon;

\set be_owner 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select owner from who), ''role'', ''authenticated'')::text, true) is not null as as_owner; set local role authenticated;'
\set be_friend 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select friend from who), ''role'', ''authenticated'')::text, true) is not null as as_friend; set local role authenticated;'
\set be_stranger 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select stranger from who), ''role'', ''authenticated'')::text, true) is not null as as_stranger; set local role authenticated;'
\set be_leaver 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select leaver from who), ''role'', ''authenticated'')::text, true) is not null as as_leaver; set local role authenticated;'
\set be_nobody 'reset role; select set_config(''request.jwt.claims'', json_build_object(''role'', ''authenticated'')::text, true) is not null as as_nobody; set local role authenticated;'

/* a name is in an answer when it appears anywhere in it: every fixture name is unique */
create or replace function pg_temp.mentions(p jsonb, p_name text) returns boolean
language sql immutable as $$ select position(p_name in coalesce(p, 'null'::jsonb)::text) > 0 $$;

create or replace function pg_temp.id(p text) returns uuid
language sql stable as $$ select v from ids where k = p $$;

/* runs p_sql as whoever is calling; a refusal must come back, and in the words p_want names */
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

-- ── 0. THE DRAFT MUST BE APPLIED ───────────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.chronicle_file(text, uuid, uuid, boolean)') is null
     or to_regprocedure('public.chronicle_branch_is_hidden(uuid)') is null then
    raise exception 'apply docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql before this file';
  end if;
end $$;

-- ── fixtures: things the friend can see, before anything is filed ──────────────────────────────
insert into public.profile_blocks (user_id, block_type, position, size, config, visibility)
values ((select owner from who), 'chronicle', 9, 'medium',
        '{"timeline": true, "live": true, "goals": true}', 'friends');

:be_owner
do $$
declare v uuid;
begin
  v := public.chronicle_activity_save(null, 'Writers: shared run', 'life', null, null, null, null);
  insert into ids values ('a_run', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
  v := public.chronicle_activity_save(null, 'Writers: private journal', 'life', null, null, null, null);
  insert into ids values ('a_journal', v);
  v := public.chronicle_activity_save(null, 'Writers: certain reading', 'life', null, null, null, null);
  insert into ids values ('a_certain', v);
  perform public.chronicle_activity_set_visibility(v, 'certain');
  v := public.chronicle_activity_save(null, 'Writers: open-branch walk', 'life', null, null, null, null);
  insert into ids values ('a_walk', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
  v := public.chronicle_activity_save(null, 'Writers: drop me run', 'life', null, null, null, null);
  insert into ids values ('a_droprun', v);
  perform public.chronicle_activity_set_visibility(v, 'friends');
end $$;
:be_friend
do $$
begin
  insert into ids values ('a_friend', public.chronicle_activity_save(null, 'Writers: friend thing', 'life', null, null, null, null));
end $$;
reset role;
insert into public.visibility_certain (owner, item_kind, item_id, friend)
values ((select owner from who), 'chronicle_activity', pg_temp.id('a_certain')::text, (select friend from who));

insert into public.chronicle_entries (owner, activity, started_at, ended_at)
select (select owner from who), i.v,
       clock_timestamp() - make_interval(hours => 2 + row_number() over (order by i.k)::int),
       clock_timestamp() - make_interval(hours => 1 + row_number() over (order by i.k)::int)
  from ids i where i.k in ('a_run', 'a_journal', 'a_certain', 'a_walk', 'a_droprun');

insert into public.chronicle_goals (owner, title, scope, activity, target, unit, visibility, shared) values
  ((select owner from who), 'Writers: shared goal', 'life', null, null, null, 'friends', true),
  ((select owner from who), 'Writers: linked goal', 'life', pg_temp.id('a_run'), 60, 'min', 'friends', true),
  ((select owner from who), 'Writers: private goal', 'life', null, null, null, 'private', false);
insert into ids select 'g_shared', id from public.chronicle_goals where title = 'Writers: shared goal';
insert into ids select 'g_linked', id from public.chronicle_goals where title = 'Writers: linked goal';
insert into ids select 'g_private', id from public.chronicle_goals where title = 'Writers: private goal';

insert into public.chronicle_routines (owner, name) values ((select owner from who), 'Writers: routine');
insert into ids select 'r', id from public.chronicle_routines where name = 'Writers: routine';
insert into public.chronicle_notes (owner, entry, on_day, body)
values ((select owner from who), null, current_date, 'Writers: day note');
insert into ids select 'n_day', id from public.chronicle_notes where body = 'Writers: day note';
insert into public.chronicle_notes (owner, entry, on_day, body)
select (select owner from who), e.id, null, 'Writers: session note'
  from public.chronicle_entries e where e.activity = pg_temp.id('a_run') limit 1;
insert into ids select 'n_session', id from public.chronicle_notes where body = 'Writers: session note';

:be_friend
insert into seen values
  ('before_log',  public.chronicle_friends_log((select since from who), null)),
  ('before_card', public.get_member_chronicle('seedowner', 7));
reset role;
insert into fails select 'FIXTURE: the friend cannot see ' || n || ' before anything is filed', ''
  from (values ('before_log', 'Writers: shared run'), ('before_log', 'Writers: certain reading'),
               ('before_log', 'Writers: open-branch walk'), ('before_log', 'Writers: drop me run'),
               ('before_card', 'Writers: shared goal'), ('before_card', 'Writers: linked goal')) as x(k, n)
 where not pg_temp.mentions((select v from seen where k = x.k), x.n);
insert into fails select 'FIXTURE: the friend can see the private journal', ''
 where pg_temp.mentions((select v from seen where k = 'before_log'), 'Writers: private journal');

-- ── A. save ────────────────────────────────────────────────────────────────────────────────────
:be_owner
do $$
begin
  insert into ids values ('H', public.chronicle_branch_save(null, null, '  Health  ', 'Body and mind',
    array['Gym', 'gym', ' Run ', '', null, 'RUN'], array['Fitness'], array['Run'], '#3a7d44', 5));
  insert into ids values ('F', public.chronicle_branch_save(null, pg_temp.id('H'), 'Fitness'));
  insert into ids values ('L', public.chronicle_branch_save(null, pg_temp.id('F'), 'Lifting'));
  insert into ids values ('B', public.chronicle_branch_save(null, pg_temp.id('L'), 'Bench'));
  insert into ids values ('W', public.chronicle_branch_save(null, null, 'Work'));
  insert into ids values ('T', public.chronicle_branch_save(null, null, 'Trips'));
  insert into ids values ('T1', public.chronicle_branch_save(null, pg_temp.id('T'), 'Day trips'));
  insert into ids values ('X', public.chronicle_branch_save(null, null, 'Clash'));
  -- the same name under a different parent is fine
  insert into ids values ('HX', public.chronicle_branch_save(null, pg_temp.id('H'), 'Clash'));
  insert into ids values ('A', public.chronicle_branch_save(null, null, 'Attic'));
  insert into ids values ('O', public.chronicle_branch_save(null, null, 'Open'));
  insert into ids values ('D', public.chronicle_branch_save(null, null, 'Drop me'));
  insert into ids values ('DP', public.chronicle_branch_save(null, null, 'Drop private things'));
end $$;
select pg_temp.refused('A a fifth level', format('select public.chronicle_branch_save(null, %L, %L)', pg_temp.id('B'), 'Too deep'), 'at most 4 deep');
select pg_temp.refused('A a sibling name in another case', $q$select public.chronicle_branch_save(null, null, ' HEALTH ')$q$, 'already have a branch called');
select pg_temp.refused('A a blank name', $q$select public.chronicle_branch_save(null, null, '   ')$q$, 'needs a name');
select pg_temp.refused('A no name on a new branch', $q$select public.chronicle_branch_save(null, null, null)$q$, 'needs a name');
select pg_temp.refused('A a 61-character name', format('select public.chronicle_branch_save(null, null, %L)', repeat('n', 61)), 'at most 60 characters');
select pg_temp.refused('A a 501-character description', format('select public.chronicle_branch_save(null, null, %L, %L)', 'Long', repeat('d', 501)), 'at most 500 characters');
select pg_temp.refused('A a colour that is not hex', $q$select public.chronicle_branch_save(null, null, 'Green', null, null, null, null, 'green')$q$, 'six hex digits');
select pg_temp.refused('A a place below the list', $q$select public.chronicle_branch_save(null, null, 'Minus', null, null, null, null, null, -1)$q$, 'not a place in the list');
select pg_temp.refused('A 21 keywords', format('select public.chronicle_branch_save(null, null, %L, null, %L::text[])', 'Wordy', (select array_agg('w' || g)::text from generate_series(1, 21) g)), 'more than 20 words');
select pg_temp.refused('A 21 root words', format('select public.chronicle_branch_save(%L, null, null, null, null, null, %L::text[])', pg_temp.id('W'), (select array_agg('w' || g)::text from generate_series(1, 21) g)), 'more than 20 words');
select pg_temp.refused('A a 33-character synonym', format('select public.chronicle_branch_save(null, null, %L, null, null, %L::text[])', 'Long word', array[repeat('s', 33)]::text), 'at most 32 characters');
select pg_temp.refused('A an edit that moves', format('select public.chronicle_branch_save(%L, %L, null)', pg_temp.id('F'), pg_temp.id('W')), 'move it instead');
select pg_temp.refused('A an edit onto a sibling''s name', format('select public.chronicle_branch_save(%L, null, %L)', pg_temp.id('W'), 'health'), 'already have a branch called');
select pg_temp.refused('A editing a branch that does not exist', format('select public.chronicle_branch_save(%L, null, %L)', gen_random_uuid(), 'Ghost'), 'no such branch');
-- 22 words that tidy down to 20 are 20
select public.chronicle_branch_save(pg_temp.id('W'), null, null, null,
  (select array_agg('w' || g) from generate_series(1, 20) g) || array['W1', ' w2 ']) is not null as tidied;
reset role;

insert into fails select 'A ' || x.what, coalesce(x.got, 'null')
  from (select 'the name was not trimmed' as what, b.name as got, b.name = 'Health' as ok
          from public.chronicle_branches b where b.id = pg_temp.id('H')
        union all
        select 'the keywords were not tidied', b.keywords::text, b.keywords = array['gym', 'run']
          from public.chronicle_branches b where b.id = pg_temp.id('H')
        union all
        select 'the synonyms were not tidied', b.synonyms::text, b.synonyms = array['fitness']
          from public.chronicle_branches b where b.id = pg_temp.id('H')
        union all
        select 'the colour or order was lost', b.colour || ' ' || b.sort, b.colour = '#3a7d44' and b.sort = 5
          from public.chronicle_branches b where b.id = pg_temp.id('H')
        union all
        select 'a new branch is not private', b.name, b.private
          from public.chronicle_branches b where b.owner = (select owner from who)
        union all
        select 'the 22 words did not tidy to 20', cardinality(b.keywords)::text, cardinality(b.keywords) = 20
          from public.chronicle_branches b where b.id = pg_temp.id('W')
        union all
        select 'Bench is not four deep', b.parent_id::text, b.parent_id = pg_temp.id('L')
          from public.chronicle_branches b where b.id = pg_temp.id('B')) x
 where not x.ok;

-- null leaves every field alone; '' clears the description and the colour; '{}' clears a list
create temp table h_before as select * from public.chronicle_branches where id = pg_temp.id('H');
:be_owner
select public.chronicle_branch_save(pg_temp.id('H'), null, null) is not null as untouched;
reset role;
insert into fails select 'A an all-null edit changed ' || c, ''
  from public.chronicle_branches b, h_before o,
       lateral (values ('name', b.name is distinct from o.name), ('description', b.description is distinct from o.description),
                       ('keywords', b.keywords is distinct from o.keywords), ('synonyms', b.synonyms is distinct from o.synonyms),
                       ('root words', b.root_words is distinct from o.root_words), ('colour', b.colour is distinct from o.colour),
                       ('order', b.sort is distinct from o.sort), ('parent', b.parent_id is distinct from o.parent_id),
                       ('privacy', b.private is distinct from o.private),
                       ('archived', b.archived_at is distinct from o.archived_at)) as d(c, changed)
 where b.id = pg_temp.id('H') and d.changed;
:be_owner
select public.chronicle_branch_save(pg_temp.id('H'), null, 'Health & body', '', '{}', null, null, '') is not null as cleared;
reset role;
insert into fails select 'A the edit did not rename, clear and keep as asked', row_to_json(b)::text
  from public.chronicle_branches b
 where b.id = pg_temp.id('H')
   and not (b.name = 'Health & body' and b.description = '' and b.keywords = '{}'
            and b.synonyms = array['fitness'] and b.root_words = array['run'] and b.colour is null and b.sort = 5);

-- an edit naming its own parent is fine
:be_owner
select public.chronicle_branch_save(pg_temp.id('F'), pg_temp.id('H'), 'Fitness') is not null as same_parent;
-- nothing new under an archived branch, nor under anything below one
select public.chronicle_branch_archive(pg_temp.id('A'), true);
select pg_temp.refused('A a branch inside an archived one', format('select public.chronicle_branch_save(null, %L, %L)', pg_temp.id('A'), 'Box'), 'archived');
-- Fitness archived, Lifting not: a new branch inside Lifting would be four deep, which is allowed, so
-- the only thing that can refuse it is the archived branch above
select public.chronicle_branch_archive(pg_temp.id('F'), true);
select pg_temp.refused('A a branch below an archived one', format('select public.chronicle_branch_save(null, %L, %L)', pg_temp.id('L'), 'Under'), 'archived');
select public.chronicle_branch_archive(pg_temp.id('F'), false);

-- somebody else's tree
:be_friend
insert into ids values ('FB', public.chronicle_branch_save(null, null, 'Friend''s own'));
select pg_temp.refused('A the friend edits the owner''s branch', format('select public.chronicle_branch_save(%L, null, %L)', pg_temp.id('H'), 'Mine now'), 'no such branch');
select pg_temp.refused('A the friend builds inside the owner''s tree', format('select public.chronicle_branch_save(null, %L, %L)', pg_temp.id('H'), 'Squatter'), 'no such branch to put it in');
insert into seen values ('friend_tree', public.chronicle_branches_mine());
reset role;
insert into fails select 'A the friend''s tree is not exactly their own branch', (select v from seen where k = 'friend_tree')::text
 where jsonb_array_length((select v from seen where k = 'friend_tree')) <> 1
    or not pg_temp.mentions((select v from seen where k = 'friend_tree'), 'Friend''s own');

-- the cap: 100 a member, archived ones counted, asked of the stranger
:be_stranger
do $$
declare i int; v uuid;
begin
  for i in 1 .. 100 loop
    v := public.chronicle_branch_save(null, null, 'Cap ' || i);
    if i % 2 = 0 then perform public.chronicle_branch_archive(v, true); end if;
  end loop;
end $$;
select pg_temp.refused('A a 101st branch, half the hundred archived', $q$select public.chronicle_branch_save(null, null, 'One more')$q$, 'that is 100 branches');
reset role;
insert into fails select 'A the stranger does not hold exactly 100 branches', count(*)::text
  from public.chronicle_branches where owner = (select stranger from who) having count(*) <> 100;

-- ── B. move ────────────────────────────────────────────────────────────────────────────────────
:be_owner
select pg_temp.refused('B a branch into itself', format('select public.chronicle_branch_move(%L, %L)', pg_temp.id('H'), pg_temp.id('H')), 'inside itself');
select pg_temp.refused('B a branch into its own grandchild', format('select public.chronicle_branch_move(%L, %L)', pg_temp.id('H'), pg_temp.id('L')), 'inside itself');
-- Trips is two tall: under Lifting (3 deep) it would be 5
select pg_temp.refused('B two tall under the third level', format('select public.chronicle_branch_move(%L, %L)', pg_temp.id('T'), pg_temp.id('L')), 'more than 4 deep');
select pg_temp.refused('B onto a sibling''s name', format('select public.chronicle_branch_move(%L, null)', pg_temp.id('HX')), 'already have a branch called');
select pg_temp.refused('B into an archived branch', format('select public.chronicle_branch_move(%L, %L)', pg_temp.id('T'), pg_temp.id('A')), 'archived');
select pg_temp.refused('B into a branch that does not exist', format('select public.chronicle_branch_move(%L, %L)', pg_temp.id('T'), gen_random_uuid()), 'no such branch to move it into');
select pg_temp.refused('B into the friend''s branch', format('select public.chronicle_branch_move(%L, %L)', pg_temp.id('T'), pg_temp.id('FB')), 'no such branch to move it into');
-- two tall under the second level is exactly four
insert into seen values ('moved_trips', to_jsonb(public.chronicle_branch_move(pg_temp.id('T'), pg_temp.id('F'), 7)));
:be_friend
select pg_temp.refused('B the friend moves the owner''s branch', format('select public.chronicle_branch_move(%L, null)', pg_temp.id('T')), 'no such branch');
reset role;
insert into fails select 'B Trips did not land under Fitness, in place 7, private', row_to_json(b)::text
  from public.chronicle_branches b
 where b.id = pg_temp.id('T') and not (b.parent_id = pg_temp.id('F') and b.sort = 7 and b.private);
insert into fails select 'B the move did not answer private', (select v from seen where k = 'moved_trips')::text
 where (select v from seen where k = 'moved_trips') <> 'true'::jsonb;

-- an open branch (forced, as no writer here can make one) moved under a private one becomes private
update public.chronicle_branches set private = false where id = pg_temp.id('O');
insert into fails select 'FIXTURE: Open could not be forced open', '' where (select private from public.chronicle_branches where id = pg_temp.id('O'));
:be_owner
insert into seen values ('moved_open', to_jsonb(public.chronicle_branch_move(pg_temp.id('O'), pg_temp.id('W'))));
reset role;
insert into fails select 'B an open branch moved under a private one is still open', (select v from seen where k = 'moved_open')::text
 where (select v from seen where k = 'moved_open') <> 'true'::jsonb
    or not (select private from public.chronicle_branches where id = pg_temp.id('O'));
-- put it back where it was, open, for C
:be_owner
select public.chronicle_branch_move(pg_temp.id('O'), null) as back_at_the_top;
reset role;
update public.chronicle_branches set private = false where id = pg_temp.id('O');
-- and the move back to the top did not open it: only the forced update above did
insert into fails select 'FIXTURE: Open is not open for C', '' where (select private from public.chronicle_branches where id = pg_temp.id('O'));

-- ── C. archive: privacy unchanged, in both directions (§34a) ───────────────────────────────────
:be_owner
select public.chronicle_file('activity', pg_temp.id('a_walk'), pg_temp.id('O'))->>'ok' as walk_in_open;
select public.chronicle_branch_archive(pg_temp.id('O'), true);
select public.chronicle_file('activity', pg_temp.id('a_certain'), pg_temp.id('H'))->>'ok' as certain_in_private;
select public.chronicle_branch_archive(pg_temp.id('H'), true);
select pg_temp.refused('C archive without saying which', format('select public.chronicle_branch_archive(%L, null)', pg_temp.id('W')), 'say whether');
:be_friend
select pg_temp.refused('C the friend archives the owner''s branch', format('select public.chronicle_branch_archive(%L, true)', pg_temp.id('W')), 'no such branch');
insert into seen values ('archived_log', public.chronicle_friends_log((select since from who), null));
reset role;
insert into fails select 'C archiving changed a branch''s privacy', b.name || ' private=' || b.private
  from public.chronicle_branches b
 where (b.id = pg_temp.id('H') and not b.private) or (b.id = pg_temp.id('O') and b.private);
insert into fails select 'C an archived private branch stopped hiding the certain reading', ''
 where pg_temp.mentions((select v from seen where k = 'archived_log'), 'Writers: certain reading');
insert into fails select 'C an archived open branch hid the walk', ''
 where not pg_temp.mentions((select v from seen where k = 'archived_log'), 'Writers: open-branch walk');
insert into fails select 'C the helper changed its answer on archiving', ''
 where not public.chronicle_branch_is_hidden(pg_temp.id('H')) or public.chronicle_branch_is_hidden(pg_temp.id('O'));
:be_owner
select public.chronicle_branch_archive(pg_temp.id('H'), false);
select public.chronicle_branch_archive(pg_temp.id('H'), false);  -- bringing back twice is fine
select pg_temp.refused('C filing into an archived branch', format('select public.chronicle_file(%L, %L, %L)', 'routine', pg_temp.id('r'), pg_temp.id('O')), 'archived');
reset role;
insert into fails select 'C Health did not come back private', '' where (select archived_at is not null or not private from public.chronicle_branches where id = pg_temp.id('H'));

-- ── D. file ────────────────────────────────────────────────────────────────────────────────────
:be_owner
insert into seen values
  ('file_run',        public.chronicle_file('activity', pg_temp.id('a_run'), pg_temp.id('H'))),
  ('file_run_again',  public.chronicle_file('activity', pg_temp.id('a_run'), pg_temp.id('H'))),
  ('file_run_deeper', public.chronicle_file('activity', pg_temp.id('a_run'), pg_temp.id('F'))),
  ('file_journal',    public.chronicle_file('activity', pg_temp.id('a_journal'), pg_temp.id('H'))),
  ('file_goal',       public.chronicle_file('goal', pg_temp.id('g_shared'), pg_temp.id('F'))),
  ('file_pgoal',      public.chronicle_file('goal', pg_temp.id('g_private'), pg_temp.id('F'))),
  ('file_routine',    public.chronicle_file('routine', pg_temp.id('r'), pg_temp.id('W'))),
  ('file_note',       public.chronicle_file('note', pg_temp.id('n_day'), pg_temp.id('W')));
select pg_temp.refused('D a session''s note', format('select public.chronicle_file(%L, %L, %L)', 'note', pg_temp.id('n_session'), pg_temp.id('W')), 'goes where its activity goes');
select pg_temp.refused('D a sitting', format('select public.chronicle_file(%L, %L, %L)', 'entry', pg_temp.id('a_run'), pg_temp.id('W')), 'only an activity, a goal');
select pg_temp.refused('D a kind of nothing', format('select public.chronicle_file(null, %L, %L)', pg_temp.id('a_run'), pg_temp.id('W')), 'only an activity, a goal');
select pg_temp.refused('D into a branch that does not exist', format('select public.chronicle_file(%L, %L, %L)', 'activity', pg_temp.id('a_run'), gen_random_uuid()), 'no such branch');
select pg_temp.refused('D into the friend''s branch', format('select public.chronicle_file(%L, %L, %L)', 'activity', pg_temp.id('a_run'), pg_temp.id('FB')), 'no such branch');
select pg_temp.refused('D a goal that does not exist', format('select public.chronicle_file(%L, %L, null)', 'goal', gen_random_uuid()), 'no such goal to file');
insert into seen values ('owner_filed', public.chronicle_filed_mine()), ('owner_tree', public.chronicle_branches_mine());
:be_friend
select pg_temp.refused('D the friend files the owner''s activity', format('select public.chronicle_file(%L, %L, %L)', 'activity', pg_temp.id('a_run'), pg_temp.id('FB')), 'no such activity to file');
select pg_temp.refused('D the friend unfiles the owner''s activity', format('select public.chronicle_file(%L, %L, null, true)', 'activity', pg_temp.id('a_run')), 'no such activity to file');
insert into seen values
  ('friend_filed', public.chronicle_filed_mine()),
  ('filed_log',    public.chronicle_friends_log((select since from who), null)),
  ('filed_card',   public.get_member_chronicle('seedowner', 7));
reset role;

insert into fails select 'D ' || x.k || ' answered ' || coalesce((select v from seen where k = x.k)::text, 'nothing'), 'wanted ' || x.want::text
  from (values ('file_run',        '{"ok": true, "narrowed": true,  "widens": 0}'::jsonb),
               ('file_run_again',  '{"ok": true, "narrowed": false, "widens": 0}'),
               ('file_run_deeper', '{"ok": true, "narrowed": false, "widens": 0}'),
               ('file_journal',    '{"ok": true, "narrowed": false, "widens": 0}'),
               ('file_goal',       '{"ok": true, "narrowed": true,  "widens": 0}'),
               ('file_pgoal',      '{"ok": true, "narrowed": false, "widens": 0}'),
               ('file_routine',    '{"ok": true, "narrowed": false, "widens": 0}'),
               ('file_note',       '{"ok": true, "narrowed": false, "widens": 0}')) as x(k, want)
 where not coalesce((select v from seen where k = x.k) @> x.want, false);
insert into fails select 'D the friend still sees ' || n, ''
  from (values ('filed_log', 'Writers: shared run'), ('filed_log', 'Writers: certain reading'),
               ('filed_card', 'Writers: shared goal')) as x(k, n)
 where pg_temp.mentions((select v from seen where k = x.k), x.n);
-- §34b: the linked goal is not filed, whatever its activity's branch, and the friend still sees it
insert into fails select 'D the linked goal moved with its activity', coalesce(g.branch_id::text, '')
  from public.chronicle_goals g where g.id = pg_temp.id('g_linked') and g.branch_id is not null;
insert into fails select 'D the friend lost the linked goal', ''
 where not pg_temp.mentions((select v from seen where k = 'filed_card')->'goals', 'Writers: linked goal');
insert into fails select 'D the session note was filed', '' from public.chronicle_notes where id = pg_temp.id('n_session') and branch_id is not null;
-- eight: the six just filed, and the certain reading and the walk filed in C
insert into fails select 'D chronicle_filed_mine is not the owner''s eight filings', (select v from seen where k = 'owner_filed')::text
 where jsonb_array_length((select v from seen where k = 'owner_filed')) <> 8
    or not (select v from seen where k = 'owner_filed') @> jsonb_build_array(
             jsonb_build_object('kind', 'activity', 'id', pg_temp.id('a_run'), 'branch', pg_temp.id('F')),
             jsonb_build_object('kind', 'activity', 'id', pg_temp.id('a_certain'), 'branch', pg_temp.id('H')),
             jsonb_build_object('kind', 'activity', 'id', pg_temp.id('a_walk'), 'branch', pg_temp.id('O')),
             jsonb_build_object('kind', 'activity', 'id', pg_temp.id('a_journal'), 'branch', pg_temp.id('H')),
             jsonb_build_object('kind', 'goal', 'id', pg_temp.id('g_shared'), 'branch', pg_temp.id('F')),
             jsonb_build_object('kind', 'goal', 'id', pg_temp.id('g_private'), 'branch', pg_temp.id('F')),
             jsonb_build_object('kind', 'routine', 'id', pg_temp.id('r'), 'branch', pg_temp.id('W')),
             jsonb_build_object('kind', 'note', 'id', pg_temp.id('n_day'), 'branch', pg_temp.id('W')));
insert into fails select 'D the friend''s chronicle_filed_mine is not empty', (select v from seen where k = 'friend_filed')::text
 where (select v from seen where k = 'friend_filed') <> '[]'::jsonb;
insert into fails select 'D chronicle_branches_mine counts Fitness wrong', e::text
  from jsonb_array_elements((select v from seen where k = 'owner_tree')) e
 where e->>'id' = pg_temp.id('F')::text
   and not (e->'filed' = '{"activities": 1, "goals": 2, "routines": 0, "notes": 0}'::jsonb
            and (e->>'private')::boolean and (e->>'hidden')::boolean and e->>'parent' = pg_temp.id('H')::text);
insert into fails select 'D chronicle_branches_mine counts Work wrong', e::text
  from jsonb_array_elements((select v from seen where k = 'owner_tree')) e
 where e->>'id' = pg_temp.id('W')::text
   and e->'filed' <> '{"activities": 0, "goals": 0, "routines": 1, "notes": 1}'::jsonb;
insert into fails select 'D chronicle_branches_mine says Open is hidden, or does not say it is archived', e::text
  from jsonb_array_elements((select v from seen where k = 'owner_tree')) e
 where e->>'id' = pg_temp.id('O')::text and ((e->>'hidden')::boolean or not (e->>'archived')::boolean);

-- what would widen asks first, and changes nothing until confirmed
:be_owner
insert into seen values
  ('unfile_run',        public.chronicle_file('activity', pg_temp.id('a_run'), null)),
  ('unfile_goal',       public.chronicle_file('goal', pg_temp.id('g_shared'), null, false)),
  ('unfile_certain',    public.chronicle_file('activity', pg_temp.id('a_certain'), null)),
  ('unfile_journal',    public.chronicle_file('activity', pg_temp.id('a_journal'), null)),
  ('unfile_pgoal',      public.chronicle_file('goal', pg_temp.id('g_private'), null)),
  ('unfile_routine',    public.chronicle_file('routine', pg_temp.id('r'), null)),
  ('unfile_walk_open',  public.chronicle_file('activity', pg_temp.id('a_walk'), null)),
  ('run_between_private', public.chronicle_file('activity', pg_temp.id('a_run'), pg_temp.id('W')));
:be_friend
insert into seen values ('asked_log', public.chronicle_friends_log((select since from who), null)),
                        ('asked_card', public.get_member_chronicle('seedowner', 7));
reset role;
insert into fails select 'D ' || x.k || ' answered ' || coalesce((select v from seen where k = x.k)::text, 'nothing'), 'wanted ' || x.want::text
  from (values ('unfile_run',       jsonb_build_object('ok', false, 'widens', 1, 'branch', pg_temp.id('F'))),
               ('unfile_goal',      jsonb_build_object('ok', false, 'widens', 1, 'branch', pg_temp.id('F'))),
               ('unfile_certain',   jsonb_build_object('ok', false, 'widens', 1, 'branch', pg_temp.id('H'))),
               ('unfile_journal',   '{"ok": true, "widens": 0, "branch": null}'::jsonb),
               ('unfile_pgoal',     '{"ok": true, "widens": 0, "branch": null}'::jsonb),
               ('unfile_routine',   '{"ok": true, "widens": 0, "branch": null}'::jsonb),
               ('unfile_walk_open', '{"ok": true, "widens": 0, "branch": null}'::jsonb),
               -- W is private too, so F to W hides it as much as before and needs no asking
               ('run_between_private', jsonb_build_object('ok', true, 'widens', 0, 'narrowed', false, 'branch', pg_temp.id('W')))) as x(k, want)
 where not coalesce((select v from seen where k = x.k) @> x.want, false);
insert into fails select 'D an unconfirmed unfile changed ' || x.what, ''
  from (values ('the goal', (select branch_id from public.chronicle_goals where id = pg_temp.id('g_shared')) is distinct from pg_temp.id('F')),
               ('the certain reading', (select branch_id from public.chronicle_activities where id = pg_temp.id('a_certain')) is distinct from pg_temp.id('H'))) as x(what, changed)
 where x.changed;
insert into fails select 'D an unconfirmed unfile showed the friend ' || n, ''
  from (values ('asked_log', 'Writers: shared run'), ('asked_log', 'Writers: certain reading'),
               ('asked_card', 'Writers: shared goal')) as x(k, n)
 where pg_temp.mentions((select v from seen where k = x.k), x.n);

:be_owner
insert into seen values
  ('confirm_run',     public.chronicle_file('activity', pg_temp.id('a_run'), null, true)),
  ('confirm_goal',    public.chronicle_file('goal', pg_temp.id('g_shared'), null, true)),
  ('confirm_certain', public.chronicle_file('activity', pg_temp.id('a_certain'), null, true));
:be_friend
insert into seen values ('confirmed_log', public.chronicle_friends_log((select since from who), null)),
                        ('confirmed_card', public.get_member_chronicle('seedowner', 7));
reset role;
insert into fails select 'D ' || k || ' answered ' || v::text, 'wanted ok, widens 1, unfiled'
  from seen where k in ('confirm_run', 'confirm_goal', 'confirm_certain')
   and not v @> '{"ok": true, "widens": 1, "branch": null}'::jsonb;
insert into fails select 'D confirmed, the friend still does not see ' || n, ''
  from (values ('confirmed_log', 'Writers: shared run'), ('confirmed_log', 'Writers: certain reading'),
               ('confirmed_card', 'Writers: shared goal')) as x(k, n)
 where not pg_temp.mentions((select v from seen where k = x.k), x.n);
insert into fails select 'D the friend sees the private journal', ''
 where pg_temp.mentions((select v from seen where k = 'confirmed_log'), 'Writers: private journal');

-- ── E. drop ────────────────────────────────────────────────────────────────────────────────────
:be_owner
select public.chronicle_file('activity', pg_temp.id('a_droprun'), pg_temp.id('D'))->>'narrowed' as droprun_narrowed;
select public.chronicle_file('goal', pg_temp.id('g_private'), pg_temp.id('D'))->>'ok' as pgoal_in_d;
select public.chronicle_file('activity', pg_temp.id('a_journal'), pg_temp.id('DP'))->>'ok' as journal_in_dp;
select public.chronicle_file('routine', pg_temp.id('r'), pg_temp.id('DP'))->>'ok' as routine_in_dp;
select pg_temp.refused('E a branch with branches inside', format('select public.chronicle_branch_drop(%L)', pg_temp.id('H')), 'branches inside it');
select pg_temp.refused('E a branch that does not exist', format('select public.chronicle_branch_drop(%L)', gen_random_uuid()), 'no such branch');
insert into seen values
  ('drop_d',  public.chronicle_branch_drop(pg_temp.id('D'))),
  ('drop_dp', public.chronicle_branch_drop(pg_temp.id('DP')));
:be_friend
select pg_temp.refused('E the friend drops the owner''s branch', format('select public.chronicle_branch_drop(%L, true)', pg_temp.id('D')), 'no such branch');
insert into seen values ('drop_asked_log', public.chronicle_friends_log((select since from who), null));
reset role;
insert into fails select 'E dropping the branch of private things answered ' || (select v from seen where k = 'drop_dp')::text, ''
 where not (select v from seen where k = 'drop_dp') @> '{"ok": true, "widens": 0}';
insert into fails select 'E the branch of private things is still there, or left something filed', ''
 where exists (select 1 from public.chronicle_branches where id = pg_temp.id('DP'))
    or (select branch_id from public.chronicle_activities where id = pg_temp.id('a_journal')) is not null
    or (select branch_id from public.chronicle_routines where id = pg_temp.id('r')) is not null;
insert into fails select 'E an unconfirmed drop answered ' || (select v from seen where k = 'drop_d')::text, 'wanted ok false, widens 1'
 where not (select v from seen where k = 'drop_d') @> '{"ok": false, "widens": 1}';
insert into fails select 'E an unconfirmed drop changed something', ''
 where not exists (select 1 from public.chronicle_branches where id = pg_temp.id('D'))
    or (select branch_id from public.chronicle_activities where id = pg_temp.id('a_droprun')) is distinct from pg_temp.id('D')
    or (select branch_id from public.chronicle_goals where id = pg_temp.id('g_private')) is distinct from pg_temp.id('D');
insert into fails select 'E an unconfirmed drop showed the friend the run', ''
 where pg_temp.mentions((select v from seen where k = 'drop_asked_log'), 'Writers: drop me run');
:be_owner
insert into seen values ('drop_d_confirmed', public.chronicle_branch_drop(pg_temp.id('D'), true));
:be_friend
insert into seen values ('dropped_log', public.chronicle_friends_log((select since from who), null));
reset role;
insert into fails select 'E the confirmed drop answered ' || (select v from seen where k = 'drop_d_confirmed')::text, ''
 where not (select v from seen where k = 'drop_d_confirmed') @> '{"ok": true, "widens": 1}';
insert into fails select 'E the confirmed drop left the branch or a filing', ''
 where exists (select 1 from public.chronicle_branches where id = pg_temp.id('D'))
    or (select branch_id from public.chronicle_activities where id = pg_temp.id('a_droprun')) is not null
    or (select branch_id from public.chronicle_goals where id = pg_temp.id('g_private')) is not null;
insert into fails select 'E dropped, the friend still does not see the run', ''
 where not pg_temp.mentions((select v from seen where k = 'dropped_log'), 'Writers: drop me run');

-- an open branch hides nothing, so dropping it needs no asking (Open is archived; filing is refused,
-- so its walk was put there in C before the archive)
:be_owner
select public.chronicle_file('activity', pg_temp.id('a_walk'), null)->>'ok' as walk_out;
select public.chronicle_branch_archive(pg_temp.id('O'), false);
select public.chronicle_file('activity', pg_temp.id('a_walk'), pg_temp.id('O'))->>'narrowed' as walk_back_in;
insert into seen values ('drop_open', public.chronicle_branch_drop(pg_temp.id('O')));
reset role;
insert into fails select 'E dropping an open branch answered ' || (select v from seen where k = 'drop_open')::text, ''
 where not (select v from seen where k = 'drop_open') @> '{"ok": true, "widens": 0}';

-- ── F. a suspended member ──────────────────────────────────────────────────────────────────────
update public.profiles set suspended = true where user_id = (select owner from who);
:be_owner
select pg_temp.refused('F suspended: save', $q$select public.chronicle_branch_save(null, null, 'Banned')$q$, 'suspended');
select pg_temp.refused('F suspended: rename', format('select public.chronicle_branch_save(%L, null, %L)', pg_temp.id('W'), 'Renamed'), 'suspended');
select pg_temp.refused('F suspended: move', format('select public.chronicle_branch_move(%L, null)', pg_temp.id('F')), 'suspended');
select pg_temp.refused('F suspended: archive', format('select public.chronicle_branch_archive(%L, true)', pg_temp.id('W')), 'suspended');
select pg_temp.refused('F suspended: file', format('select public.chronicle_file(%L, %L, %L)', 'activity', pg_temp.id('a_run'), pg_temp.id('W')), 'suspended');
select pg_temp.refused('F suspended: unfile', format('select public.chronicle_file(%L, %L, null, true)', 'note', pg_temp.id('n_day')), 'suspended');
select pg_temp.refused('F suspended: drop', format('select public.chronicle_branch_drop(%L, true)', pg_temp.id('X')), 'suspended');
insert into seen values ('suspended_tree', public.chronicle_branches_mine()), ('suspended_filed', public.chronicle_filed_mine());
reset role;
update public.profiles set suspended = false where user_id = (select owner from who);
insert into fails select 'F a suspended member cannot read their own tree', ''
 where not pg_temp.mentions((select v from seen where k = 'suspended_tree'), 'Health & body')
    or (select v from seen where k = 'suspended_filed') is null;
insert into fails select 'F a refused writer changed something', ''
 where exists (select 1 from public.chronicle_branches where name in ('Banned', 'Renamed'))
    or (select archived_at from public.chronicle_branches where id = pg_temp.id('W')) is not null
    or (select parent_id from public.chronicle_branches where id = pg_temp.id('F')) is distinct from pg_temp.id('H')
    or not exists (select 1 from public.chronicle_branches where id = pg_temp.id('X'));

-- ── G. no session, anon, and the grants ────────────────────────────────────────────────────────
:be_nobody
select pg_temp.refused('G no session: ' || f, 'select public.' || f, 'not authenticated')
  from unnest(array['chronicle_branches_mine()', 'chronicle_filed_mine()',
                    'chronicle_branch_save(null, null, ''Nobody'')',
                    format('chronicle_branch_move(%L, null)', pg_temp.id('W')),
                    format('chronicle_branch_archive(%L, true)', pg_temp.id('W')),
                    format('chronicle_branch_drop(%L, true)', pg_temp.id('X')),
                    format('chronicle_file(''routine'', %L, null)', pg_temp.id('r'))]) f;
reset role;
set local role anon;
select pg_temp.refused('G anon calls ' || f, 'select public.' || f, 'permission denied')
  from unnest(array['chronicle_branches_mine()', 'chronicle_filed_mine()',
                    'chronicle_branch_save(null, null, ''Anon'')']) f;
reset role;
insert into fails select 'G ' || r || ' executes ' || p.proname || ' ' || case when ok then 'and must not' else 'and cannot' end, ''
  from (values ('chronicle_branches_mine', true), ('chronicle_filed_mine', true), ('chronicle_branch_save', true),
               ('chronicle_branch_move', true), ('chronicle_branch_archive', true), ('chronicle_branch_drop', true),
               ('chronicle_file', true), ('chronicle_terms_clean', false), ('chronicle_branch_is_archived', false),
               ('chronicle_terms_ok', false), ('chronicle_branch_private_sync', false),
               ('chronicle_branch_private_down', false), ('chronicle_branch_is_hidden', false)) as w(fn, member)
  join pg_proc p on p.proname = w.fn and p.pronamespace = 'public'::regnamespace,
       lateral (values ('anon', has_function_privilege('anon', p.oid, 'execute'), false),
                       ('authenticated', has_function_privilege('authenticated', p.oid, 'execute'), w.member)) as g(r, ok, want)
 where g.ok <> g.want;
insert into fails select 'G ' || r || ' holds ' || pr || ' on chronicle_branches', ''
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) pr
 where has_table_privilege(r, 'public.chronicle_branches', pr);
insert into fails select 'G chronicle_branch_set_private exists, and it is 4B''s', ''
 where to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is not null;
-- Open was forced open by this file; every other branch any writer made is private
insert into fails select 'G a branch nobody forced open is open', b.name
  from public.chronicle_branches b where not b.private;

-- ── H. an account that goes takes its tree with it ─────────────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ((select leaver from who), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'leaver@example.test', '', now(), now(), now());
insert into public.player_registry (player_name) values ('seedleaver') on conflict do nothing;
insert into public.profiles (user_id, username, first_name, age_band, public_page, activity_visibility)
values ((select leaver from who), 'seedleaver', 'Leaver', 'adult', false, 'friends')
on conflict (user_id) do nothing;
:be_leaver
do $$
declare top uuid; mid uuid; act uuid;
begin
  top := public.chronicle_branch_save(null, null, 'Leaving');
  mid := public.chronicle_branch_save(null, top, 'Leaving soon');
  act := public.chronicle_activity_save(null, 'Writers: leaver thing', 'life', null, null, null, null);
  perform public.chronicle_file('activity', act, mid);
end $$;
reset role;
do $$
begin
  delete from auth.users where id = (select leaver from who);
exception when others then
  insert into fails values ('H deleting an account with a tree failed', sqlerrm);
end $$;
insert into fails select 'H the account is gone and its branches are not', count(*)::text
  from public.chronicle_branches where owner = (select leaver from who) having count(*) > 0;

-- ── the report ─────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'chronicle branch writers: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), '; ') from fails);
  end if;
end $$;
select 'chronicle branch writers: all checks passed' as result;

rollback;
