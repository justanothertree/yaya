-- The way back from docs/applied/2026-12-21-a-name-in-any-case.DRAFT.sql (applied 27 Dec 2026 as
-- `a_name_in_any_case`; this is not): both functions to the text they had before it, exactly. db-guards.yml runs this after the draft and requires each function's
-- `pg_get_functiondef` md5 to equal what it was before the draft ran, so the way back is a tested
-- one. Like the draft, it edits the live text, counts what it changed, and refuses if the text is
-- not what it expects.
--
-- ⚠️ ROLLING BACK PUTS BOTH BUGS BACK: a name differing only in case from a registered one fails
-- to post (HTTP 400), and every handle rename raises `type "citext" does not exist`.

do $mig$
declare
  v_src text;
  v_out text;
  v_n int;
begin
  /* ── submit_score ──────────────────────────────────────────────────────────────────────── */
  v_src := pg_get_functiondef(
    'public.submit_score(text, integer, text, integer, integer, timestamp with time zone)'::regprocedure);
  select count(*) into v_n
    from regexp_matches(v_src, 'player_name operator\(extensions\.=\) v_name::extensions\.citext', 'g');
  if v_n <> 2 then
    raise exception 'submit_score: expected the draft''s 2 name lookups, found %', v_n;
  end if;
  v_out := replace(v_src,
    'from player_registry where player_name operator(extensions.=) v_name::extensions.citext limit 1;',
    'from player_registry where player_name = v_name limit 1;');
  v_src := v_out;
  v_out := replace(v_src,
    E'  if v_player_id is null then\n    return null;\n  end if;\n\n'
    || '  insert into score_history (player_id, player_name, score, game_mode, apples_eaten, time_elapsed, created_at)',
    '  insert into score_history (player_id, player_name, score, game_mode, apples_eaten, time_elapsed, created_at)');
  if v_out = v_src then
    raise exception 'submit_score: the draft''s guard before the history insert was not found';
  end if;
  execute v_out;

  /* ── rename_my_handle ──────────────────────────────────────────────────────────────────── */
  v_src := pg_get_functiondef('public.rename_my_handle(text)'::regprocedure);
  select count(*) into v_n from regexp_matches(v_src, 'v_new::extensions\.citext', 'g');
  if v_n <> 2 then
    raise exception 'rename_my_handle: expected the draft''s 2 casts, found %', v_n;
  end if;
  v_out := replace(v_src,
    'where player_name operator(extensions.=) v_new::extensions.citext) then',
    'where player_name = v_new::citext) then');
  v_out := replace(v_out,
    'set player_name = v_new::extensions.citext where id = v_id;',
    'set player_name = v_new::citext where id = v_id;');
  if v_out ~ 'extensions\.citext' then
    raise exception 'rename_my_handle: a schema-qualified citext is still there';
  end if;
  execute v_out;
end
$mig$;
