-- A Snake name in any case (docs/applied/2026-12-21-a-name-in-any-case.DRAFT.sql), asked of submit_score
-- and rename_my_handle under real roles with real claims.
--
-- HOW TO RUN: db-guards.yml opens a transaction, and this file rolls the lot back. It raises,
-- listing every failed check, if anything is wrong, and says how many it asked otherwise. The same
-- step runs it against TODAY's functions first and requires it to go red, then against the draft,
-- then against wrong versions made from the draft, each of which must go red for its own reason.
--
-- ⚠️ A CALL THAT WENT THROUGH COUNTS ONLY IF IT WROTE WHAT IT SAYS: every case reads the rows
-- back as postgres. A refusal is harder to pin, because submit_score answers EVERY refusal with
-- null — a claimed name, a rate cap and the new no-player guard look the same from outside. So a
-- refusal here is pinned by its neighbour: the owner's own differently-cased post landing on the
-- claimed row proves the lookup found it, which leaves the claim check as the only way anybody
-- else's post of that name comes back null. rename_my_handle raises, and is pinned by message.
--
-- ⚠️ IT REFUSES TO PASS BY ASKING NOTHING: block 0 checks the functions and the seed's members
-- are there, and the verdict fails any section that recorded nothing.

begin;

create temp table checks(asked_at timestamptz not null default clock_timestamp(), label text, passed boolean, detail text);
grant select, insert on checks to anon, authenticated;

/* one check, recorded; a null condition is a failure, never a pass */
create function pg_temp.ok(p_ok boolean, p_label text, p_detail text default null) returns void
language plpgsql as $$
begin
  insert into pg_temp.checks (label, passed, detail) values (p_label, coalesce(p_ok, false), p_detail);
end $$;

/* what a statement answered when refused, as 'SQLSTATE: message', or null when it went through */
create function pg_temp.refusal(p_q text) returns text
language plpgsql as $$
begin
  execute p_q;
  return null;
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;

/* submit_score, called as whoever is acting: null when it answered (its answer kept for
   last_answer), or 'SQLSTATE: message' when it raised */
create temp table answered(id bigint);
grant select, insert, delete on answered to anon, authenticated;
/* ⚠️ THE DELETE IS OUTSIDE THE BLOCK THAT CATCHES. Inside it, a call that raised rolled the
   delete back with it, and last_answer() handed back the PREVIOUS call's id — so "onto the same
   row" could pass on a call that wrote nothing (found in review) */
create function pg_temp.try_post(p_name text, p_score int) returns text
language plpgsql as $$
begin
  delete from pg_temp.answered;
  begin
    insert into pg_temp.answered select public.submit_score(p_name, p_score);
  exception when others then
    return sqlstate || ': ' || sqlerrm;
  end;
  return null;
end $$;
create function pg_temp.last_answer() returns bigint
language sql as $$ select id from pg_temp.answered limit 1 $$;

