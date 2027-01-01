-- The 🎬 Movies card counts ratings (20270101044038_movies_card_counts_ratings.sql, and why in
-- docs/applied/2026-12-30-movies-card-counts-ratings.DRAFT.sql), asked of get_member_profile as three
-- seeded people looking at each other's pages and at their own.
--
-- ⛔ NEEDS THE MIGRATION LOADED FIRST. Without it this goes red, for the count that was 0 for every
-- member from 3 Nov to 31 Dec 2026; db-guards.yml asks it that question first, so a pass afterwards
-- means something. It runs only where a throwaway database has been built from the baseline and seed, and
-- it rolls back. NEVER against production: it writes.
--
-- WHAT IT ASKS:
--   A  what a friend is told: that person's films, on the boards of the circuits they share
--   B  the same between two people who are not friends and share one circuit, and with none shared
--   C  what you are told on your own page
--   D  a page whose Activity setting keeps the reader out says 0, and its owner still sees their own
--   E  nobody is told of more films than they could open themselves
--   F  who may call it, and how it runs, are as they were
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
create temp table who(k text primary key, uid uuid, claims text);
grant select, insert on fails to authenticated;
grant select on who to authenticated;

insert into who (k, uid) values
  ('owner', '00000000-0000-4000-a000-000000000001'),
  ('friend', '00000000-0000-4000-a000-000000000002'),
  ('stranger', '00000000-0000-4000-a000-000000000003');
update who set claims = json_build_object('sub', uid::text, 'role', 'authenticated')::text;

\set be_owner 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''owner''), true) is not null as as_owner; set local role authenticated;'
\set be_friend 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''friend''), true) is not null as as_friend; set local role authenticated;'
\set be_stranger 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''stranger''), true) is not null as as_stranger; set local role authenticated;'

-- ── 0. the fixtures are who they are said to be ───────────────────────────────────────────────
do $$
begin
  if (select string_agg(p.username::text || ' ' || p.activity_visibility::text, ', ' order by p.user_id)
        from public.profiles p join who w on w.uid = p.user_id
       where not coalesce(p.suspended, false))
     is distinct from 'seedowner public, seedfriend members, seedstranger friends' then
    raise exception 'MOVIES CARD FIXTURE: the three seeded members are not there with their seeded settings';
  end if;
  if (select count(*) from public.friendships f
       where f.status = 'accepted'
         and f.user_a in (select uid from who) and f.user_b in (select uid from who)) <> 1
     or not exists (select 1 from public.friendships f
       where f.status = 'accepted'
         and f.user_a = (select uid from who where k = 'owner')
         and f.user_b = (select uid from who where k = 'friend')) then
    raise exception 'MOVIES CARD FIXTURE: the owner and the friend must be friends, and nobody else';
  end if;
  if exists (select 1 from public.circuit_ratings r where r.user_id in (select uid from who)) then
    raise exception 'MOVIES CARD FIXTURE: somebody here has rated something already';
  end if;
end $$;

-- four circuits. `both` and `both2` hold the owner and the friend, `other` the owner and the
-- stranger, and `left` only the friend: the owner rated there and has gone
insert into public.circuit_groups (id, name, created_by) values
  ('00000000-0000-4000-b000-0000000000e1', 'Both', (select uid from who where k = 'owner')),
  ('00000000-0000-4000-b000-0000000000e2', 'Both again', (select uid from who where k = 'owner')),
  ('00000000-0000-4000-b000-0000000000e3', 'Other', (select uid from who where k = 'owner')),
  ('00000000-0000-4000-b000-0000000000e4', 'Left', (select uid from who where k = 'friend'));
insert into public.circuit_group_members (group_id, user_id) values
  ('00000000-0000-4000-b000-0000000000e1', (select uid from who where k = 'owner')),
  ('00000000-0000-4000-b000-0000000000e1', (select uid from who where k = 'friend')),
  ('00000000-0000-4000-b000-0000000000e2', (select uid from who where k = 'owner')),
  ('00000000-0000-4000-b000-0000000000e2', (select uid from who where k = 'friend')),
  ('00000000-0000-4000-b000-0000000000e3', (select uid from who where k = 'owner')),
  ('00000000-0000-4000-b000-0000000000e3', (select uid from who where k = 'stranger')),
  ('00000000-0000-4000-b000-0000000000e4', (select uid from who where k = 'friend'));
insert into public.circuit_movies (id, title, kind, ratings, group_id) values
  ('mc-both-1', 'Rated by both', 'movie', '{}', '00000000-0000-4000-b000-0000000000e1'),
  ('mc-both-2', 'Rated by the friend', 'movie', '{}', '00000000-0000-4000-b000-0000000000e1'),
  ('mc-both-3', 'A vibe and no score', 'movie', '{}', '00000000-0000-4000-b000-0000000000e1'),
  ('mc-both-4', 'A beer', 'beer', '{}', '00000000-0000-4000-b000-0000000000e1'),
  -- the old map, still holding the owner's board, on a film nobody has a rating row for
  ('mc-both-5', 'Only in the old map', 'movie', '{"seed-person-1": 90}', '00000000-0000-4000-b000-0000000000e1'),
  -- the same film as the first, on the second board the two of them share
  ('mc-both2-1', 'Rated by both', 'movie', '{}', '00000000-0000-4000-b000-0000000000e2'),
  ('mc-other-1', 'In the other circuit', 'movie', '{}', '00000000-0000-4000-b000-0000000000e3'),
  ('mc-other-2', 'Rated by the stranger', 'movie', '{}', '00000000-0000-4000-b000-0000000000e3'),
  ('mc-left-1', 'Rated, then left', 'movie', '{}', '00000000-0000-4000-b000-0000000000e4'),
  ('mc-alone-1', 'In no circuit', 'movie', '{}', null);
