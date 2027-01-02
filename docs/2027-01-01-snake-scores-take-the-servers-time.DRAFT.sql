-- ⏸ DRAFT, NOT APPLIED. 1 Jan 2027. Applying it to production needs Evan's yes: it replaces the
-- function every Snake run is saved through. CI loads it into its throwaway database and asks it
-- there (supabase/tests/snake-scores-take-the-servers-time.sql, run by db-guards.yml), with its
-- rollback (docs/2027-01-01-snake-scores-take-the-servers-time.ROLLBACK.sql). The reasoning is
-- OPEN-DECISIONS §110.
--
-- ⚠️ RUN IT WHOLE, IN ONE TRANSACTION (apply_migration, or psql -1). It checks itself at the end,
-- and a check that fails has to take the change back with it.
--
-- `submit_score` takes the time of a run from whoever calls it. The only limits are that it is not
-- in the future and not before 1 Jan 2024. Anybody can call it, signed out included, so anybody can
-- file a run on any day between, under any name nobody has claimed. Found on 26 Aug 2026 and left
-- (docs/2026-08-26-a-limit-the-caller-cannot-backdate.sql), because changing it "would rewrite how
-- offline rounds sync". No such sync exists: a run that cannot reach the board is kept on that
-- device, shown there only while the board cannot be reached, and never sent.
--
-- What a wrong time does today: the run can be missing from Today and This month, it goes above an
-- equal score on the board (a tie goes to the earlier run), and it lands on the wrong day in My
-- runs, the feed and "achieved" on a profile.
--
-- Measured on production, 1 Jan 2027: 26 runs have arrived since 27 Aug 2026, and none is dated
-- more than 20 seconds before it arrived. So no stored run needs correcting, and this changes none.
-- Runs from before 26 Aug 2026 cannot be checked: their arrival time was filled in from the date.
--
-- WHAT CHANGES: two things inside `submit_score`. Everything else is today's text to the character
-- (CI compares the two).
--   * `v_at`, the one value all three writes use, is `now()` and nothing else.
--   * the line that moved a time before 2024 to now() is gone, because it can no longer apply.
-- `score_history.submitted_at` defaults to the same `now()`, so a run's date and its arrival are one
-- moment from here on.
--
-- ⚠️ `p_created_at` IS STILL TAKEN, AND NEVER READ. Tabs and older bundles send it. Without it in
-- the signature the API finds no such function for their call and answers 404, which the game tells
-- as the board saying no, and that run is lost. It is not one to tidy away later.
--
-- ⚠️ THE TWO TRIGGERS ON `leaderboard` ARE LEFT ALONE (`leaderboard_best_score` and
-- `trg_leaderboard_no_score_drop`). Both keep a score from going down and neither reads or writes
-- the date. The test is asked with both in place, and puts an old date on a board row before asking
-- whether a run moves it, so a write that never happened cannot pass for one that did.
--
-- Rounds played with other people are not part of this. The relay files those through
-- `finalize_round_rpc`, which uses the database's time already.
--
-- ⚠️ IT REFUSES IF THE LIVE FUNCTION IS NOT THE ONE IT WAS WRITTEN FROM. Production was read on
-- 1 Jan 2027. The 4 Nov dump holds an OLDER one, and 20261227233733 is what brings it up to date, so
-- this refuses on the dump alone. The comparison leaves out carriage returns.
--
-- ── CHECK A, before applying (read-only) ─────────────────────────────────────────────────────
-- Expect one row: def_md5 d0c2e3708295ede7a8b8713cacb13dea, crlf false, definer true,
-- search_path=public, 6 arguments, 4 defaults, anon true and member true. If the md5 differs, stop.
--   select md5(replace(pg_get_functiondef(p.oid), chr(13), '')) as def_md5,
--          position(chr(13) in p.prosrc) > 0 as crlf,
--          p.prosecdef as definer, p.proconfig, p.pronargs, p.pronargdefaults,
--          has_function_privilege('anon', p.oid, 'execute') as anon,
--          has_function_privilege('authenticated', p.oid, 'execute') as member
--     from pg_proc p
--    where p.pronamespace = 'public'::regnamespace
--      and p.proname = 'submit_score';
-- And what is stored, counts only. Expect 0 under over_a_minute; 26 runs on 1 Jan 2027:
--   select count(*) as runs,
--          count(*) filter (where submitted_at - created_at > interval '1 minute') as over_a_minute,
--          max(submitted_at - created_at) as largest_gap
--     from public.score_history
--    where submitted_at >= timestamptz '2026-08-27';
--
-- ── CHECK B, after applying (read-only) ──────────────────────────────────────────────────────
-- Expect: the first query of Check A again, with def_md5 9e6e64ab47e4b260d0c03e26dd273ebf and
-- everything else as it was. ⚠️ That is the whole proof. The site itself sends no time any more, so a
-- run played on it looks the same with this and without it.
--
-- UNDO: docs/2027-01-01-snake-scores-take-the-servers-time.ROLLBACK.sql. It lets the caller choose
-- the time again.
--
-- WHEN IT IS APPLIED, the bounds under `submit_score` in docs/supabase-contract.md stop being true,
-- and §7 and §110 of OPEN-DECISIONS want a line saying so.

