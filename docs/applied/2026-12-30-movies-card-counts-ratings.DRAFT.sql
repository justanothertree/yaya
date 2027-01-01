-- ✅ APPLIED to production 31 Dec 2026 as migration `movies_card_counts_ratings`, version
-- 20270101044038: md5(statements[1]) = 8d53279ac831ff1850cf9cf43a91fe7c, this file's body. The record is
-- supabase/migrations/20270101044038_movies_card_counts_ratings.sql, and db guards runs that one,
-- with the rollback, against supabase/tests/movies-card-counts-ratings.sql.
--
-- (as drafted, 30 Dec 2026, OPEN-DECISIONS §101; it was parked in §94. It replaces a function every
-- profile page reads.)
--
-- ⚠️ THE 🎬 MOVIES CARD HAS BEEN MISSING FROM EVERY MEMBER'S PAGE SINCE 3 NOV 2026, their own
-- included. `get_member_profile` counts `circuit_movies.ratings`, the map each review carried from
-- before a rating was a row of its own (docs/2026-09-05-a-rating-is-a-row.sql).
-- 20261103182532_the_legacy_score_blob_is_emptied emptied that map, rightly, because every score in
-- it was already in `circuit_ratings`. Its note says nothing read the map. This did. The answer has
-- been 0 for everybody since, and the page draws no card for 0.
--
-- WHAT CHANGES: one number, `movies_rated`. The function is written out whole, and everything but
-- that one statement, and the comment over it, is today's text to the character (CI compares the
-- two). The card is already in the page, so it comes back with no change to the site: "12 movies
-- rated in your shared circuits".
--
-- WHAT IT COUNTS, word by word of that sentence:
--   * rated: one row per member per review, and only the rows of the person whose page it is. A
--     rating with no score (a vibe or a note) is counted, as it is for the Critic achievement. The
--     Ratings room's own Rated numbers and the activity list count only rows with a score (§101e);
--     to do the same here, add `and r.score is not null`. The old map was looked up through the
--     Circuit people an account owns; the rows name the account, so somebody with no person on the
--     board is counted too.
--   * movies: `kind = 'movie'`, which is what the 🎬 Movies chip in the Ratings room counts. A review
--     can also be of a beer, a restaurant or a game. The query parked in §94 had no such line and
--     neither had the old count, so both would count those too (§101a). To count every kind
--     instead, delete that one line. The test, its step in db-guards.yml, the rollback and Check B
--     name it too.
--   * in your shared circuits: on the boards of circuits that you and they are both in now. On your
--     own page that is every circuit you are in. A pick you kept to yourself (no circuit), and a
--     rating left behind in a circuit somebody has since left, are on neither.
--   * a film that is on two shared boards, rated on both, counts twice. Each board holds its own row
--     with its own score, and nothing but the title says they are the same film.
--
-- ⚠️ NOBODY LEARNS ANYTHING NEW. Every row counted sits on the board of a circuit the reader is in,
-- so they can already open it (circuit_ratings_select asks movie_visible, which asks
-- circuit_is_member). `v_can` is as it was: when the owner's Activity setting keeps the reader out,
-- the number is 0, the same 0 as having rated nothing, and as sharing no circuit. A name nobody has
-- still answers null before any of this runs. There is no blocking between members on this site. The
-- one reader who could be told a number and not open the rows is a suspended member, whom the row
-- policies stop and this function does not, as it does not for the circuits' names today.
--
-- NOT HERE: `get_public_profile` and `get_demo_profile`, the pages a signed-out visitor gets. They
-- have counted `circuit_ratings` from the start, so the 3 Nov change did not reach them. They count
-- every rating of every kind, in every circuit, so a stranger is sent a different number, and the
-- page says other words beside it ("movies rated").
--
-- ⚠️ THE FUNCTION STAYS VOLATILE WITH `search_path = public`, as it is today. Tidying either is a
-- different change.
--
-- ⚠️ IT REFUSES IF THE LIVE FUNCTION IS NOT THE ONE IT WAS WRITTEN FROM. That text came from the
-- repository's 4 Nov dump, and no migration since names this function, but production was not read
-- while this was written. The comparison leaves out carriage returns, because some functions there
-- end their lines in CRLF where the dump has LF.
--
-- ── CHECK A, before applying (read-only) ─────────────────────────────────────────────────────
-- Expect: def_md5 a2befb558e4be5dd65789e456bb0f737, one row, anon false, member true. If def_md5
-- differs, stop: the draft refuses anyway, and it has to be rewritten from what production holds.
-- Keep `was` somewhere: with crlf true, the rollback gives back the same function with LF lines.
--   select md5(replace(pg_get_functiondef(p.oid), chr(13), '')) as def_md5,
--          position(chr(13) in p.prosrc) > 0 as crlf,
--          has_function_privilege('anon', p.oid, 'execute') as anon,
--          has_function_privilege('authenticated', p.oid, 'execute') as member,
--          pg_get_functiondef(p.oid) as was
--     from pg_proc p
--    where p.pronamespace = 'public'::regnamespace and p.proname = 'get_member_profile';
-- Expect legacy 0, which is the bug, and rows in the hundreds. `not_movies` is how many of them the
-- `kind` line leaves out.
--   select (select count(*) from public.circuit_movies where ratings <> '{}'::jsonb) as legacy,
--          count(*) as ratings, count(*) filter (where mv.kind <> 'movie') as not_movies,
--          count(*) filter (where mv.group_id is null) as in_no_circuit
--     from public.circuit_ratings r join public.circuit_movies mv on mv.id = r.movie_id;
--
-- ── CHECK B, after applying (read-only) ──────────────────────────────────────────────────────
-- Expect: the first query of Check A again, with def_md5 f802bc08e081ac3951c0fb929f2126cd,
-- crlf false, anon false, member true. No member is simulated in production: what each person is
-- told is asked in CI's database. Then, signed in, open your own page: the Movies card is there.
--
-- UNDO: docs/2026-12-30-movies-card-counts-ratings.ROLLBACK.sql. It puts the 0 back.
--
-- WHEN IT IS APPLIED, these stop being true: the comment over `hasRated` in src/sections/Profile.tsx
-- ("IS 0 FOR EVERY MEMBER"), the one over 'about ratings' in Profile.reads.test.tsx, and §94's
-- "Parked, because it needs SQL".

do $guard$
declare
  v_def text := replace(pg_get_functiondef('public.get_member_profile(text)'::regprocedure), chr(13), '');
begin
  if v_def ~ 'public\.circuit_ratings' then
    raise exception 'get_member_profile already counts circuit_ratings';
  end if;
  if md5(v_def) <> 'a2befb558e4be5dd65789e456bb0f737' then
    raise exception 'get_member_profile is not the text this was written against: %', md5(v_def);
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
    and mv.group_id in (
      select cg.id from public.circuit_groups cg
      where exists (select 1 from public.circuit_group_members m
                    where m.group_id = cg.id and m.user_id = v_viewer)
        and exists (select 1 from public.circuit_group_members m
                    where m.group_id = cg.id and m.user_id = v_target));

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

-- as they are today. `revoke … from public` does not cover anon here (CLAUDE.md §3)
revoke all on function public.get_member_profile(text) from public, anon;
grant execute on function public.get_member_profile(text) to authenticated, service_role;
