-- The way back from docs/2027-01-01-snake-scores-take-the-servers-time.DRAFT.sql: submit_score to
-- the text it had before it, exactly. db-guards.yml runs this after the draft and requires the
-- function's `pg_get_functiondef` md5 to be what it was, so the way back is a tested one. It edits
-- the live text, and refuses if that is not the draft's.
--
-- ⚠️ ROLLING BACK PUTS THE BUG BACK: whoever calls submit_score chooses the time of the run again,
-- back to 1 Jan 2024. Nothing is lost by it, because the draft changes no rows, and the site keeps
-- working either way: it sends no time, and the function falls back to now().

do $mig$
declare
  v_src text;
  v_out text;
  v_step text;
  v_new_at text := $new_at$  -- the database's own time. p_created_at is still accepted, because tabs and older bundles send
  -- it, and it is never read
  v_at constant timestamptz := now();$new_at$;
  v_old_at text := $old_at$  v_at timestamptz := least(coalesce(p_created_at, now()), now());$old_at$;
  /* the line before which the old bound on the time goes back */
  v_new_gap text := $new_gap$  -- ⚠️ submitted_at, never created_at. Checked BEFORE$new_gap$;
  v_old_gap text := $old_gap$  if v_at < timestamptz '2024-01-01' then
    v_at := now();
  end if;

  -- ⚠️ submitted_at, never created_at. Checked BEFORE$old_gap$;
begin
  v_src := pg_get_functiondef(
    'public.submit_score(text, integer, text, integer, integer, timestamp with time zone)'::regprocedure);
  v_step := replace(v_src, v_new_at, v_old_at);
  if v_step = v_src then
    raise exception 'submit_score: the draft''s time was not found';
  end if;
  v_out := replace(v_step, v_new_gap, v_old_gap);
  if v_out = v_step then
    raise exception 'submit_score: the place for the old bound was not found';
  end if;
  if md5(replace(v_out, chr(13), '')) <> 'd0c2e3708295ede7a8b8713cacb13dea' then
    raise exception 'submit_score would not be the text it was before the draft: %',
      md5(replace(v_out, chr(13), ''));
  end if;
  execute v_out;
end
$mig$;