create function pg_temp.act_as(p_user uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.act_as_postgres() returns void
language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end $$;
create function pg_temp.act_as_anon() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

grant execute on function pg_temp.ok(boolean, text, text), pg_temp.refusal(text), pg_temp.try_post(text, int),
  pg_temp.last_answer(), pg_temp.act_as(uuid), pg_temp.act_as_postgres(), pg_temp.act_as_anon()
  to anon, authenticated;

do $$
declare
  o uuid := '00000000-0000-4000-a000-000000000001'; -- seedowner: claims their handle, then renames it
  f uuid := '00000000-0000-4000-a000-000000000002'; -- seedfriend: a member who does not own it
  got text;
  id1 bigint; id2 bigint; pid bigint; pid2 bigint;
  n int; n2 int;
begin
  /* ================================================================ 0. the fixtures are real */
  if to_regprocedure('public.submit_score(text,integer,text,integer,integer,timestamptz)') is null then
    raise exception 'FIXTURE: submit_score does not exist';
  end if;
  if to_regprocedure('public.rename_my_handle(text)') is null then
    raise exception 'FIXTURE: rename_my_handle does not exist';
  end if;
  if (select count(*) from public.player_registry where player_name::text in ('seedowner', 'seedfriend')) <> 2 then
    raise exception 'FIXTURE: the seed''s handles are not both there';
  end if;
  if (select count(*) from public.profiles where user_id in (o, f)) <> 2 then
    raise exception 'FIXTURE: the seed''s owner and friend are not both there';
  end if;
  if exists (select 1 from public.player_registry where lower(player_name::text) in ('casekid', 'zed', 'owner two', 'nobody here')) then
    raise exception 'FIXTURE: a name this file makes already exists';
  end if;

  /* ================================================================ 1. the same name in another case */
  begin
    perform pg_temp.act_as_anon();
    got := pg_temp.try_post('CaseKid', 10);
    id1 := pg_temp.last_answer();
    perform pg_temp.ok(got is null and id1 is not null, '1: a new name posts', coalesce(got, id1::text));
    got := pg_temp.try_post('casekid', 12);
    id2 := pg_temp.last_answer();
    perform pg_temp.ok(got is null, '1: the same name in lower case posts, rather than a 400', got);
    perform pg_temp.ok(id2 = id1, '1: onto the same board row', coalesce(id2::text, 'null') || ' vs ' || id1);
    perform pg_temp.act_as_postgres();
    select count(*), min(id) into n, pid from public.player_registry where lower(player_name::text) = 'casekid';
    perform pg_temp.ok(n = 1, '1: and the registry holds the name once', n::text);
    select count(*) into n from public.score_history where player_id = pid;
    perform pg_temp.ok(n = 2, '1: both runs are in the history, under that one player', n::text);
    select count(*) into n from public.leaderboard where player_id = pid and score = 12;
    perform pg_temp.ok(n = 1, '1: and the board keeps the better run', n::text);
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '1: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 2. a claimed name, in another case */
  begin
    perform pg_temp.act_as_postgres();
    update public.player_registry set user_id = o where player_name::text = 'seedowner' returning id into pid;
    select count(*) into n from public.score_history where player_id = pid;

    perform pg_temp.act_as_anon();
    got := pg_temp.try_post('SEEDOWNER', 5);
    perform pg_temp.ok(got is null and pg_temp.last_answer() is null,
      '2: a visitor posting a claimed name in capitals is refused as claimed, not with a 400',
      coalesce(got, 'answered ' || coalesce(pg_temp.last_answer()::text, 'null')));
    perform pg_temp.act_as(f);
    got := pg_temp.try_post('SeedOwner', 6);
    perform pg_temp.ok(got is null and pg_temp.last_answer() is null,
      '2: so is another member', coalesce(got, 'answered ' || coalesce(pg_temp.last_answer()::text, 'null')));
    perform pg_temp.act_as_postgres();
    select count(*) into n2 from public.score_history where player_id = pid;
    perform pg_temp.ok(n2 = n, '2: and neither refusal wrote anything', n2 || ' vs ' || n);
    select count(*) into n from public.player_registry where lower(player_name::text) = 'seedowner';
    perform pg_temp.ok(n = 1, '2: nor left a second registry row', n::text);

    perform pg_temp.act_as(o);
    got := pg_temp.try_post('SeedOwner', 7);
    perform pg_temp.ok(got is null and pg_temp.last_answer() is not null,
      '2: the member who claimed it posts it in any case', coalesce(got, 'refused as claimed'));
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.score_history where player_id = pid and score = 7;
    perform pg_temp.ok(n = 1, '2: under their own player', n::text);
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '2: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 3. the same case, as before */
  begin
    perform pg_temp.act_as_anon();
    got := pg_temp.try_post('Zed', 3);
    id1 := pg_temp.last_answer();
    got := coalesce(got, pg_temp.try_post('Zed', 4));
    id2 := pg_temp.last_answer();
    perform pg_temp.ok(got is null and id1 is not null and id1 = id2, '3: a name in the same case posts twice onto one row',
      coalesce(got, coalesce(id1::text, 'null') || ' vs ' || coalesce(id2::text, 'null')));
    got := pg_temp.try_post('', 3);
    perform pg_temp.ok(got is null and pg_temp.last_answer() is null, '3: an empty name is still refused quietly', got);
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.player_registry where player_name::text = 'Zed';
    perform pg_temp.ok(n = 1, '3: and is registered once', n::text);
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '3: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 4. renaming your handle */
  begin
    /* claimed here too, so this section does not lean on section 2 having got that far */
    perform pg_temp.act_as_postgres();
    update public.player_registry set user_id = o where player_name::text = 'seedowner' returning id into pid;
    perform pg_temp.act_as(o);
    got := pg_temp.refusal('select public.rename_my_handle(''Owner Two'')');
    perform pg_temp.ok(got is null, '4: a rename goes through', got);
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.player_registry where id = pid and player_name::text = 'Owner Two';
    perform pg_temp.ok(n = 1, '4: and is the registry''s name now', n::text);
    select count(*) into n from public.profiles where user_id = o and username::text = 'Owner Two';
    perform pg_temp.ok(n = 1, '4: and the profile''s, through its foreign key', n::text);

    perform pg_temp.act_as(o);
    got := pg_temp.refusal('select public.rename_my_handle(''SEEDFRIEND'')');
    perform pg_temp.ok(got like '%That handle is taken.%', '4: a handle taken in another case is refused as taken',
      coalesce(got, 'it went through'));
    got := pg_temp.refusal('select public.rename_my_handle(''owner two'')');
    perform pg_temp.ok(got is null, '4: changing only the case of your own handle goes through', got);
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.player_registry where id = pid and player_name::text = 'owner two';
    perform pg_temp.ok(n = 1, '4: and is the new case', n::text);

    perform pg_temp.act_as(f);
    got := pg_temp.refusal('select public.rename_my_handle(''Nobody Here'')');
    perform pg_temp.ok(got like '%You do not have a handle to change yet.%',
      '4: a member with no claimed handle is told so', coalesce(got, 'it went through'));
    perform pg_temp.act_as_postgres();
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '4: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 5. no player id is a refusal, not a 400 */
  begin
    /* the registry quietly takes nothing, so the function gets to its insert with no player id */
    perform pg_temp.act_as_postgres();
    create function public.zz_test_registry_takes_nothing() returns trigger
      language plpgsql as 'begin return null; end';
    create trigger zz_test_registry_takes_nothing before insert on public.player_registry
      for each row execute function public.zz_test_registry_takes_nothing();
    select count(*) into n from public.score_history;

    perform pg_temp.act_as_anon();
    got := pg_temp.try_post('Nobody Here', 9);
    perform pg_temp.ok(got is null and pg_temp.last_answer() is null,
      '5: a run with no player to file it under is refused, not a constraint error', got);
    perform pg_temp.act_as_postgres();
    select count(*) into n2 from public.score_history;
    perform pg_temp.ok(n2 = n, '5: and wrote nothing', n2 || ' vs ' || n);
    drop trigger zz_test_registry_takes_nothing on public.player_registry;
    drop function public.zz_test_registry_takes_nothing();
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '5: stopped early', sqlstate || ': ' || sqlerrm);
  end;
end $$;

-- ── the verdict ─────────────────────────────────────────────────────────────────────────────
do $$
declare v_failed int; v_asked int; v_list text; v_silent text;
begin
  select count(*) filter (where not passed), count(*),
         string_agg('  - ' || label || coalesce(' -- ' || detail, ''), E'\n' order by asked_at)
           filter (where not passed)
    into v_failed, v_asked, v_list
    from pg_temp.checks;
  select string_agg(sec, ', ') into v_silent
    from unnest(array['1','2','3','4','5']) sec
   where not exists (select 1 from pg_temp.checks ch where ch.label like sec || ':%');
  if v_silent is not null then
    raise exception 'A NAME IN ANY CASE ASKED NOTHING in section(s) %', v_silent;
  end if;
  if v_failed > 0 then
    raise exception E'A NAME IN ANY CASE FAILED -- % of % check(s):\n%', v_failed, v_asked, v_list;
  end if;
  raise notice 'a name in any case: all % checks hold', v_asked;
end $$;

select 'a name in any case holds' as result, count(*) as checks from pg_temp.checks;

rollback;
