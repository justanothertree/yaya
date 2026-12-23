-- The export and the import carry branches (Part 4E, OPEN-DECISIONS §43p–r).
--
-- ⛔ NEEDS docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql AND
-- docs/applied/2026-12-22-chronicle-branches-travel.DRAFT.sql APPLIED FIRST, and refuses to run otherwise.
-- It runs only on a throwaway database (the `db guards` job) and rolls back. NEVER against
-- production: it makes a member, writes branches and things, and deletes them.
--
-- A member made here, the traveller, starts with nothing, so everything they hold is what this
-- file put there. Every branch field is something other than its default on at least one branch,
-- and every kind of thing is filed (CLAUDE.md §2: a round trip is only worth the fields its fixture
-- fills).
--
-- WHAT IT ASKS:
--   R  a round trip: export, delete everything, put it back, export again. The branches come back
--      exactly (parents first, every field), and so does where every activity, goal, routine and
--      day note was filed. An open branch comes back open and a private one private
--   H  a thing the FILE had hidden whose branch did not come back is restored Only me, unfiled, with
--      no certain list, and counted in `held`: a branch whose name is taken, one whose parent did
--      not come back, one the file does not hold. A thing in an OPEN branch that did not come back
--      keeps its own level. Nothing is filed in another member's branch
--   D  the writer's rules: four deep and no deeper (in a file listed children first), word lists
--      tidied, a child of a private branch private whatever the file says, no `private` means
--      private, an archived branch's children come back, another member's branch is no parent,
--      and a bad entry is refused alone
--   C  the hundred-branch ceiling, counting what is already there
--   S  four hundred entries sharing one id finish well inside the time a call is given
--   O  a file from before branches restores exactly as it did
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
create temp table docs(k text primary key, v jsonb);
grant select, insert on fails to authenticated, anon;
grant select, insert on docs to authenticated, anon;

create temp table who as
  select '00000000-0000-4000-a000-0000000000e1'::uuid as me,
         '00000000-0000-4000-a000-000000000002'::uuid as friend;
grant select on who to authenticated, anon;

\set be_me 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select me from who), ''role'', ''authenticated'')::text, true) is not null as as_traveller; set local role authenticated;'

