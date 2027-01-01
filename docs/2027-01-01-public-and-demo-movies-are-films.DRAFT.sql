-- ⏸ DRAFT, NOT APPLIED. 1 Jan 2027. Applying it to production needs Evan's yes: it replaces the
-- two functions a signed-out visitor's profile page reads. CI loads it into its throwaway database
-- and asks it there (supabase/tests/public-and-demo-movies-are-films.sql, run by db-guards.yml),
-- with its rollback (docs/2027-01-01-public-and-demo-movies-are-films.ROLLBACK.sql). The reasoning
-- is OPEN-DECISIONS §108.
--
-- ⚠️ RUN IT WHOLE, IN ONE TRANSACTION (apply_migration, or psql -1). With half of it applied, both
-- this file and the rollback would refuse.
--
-- The signed-in Movies card already counts films (`kind = 'movie'`) on circuits the viewer and the
-- page owner both belong to: production migration 20270101044038, `movies_card_counts_ratings`.
-- That is recorded in OPEN-DECISIONS §101 and is not changed here. This draft is the leftover in
-- §101d: `get_public_profile` and `get_demo_profile` still `count(*)` every
-- `circuit_ratings` row for that user — every kind, every circuit.
--
-- Measured on production, 1 Jan 2027: 536 ratings, 505 films, 31 of other kinds. The one page a
-- stranger can open is `evan`, which is also the demo: 105 ratings, 83 of them films. A stranger is
-- shown the larger number beside the words "movies rated".
--
-- WHAT CHANGES: one subquery in each function. Everything else is today's text to the character
-- (CI compares the two). The page already prints `movies_rated`, so the card's number changes with
-- no further site change; the grammar beside it is a separate line in `src/sections/Profile.tsx`.
--
-- WHAT IT COUNTS:
--   * films: `kind = 'movie'`, the same line the signed-in function uses, and what the 🎬 Movies
--     chip in the Ratings room counts. A beer, a restaurant or a game is not in the number.
--   * every film that person has rated, on every board. A stranger shares no circuit, so the
--     signed-in "in your shared circuits" clause cannot apply; the signed-out card already says
--     "movies rated" and not "in your shared circuits".
--   * a rating with no score still counts, as it does for a member (§101e).
--   * the same film on two boards still counts twice (§101c).
--
-- ⚠️ NOBODY LEARNS WHETHER A NAME EXISTS. A name nobody has and a page that is not published still
-- answer null through the same path. Who may call each function, and how it runs, stay as they are.
--
-- ⚠️ THE FUNCTIONS STAY STABLE WITH `search_path = public, pg_temp`, as they are today.
--
-- ⚠️ IT REFUSES IF EITHER LIVE FUNCTION IS NOT THE ONE IT WAS WRITTEN FROM. Production was read
-- on 1 Jan 2027; the 4 Nov dump holds the same two definitions, to the character. The comparison
-- leaves out carriage returns.
--
-- ── CHECK A, before applying (read-only) ─────────────────────────────────────────────────────
-- Expect: public def_md5 a25916d4070350d1e55eab919f25f9b9, demo def_md5
-- 45ca4edbf0e7c82ac90b1802684ccf16, both anon true and member true. If either md5 differs, stop.
--   select p.proname,
--          md5(replace(pg_get_functiondef(p.oid), chr(13), '')) as def_md5,
--          position(chr(13) in p.prosrc) > 0 as crlf,
--          has_function_privilege('anon', p.oid, 'execute') as anon,
--          has_function_privilege('authenticated', p.oid, 'execute') as member
--     from pg_proc p
--    where p.pronamespace = 'public'::regnamespace
--      and p.proname in ('get_public_profile', 'get_demo_profile')
--    order by p.proname;
-- Expect 536 ratings, 31 not films. And the one published page, with 105 and 83:
--   select count(*) as ratings, count(*) filter (where mv.kind <> 'movie') as not_movies
--     from public.circuit_ratings r join public.circuit_movies mv on mv.id = r.movie_id;
--   select p.username::text,
--          count(*) as all_ratings,
--          count(*) filter (where mv.kind = 'movie') as films
--     from public.profiles p
--     join public.circuit_ratings r on r.user_id = p.user_id
--     join public.circuit_movies mv on mv.id = r.movie_id
--    where p.public_page and public.may_publish_a_page(p.user_id)
--    group by p.username
--    order by p.username;
--
-- ── CHECK B, after applying (read-only) ──────────────────────────────────────────────────────
-- Expect: the first query of Check A again, with public def_md5 c12025e71d4ec233ff227aa069200d2b
-- and demo def_md5 654c603ea01565b63d2c40f16062368b, crlf false, anon true, member true. Then,
-- signed out, open a published page: the Movies card's number is that person's films, not every
-- rating.
--
-- UNDO: docs/2027-01-01-public-and-demo-movies-are-films.ROLLBACK.sql. It puts every-kind counts
-- back.
--
-- WHEN IT IS APPLIED, these stop being true, and are for the change that records it: in
-- src/sections/Profile.tsx, the three comments that say a stranger's `movies_rated` is every rating
-- (over StrangerNote, over `ratingsKnown`, and beside the card); and in Profile.reads.test.tsx, the
-- two that say the same.

