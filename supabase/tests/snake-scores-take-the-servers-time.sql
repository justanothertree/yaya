-- The database stamps the time of a Snake run
-- (docs/2027-01-01-snake-scores-take-the-servers-time.DRAFT.sql), asked of submit_score as the
-- people who play: signed out, and as a member.
--
-- ⛔ NEEDS THE DRAFT LOADED FIRST. Without it this goes red, for the runs filed on a day the caller
-- made up; db-guards.yml asks it that question first, so a pass afterwards means something. It runs
-- only where a throwaway database has been built from the baseline and seed, and it rolls back.
-- NEVER against production: it writes.
--
-- ⚠️ now() DOES NOT MOVE INSIDE A TRANSACTION, and this whole file is one. So "filed when it
-- arrived" is asked exactly, `created_at = now()`. It also means a row nobody wrote to looks right,
-- so every board row that a run should move, or should leave alone, is given an old date first.
--
-- ⚠️ THE BOARD'S TWO TRIGGERS ARE PART OF THE QUESTION. Both keep a score from going down and
-- neither touches the date, so a version that wrote every run to the board would keep the right
-- score and lose the right date: only the date in D can see it. Block 0 checks that both are there.
--
-- WHAT IT ASKS:
--   A  a run's own row is dated when it arrived, whatever time it was sent with
--   B  so is the board row a first run makes
--   C  and the board row a better run moves
--   D  a worse run leaves the board alone, its date included
--   E  on a tie the run that arrived first stays first, whatever time the second one claims
--   F  a time in the future, a null one and none at all are the time it arrived too
--   G  the site's old call, which sent a time, and its new one both save, signed out and as a
--      member
--   H  the refusals are as they were: a claimed name, a suspended account, the 41st in an hour
--   I  who may call it, and how it runs, are as they were
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
grant select, insert on fails to anon, authenticated;

-- what submit_score answered, by what was being asked
create temp table answers(what text primary key, id bigint, refusal text);
grant select, insert on answers to anon, authenticated;

/* One run, posted by whoever is acting, and what came back: an id, a null, or 'SQLSTATE: message'.
   A call that raises is an answer and not the end of the file, so a version nobody may call is
   named by its own check. */
create function pg_temp.post(p_what text, p_who text, p_points int, p_when timestamptz) returns void
language plpgsql as $$
declare v_id bigint;
begin
  /* the call the site used to make, and an older tab still does: six values, by name */
  v_id := public.submit_score(p_name => p_who, p_score => p_points, p_game_mode => 'survival',
                              p_apples => null, p_time => null, p_created_at => p_when);
  insert into pg_temp.answers values (p_what, v_id, null);
exception when others then
  insert into pg_temp.answers values (p_what, null, sqlstate || ': ' || sqlerrm);
end $$;

/* the same run as the site posts it now, with no time at all */
create function pg_temp.post_untimed(p_what text, p_who text, p_points int) returns void
language plpgsql as $$
declare v_id bigint;
begin
  v_id := public.submit_score(p_name => p_who, p_score => p_points, p_game_mode => 'survival',
                              p_apples => null, p_time => null);
  insert into pg_temp.answers values (p_what, v_id, null);
exception when others then
  insert into pg_temp.answers values (p_what, null, sqlstate || ': ' || sqlerrm);
end $$;

grant execute on function pg_temp.post(text, text, int, timestamptz), pg_temp.post_untimed(text, text, int)
  to anon, authenticated;

-- ── 0. the fixtures are who they are said to be ───────────────────────────────────────────────
do $$
begin
  if exists (select 1 from public.score_history) or exists (select 1 from public.leaderboard) then
    raise exception 'SNAKE TIME FIXTURE: somebody has played already';
  end if;
  if (select string_agg(r.player_name::text || ' ' || coalesce(r.user_id::text, 'unclaimed'), ', '
                        order by r.player_name::text)
        from public.player_registry r
       where r.player_name::text in ('seedfriend', 'seedowner'))
     is distinct from 'seedfriend unclaimed, seedowner unclaimed' then
    raise exception 'SNAKE TIME FIXTURE: the two seeded names are not there and unclaimed';
  end if;
  if (select count(*) from public.profiles p
       where p.user_id in ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002')
         and not coalesce(p.suspended, false)) <> 2 then
    raise exception 'SNAKE TIME FIXTURE: the seeded owner and friend are not both there and in good standing';
  end if;
  if (select string_agg(t.tgname::text, ', ' order by t.tgname::text)
        from pg_trigger t
       where t.tgrelid = 'public.leaderboard'::regclass and not t.tgisinternal and t.tgenabled = 'O')
     is distinct from 'leaderboard_best_score, trg_leaderboard_no_score_drop' then
    raise exception 'SNAKE TIME FIXTURE: the board does not have the two triggers production has';
  end if;
