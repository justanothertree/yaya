-- A person's colour is a hex colour (docs/applied/2026-12-22-a-colour-is-a-hex-colour.DRAFT.sql),
-- asked of the table under real roles with real claims.
--
-- WHY IT EXISTS: `circuit_people.color` is drawn as a style, and the owner of a person could
-- store any text in it. The draft puts the rule on the table. This file asks the table, by every
-- way a colour is written: an owner's own UPDATE, the whole-row upsert the app sends on every
-- grid edit, a new row, and `add_self_to_circuit`, which writes the colour it is handed.
--
--   · supabase/tests/hex-colour-cases.json is one list of strings, each marked ok or not. THIS
--     file puts every one to the table; src/circuit/catColors.test.ts puts the same file to
--     `safeColor`, the client's rule. The two have to admit the same strings, because the client
--     sends a person's colour back on every edit: a string the client lets through and the table
--     refuses is a grid edit that cannot be saved.
--
-- HOW TO RUN: db-guards.yml hands the JSON file in as the psql variable `cases` —
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -v cases="$(tr -d '\n' < supabase/tests/hex-colour-cases.json)" \
--        -f supabase/tests/a-colour-is-a-hex-colour.sql
-- Everything here is in one transaction that rolls back; it leaves nothing behind. It raises,
-- listing every failed check, if anything is wrong, and says how many it asked otherwise. The
-- same step runs it against TODAY's table first and requires it to go red, then against the
-- draft, then against wrong rules put in the draft's place, each of which must go red.
--
-- ⚠️ A WRITE THAT WENT THROUGH COUNTS ONLY IF THE ROW HOLDS WHAT WAS WRITTEN, and a refusal only
-- if the row is unchanged: every case reads the row back as postgres. An UPDATE that row level
-- security turns away is a silent zero rows, which looks exactly like one that worked.
--
-- ⚠️ IT REFUSES TO PASS BY ASKING NOTHING: block 0 checks the table, the seed's members and the
-- cases that actually arrived, and the verdict fails any section that recorded nothing. Block 0
-- does NOT ask for the constraint, or today's table would go red for the wrong reason.

begin;

create temp table colour_cases on commit drop as
select ord, c->>'what' as what, c->>'colour' as colour, (c->>'ok')::boolean as ok
  from jsonb_array_elements(:'cases'::jsonb) with ordinality as t(c, ord);
grant select on colour_cases to authenticated;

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

grant execute on function pg_temp.ok(boolean, text, text), pg_temp.refusal(text),
  pg_temp.act_as(uuid), pg_temp.act_as_postgres()
  to anon, authenticated;

do $$
declare
  o uuid := '00000000-0000-4000-a000-000000000001'; -- seedowner: owns seed-person-1
  s uuid := '00000000-0000-4000-a000-000000000003'; -- owns no person, so Add me makes them one
  g uuid := '00000000-0000-4000-b000-000000000001'; -- Seed Circuit
  /* the colour the row is put back to before each case, so "unchanged" has something to equal */
  rest constant text := '#010203';
  refused constant text := '23514:%circuit_people_color_check%';
  r record;
  said text;
  got text;
  n int;
  n2 int;