do $guard$
declare
  v_public text := replace(pg_get_functiondef('public.get_public_profile(text)'::regprocedure), chr(13), '');
  v_demo text := replace(pg_get_functiondef('public.get_demo_profile()'::regprocedure), chr(13), '');
begin
  if v_public ~ 'public\.circuit_movies' then
    raise exception 'get_public_profile already counts circuit_movies';
  end if;
  if v_demo ~ 'public\.circuit_movies' then
    raise exception 'get_demo_profile already counts circuit_movies';
  end if;
  if md5(v_public) <> 'a25916d4070350d1e55eab919f25f9b9' then
    raise exception 'get_public_profile is not the text this was written against: %', md5(v_public);
  end if;
  if md5(v_demo) <> '45ca4edbf0e7c82ac90b1802684ccf16' then
    raise exception 'get_demo_profile is not the text this was written against: %', md5(v_demo);
  end if;
end
$guard$;

create or replace function public.get_public_profile(p_username text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_user  uuid;
  v_name  text;
  v_first text;
  v_since text;
begin
  /* ⚠️ ONE LOOKUP, and every way of failing it leaves v_user null and returns the same thing.
     No separate "no such member" branch, because the difference between "not here" and "here
     but not public" is precisely what an anonymous caller must not be able to measure. */
  if p_username is null or length(p_username) > 64 then
    return null;
  end if;

  select p.user_id, p.username::text, p.first_name, to_char(p.created_at, 'YYYY-MM-DD')
    into v_user, v_name, v_first, v_since
    from public.profiles p
   where lower(p.username::text) = lower(p_username)
     and p.public_page
     and public.may_publish_a_page(p.user_id)
     and coalesce(p.suspended, false) = false
   limit 1;

  if v_user is null then
    return null;
  end if;

  return jsonb_build_object(
    'username', v_name,
    'first_name', v_first,
    'member_since', v_since,
    'is_me', false,
    /* a stranger has no relationship, and saying so is not the same as leaving it out */
    'friend_status', null,
    'shared_circuits', '[]'::jsonb,
    /* films only, as get_member_profile counts them. A stranger shares no circuit, so this is
       every film they have rated, on every board. */
    'movies_rated', (
      select count(*)
        from public.circuit_ratings r
        join public.circuit_movies mv on mv.id = r.movie_id
       where r.user_id = v_user
         and mv.kind = 'movie'
    ),
    'snake_best', (
      select jsonb_build_object('score', l.score, 'game_mode', l.game_mode,
                                'achieved', to_char(l.created_at, 'YYYY-MM-DD'))
        from public.leaderboard l
        join public.player_registry reg on reg.id = l.player_id
       where reg.user_id = v_user
       order by l.score desc
       limit 1
    ),
    /* ⚠️ 'private', exactly as the demo reports it, and NOT the owner's real setting.
       Activity is a separate feed with its own gate (get_member_activity, which already returns
       a stranger the items without the circuit NAME — see 2026-08-21-member-activity-detail).
       Wiring it to an anonymous caller is a second decision and gets its own migration; until
       then this says the true thing about what THIS payload carries, which is no activity. */
    'activity_visibility', 'private',
    /* the layout its owner chose. Deliberately NOT inside `look`: a visitor may switch a
       look off, and the arrangement of the page is not a skin offered to them. */
    'page', (select pl.page_style from public.profiles pl where pl.user_id = v_user),
    'look', (
      select jsonb_build_object('theme', pl.look_theme, 'palette', pl.look_palette,
                                'flair', pl.look_flair, 'backdrop', pl.look_backdrop)
        from public.profiles pl where pl.user_id = v_user
    ),
    'blocks', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'block_type', b.block_type, 'position', b.position,
               'size', b.size, 'config', b.config, 'visibility', b.visibility
             ) order by b.position)
        from public.profile_blocks b
       where b.user_id = v_user
         /* ⚠️ CLAMPED, NOT COMPARED. `b.visibility = 'public'` served a row at the level its
            owner once chose, regardless of whether they may still choose it -- and this is the
            one door that opens onto the open web, so it is the door where that matters most.
            can_see() was taught the ceiling first and does not help here: this function never
            calls it. */
         and least(b.visibility, public.visibility_ceiling(b.user_id)) = 'public'
    ), '[]'::jsonb)
  );