insert into public.circuit_ratings (movie_id, user_id, score, icons, review)
select v.movie, w.uid, v.score, v.icons::jsonb, v.review::jsonb
  from (values
    ('mc-both-1',  'owner',    81,   '["🍿"]', '{"note":"good"}'),
    ('mc-both-3',  'owner',    null, '["🔥"]', null),
    ('mc-both-4',  'owner',    64,   null,     null),
    ('mc-both2-1', 'owner',    83,   null,     null),
    ('mc-other-1', 'owner',    42,   null,     null),
    ('mc-left-1',  'owner',    55,   null,     null),
    ('mc-alone-1', 'owner',    70,   null,     null),
    ('mc-both-1',  'friend',   12,   null,     null),
    ('mc-both-2',  'friend',   34,   null,     null),
    ('mc-other-1', 'stranger', 91,   null,     null),
    ('mc-other-2', 'stranger', 18,   null,     null)) as v(movie, k, score, icons, review)
  join who w on w.k = v.k;

/* what the reader is told about somebody, against what they should be */
create function pg_temp.told(p_check text, p_name text, p_want int) returns void
language plpgsql as $fn$
declare
  v jsonb := public.get_member_profile(p_name);
  -- the films of theirs the reader could open for themselves, through the row policies
  v_open int := (select count(*) from public.circuit_ratings r
                   join public.circuit_movies m on m.id = r.movie_id
                  where r.user_id = (select w.uid from who w where 'seed' || w.k = p_name)
                    and m.kind = 'movie');
begin
  if v is null then
    insert into fails values (p_check, 'no profile came back');
    return;
  end if;
  if (v->>'movies_rated')::int is distinct from p_want then
    insert into fails values (p_check, 'expected ' || p_want || ', told ' || coalesce(v->>'movies_rated', 'nothing'));
  end if;
  if (v->>'movies_rated')::int > v_open then
    insert into fails values ('E ' || substr(p_check, 3) || ': more than they could open',
                              'told ' || (v->>'movies_rated') || ', can open ' || v_open);
  end if;
end $fn$;

-- ── A. friends, sharing two circuits ──────────────────────────────────────────────────────────
-- the owner's: both-1, the unscored both-3, and the same film on the second board. Not the beer,
-- the friend's own, the old map's, the other circuit's, the one they left, or the one on no board
:be_friend
select pg_temp.told('A a friend looks at the owner', 'seedowner', 3);
:be_owner
select pg_temp.told('A the owner looks at the friend', 'seedfriend', 2);

-- ── B. not friends ────────────────────────────────────────────────────────────────────────────
:be_stranger
select pg_temp.told('B somebody who shares one circuit', 'seedowner', 1);
select pg_temp.told('B somebody who shares none', 'seedfriend', 0);

-- ── C. your own page: every circuit you are in ────────────────────────────────────────────────
select pg_temp.told('C the stranger''s own page', 'seedstranger', 2);
:be_owner
select pg_temp.told('C the owner''s own page', 'seedowner', 4);

-- ── D. kept out by the Activity setting ───────────────────────────────────────────────────────
-- the stranger's is Friends, and the owner is not one, though they share a circuit they both rate in
select pg_temp.told('D a page set to Friends, for somebody who is not one', 'seedstranger', 0);
reset role;
update public.profiles set activity_visibility = 'private' where user_id = (select uid from who where k = 'owner');
:be_friend
select pg_temp.told('D a page set to Only me, for a friend', 'seedowner', 0);
:be_owner
select pg_temp.told('D a page set to Only me, for its owner', 'seedowner', 4);
reset role;

-- ── F. who may call it, and how it runs ───────────────────────────────────────────────────────
-- ⚠️ a function with no settings has null there, and null <> anything fails nobody: hence the word
insert into fails
select 'F the function is not called or run as it was', x.is_now
  from (select 'anon ' || has_function_privilege('anon', p.oid, 'execute')
            || ', authenticated ' || has_function_privilege('authenticated', p.oid, 'execute')
            || ', service_role ' || has_function_privilege('service_role', p.oid, 'execute')
            || ', definer ' || p.prosecdef || ', ' || p.provolatile::text
            || ', ' || coalesce(array_to_string(p.proconfig, ' '), 'no search_path') as is_now
          from pg_proc p where p.oid = 'public.get_member_profile(text)'::regprocedure) x
 where x.is_now <> 'anon false, authenticated true, service_role true, definer true, v, search_path=public';

-- ── the report ────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'THE MOVIES CARD FAILED: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), E'\n  ' order by check_name) from fails);
  end if;
end $$;
select 'the movies card counts ratings: all checks passed' as result;

rollback;
