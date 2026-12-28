-- ✅ APPLIED to production 27 Dec 2026 at 6:37 PM EST as migration `a_name_in_any_case`, version
-- 20261227233733 (stamped 27 Dec in UTC). Production recorded md5(statements[1]) =
-- 300fe29dd31c15afc62b5c434daf250c, this file's body byte for byte. Evan, 27 Dec 2026: "you are
-- explicitly approved to apply these 3 verified drafts (one at a time, verifying each)"; this is the
-- first of the three.
--
-- A Snake name in any case, and a handle that can be renamed again (OPEN-DECISIONS §36a). The
-- reasoning is in docs/applied/2026-12-21-a-name-in-any-case.DRAFT.sql; the way back is
-- docs/2026-12-21-a-name-in-any-case.ROLLBACK.sql, which db guards runs.
--
-- Read just before it: submit_score md5(pg_get_functiondef) bed8d6e8… and rename_my_handle
-- b7053694…, with the two lookups, the one history insert and the two casts the draft looks for.
-- What each should become was computed from that text first, then compared after: submit_score
-- d0c2e370…, rename_my_handle 6ccf35f2…, both as computed. Owner, SECURITY DEFINER, search path and
-- grants are unchanged (anon may post a score and may not rename), and so are the 129 players and
-- 150 scores. No member was simulated in production: what the two functions answer is asked in db
-- guards' throwaway database.

do $mig$
declare
  v_src text;
  v_out text;
  v_n int;
begin
  /* ── submit_score ──────────────────────────────────────────────────────────────────────── */
  v_src := pg_get_functiondef(
    'public.submit_score(text, integer, text, integer, integer, timestamp with time zone)'::regprocedure);
  if v_src ~ 'operator\(extensions\.=\)' then
    raise exception 'submit_score already compares names as citext';
  end if;

  v_out := replace(v_src,
    'from player_registry where player_name = v_name limit 1;',
    'from player_registry where player_name operator(extensions.=) v_name::extensions.citext limit 1;');
  select count(*) into v_n
    from regexp_matches(v_out, 'player_name operator\(extensions\.=\) v_name::extensions\.citext', 'g');
  if v_n <> 2 then
    raise exception 'submit_score: expected to change 2 name lookups, changed %', v_n;
  end if;

  v_src := v_out;
  v_out := replace(v_src,
    '  insert into score_history (player_id, player_name, score, game_mode, apples_eaten, time_elapsed, created_at)',
    E'  if v_player_id is null then\n    return null;\n  end if;\n\n'
    || '  insert into score_history (player_id, player_name, score, game_mode, apples_eaten, time_elapsed, created_at)');
  if v_out = v_src then
    raise exception 'submit_score: the history insert was not found';
  end if;
  /* ⚠️ COUNT THE GUARD BY ITS RETURN. `if v_player_id is null then` alone is already in this
     function, opening the registry insert, so counting that line counted 2 and this refused to
     apply at all (found in review, before it ever ran) */
  select count(*) into v_n from regexp_matches(v_out, 'if v_player_id is null then\s+return null;', 'g');
  if v_n <> 1 then
    raise exception 'submit_score: expected one guard before the history insert, found %', v_n;
  end if;
  execute v_out;

  /* ── rename_my_handle ──────────────────────────────────────────────────────────────────── */
  v_src := pg_get_functiondef('public.rename_my_handle(text)'::regprocedure);
  if v_src ~ 'extensions\.citext' then
    raise exception 'rename_my_handle already names the citext schema';
  end if;

  v_out := replace(v_src,
    'where player_name = v_new::citext) then',
    'where player_name operator(extensions.=) v_new::extensions.citext) then');
  v_out := replace(v_out,
    'set player_name = v_new::citext where id = v_id;',
    'set player_name = v_new::extensions.citext where id = v_id;');
  select count(*) into v_n from regexp_matches(v_out, 'v_new::extensions\.citext', 'g');
  if v_n <> 2 then
    raise exception 'rename_my_handle: expected to change 2 casts, changed %', v_n;
  end if;
  /* not one bare cast left ('::extensions.citext' does not contain '::citext') */
  if v_out ~ '::citext' then
    raise exception 'rename_my_handle: a bare ::citext is still there';
  end if;
  execute v_out;
end
$mig$;