end
$function$;

create or replace function public.get_demo_profile()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_user uuid;
  v_name text;
  v_first text;
  v_since text;
begin
  /* ⚠️ THE SAME CHECKS AS get_public_profile, WHICH THIS USED TO SKIP ENTIRELY. This serves a
     REAL member's page to anonymous visitors -- it is not fabricated data -- so it has to meet
     every condition the ordinary public door meets: the owner has published a page, the owner is
     still allowed to publish one, and each block is clamped to the owner's ceiling rather than
     served at the level it was once given. `is_demo` is additionally pinned to the admin's row
     by a trigger, so this cannot start serving somebody else's page. */
  select p.user_id, p.username::text, p.first_name, to_char(p.created_at, 'YYYY-MM-DD')
    into v_user, v_name, v_first, v_since
    from public.profiles p
   where p.is_demo
     and p.public_page
     and public.may_publish_a_page(p.user_id)
     and coalesce(p.suspended, false) = false
   limit 1;

  -- nobody has volunteered: the app shows its ordinary signed-out page
  if v_user is null then
    return null;
  end if;

  return jsonb_build_object(
    'username', v_name,
    'first_name', v_first,
    'member_since', v_since,
    'is_me', false,
    'friend_status', null,
    'shared_circuits', '[]'::jsonb,
    /* films only, as get_member_profile counts them. A stranger shares no circuit, so this is
       every film they have rated, on every board. */
    'movies_rated', (
      select count(*)
        from public.circuit_ratings r
        join public.circuit_movies mv on mv.id = r.movie_id
       where r.user_id = v_user
         and mv.kind = 'movie'
    ),
    'snake_best', (
      select jsonb_build_object('score', l.score, 'game_mode', l.game_mode,
                                'achieved', to_char(l.created_at, 'YYYY-MM-DD'))
        from public.leaderboard l
        join public.player_registry reg on reg.id = l.player_id
       where reg.user_id = v_user
       order by l.score desc
       limit 1
    ),
    'activity_visibility', 'private',
    /* the layout its owner chose. Deliberately NOT inside `look`: a visitor may switch a
       look off, and the arrangement of the page is not a skin offered to them. */
    'page', (select pl.page_style from public.profiles pl where pl.user_id = v_user),
    /* the columns are look_theme / look_palette / look_flair / look_backdrop — checked against
       get_member_profile rather than guessed, because a wrong name here is a function that
       creates cleanly and fails on the first visitor */
    'look', (
      select jsonb_build_object('theme', pl.look_theme, 'palette', pl.look_palette,
                                'flair', pl.look_flair, 'backdrop', pl.look_backdrop)
        from public.profiles pl where pl.user_id = v_user
    ),
    'blocks', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'block_type', b.block_type, 'position', b.position,
               'size', b.size, 'config', b.config, 'visibility', b.visibility
             ) order by b.position)
        from public.profile_blocks b
       where b.user_id = v_user
         and least(b.visibility, public.visibility_ceiling(b.user_id)) = 'public'
    ), '[]'::jsonb)
  );
end
$function$;

-- as they are today. `revoke … from public` does not cover anon here (CLAUDE.md §3)
revoke all on function public.get_public_profile(text) from public;
grant execute on function public.get_public_profile(text) to anon, authenticated, service_role;
revoke all on function public.get_demo_profile() from public;
grant execute on function public.get_demo_profile() to anon, authenticated, service_role;
