-- ✅ APPLIED to production 31 Dec 2026 at 11:40 PM EST as migration `movies_card_counts_ratings`, version
-- 20270101044038. Production recorded md5(statements[1]) = 8d53279ac831ff1850cf9cf43a91fe7c,
-- this file's body byte for byte. Evan, 31 Dec 2026: "You have my yes to apply the SQL from #635 to
-- production once #635 is merged and main is green. This approval covers only that one file."
--
-- The 🎬 Movies card on a member's page counts ratings again (OPEN-DECISIONS §101). The reasoning is
-- in docs/applied/2026-12-30-movies-card-counts-ratings.DRAFT.sql; the way back is
-- docs/2026-12-30-movies-card-counts-ratings.ROLLBACK.sql, which db guards runs.
--
-- Read just before it: get_member_profile was the text the draft was written from, to the character
-- (def_md5 a2befb558e4be5dd65789e456bb0f737). After: def_md5 f802bc08e081ac3951c0fb929f2126cd, which
-- is what CI gets. The owner, the grants (not anon), the security, the search path, the 103 policies and
-- the 536 ratings are as they were. No row was written.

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