-- ── 0. BOTH DRAFTS MUST BE APPLIED ─────────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.chronicle_file(text, uuid, uuid, boolean)') is null
     or position('''branches'', coalesce((' in pg_get_functiondef('public.chronicle_export()'::regprocedure)) = 0 then
    raise exception 'apply the 4A and 4E drafts before this file';
  end if;
end $$;

-- ── the traveller: a member with nothing, friends with the seeded friend ─────────────────────────
insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
values ((select me from who), '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'traveller@example.test', '', now(), now(), now())
on conflict (id) do nothing;
insert into public.player_registry (player_name) values ('seedtraveller') on conflict (player_name) do nothing;
insert into public.profiles (user_id, username, first_name, age_band, public_page, activity_visibility)
values ((select me from who), 'seedtraveller', 'Traveller', 'adult', false, 'friends')
on conflict (user_id) do nothing;
insert into public.friendships (user_a, user_b, requested_by, status, responded_at)
values (least((select me from who), (select friend from who)), greatest((select me from who), (select friend from who)),
        (select me from who), 'accepted', now())
on conflict do nothing;

-- ── R. A ROUND TRIP ────────────────────────────────────────────────────────────────────────────
-- Home (open, top) > Kids (private, archived) > Homework; Quiet (private, top). Every field set.
insert into public.chronicle_branches
  (id, owner, parent_id, name, description, keywords, synonyms, root_words, private, sort, colour,
   archived_at, created_at, updated_at)
values
  ('00000000-0000-4000-b000-000000000001', (select me from who), null, 'Travel: Home',
   'where the days start', '{house,garden}', '{at home}', '{hom}', false, 7, '#3a7d44',
   null, '2026-01-02 03:04:05+00', '2026-02-03 04:05:06+00'),
  ('00000000-0000-4000-b000-000000000004', (select me from who), null, 'Travel: Quiet',
   'nobody else', '{alone}', '{me time}', '{qui}', true, 1, '#101010',
   null, '2026-01-05 00:00:00+00', '2026-01-06 00:00:00+00');
insert into public.chronicle_branches
  (id, owner, parent_id, name, description, keywords, synonyms, root_words, private, sort, colour,
   archived_at, created_at, updated_at)
values
  ('00000000-0000-4000-b000-000000000002', (select me from who), '00000000-0000-4000-b000-000000000001',
   'Travel: Kids', 'school runs', '{school}', '{the kids}', '{kid}', true, 3, '#aa0011',
   '2026-03-04 05:06:07+00', '2026-01-03 00:00:00+00', '2026-03-04 05:06:07+00');
insert into public.chronicle_branches
  (id, owner, parent_id, name, description, keywords, synonyms, root_words, private, sort, colour,
   archived_at, created_at, updated_at)
values
  ('00000000-0000-4000-b000-000000000003', (select me from who), '00000000-0000-4000-b000-000000000002',
   'Travel: Homework', 'every evening', '{maths}', '{sums}', '{work}', true, 2, '#00aa11',
   null, '2026-01-04 00:00:00+00', '2026-01-04 00:00:00+00');

insert into public.chronicle_activities (id, owner, name, cat, colour, created_at, session_mins, visibility, branch_id)
values
  ('00000000-0000-4000-c000-000000000001', (select me from who), 'Travel: run', 'life', '#123456',
   '2026-01-10 00:00:00+00', 30, 'friends', '00000000-0000-4000-b000-000000000001'),
  ('00000000-0000-4000-c000-000000000002', (select me from who), 'Travel: diary', 'free', '#654321',
   '2026-01-11 00:00:00+00', 20, 'friends', '00000000-0000-4000-b000-000000000004'),
  ('00000000-0000-4000-c000-000000000003', (select me from who), 'Travel: loose', 'locked', null,
   '2026-01-12 00:00:00+00', null, 'private', null);
insert into public.chronicle_goals (id, owner, title, scope, note, sort, created_at, updated_at, visibility, branch_id)
values ('00000000-0000-4000-d000-000000000001', (select me from who), 'Travel: read ten books', 'life',
        'one a month', 4, '2026-01-13 00:00:00+00', '2026-01-14 00:00:00+00', 'friends',
        '00000000-0000-4000-b000-000000000002');
insert into public.chronicle_routines (id, owner, name, steps, created_at, updated_at, branch_id)
values ('00000000-0000-4000-e000-000000000001', (select me from who), 'Travel: mornings', '[]'::jsonb,
        '2026-01-15 00:00:00+00', '2026-01-16 00:00:00+00', '00000000-0000-4000-b000-000000000003');
insert into public.chronicle_notes (owner, entry, on_day, at, body, branch_id)
values ((select me from who), null, current_date - 1, now() - interval '1 day', 'Travel: a filed note',
        '00000000-0000-4000-b000-000000000003'),
       ((select me from who), null, current_date - 2, now() - interval '2 days', 'Travel: a loose note', null);

:be_me
insert into docs values ('one', public.chronicle_export());
reset role;

insert into fails
select 'R the export lists the branches parents first', coalesce(jsonb_path_query_array(v, '$.branches[*].name')::text, 'none')
  from docs where k = 'one'
   and jsonb_path_query_array(v, '$.branches[*].name')
       is distinct from '["Travel: Quiet", "Travel: Home", "Travel: Kids", "Travel: Homework"]'::jsonb;
insert into fails
select 'R the export says ' || w.name || ' is filed in ' || coalesce(got, 'nothing'), 'not ' || coalesce(w.want, 'nothing')
  from docs d,
       lateral (values
         ('activities', 'name',  'Travel: run',            '00000000-0000-4000-b000-000000000001'),
         ('activities', 'name',  'Travel: diary',          '00000000-0000-4000-b000-000000000004'),
         ('activities', 'name',  'Travel: loose',          null),
         ('goals',      'title', 'Travel: read ten books', '00000000-0000-4000-b000-000000000002'),
         ('routines',   'name',  'Travel: mornings',       '00000000-0000-4000-b000-000000000003'),
         ('day_notes',  'body',  'Travel: a filed note',   '00000000-0000-4000-b000-000000000003'),
         ('day_notes',  'body',  'Travel: a loose note',   null)) as w(kind, field, name, want),
       lateral (select x->>'branch' as got from jsonb_array_elements(d.v->w.kind) x
                 where x->>w.field = w.name) g
 where d.k = 'one' and g.got is distinct from w.want;
insert into fails select 'R the export changed its version', v->>'version' from docs where k = 'one' and v->>'version' <> '1';

-- delete everything the traveller has, then put the file back
delete from public.chronicle_notes      where owner = (select me from who);
delete from public.chronicle_goals      where owner = (select me from who);
delete from public.chronicle_routines   where owner = (select me from who);
delete from public.chronicle_activities where owner = (select me from who);
delete from public.chronicle_branches   where owner = (select me from who);

:be_me
insert into docs values ('put', public.chronicle_import((select v from docs where k = 'one')));
insert into docs values ('two', public.chronicle_export());
reset role;

insert into fails
select 'R put back ' || coalesce(v->>w.k, 'no') || ' ' || w.k, 'not ' || w.want
  from docs, (values ('branches', '4'), ('held', '0'), ('activities', '3'), ('goals', '1'),
                     ('routines', '1'), ('notes', '2'), ('skipped', '0')) as w(k, want)
 where docs.k = 'put' and (v->>w.k) is distinct from w.want;
insert into fails
select 'R the round trip changed ' || w.k, left(coalesce(o.v->w.k, 'null')::text, 200) || ' became ' || left(coalesce(t.v->w.k, 'null')::text, 200)
  from docs o, docs t, unnest(array['branches', 'activities', 'goals', 'routines', 'day_notes']) as w(k)
 where o.k = 'one' and t.k = 'two' and (o.v->w.k) is distinct from (t.v->w.k);
insert into fails
select 'R ' || name || ' came back ' || case when private then 'private' else 'open' end, ''
  from public.chronicle_branches
 where owner = (select me from who)
   and ((name = 'Travel: Home' and private) or (name <> 'Travel: Home' and not private));

-- ── H. HIDDEN IN THE FILE, HIDDEN HERE ─────────────────────────────────────────────────────────
-- Already here: two names the file will clash with. Elsewhere: the friend's own branch.
insert into public.chronicle_branches (owner, name) values
  ((select me from who), 'Travel: Clash'), ((select me from who), 'Travel: Open clash');
insert into public.chronicle_branches (id, owner, name)
values ('00000000-0000-4000-b000-0000000000f1', (select friend from who), 'Travel: the friend''s');
-- And two of the file's own branches still here: one opened since the copy was made, one still shut.
insert into public.chronicle_branches (id, owner, name, private) values
  ('00000000-0000-4000-b000-000000000014', (select me from who), 'Travel: opened since', false),
  ('00000000-0000-4000-b000-000000000015', (select me from who), 'Travel: still shut', true);
insert into docs values ('held', jsonb_build_object('kind', 'chronicle', 'version', 1,
  'branches', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000011', 'name', 'Travel: Clash', 'private', true),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000012', 'name', 'Travel: Open clash', 'private', false),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000013', 'name', 'Travel: Under clash', 'private', false,
                       'parent', '00000000-0000-4000-b000-000000000011'),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000014', 'name', 'Travel: opened since', 'private', true),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000015', 'name', 'Travel: still shut', 'private', false)),
  'activities', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-4000-c000-000000000011', 'name', 'Travel: held run', 'cat', 'life',
                       'visibility', 'friends', 'shared', true, 'branch', '00000000-0000-4000-b000-000000000011'),
    jsonb_build_object('id', '00000000-0000-4000-c000-000000000012', 'name', 'Travel: open run', 'cat', 'life',
                       'visibility', 'friends', 'shared', true, 'branch', '00000000-0000-4000-b000-000000000012'),
    jsonb_build_object('id', '00000000-0000-4000-c000-000000000014', 'name', 'Travel: stray', 'cat', 'life',
                       'visibility', 'friends', 'shared', true, 'branch', '00000000-0000-4000-b000-0000000000f1'),
    jsonb_build_object('id', '00000000-0000-4000-c000-000000000015', 'name', 'Travel: certain', 'cat', 'life',
                       'visibility', 'certain', 'shared', false, 'certain', jsonb_build_array('seedfriend'),
                       'branch', '00000000-0000-4000-b000-000000000011'),
    jsonb_build_object('id', '00000000-0000-4000-c000-000000000016', 'name', 'Travel: opened run', 'cat', 'life',
                       'visibility', 'friends', 'shared', true, 'branch', '00000000-0000-4000-b000-000000000014'),
    jsonb_build_object('id', '00000000-0000-4000-c000-000000000017', 'name', 'Travel: shut run', 'cat', 'life',
                       'visibility', 'friends', 'shared', true, 'branch', '00000000-0000-4000-b000-000000000015')),
  'goals', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-4000-d000-000000000013', 'title', 'Travel: held goal', 'scope', 'life',
                       'visibility', 'friends', 'shared', true, 'branch', '00000000-0000-4000-b000-000000000013')),
  'routines', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-4000-e000-000000000016', 'name', 'Travel: held routine',
                       'branch', '00000000-0000-4000-b000-000000000011'))));
:be_me
insert into docs values ('held_put', public.chronicle_import((select v from docs where k = 'held')));
reset role;
insert into fails
select 'H put back ' || coalesce(v->>w.k, 'no') || ' ' || w.k, 'not ' || w.want
  from docs, (values ('branches', '0'), ('held', '5'), ('activities', '6'), ('goals', '1'), ('routines', '1')) as w(k, want)
 where docs.k = 'held_put' and (v->>w.k) is distinct from w.want;
insert into fails
select 'H ' || w.name || ' came back ' || coalesce(t.vis, 'missing'), 'not ' || w.want
  from (values ('Travel: held run', 'private'), ('Travel: open run', 'friends'), ('Travel: stray', 'private'),
               ('Travel: certain', 'private'), ('Travel: held goal', 'private'),
               -- hidden in the file, and its branch here has been opened since: still held
               ('Travel: opened run', 'private'),
               -- open in the file, and its branch here is shut: hidden by the branch, nothing to hold
               ('Travel: shut run', 'friends')) as w(name, want)
  left join (select name, visibility::text as vis from public.chronicle_activities where owner = (select me from who)
             union all
             select title, visibility::text from public.chronicle_goals where owner = (select me from who)) t
    on t.name = w.name
 where t.vis is distinct from w.want;
insert into fails
select 'H ' || x.name || ' came back filed', ''
  from (select name, branch_id from public.chronicle_activities where owner = (select me from who)
        union all select title, branch_id from public.chronicle_goals where owner = (select me from who)
        union all select name, branch_id from public.chronicle_routines where owner = (select me from who)) x
 where x.name in ('Travel: held run', 'Travel: open run', 'Travel: stray', 'Travel: certain',
                  'Travel: held goal', 'Travel: held routine')
   and x.branch_id is not null;
insert into fails
select 'H ' || w.name || ' came back filed in ' || coalesce(b.name, 'nothing'), 'not ' || w.want
  from (values ('Travel: opened run', 'Travel: opened since'), ('Travel: shut run', 'Travel: still shut')) as w(name, want)
  left join public.chronicle_activities a on a.name = w.name and a.owner = (select me from who)
  left join public.chronicle_branches b on b.id = a.branch_id
 where b.name is distinct from w.want;
insert into fails
select 'H Travel: certain kept a certain list', count(*)::text
  from public.visibility_certain
 where item_kind = 'chronicle_activity' and item_id = '00000000-0000-4000-c000-000000000015'
having count(*) > 0;
insert into fails
select 'H something was filed in the friend''s branch', count(*)::text
  from public.chronicle_activities where branch_id = '00000000-0000-4000-b000-0000000000f1'
having count(*) > 0;

-- ── D. THE WRITER'S RULES ──────────────────────────────────────────────────────────────────────
-- Five deep, listed children first; a word list in need of tidying; an open child of a private
-- parent; a branch with no `private`; an archived branch with a live child; a branch under the
-- friend's; a bad entry; `private` as the WORD "false" (private: only the JSON value opens a
-- branch, as the app's double reads it); a word list of 51 (refused: a copy writes at most 20).
insert into docs values ('rules', jsonb_build_object('kind', 'chronicle', 'version', 1,
  'branches', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000025', 'name', 'Travel: d5', 'private', false,
                       'parent', '00000000-0000-4000-b000-000000000024'),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000024', 'name', 'Travel: d4', 'private', false,
                       'parent', '00000000-0000-4000-b000-000000000023'),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000023', 'name', 'Travel: d3', 'private', false,
                       'parent', '00000000-0000-4000-b000-000000000022'),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000022', 'name', 'Travel: d2', 'private', false,
                       'parent', '00000000-0000-4000-b000-000000000021'),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000021', 'name', 'Travel: d1', 'private', false),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000026', 'name', 'Travel: terms', 'private', true,
                       'keywords', jsonb_build_array('  Gym ', 'gym', '', 'Swim')),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000027', 'name', 'Travel: shut', 'private', true),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000028', 'name', 'Travel: open inside shut', 'private', false,
                       'parent', '00000000-0000-4000-b000-000000000027'),
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000029', 'name', 'Travel: missing'),
    jsonb_build_object('id', '00000000-0000-4000-b000-00000000002a', 'name', 'Travel: archived', 'private', true,
                       'archived_at', '2026-01-01T00:00:00+00:00'),
    jsonb_build_object('id', '00000000-0000-4000-b000-00000000002b', 'name', 'Travel: inside archived', 'private', true,
                       'parent', '00000000-0000-4000-b000-00000000002a'),
    jsonb_build_object('id', '00000000-0000-4000-b000-00000000002c', 'name', 'Travel: foreign parent', 'private', true,
                       'parent', '00000000-0000-4000-b000-0000000000f1'),
    jsonb_build_object('id', '00000000-0000-4000-b000-00000000002d', 'name', 'Travel: said false', 'private', 'false'),
    jsonb_build_object('id', '00000000-0000-4000-b000-00000000002e', 'name', 'Travel: wordy', 'private', true,
                       'synonyms', (select jsonb_agg('a'::text) from generate_series(1, 51))),
    jsonb_build_object('id', '00000000-0000-4000-b000-00000000002f', 'name', 'Travel: fifty words', 'private', true,
                       'root_words', (select jsonb_agg('b'::text) from generate_series(1, 50))),
    to_jsonb(42))));
:be_me
insert into docs values ('rules_put', public.chronicle_import((select v from docs where k = 'rules')));
reset role;
insert into fails
select 'D put back ' || coalesce(v->>'branches', 'no') || ' branches', 'not 12' from docs
 where k = 'rules_put' and (v->>'branches') is distinct from '12';
insert into fails
select 'D Travel: d5 came back, five deep', '' from public.chronicle_branches where id = '00000000-0000-4000-b000-000000000025';
insert into fails
select 'D Travel: d4 did not come back', '' where not exists
  (select 1 from public.chronicle_branches where id = '00000000-0000-4000-b000-000000000024');
insert into fails
select 'D Travel: terms came back with ' || coalesce((select keywords::text from public.chronicle_branches
                                                       where id = '00000000-0000-4000-b000-000000000026'), 'nothing'), 'not {gym,swim}'
 where (select keywords from public.chronicle_branches where id = '00000000-0000-4000-b000-000000000026')
       is distinct from '{gym,swim}'::text[];
insert into fails
select 'D ' || name || ' came back open', '' from public.chronicle_branches
 where id in ('00000000-0000-4000-b000-000000000028', '00000000-0000-4000-b000-000000000029',
              '00000000-0000-4000-b000-00000000002d') and not private;
insert into fails
select 'D Travel: said false did not come back', '' where not exists
  (select 1 from public.chronicle_branches where id = '00000000-0000-4000-b000-00000000002d');
insert into fails
select 'D Travel: wordy came back', '' from public.chronicle_branches where id = '00000000-0000-4000-b000-00000000002e';
insert into fails
select 'D Travel: fifty words came back with ' || coalesce((select root_words::text from public.chronicle_branches
                                                            where id = '00000000-0000-4000-b000-00000000002f'), 'nothing'), 'not {b}'
 where (select root_words from public.chronicle_branches where id = '00000000-0000-4000-b000-00000000002f')
       is distinct from '{b}'::text[];
insert into fails
select 'D Travel: missing did not come back', '' where not exists
  (select 1 from public.chronicle_branches where id = '00000000-0000-4000-b000-000000000029');
insert into fails
select 'D Travel: inside archived did not come back', '' where not exists
  (select 1 from public.chronicle_branches where id = '00000000-0000-4000-b000-00000000002b' and archived_at is null);
insert into fails
select 'D Travel: foreign parent came back', '' from public.chronicle_branches where id = '00000000-0000-4000-b000-00000000002c';
insert into fails
select 'D Travel: d1 came back private', '' from public.chronicle_branches
 where id = '00000000-0000-4000-b000-000000000021' and private;
insert into fails
select 'D skipped ' || coalesce(v->>'skipped', 'none'), 'not 4' from docs
 where k = 'rules_put' and (v->>'skipped') is distinct from '4';

-- ── C. THE CEILING ─────────────────────────────────────────────────────────────────────────────
insert into public.chronicle_branches (owner, name)
select (select me from who), 'Travel: filler ' || n
  from generate_series(1, 99 - (select count(*) from public.chronicle_branches where owner = (select me from who))) as n;
:be_me
insert into docs values ('ceiling_put', public.chronicle_import(jsonb_build_object('kind', 'chronicle', 'version', 1,
  'branches', jsonb_build_array(jsonb_build_object('id', '00000000-0000-4000-b000-000000000031', 'name', 'Travel: the hundredth'),
                                jsonb_build_object('id', '00000000-0000-4000-b000-000000000032', 'name', 'Travel: one too many')))));
reset role;
insert into fails
select 'C put back ' || coalesce(v->>'branches', 'no') || ' branches at the ceiling', 'not 1' from docs
 where k = 'ceiling_put' and (v->>'branches') is distinct from '1';
insert into fails
select 'C the traveller has ' || count(*) || ' branches', 'not 100' from public.chronicle_branches
 where owner = (select me from who) having count(*) <> 100;

-- ── S. A HAND-MADE FILE CANNOT MAKE IT SLOW ────────────────────────────────────────────────────
:be_me
set local statement_timeout = '5s';
insert into docs values ('slow_put', public.chronicle_import(jsonb_build_object('kind', 'chronicle', 'version', 1,
  'branches', (select jsonb_agg(case when n % 2 = 0
                                     then jsonb_build_object('id', '00000000-0000-4000-b000-000000000041', 'name', 'Travel: loop ' || n)
                                     else jsonb_build_object('id', '00000000-0000-4000-b000-000000000041', 'name', 'Travel: loop ' || n,
                                                             'parent', '00000000-0000-4000-b000-000000000041') end)
                 from generate_series(1, 400) as n))));
set local statement_timeout = 0;
reset role;
insert into fails
select 'S four hundred entries skipped ' || coalesce(v->>'skipped', 'none'), 'not 400' from docs
 where k = 'slow_put' and (v->>'skipped') is distinct from '400';

-- ── O. A FILE FROM BEFORE BRANCHES ─────────────────────────────────────────────────────────────
:be_me
insert into docs values ('old_put', public.chronicle_import(jsonb_build_object('kind', 'chronicle', 'version', 1,
  'activities', jsonb_build_array(jsonb_build_object('id', '00000000-0000-4000-c000-000000000031',
                                                     'name', 'Travel: from an old file', 'cat', 'life', 'shared', true)))));
reset role;
insert into fails
select 'O an old file put back ' || coalesce(v->>w.k, 'no') || ' ' || w.k, 'not ' || w.want
  from docs, (values ('activities', '1'), ('branches', '0'), ('held', '0'), ('skipped', '0')) as w(k, want)
 where docs.k = 'old_put' and (v->>w.k) is distinct from w.want;
insert into fails
select 'O the old file''s activity came back ' || visibility::text || coalesce(' in a branch ' || branch_id, ''), 'not friends, unfiled'
  from public.chronicle_activities where id = '00000000-0000-4000-c000-000000000031'
   and (visibility <> 'friends' or branch_id is not null);

-- ── the report ─────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'chronicle branch export and import: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), '; ') from fails);
  end if;
end $$;
select 'chronicle branch export and import: all checks passed' as result;

rollback;
