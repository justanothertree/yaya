-- The way back from docs/2027-01-01-public-and-demo-movies-are-films.DRAFT.sql: get_public_profile
-- and get_demo_profile to the text they had before it, exactly. db-guards.yml runs this after the
-- draft and requires each function's `pg_get_functiondef` md5 to be what it was, so the way back is
-- a tested one. It edits the live text, and refuses if that is not the draft's.
--
-- ⚠️ ROLLING BACK PUTS THE BUG BACK: a stranger is shown every rating of every kind beside the
-- words "movies rated". Nothing is lost by it, because the draft writes no rows.

do $mig$
declare
  v_src text;
  v_out text;
  v_new text := $new$    /* films only, as get_member_profile counts them. A stranger shares no circuit, so this is
       every film they have rated, on every board. */
    'movies_rated', (
      select count(*)
        from public.circuit_ratings r
        join public.circuit_movies mv on mv.id = r.movie_id
       where r.user_id = v_user
         and mv.kind = 'movie'
    ),$new$;
  v_old text := $old$    'movies_rated', (
      select count(*) from public.circuit_ratings r where r.user_id = v_user
    ),$old$;
begin
  v_src := pg_get_functiondef('public.get_public_profile(text)'::regprocedure);
  v_out := replace(v_src, v_new, v_old);
  if v_out = v_src then
    raise exception 'get_public_profile: the draft''s count was not found';
  end if;
  if md5(replace(v_out, chr(13), '')) <> 'a25916d4070350d1e55eab919f25f9b9' then
    raise exception 'get_public_profile would not be the text it was before the draft: %',
      md5(replace(v_out, chr(13), ''));
  end if;
  execute v_out;

  v_src := pg_get_functiondef('public.get_demo_profile()'::regprocedure);
  v_out := replace(v_src, v_new, v_old);
  if v_out = v_src then
    raise exception 'get_demo_profile: the draft''s count was not found';
  end if;
  if md5(replace(v_out, chr(13), '')) <> '45ca4edbf0e7c82ac90b1802684ccf16' then
    raise exception 'get_demo_profile would not be the text it was before the draft: %',
      md5(replace(v_out, chr(13), ''));
  end if;
  execute v_out;
end
$mig$;
