-- How big a library item is TO THE ACCOUNT, asked of the database that decides.
--
-- WHY IT EXISTS: `library_put` and the table's CHECK both refuse a body past 131,072 bytes of
-- `octet_length(body::text)` — jsonb's OWN text, which puts a space after every comma and colon
-- and writes 1e-7 out as 0.0000001. The browser measured its compact JSON instead, so it said
-- "Kept" about pictures the account then refused on every load (three of them, found live on
-- 9 Dec 2026). `bodyBytes` in src/library/kept.ts now counts what the database counts, and that
-- claim is only worth something if a database checks it:
--
--   · supabase/tests/library-body-bytes.json is a list of bodies and how many bytes each is.
--     THIS file asks Postgres about every one; src/library/kept.test.ts asks `bodyBytes` about
--     the same file. Neither side can drift without one of the two going red.
--   · and the line itself is asked of the real function, as a real member: a body of exactly
--     131,072 bytes is kept and one of 131,073 is refused, in the words the client matches.
--
-- HOW TO RUN: db-guards.yml hands the JSON file in as the psql variable `cases` —
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -v cases="$(tr -d '\n' < supabase/tests/library-body-bytes.json)" \
--        -f supabase/tests/library-body-bytes.sql
-- Everything here is in one transaction that rolls back; it leaves nothing behind. It raises,
-- listing every failed case, if anything is wrong, and says how many it asked otherwise.
--
-- ⚠️ IT REFUSES TO PASS BY ASKING NOTHING: block 0 checks the function, the seed's member and the
-- number of cases that actually arrived before anything is asked of them.

begin;

create temp table body_cases on commit drop as
select ord, c from jsonb_array_elements(:'cases'::jsonb) with ordinality as t(c, ord);

do $$
declare
  o uuid := '00000000-0000-4000-a000-000000000001'; -- seedowner
  fails text[] := '{}';
  asked int := 0;
  r record;
  src text;
  said text;
  fits jsonb;
  over jsonb;
  n int;
begin
 begin
  /* ---------------------------------------------------------------- 0. the fixtures are real */
  if to_regprocedure('public.library_put(text,text,jsonb)') is null then
    raise exception 'FIXTURE: library_put(text,text,jsonb) does not exist';
  end if;
  if not exists (select 1 from public.profiles where user_id = o) then
    raise exception 'FIXTURE: the seed''s owner has no profile';
  end if;
  select count(*) into n from body_cases;
  if n < 24 then
    raise exception 'FIXTURE: only % bodies arrived from library-body-bytes.json', n;
  end if;

  /* ---------------------------------------------------------------- 1. every body in the file */
  for r in select ord, c from body_cases order by ord loop
    asked := asked + 1;
    if octet_length((r.c->'body')::text) is distinct from (r.c->>'bytes')::int then
      fails := array_append(fails, format('1: "%s" is %s bytes to the database and %s in the file',
        r.c->>'what', octet_length((r.c->'body')::text), r.c->>'bytes'));
    end if;
  end loop;

  /* ------------------------------------------------- 2. and that IS what the gate measures */
  src := pg_get_functiondef('public.library_put(text,text,jsonb)'::regprocedure);
  asked := asked + 1;
  if position('octet_length(p_body::text) > 131072' in src) = 0 then
    fails := array_append(fails,
      '2: library_put no longer refuses on octet_length(p_body::text) > 131072 — bodyBytes in src/library/kept.ts measures exactly that');
  end if;
  asked := asked + 1;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.member_library'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) ~ 'octet_length\(\(body\)::text\) <= 131072'
  ) then
    fails := array_append(fails, '2: member_library has no CHECK of octet_length(body::text) <= 131072');
  end if;

  /* --------------------------------- 3. the sentences the client tells apart by their words */
  foreach said in array array[
    'that one is too big to keep',
    'your library is full — delete something first',
    'your account is suspended'
  ] loop
    asked := asked + 1;
    if position('''' || said || '''' in src) = 0 then
      fails := array_append(fails, format('3: library_put no longer says "%s" (src/library/notKept.ts SAID)', said));
    end if;
  end loop;

  /* -------------------------------------------- 4. the line itself, through the real function */
  fits := jsonb_build_object('z', repeat('A', 131063));
  over := jsonb_build_object('z', repeat('A', 131064));
  asked := asked + 1;
  if octet_length(fits::text) <> 131072 or octet_length(over::text) <> 131073 then
    fails := array_append(fails, format('4: the two edge bodies measure %s and %s, not 131072 and 131073',
      octet_length(fits::text), octet_length(over::text)));
  end if;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  asked := asked + 1;
  begin
    perform public.library_put('art', 'body-bytes exactly at the line', fits);
  exception when others then
    fails := array_append(fails, '4: a body of exactly 131072 bytes was refused: ' || sqlerrm);
  end;
  asked := asked + 1;
  begin
    perform public.library_put('art', 'body-bytes one over the line', over);
    fails := array_append(fails, '4: a body of 131073 bytes was kept');
  exception when others then
    if sqlerrm <> 'that one is too big to keep' then
      fails := array_append(fails, '4: a body of 131073 bytes was refused in other words: ' || sqlerrm);
    end if;
  end;
  perform set_config('role', 'postgres', true);

  asked := asked + 1;
  select count(*) into n from public.member_library
   where user_id = o and kind = 'art' and name like 'body-bytes %';
  if n <> 1 then
    fails := array_append(fails, format('4: %s of the two edge bodies are in the table, not 1', n));
  end if;

 exception when others then
  fails := array_append(fails, 'UNEXPECTED after ' || asked || ' cases: ' || sqlerrm);
 end;
  perform set_config('role', 'postgres', true);
  if array_length(fails, 1) > 0 then
    raise exception E'library body bytes: % of % cases failed:\n  %', array_length(fails, 1), asked,
      array_to_string(fails, E'\n  ');
  end if;
  raise notice 'library body bytes: all % cases hold', asked;
end;
$$;

rollback;
