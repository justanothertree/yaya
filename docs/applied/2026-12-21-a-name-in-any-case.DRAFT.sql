-- ✅ APPLIED to production 27 Dec 2026 as migration `a_name_in_any_case`, version 20261227233733:
-- md5(statements[1]) = 300fe29dd31c15afc62b5c434daf250c, this file's body. The record is
-- supabase/migrations/20261227233733_a_name_in_any_case.sql, and db guards runs that
-- one, with the rollback, against supabase/tests/a-name-in-any-case.sql.
--
-- (as drafted, 21 Dec 2026, OPEN-DECISIONS §36a)
--
-- ⚠️ `citext` DOES NOTHING UNDER `search_path = public`. The extension lives in the `extensions`
-- schema, and so does its `=` operator. Operators are found through the search path like anything
-- else, so a function pinned to `public` never sees `citext = citext`: the column is cast to text
-- and compared as text, CASE-SENSITIVELY. The unique index on `player_registry.player_name` is
-- citext's own, and case-insensitive. Measured read-only in production on 21 Dec 2026, with the
-- search path set to `public`: `'Abc'::extensions.citext = 'abc'::extensions.citext` is FALSE.
--
-- What that did to `submit_score`. A name that differs from a registered one only in case
-- ("gemini" against "Gemini") is not found by the lookup, so the function inserts it; the
-- case-insensitive index refuses that as a duplicate; the fallback looks the name up again the
-- same case-sensitive way and finds nothing, so `v_player_id` stays null; and the history insert
-- fails on its NOT NULL. HTTP 400, `null value in column "player_id" of relation "score_history"`,
-- which is what was reported. The game then showed "Score saved!" over it (the client half is
-- fixed in src/game/leaderboard.ts).
--
-- What that does to `rename_my_handle`, which is worse: its search path is `public, pg_temp`, and
-- it says `v_new::citext`. The TYPE cannot be found either, so the statement cannot be planned and
-- every rename raises `type "citext" does not exist`. Measured read-only the same day: under that
-- search path, `select 'x'::citext` is that error.
--
-- The fix names the schema at each use, rather than adding `extensions` to the search path of a
-- SECURITY DEFINER function: a search path is the thing such a function pins so that nothing else
-- can be put in front of `public`, and naming one operator is narrower than widening it.
--
-- Also: `submit_score` now refuses cleanly if it still has no player id when it gets to the
-- insert, rather than raising a constraint error with a column name in it. With the lookups fixed
-- nothing known reaches that line; it is there so that a future way of reaching it is a refusal
-- the game already says out loud, not a 400.
--
-- The same shape could be in any function that compares a citext column (`profiles.username`,
-- `player_registry.player_name`) under a pinned `public` search path. Swept read-only on 21 Dec:
-- these two are the only ones that compare (§36b; the query is in the PR).
--
-- ⚠️ IT EDITS THE LIVE TEXT, AND REFUSES IF THAT TEXT IS NOT WHAT IT EXPECTS. Each change is a
-- replace() on `pg_get_functiondef`, the way 20261103192810_a_suspended_member_posts_no_scores
-- did it, and each one counts what it changed. A function that has moved on since this was
-- written makes the whole migration fail, rather than half-apply. No line pattern spans a line
-- break, because rename_my_handle's stored body ends its lines in CRLF in production and LF in
-- the dump CI builds from.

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