begin
  /* ================================================================ 0. the fixtures are real */
  if to_regclass('public.circuit_people') is null then
    raise exception 'FIXTURE: circuit_people does not exist';
  end if;
  if to_regprocedure('public.add_self_to_circuit(uuid,text,text)') is null then
    raise exception 'FIXTURE: add_self_to_circuit does not exist';
  end if;
  if not exists (select 1 from public.circuit_people where id = 'seed-person-1' and owner_user_id = o) then
    raise exception 'FIXTURE: seed-person-1 is not the seed owner''s';
  end if;
  if exists (select 1 from public.circuit_people where owner_user_id = s) then
    raise exception 'FIXTURE: the third seeded member already owns a person, so Add me would reuse it';
  end if;
  if not exists (select 1 from public.circuit_groups where id = g) then
    raise exception 'FIXTURE: the seed circuit is missing';
  end if;
  select count(*) filter (where ok), count(*) filter (where not ok) into n, n2 from pg_temp.colour_cases;
  if n < 5 or n2 < 15 then
    raise exception 'FIXTURE: % ok and % refused case(s) arrived; the file holds more than that', n, n2;
  end if;
  if exists (select 1 from pg_temp.colour_cases where colour is null or what is null or ok is null) then
    raise exception 'FIXTURE: a case arrived with a field missing';
  end if;

  /* ============================================ 1. every case in the file, as the owner's UPDATE */
  begin
    for r in select * from pg_temp.colour_cases order by ord loop
      perform pg_temp.act_as_postgres();
      update public.circuit_people set color = rest where id = 'seed-person-1';
      perform pg_temp.act_as(o);
      said := pg_temp.refusal(format(
        'update public.circuit_people set color = %L where id = %L', r.colour, 'seed-person-1'));
      perform pg_temp.act_as_postgres();
      select color into got from public.circuit_people where id = 'seed-person-1';
      if r.ok then
        perform pg_temp.ok(said is null and got = r.colour,
          '1: kept: ' || r.what,
          format('said %s, and the row holds %L', coalesce(said, 'nothing'), got));
      else
        perform pg_temp.ok(said like refused and got = rest,
          '1: refused: ' || r.what,
          format('said %s, and the row holds %L', coalesce(said, 'nothing'), got));
      end if;
    end loop;
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '1: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ===================================================== 2. no colour at all is still allowed */
  begin
    perform pg_temp.act_as_postgres();
    update public.circuit_people set color = rest where id = 'seed-person-1';
    perform pg_temp.act_as(o);
    said := pg_temp.refusal('update public.circuit_people set color = null where id = ''seed-person-1''');
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.circuit_people where id = 'seed-person-1' and color is null;
    perform pg_temp.ok(said is null and n = 1, '2: a person may have no colour',
      format('said %s, rows with none: %s', coalesce(said, 'nothing'), n));
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '2: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================== 3. the write the app makes: the whole row, as an upsert */
  begin
    perform pg_temp.act_as_postgres();
    update public.circuit_people set color = rest where id = 'seed-person-1';

    perform pg_temp.act_as(o);
    said := pg_temp.refusal(format($q$
      insert into public.circuit_people (id, name, color, goal, exercises, col_labels, owner_user_id)
      values ('seed-person-1', 'Owner', 'url(https://a.example/px.gif)', 100, '[]', '[]', %L)
      on conflict (id) do update set name = excluded.name, color = excluded.color,
        goal = excluded.goal, exercises = excluded.exercises, col_labels = excluded.col_labels,
        owner_user_id = excluded.owner_user_id $q$, o));
    perform pg_temp.act_as_postgres();
    select color into got from public.circuit_people where id = 'seed-person-1';
    perform pg_temp.ok(said like refused and got = rest, '3: an upsert carrying an address is refused',
      format('said %s, and the row holds %L', coalesce(said, 'nothing'), got));

    /* ⚠️ THE ONE THE CLIENT REALLY SENDS for a person with no colour: its own grey. A rule that
       refuses this refuses every grid edit by that person, which is why the rule is not the
       six-digit one. */
    perform pg_temp.act_as(o);
    said := pg_temp.refusal(format($q$
      insert into public.circuit_people (id, name, color, goal, exercises, col_labels, owner_user_id)
      values ('seed-person-1', 'Owner', '#888', 100, '[]', '[]', %L)
      on conflict (id) do update set name = excluded.name, color = excluded.color,
        goal = excluded.goal, exercises = excluded.exercises, col_labels = excluded.col_labels,
        owner_user_id = excluded.owner_user_id $q$, o));
    perform pg_temp.act_as_postgres();
    select color into got from public.circuit_people where id = 'seed-person-1';
    perform pg_temp.ok(said is null and got = '#888', '3: an upsert carrying the client''s grey is kept',
      format('said %s, and the row holds %L', coalesce(said, 'nothing'), got));

    /* a NEW row: refused whole, with nothing left behind */
    perform pg_temp.act_as(o);
    said := pg_temp.refusal(format(
      'insert into public.circuit_people (id, name, color, owner_user_id) values (%L, %L, %L, %L)',
      'zz-colour-new', 'New', 'red', o));
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.circuit_people where id = 'zz-colour-new';
    perform pg_temp.ok(said like refused and n = 0, '3: a new person with a colour by name is refused',
      format('said %s, rows left: %s', coalesce(said, 'nothing'), n));
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '3: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================= 4. Add me, which writes whatever colour it is handed */
  begin
    perform pg_temp.act_as_postgres();
    insert into public.circuit_group_members (group_id, user_id) values (g, s) on conflict do nothing;

    perform pg_temp.act_as(s);
    said := pg_temp.refusal(format(
      'select public.add_self_to_circuit(%L, %L, %L)', g, 'Colour Check', 'red'));
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.circuit_people where owner_user_id = s;
    select count(*) into n2 from public.circuit_person_groups where added_by = s;
    perform pg_temp.ok(said like refused and n = 0 and n2 = 0,
      '4: Add me with a colour by name is refused, and leaves no person and no share',
      format('said %s, people: %s, shares: %s', coalesce(said, 'nothing'), n, n2));

    perform pg_temp.act_as(s);
    said := pg_temp.refusal(format(
      'select public.add_self_to_circuit(%L, %L, %L)', g, 'Colour Check', '#22c55e'));
    perform pg_temp.act_as_postgres();
    select count(*), min(color) into n, got from public.circuit_people where owner_user_id = s;
    perform pg_temp.ok(said is null and n = 1 and got = '#22c55e',
      '4: Add me with a palette colour makes the person in that colour',
      format('said %s, people: %s, colour %L', coalesce(said, 'nothing'), n, got));
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '4: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  perform pg_temp.act_as_postgres();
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
    from unnest(array['1','2','3','4']) sec
   where not exists (select 1 from pg_temp.checks ch where ch.label like sec || ':%');
  if v_silent is not null then
    raise exception 'A COLOUR IS A HEX COLOUR ASKED NOTHING in section(s) %', v_silent;
  end if;
  if v_failed > 0 then
    raise exception E'A COLOUR IS A HEX COLOUR FAILED -- % of % check(s):\n%', v_failed, v_asked, v_list;
  end if;
  raise notice 'a colour is a hex colour: all % checks hold', v_asked;
end $$;

select 'a colour is a hex colour holds' as result, count(*) as checks from pg_temp.checks;

rollback;
