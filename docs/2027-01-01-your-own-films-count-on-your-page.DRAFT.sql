-- ⏸ DRAFT, NOT APPLIED. 1 Jan 2027. Applying it to production needs Evan's yes: it replaces the
-- function every member's page reads. CI loads it into its throwaway database and asks it there
-- (supabase/tests/your-own-films-count.sql, run by db-guards.yml), with its rollback
-- (docs/2027-01-01-your-own-films-count-on-your-page.ROLLBACK.sql).
--
-- ⚠️ RUN IT WHOLE, IN ONE TRANSACTION (apply_migration, or psql -1).
--
-- THE GAP. The 🎬 Movies card counts films on the boards of circuits you and the page's owner are both
-- in. Since a member in no circuit can add a title and rate it (OPEN-DECISIONS §113), somebody can
-- have rated films and be told of none of them, on their own page: no count, and so no card.
--
-- WHAT CHANGES: one condition in `get_member_profile`. On your OWN page, every film you have rated
-- counts, whether or not it is in a circuit of yours. Everything else is today's text to the
-- character (CI compares the two). No table, policy or grant is touched, and no row is written.
--
-- ⚠️ NOBODY ELSE IS TOLD, AND THAT IS THE RULE THIS IS WRITTEN ROUND. On anybody else's page, and
-- for anybody else looking at yours, every number is what it is today: a friend, a circuit mate, a
-- stranger and the admin alike. A friend told "5 movies" who can open 3 of them has been told that
-- there are 2 they have not been shown. CI asks six people for six pages, with this and without it,
-- and only the number on your own page may differ.
--
-- WHAT IT COUNTS, on your own page:
--   * every film you have rated: in circuits you are in, as today, in no circuit ("Just me"), and in
--     a circuit you have left. You can still open that one, and Ratings still lists it, so the card
--     agrees with that page. To leave it out, as today, make the new condition
--     `(v_target = v_viewer and mv.group_id is null)`; the page could then not say just "movies rated"
--   * a film with a vibe and no score, as it does for a circuit's (§101e)
--   * not a beer, a TV show, a game or anything else that is not filed as a film
--   * a title you move from "Just me" into your circuit once, before and after
--
-- THE PAGE needs no change to draw the card: it draws one for any number over 0, circuits or none.
-- ⚠️ ITS WORDS MUST CHANGE WITH THIS. On your own page it says "movies rated in your circuits", which
-- is exactly what today's function counts, and stops being so when this is applied. See the list below.
--
-- WHAT ELSE COUNTS RATINGS, read on 1 Jan 2027 and not changed here:
--   * `get_public_profile` and `get_demo_profile` count every rating a person has, those in no circuit
--     included, for anybody who opens a published page signed out.
--     docs/2027-01-01-public-and-demo-movies-are-films.DRAFT.sql makes them count films and keeps
--     that. It replaces those two functions and this replaces another one, so either may go first
--   * `list_achievements` counts every rating too, those in no circuit included, and sends the count
--     to anybody the page's Activity setting lets in
--
-- ⚠️ IT REFUSES IF THE LIVE FUNCTION IS NOT THE ONE IT WAS WRITTEN FROM, which is what production's
-- 20270101044038_movies_card_counts_ratings left, and a second run refuses too. The comparison
-- leaves out carriage returns.
--
-- ── CHECK A, before applying (read-only) ─────────────────────────────────────────────────────
-- Expect def_md5 f802bc08e081ac3951c0fb929f2126cd, crlf false, anon false, member true. If the md5
-- differs, stop.
--   select md5(replace(pg_get_functiondef(p.oid), chr(13), '')) as def_md5,
--          position(chr(13) in p.prosrc) > 0 as crlf,
--          has_function_privilege('anon', p.oid, 'execute') as anon,
--          has_function_privilege('authenticated', p.oid, 'execute') as member
--     from pg_proc p where p.oid = 'public.get_member_profile(text)'::regprocedure;
-- And how many people's own number goes up, and by how much in all. On 1 Jan 2027 it was 0 and 0:
-- nobody had rated a film in no circuit, or in one they had left.
--   select count(distinct r.user_id) as people, count(*) as films
--     from public.circuit_ratings r join public.circuit_movies mv on mv.id = r.movie_id
--    where mv.kind = 'movie'
--      and not exists (select 1 from public.circuit_group_members m
--                      where m.group_id = mv.group_id and m.user_id = r.user_id);
--
-- ── CHECK B, after applying (read-only) ──────────────────────────────────────────────────────
-- Expect the first query of Check A again, with def_md5 b5b86b781f1007219c2d40e72ba8e4c9 and the rest
-- the same. Then, signed in as somebody who has rated a "Just me" film, open your own page: the
-- Movies card counts it, and says "movies rated" with nothing after it. Open a friend's page: it says
-- what it said.
--
-- UNDO: docs/2027-01-01-your-own-films-count-on-your-page.ROLLBACK.sql. It puts today's function back.
-- To go further back, to before §101, undo this first:
-- docs/2026-12-30-movies-card-counts-ratings.ROLLBACK.sql refuses a function it does not know.
--
-- WHEN IT IS APPLIED, for the change that records it, which should go live straight after:
--   * ⚠️ THE WORDS. In src/sections/Profile.tsx the Movies card's own-page words, " in your circuits",
--     come out, and the comment beside them changes. 'says "in your circuits" on your own page' in
--     Profile.reads.test.tsx then wants "movies rated" and no more
--   * db-guards.yml's "Feed and new members" step pins get_member_profile's md5 as production's, and
--     wants this one loaded and pinned there, and its rollback at the end
--   * supabase/tests/movies-card-counts-ratings.sql asks the migration before this one, and its step
--     loads that one by name, so it stays as it is. Against this it says 6 on the owner's own page
--     where it wants 4: the film in no circuit, and the one in a circuit they have left
--   * in src/sections/Profile.tsx three comments say "§113's": over `leftOut`, over `hasRated` and
--     beside the card. So do two in Profile.reads.test.tsx. The one over `leftOut` also says that
--     get_member_profile does not count every film you have rated, and on your own page it then does

