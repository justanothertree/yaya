-- The way back from docs/2027-01-01-your-own-films-count-on-your-page.DRAFT.sql: get_member_profile to
-- the text it had before it, exactly. db-guards.yml runs this after the draft and requires the
-- function's `pg_get_functiondef` md5 to be what it was, so the way back is a tested one. It edits
-- the live text, and refuses if that is not the draft's.
--
-- ⚠️ ROLLING BACK OPENS THE GAP AGAIN: somebody in no circuit who has rated films is told of none on
-- their own page, and the Movies card goes from it. Nobody else's page changes, and nothing is lost,
-- because the draft writes no rows.
--
-- ⚠️ AND THE WORDS GO BACK WITH IT. If your own page has been changed to say "movies rated" and no more,
-- put " in your circuits" back after it in src/sections/Profile.tsx: that is what this function counts.

do $mig$
declare
  v_src text := replace(pg_get_functiondef('public.get_member_profile(text)'::regprocedure), chr(13), '');
  v_out text;
begin
  if md5(v_src) = 'f802bc08e081ac3951c0fb929f2126cd' then
    raise exception 'nothing to roll back: get_member_profile is the text from before the draft';
  end if;
  if md5(v_src) <> 'b5b86b781f1007219c2d40e72ba8e4c9' then
    raise exception 'get_member_profile is not the draft''s: %', md5(v_src);
  end if;
  v_out := replace(v_src, $new$    and (mv.group_id in ($new$, $old$    and mv.group_id in ($old$);
  v_out := replace(v_out, $new$m.user_id = v_target))
      /* ⚠️ AND ON YOUR OWN PAGE, EVERY FILM YOU HAVE RATED, in no circuit or in one you have left: you
         can open them all. Only there: a number that counted those for anybody else would say that
         there are films they have not been shown. */
      or v_target = v_viewer);$new$, $old$m.user_id = v_target));$old$);
  if md5(v_out) <> 'f802bc08e081ac3951c0fb929f2126cd' then
    raise exception 'get_member_profile would not be the text it was before the draft: %', md5(v_out);
  end if;
  execute v_out;
end
$mig$;