do $guard$
declare
  v_live text := replace(pg_get_functiondef(
    'public.submit_score(text, integer, text, integer, integer, timestamp with time zone)'::regprocedure), chr(13), '');
begin
  if v_live !~ 'coalesce\(p_created_at' then
    raise exception 'submit_score already ignores the time it is sent';
  end if;
  if md5(v_live) <> 'd0c2e3708295ede7a8b8713cacb13dea' then
    raise exception 'submit_score is not the text this was written against: %', md5(v_live);
  end if;
end
$guard$;

create or replace function public.submit_score(
  p_name text,
  p_score integer,
  p_game_mode text default 'survival'::text,
  p_apples integer default null::integer,
  p_time integer default null::integer,
  p_created_at timestamp with time zone default now()
)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_player_id bigint;
  v_owner uuid;
  v_lb_id bigint;
  v_existing integer;
  -- 48x48, the largest board the game offers. Score is 1:1 with apples, and you cannot eat more
  -- apples than there are squares. See the note above before changing this.
  v_max_score constant integer := 2304;
  -- the database's own time. p_created_at is still accepted, because tabs and older bundles send
  -- it, and it is never read
  v_at constant timestamptz := now();
  v_from_name int;
  v_total int;
  v_per_name constant int := 40;
  v_global   constant int := 200;
begin
  if coalesce(public.is_suspended(auth.uid()), false) then
    raise exception 'your account is suspended';
  end if;

  if v_name = '' or p_score is null or p_score <= 0 then
    return null;
  end if;

  if p_score > v_max_score then
    return null;
  end if;

  -- apples cannot exceed the board either, and a score claiming more apples than it scored is
  -- incoherent — both are free to check now that a real ceiling exists
  if p_apples is not null and (p_apples < 0 or p_apples > v_max_score) then
    return null;
  end if;

  -- ⚠️ submitted_at, never created_at. Checked BEFORE the player_registry insert below, so a
  -- refused call cannot leave a row behind: registry pollution was half the cost of a flood.
  select count(*) into v_from_name
    from public.score_history
   where submitted_at > now() - interval '1 hour'
     and lower(player_name) = lower(v_name);
  if v_from_name >= v_per_name then
    return null;
  end if;

  select count(*) into v_total
    from public.score_history
   where submitted_at > now() - interval '1 hour';
  if v_total >= v_global then
    return null;
  end if;

  select id, user_id into v_player_id, v_owner
    from player_registry where player_name operator(extensions.=) v_name::extensions.citext limit 1;

  -- a claimed handle is only writable by the member who claimed it
  if v_owner is not null and auth.uid() is distinct from v_owner then
    return null;
  end if;

  if v_player_id is null then
    begin
      insert into player_registry (player_name) values (v_name) returning id into v_player_id;
    exception when unique_violation then
      select id into v_player_id from player_registry where player_name operator(extensions.=) v_name::extensions.citext limit 1;
    end;
  end if;

  if v_player_id is null then
    return null;
  end if;

  insert into score_history (player_id, player_name, score, game_mode, apples_eaten, time_elapsed, created_at)
    values (v_player_id, v_name, p_score, p_game_mode, p_apples, p_time, v_at);

  select id, score into v_lb_id, v_existing
    from leaderboard where player_id = v_player_id and game_mode = p_game_mode limit 1;
  if v_lb_id is null then
    insert into leaderboard (player_id, player_name, score, game_mode, apples_eaten, time_elapsed, created_at)
      values (v_player_id, v_name, p_score, p_game_mode, p_apples, p_time, v_at)
      returning id into v_lb_id;
  elsif p_score > coalesce(v_existing, 0) then
    update leaderboard set score = p_score, player_name = v_name, apples_eaten = p_apples,
      time_elapsed = p_time, created_at = v_at where id = v_lb_id;
  end if;

  return v_lb_id;
end;
$function$;

-- as they are today. anon has to keep this: the game is played signed out. And
-- `revoke … from public` does not cover anon here (CLAUDE.md §3)
revoke all on function public.submit_score(text, integer, text, integer, integer, timestamp with time zone) from public;
grant execute on function public.submit_score(text, integer, text, integer, integer, timestamp with time zone) to anon, authenticated, service_role;

-- what it leaves behind is what was meant, or none of it is kept
do $after$
declare
  v_fn oid := 'public.submit_score(text, integer, text, integer, integer, timestamp with time zone)'::regprocedure;
  v_now text := md5(replace(pg_get_functiondef(v_fn), chr(13), ''));
begin
  if v_now <> '9e6e64ab47e4b260d0c03e26dd273ebf' then
    raise exception 'submit_score is not the text this meant to leave: %', v_now;
  end if;
  if not has_function_privilege('anon', v_fn, 'execute')
     or not has_function_privilege('authenticated', v_fn, 'execute') then
    raise exception 'submit_score can no longer be called by everybody who plays';
  end if;
end
$after$;