end $$;

-- the friend has claimed their name. Nobody has claimed the owner's.
update public.player_registry
   set user_id = '00000000-0000-4000-a000-000000000002'
 where player_name::text = 'seedfriend';

-- a visitor with no session
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

-- ── A, B. a first run, sent with a date from long ago ─────────────────────────────────────────
do $$
begin
  perform pg_temp.post('first', 'Clock Kid', 30, timestamptz '2025-02-02 03:04:05+00');
end $$;

reset role;

insert into fails
select 'A a run is dated when it arrived', 'filed ' || coalesce(h.created_at::text, 'nowhere')
       || ', arrived ' || coalesce(h.submitted_at::text, 'never')
  from (select 1) one
  left join public.score_history h on h.player_name = 'Clock Kid' and h.score = 30
 where h.created_at is distinct from now() or h.submitted_at is distinct from h.created_at;

insert into fails
select 'B the board row a first run makes', 'dated ' || coalesce(l.created_at::text, 'nothing, there is no row')
  from (select 1) one
  left join public.leaderboard l on l.player_name = 'Clock Kid' and l.game_mode = 'survival'
 where l.created_at is distinct from now();

-- ── C. a better run moves the board row, and its date ─────────────────────────────────────────
update public.leaderboard set created_at = timestamptz '2026-06-01 12:00:00+00' where player_name = 'Clock Kid';

set local role anon;
do $$
begin
  perform pg_temp.post('better', 'Clock Kid', 40, timestamptz '2025-03-03 03:04:05+00');
end $$;
reset role;

insert into fails
select 'C the board row a better run moves', 'scored ' || coalesce(l.score::text, 'nothing')
       || ', dated ' || coalesce(l.created_at::text, 'nothing, there is no row')
  from (select 1) one
  left join public.leaderboard l on l.player_name = 'Clock Kid' and l.game_mode = 'survival'
 where l.score is distinct from 40 or l.created_at is distinct from now();

-- ── D. a worse run is kept in the history, and the board stays as it was ──────────────────────
update public.leaderboard set created_at = timestamptz '2026-06-01 12:00:00+00' where player_name = 'Clock Kid';

set local role anon;
do $$
begin
  perform pg_temp.post('worse', 'Clock Kid', 20, timestamptz '2025-04-04 03:04:05+00');
end $$;
reset role;

insert into fails
select 'D a worse run leaves the board alone', 'scored ' || coalesce(l.score::text, 'nothing')
       || ', dated ' || coalesce(l.created_at::text, 'nothing, there is no row')
       || ', runs kept ' || h.kept
  from (select count(*) as kept from public.score_history where player_name = 'Clock Kid') h
  left join public.leaderboard l on l.player_name = 'Clock Kid' and l.game_mode = 'survival'
 where l.score is distinct from 40
    or l.created_at is distinct from timestamptz '2026-06-01 12:00:00+00'
    or h.kept <> 3;

-- ── E. a tie: the earlier run is the one that got there first ─────────────────────────────────
set local role anon;
do $$
begin
  perform pg_temp.post('tie, first', 'Tie One', 50, now());
end $$;
reset role;

update public.leaderboard set created_at = now() - interval '1 hour' where player_name = 'Tie One';

set local role anon;
do $$
begin
  perform pg_temp.post('tie, second', 'Tie Two', 50, timestamptz '2024-01-02 00:00:00+00');
end $$;
reset role;

-- the order the site asks the board for
insert into fails
select 'E a made-up time wins no tie', 'the board reads ' || coalesce(b.names, 'nobody')
  from (select string_agg(l.player_name, ', ' order by l.score desc, l.created_at asc) as names
          from public.leaderboard l where l.player_name in ('Tie One', 'Tie Two')) b
 where b.names is distinct from 'Tie One, Tie Two';

-- ── F. the other times there are to send ──────────────────────────────────────────────────────
set local role anon;
do $$
begin
  perform pg_temp.post('future', 'Future Kid', 11, now() + interval '1 day');
  perform pg_temp.post('null time', 'Null Kid', 12, null);
  perform pg_temp.post_untimed('no time', 'Quiet Kid', 13);
end $$;
reset role;

insert into fails
select 'F ' || w.says, 'filed ' || coalesce(h.created_at::text, 'nowhere')
       || ', on the board ' || coalesce(l.created_at::text, 'nowhere')
  from (values ('Future Kid', 'a time in the future is not believed'),
               ('Null Kid', 'a null time is the time it arrived'),
               ('Quiet Kid', 'no time at all is the time it arrived')) as w(who, says)
  left join public.score_history h on h.player_name = w.who
  left join public.leaderboard l on l.player_name = w.who
 where h.created_at is distinct from now() or l.created_at is distinct from now();

