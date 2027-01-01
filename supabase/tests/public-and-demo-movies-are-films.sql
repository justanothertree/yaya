-- The signed-out Movies card counts films (docs/2027-01-01-public-and-demo-movies-are-films.DRAFT.sql),
-- asked of get_public_profile and get_demo_profile as a visitor with no session.
--
-- ⛔ NEEDS THE DRAFT LOADED FIRST. Without it this goes red, for the count that includes every kind;
-- db-guards.yml asks it that question first, so a pass afterwards means something. It runs only
-- where a throwaway database has been built from the baseline and seed, and it rolls back. NEVER
-- against production: it writes.
--
-- WHAT IT ASKS:
--   A  a published page: films only, including a rating with no score, a film on no board, and a
--      film on a board its owner is not in. Not a beer, and not somebody else's rating.
--   B  the demo page, once the published owner is the demo: the same films
--   C  a name nobody has, and a member whose page is not published, still answer null
--   D  who may call each function, and how it runs, are as they were
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
grant select, insert on fails to anon, authenticated;

-- ── 0. the fixtures are who they are said to be ───────────────────────────────────────────────
do $$
begin
  if (select string_agg(p.username::text || ' ' || p.public_page::text || ' ' || coalesce(p.is_demo, false)::text,
                        ', ' order by p.user_id)
        from public.profiles p
       where p.user_id in (
         '00000000-0000-4000-a000-000000000001',
         '00000000-0000-4000-a000-000000000002',
         '00000000-0000-4000-a000-000000000003'))
     is distinct from 'seedowner true false, seedfriend false false, seedstranger false false' then
    raise exception 'PUBLIC MOVIES FIXTURE: the three seeded members are not there with their seeded settings';
  end if;
  if not public.may_publish_a_page('00000000-0000-4000-a000-000000000001') then
    raise exception 'PUBLIC MOVIES FIXTURE: the seeded owner cannot publish a page';
  end if;
  if exists (select 1 from public.circuit_ratings) then
    raise exception 'PUBLIC MOVIES FIXTURE: somebody has rated something already';
  end if;
end $$;

insert into public.circuit_groups (id, name, created_by) values
  ('00000000-0000-4000-b000-0000000000f1', 'Owner is not in this one',
   '00000000-0000-4000-a000-000000000002');
insert into public.circuit_group_members (group_id, user_id) values
  ('00000000-0000-4000-b000-0000000000f1', '00000000-0000-4000-a000-000000000002');

insert into public.circuit_movies (id, title, kind, ratings, group_id) values
  ('pm-film-1', 'A film they scored', 'movie', '{}', '00000000-0000-4000-b000-000000000001'),
  ('pm-film-2', 'A vibe and no score', 'movie', '{}', '00000000-0000-4000-b000-000000000001'),
  ('pm-beer-1', 'A beer', 'beer', '{}', '00000000-0000-4000-b000-000000000001'),
  ('pm-film-3', 'A film on no board', 'movie', '{}', null),
  ('pm-film-4', 'A film on a board they left', 'movie', '{}', '00000000-0000-4000-b000-0000000000f1'),
  ('pm-film-5', 'The friend''s film', 'movie', '{}', '00000000-0000-4000-b000-000000000001');

insert into public.circuit_ratings (movie_id, user_id, score, icons, review) values
  ('pm-film-1', '00000000-0000-4000-a000-000000000001', 81, '["🍿"]', '{"note":"good"}'),
  ('pm-film-2', '00000000-0000-4000-a000-000000000001', null, '["🔥"]', null),
  ('pm-beer-1', '00000000-0000-4000-a000-000000000001', 64, null, null),
  ('pm-film-3', '00000000-0000-4000-a000-000000000001', 70, null, null),
  ('pm-film-4', '00000000-0000-4000-a000-000000000001', 55, null, null),
  ('pm-film-5', '00000000-0000-4000-a000-000000000002', 12, null, null);