do $guard$
declare
  v_md5 text := md5(replace(pg_get_functiondef('public.get_member_profile(text)'::regprocedure), chr(13), ''));
begin
  if v_md5 = 'b5b86b781f1007219c2d40e72ba8e4c9' then
    raise exception 'get_member_profile already counts every film of yours on your own page';
  end if;
  if v_md5 <> 'f802bc08e081ac3951c0fb929f2126cd' then
    raise exception 'get_member_profile is not the text this was written against: %', v_md5;
  end if;
end
$guard$;

create or replace function public.get_member_profile(p_username text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_viewer uuid := auth.uid();
  v_target uuid;
  v_first text;
  v_username text;
  v_since date;
  v_tier public.visibility_tier;
  v_snake jsonb;
  v_groups jsonb;
  v_movies int;
  v_friend text;
  v_can boolean;
  v_look_theme text;
  v_look_palette jsonb;
  v_look_flair text;
  v_look_backdrop text;
  v_me_snake jsonb;
begin
  if v_viewer is null then raise exception 'not authenticated'; end if;

  select p.user_id, p.username::text, p.first_name, p.created_at::date, p.activity_visibility,
         p.look_theme, p.look_palette, p.look_flair, p.look_backdrop
    into v_target, v_username, v_first, v_since, v_tier,
         v_look_theme, v_look_palette, v_look_flair, v_look_backdrop
  from public.profiles p
  where lower(p.username) = lower(p_username) and coalesce(p.suspended, false) = false;
  if v_target is null then return null; end if;

  select case
           when f.status = 'accepted' then 'friends'
           when f.requested_by = v_viewer then 'pending_out'
           else 'pending_in'
         end into v_friend
  from public.friendships f
  where f.user_a = least(v_viewer, v_target) and f.user_b = greatest(v_viewer, v_target);

  v_can := public.can_see_item(v_target, v_tier, 'profile_activity', v_target::text);

  select coalesce(jsonb_agg(g order by g->>'name'), '[]'::jsonb) into v_groups
  from (
    select jsonb_build_object(
      'name', cg.name,
      'people', coalesce((
        select jsonb_agg(cp.name order by cp.name)
        from public.circuit_people cp
        join public.circuit_person_groups cpg on cpg.person_id = cp.id and cpg.group_id = cg.id
        where cp.owner_user_id = v_target
      ), '[]'::jsonb)
    ) as g
    from public.circuit_groups cg
    where v_can
      and exists (select 1 from public.circuit_group_members m
                  where m.group_id = cg.id and m.user_id = v_viewer)
      and exists (select 1 from public.circuit_group_members m
                  where m.group_id = cg.id and m.user_id = v_target)
  ) s;

  /* ⚠️ THE ROWS, NOT `circuit_movies.ratings`. That map is from before a rating was a row. It was
     emptied on 3 Nov 2026, and counting it answered 0 for everybody from then on.
     Only this member's own, only films (a review can be of a beer), and only on the boards of
     circuits both people are in now, where the reader can already open every one of them. */
  select case when v_can then count(*)::int else 0 end into v_movies
  from public.circuit_ratings r
  join public.circuit_movies mv on mv.id = r.movie_id
  where r.user_id = v_target
    and mv.kind = 'movie'
    and (mv.group_id in (
      select cg.id from public.circuit_groups cg
      where exists (select 1 from public.circuit_group_members m
                    where m.group_id = cg.id and m.user_id = v_viewer)
        and exists (select 1 from public.circuit_group_members m
                    where m.group_id = cg.id and m.user_id = v_target))
      /* ⚠️ AND ON YOUR OWN PAGE, EVERY FILM YOU HAVE RATED, in no circuit or in one you have left: you
         can open them all. Only there: a number that counted those for anybody else would say that
         there are films they have not been shown. */
      or v_target = v_viewer);

  if v_can then
    select to_jsonb(t) into v_snake
    from (
      select sh.score, sh.game_mode, sh.created_at::date as achieved
      from public.score_history sh
      join public.player_registry pr on pr.id = sh.player_id
      where pr.user_id = v_target
      order by sh.score desc limit 1
    ) t;
  end if;

  -- the viewer's own best, for head-to-head. Not gated: it's their own score.
  select to_jsonb(t) into v_me_snake
  from (
    select sh.score
    from public.score_history sh
    join public.player_registry pr on pr.id = sh.player_id
    where pr.user_id = v_viewer
    order by sh.score desc limit 1
  ) t;

  return jsonb_build_object(
    'username', v_username,
    'first_name', v_first,
    'member_since', v_since,
    'is_me', v_target = v_viewer,
    'friend_status', v_friend,
    'shared_circuits', v_groups,
    'movies_rated', v_movies,
    'snake_best', v_snake,
    'viewer_snake_best', v_me_snake,
    'activity_visibility', v_tier,
    /* the layout its owner chose. Deliberately NOT inside `look`: a visitor may switch a
       look off, and the arrangement of the page is not a skin offered to them. */
    'page', (select pl.page_style from public.profiles pl where pl.user_id = v_target),
    'look', jsonb_build_object(
      'theme', v_look_theme,
      'palette', v_look_palette,
      'flair', v_look_flair,
      'backdrop', v_look_backdrop
    )
  );
end;
$function$;

-- what is there now: this function and no other text, and who may call it is who could before
do $check$
declare
  v_fn oid := 'public.get_member_profile(text)'::regprocedure;
  v_md5 text := md5(replace(pg_get_functiondef(v_fn), chr(13), ''));
begin
  if v_md5 <> 'b5b86b781f1007219c2d40e72ba8e4c9' then
    raise exception 'get_member_profile came out as %, not the text this was tested as', v_md5;
  end if;
  if has_function_privilege('anon', v_fn, 'execute') then
    raise exception 'get_member_profile can be called signed out';
  end if;
  if not has_function_privilege('authenticated', v_fn, 'execute') then
    raise exception 'get_member_profile cannot be called by a member';
  end if;
end
$check$;
