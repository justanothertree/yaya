-- The way back from docs/applied/2026-12-30-movies-card-counts-ratings.DRAFT.sql (applied 31 Dec 2026
-- as `movies_card_counts_ratings`; this is not): get_member_profile to the text it had before it,
-- exactly. db-guards.yml runs this after the migration and requires the function's
-- `pg_get_functiondef` md5 to be what it was, so the way back is a tested one. It edits the live
-- text, and refuses if that is not the migration's.
--
-- ⚠️ ROLLING BACK PUTS THE BUG BACK: the count is 0 for every member and the 🎬 Movies card goes from
-- every member's page. Nothing is lost by it, because the draft writes no rows.

do $mig$
declare
  v_src text := pg_get_functiondef('public.get_member_profile(text)'::regprocedure);
  v_out text;
begin
  v_out := replace(v_src, $new$  /* ⚠️ THE ROWS, NOT `circuit_movies.ratings`. That map is from before a rating was a row. It was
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
                    where m.group_id = cg.id and m.user_id = v_target));$new$, $old$  select case when v_can then count(*)::int else 0 end into v_movies
  from public.circuit_movies mv
  where mv.group_id in (
      select cg.id from public.circuit_groups cg
      where exists (select 1 from public.circuit_group_members m
                    where m.group_id = cg.id and m.user_id = v_viewer)
        and exists (select 1 from public.circuit_group_members m
                    where m.group_id = cg.id and m.user_id = v_target))
    and exists (select 1 from public.circuit_people cp
                where cp.owner_user_id = v_target and mv.ratings ? cp.id);$old$);
  if v_out = v_src then
    raise exception 'get_member_profile: the draft''s count was not found';
  end if;
  if md5(v_out) <> 'a2befb558e4be5dd65789e456bb0f737' then
    raise exception 'get_member_profile would not be the text it was before the draft: %', md5(v_out);
  end if;
  execute v_out;
end
$mig$;