-- a visitor with no session
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

-- ── A. a published page ───────────────────────────────────────────────────────────────────────
-- four films: the scored one, the unscored one, the one on no board, and the one on a board they
-- are not in. Not the beer, and not the friend's film. Today's functions answer 5.
do $$
declare
  v jsonb := public.get_public_profile('seedowner');
begin
  if v is null then
    insert into fails values ('A a published page', 'no profile came back');
  elsif (v->>'movies_rated')::int is distinct from 4 then
    insert into fails values ('A a published page',
      'expected 4, told ' || coalesce(v->>'movies_rated', 'nothing'));
  end if;
end $$;

-- ── C. the same null as today ─────────────────────────────────────────────────────────────────
do $$
begin
  if public.get_public_profile('nobody-by-this-name') is not null then
    insert into fails values ('C a name nobody has', 'a profile came back');
  end if;
  if public.get_public_profile('seedfriend') is not null then
    insert into fails values ('C a page that is not published', 'a profile came back');
  end if;
  if public.get_demo_profile() is not null then
    insert into fails values ('C nobody is the demo yet', 'a profile came back');
  end if;
end $$;

reset role;

-- ── B. the demo page ──────────────────────────────────────────────────────────────────────────
update public.profiles
   set is_demo = true
 where user_id = '00000000-0000-4000-a000-000000000001';

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

do $$
declare
  v jsonb := public.get_demo_profile();
  p jsonb := public.get_public_profile('seedowner');
begin
  if v is null then
    insert into fails values ('B the demo page', 'no profile came back');
  elsif (v->>'movies_rated')::int is distinct from 4 then
    insert into fails values ('B the demo page',
      'expected 4, told ' || coalesce(v->>'movies_rated', 'nothing'));
  end if;
  if p is not null and v is not null
     and (p->>'movies_rated') is distinct from (v->>'movies_rated') then
    insert into fails values ('B the demo matches the public page',
      'public ' || coalesce(p->>'movies_rated', 'nothing')
      || ', demo ' || coalesce(v->>'movies_rated', 'nothing'));
  end if;
end $$;

reset role;

-- ── D. who may call them, and how they run ────────────────────────────────────────────────────
insert into fails
select 'D get_public_profile is not called or run as it was', x.is_now
  from (select 'anon ' || has_function_privilege('anon', p.oid, 'execute')
            || ', authenticated ' || has_function_privilege('authenticated', p.oid, 'execute')
            || ', service_role ' || has_function_privilege('service_role', p.oid, 'execute')
            || ', definer ' || p.prosecdef || ', ' || p.provolatile::text
            || ', ' || coalesce(array_to_string(p.proconfig, ' '), 'no search_path') as is_now
          from pg_proc p where p.oid = 'public.get_public_profile(text)'::regprocedure) x
 where x.is_now <> 'anon true, authenticated true, service_role true, definer true, s, search_path=public, pg_temp';

insert into fails
select 'D get_demo_profile is not called or run as it was', x.is_now
  from (select 'anon ' || has_function_privilege('anon', p.oid, 'execute')
            || ', authenticated ' || has_function_privilege('authenticated', p.oid, 'execute')
            || ', service_role ' || has_function_privilege('service_role', p.oid, 'execute')
            || ', definer ' || p.prosecdef || ', ' || p.provolatile::text
            || ', ' || coalesce(array_to_string(p.proconfig, ' '), 'no search_path') as is_now
          from pg_proc p where p.oid = 'public.get_demo_profile()'::regprocedure) x
 where x.is_now <> 'anon true, authenticated true, service_role true, definer true, s, search_path=public, pg_temp';

-- ── the report ────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'PUBLIC MOVIES FAILED: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), E'\n  ' order by check_name) from fails);
  end if;
end $$;
select 'the public and demo Movies cards count films: all checks passed' as result;

rollback;