-- ── G. a member, with the old call and the new one ────────────────────────────────────────────
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform pg_temp.post('member', 'seedfriend', 21, timestamptz '2026-12-31 23:59:58+00');
  perform pg_temp.post_untimed('member, no time', 'seedfriend', 22);
end $$;
reset role;

-- each of these saves, and the answer is the id of that player's board row
insert into fails
select 'G ' || w.says, coalesce(a.refusal, 'answered ' || coalesce(a.id::text, 'null')
       || ', the board row is ' || coalesce(l.id::text, 'missing'))
  from (values ('first', 'Clock Kid', 'a visitor, with a time'),
               ('no time', 'Quiet Kid', 'a visitor, with no time'),
               ('member', 'seedfriend', 'a member, with a time'),
               ('member, no time', 'seedfriend', 'a member, with no time')) as w(what, who, says)
  left join answers a on a.what = w.what
  left join public.leaderboard l on l.player_name = w.who
 where a.id is null or a.id is distinct from l.id;

-- ── H. what it refuses ────────────────────────────────────────────────────────────────────────
-- a name somebody has claimed: a visitor, and another member
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
begin
  perform pg_temp.post('claimed, visitor', 'seedfriend', 901, timestamptz '2025-02-02 03:04:05+00');
end $$;
reset role;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform pg_temp.post('claimed, member', 'seedfriend', 902, timestamptz '2025-02-02 03:04:05+00');
end $$;
reset role;

insert into fails
select 'H a claimed name is its owner''s', coalesce(x.refusals, 'answered ' || coalesce(x.ids, 'null'))
       || ', wrote ' || x.wrote
  from (select count(*) as asked, string_agg(a.id::text, ', ') as ids, string_agg(a.refusal, ', ') as refusals,
               (select count(*) from public.score_history h where h.score in (901, 902)) as wrote
          from answers a where a.what in ('claimed, visitor', 'claimed, member')) x
 where x.asked <> 2 or x.ids is not null or x.refusals is not null or x.wrote <> 0;

-- forty runs in an hour under one name, every one of them dated long ago, and then one more
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
begin
  for i in 1..41 loop
    perform pg_temp.post('flood ' || i, 'Flood Kid', i, timestamptz '2025-02-02 03:04:05+00');
  end loop;
end $$;
reset role;

insert into fails
select 'H the 41st run in an hour is refused', 'kept ' || x.kept || ', the 41st answered '
       || coalesce(x.refusal, x.id::text, 'null')
  from (select (select count(*) from public.score_history h where h.player_name = 'Flood Kid') as kept,
               a.id, a.refusal
          from (select 1) one left join answers a on a.what = 'flood 41') x
 where x.kept <> 40 or x.id is not null or x.refusal is not null;

-- a suspended account is told so, and nothing is kept
update public.profiles set suspended = true where user_id = '00000000-0000-4000-a000-000000000002';

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform pg_temp.post('suspended', 'seedfriend', 903, timestamptz '2025-02-02 03:04:05+00');
end $$;
reset role;

insert into fails
select 'H a suspended account is refused', coalesce(x.refusal, 'answered ' || coalesce(x.id::text, 'null'))
       || ', wrote ' || x.wrote
  from (select a.id, a.refusal,
               (select count(*) from public.score_history h where h.score = 903) as wrote
          from (select 1) one left join answers a on a.what = 'suspended') x
 where x.refusal is distinct from 'P0001: your account is suspended' or x.wrote <> 0;

-- ── I. who may call it, and how it runs ───────────────────────────────────────────────────────
insert into fails
select 'I submit_score is not called or run as it was', coalesce(x.is_now, 'there is none')
  from (select string_agg('anon ' || has_function_privilege('anon', p.oid, 'execute')
            || ', authenticated ' || has_function_privilege('authenticated', p.oid, 'execute')
            || ', service_role ' || has_function_privilege('service_role', p.oid, 'execute')
            || ', definer ' || p.prosecdef || ', ' || p.provolatile::text
            || ', ' || coalesce(array_to_string(p.proconfig, ' '), 'no search_path')
            || ', ' || p.pronargs || ' arguments, ' || p.pronargdefaults || ' with a default', '; ') as is_now
          from pg_proc p
         where p.pronamespace = 'public'::regnamespace and p.proname = 'submit_score') x
 where x.is_now is distinct from
   'anon true, authenticated true, service_role true, definer true, v, search_path=public, 6 arguments, 4 with a default';

-- ── the report ────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'SNAKE TIME FAILED: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), E'\n  ' order by check_name) from fails);
  end if;
end $$;
select 'the database stamps the time of a Snake run: all checks passed' as result;

rollback;
