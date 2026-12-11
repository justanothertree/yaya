-- A map written to the account only over the copy it names
-- (docs/2026-12-10-park-map-compare-and-swap.DRAFT.sql), asked as every kind of caller: who may
-- call it, what it writes and what it refuses, the stamp it answers with, to the microsecond, and
-- that every rule park_map_put keeps it keeps in the same words. Each case is a real call under a
-- real role with real claims.
--
-- HOW TO RUN: db-guards.yml opens a transaction, loads the draft into it and then runs this file,
-- which rolls the lot back, so the draft is applied nowhere, the throwaway database included. It
-- raises, listing every failed check, if anything is wrong, and says how many it asked otherwise.
-- The same step then loads wrong versions of the draft the same way and requires this file to go
-- red on each, for its own reason.
--
-- ⚠️ ONE TRANSACTION CANNOT RACE ITSELF. Everything here is sequential, so it cannot tell a single
-- statement that compares and writes from a check followed by a write: both pass every case below.
-- supabase/tests/park-map-cas-race.sh asks that with two real sessions.
--
-- ⚠️ A REFUSAL COUNTS ONLY FOR ITS OWN REASON, so each names the SQLSTATE or the words it expects;
-- and a refusal that wrote anything is no refusal, so the row is read again after it, byte for byte.
--
-- ⚠️ IT REFUSES TO PASS BY ASKING NOTHING: block 0 checks the functions, the key and the seed's
-- members are there before anything is asked of them, and the verdict fails any section that
-- recorded nothing.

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

/* what a refusal said the account holds (its DETAIL), or null when the statement went through */
create function pg_temp.found(p_q text) returns text
language plpgsql as $$
declare v_detail text;
begin
  execute p_q;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return v_detail;
end $$;

/* the two writers as statements, so that a refusal can be caught and the two compared */
create function pg_temp.put(p_name text, p_body jsonb, p_expected timestamptz) returns text
language sql as $$
  select format('select public.park_map_put_expecting(%L, %L::jsonb, %L::timestamptz)',
                p_name, p_body, p_expected)
$$;
create function pg_temp.old_put(p_name text, p_body jsonb) returns text
language sql as $$
  select format('select public.park_map_put(%L, %L::jsonb)', p_name, p_body)
$$;

/* a member's map as stored: id, name, body and stamp to the microsecond. Read as postgres only,
   because a member holds no grant on park_maps at all */
create function pg_temp.stored(p_owner uuid, p_name text) returns text
language sql as $$
  select m.id::text || ' ' || m.name || ' ' || md5(m.body::text) || ' '
         || to_char(m.updated_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')
    from public.park_maps m
   where m.owner = p_owner and m.name = p_name
$$;

/* who is asking. `role` is set for the transaction, as chat-songs.sql does; the session user is
   postgres, so it may always come back */
create function pg_temp.act_as(p_user uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

/* postgres, to read what a member's call actually did */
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

grant execute on function pg_temp.ok(boolean, text, text), pg_temp.refusal(text), pg_temp.found(text),
  pg_temp.put(text, jsonb, timestamptz), pg_temp.old_put(text, jsonb), pg_temp.act_as(uuid),
  pg_temp.act_as_postgres(), pg_temp.act_as_anon() to anon, authenticated;

do $$
declare
  o uuid := '00000000-0000-4000-a000-000000000001'; -- seedowner: keeps the maps
  f uuid := '00000000-0000-4000-a000-000000000002'; -- seedfriend: a map of the same name, and the rules
  s uuid := '00000000-0000-4000-a000-000000000003'; -- seedstranger: suspended, then the 12MB budget
  /* three bodies that differ, so a write that landed shows in the row */
  b1 jsonb := '{"v":1,"name":"Meadow","pieces":[{"art":0}]}';
  b2 jsonb := '{"v":1,"name":"Meadow","pieces":[{"art":1}]}';
  b3 jsonb := '{"v":1,"name":"Meadow","pieces":[{"art":2}]}';
  small jsonb := '{"v":1,"name":"small"}';
  t1 timestamptz; t2 timestamptz; t timestamptz; tf timestamptz; prev timestamptz; t_first timestamptz;
  was text; was_f text; got text; old_got text; d text; tx text; mid text;
  n int; i int;
  c record;
begin
  /* ================================================================ 0. the fixtures are real */
  if to_regprocedure('public.park_map_put_expecting(text,jsonb,timestamptz)') is null then
    raise exception 'FIXTURE: park_map_put_expecting does not exist; is the draft loaded in this transaction?';
  end if;
  if to_regprocedure('public.park_map_put(text,jsonb)') is null then
    raise exception 'FIXTURE: park_map_put does not exist, so there are no rules to compare with';
  end if;
  if (select count(*) from public.profiles where user_id in (o, f, s)) <> 3 then
    raise exception 'FIXTURE: the seed''s owner, friend and stranger are not all there';
  end if;
  if exists (select 1 from public.park_maps where owner in (o, f, s)) then
    raise exception 'FIXTURE: the cast already has maps, so no count below starts from zero';
  end if;
  /* the key the null case's ON CONFLICT names: without it that insert raises instead of standing back */
  if not exists (
    select 1 from pg_constraint k
     where k.conrelid = 'public.park_maps'::regclass and k.contype = 'u'
       and k.conname = 'park_maps_one_name_per_owner'
       and (select array_agg(a.attname::text order by a.attname) from pg_attribute a
             where a.attrelid = k.conrelid and a.attnum = any (k.conkey)) = array['name', 'owner']) then
    raise exception 'FIXTURE: park_maps has no unique (owner, name), which the null case stands on';
  end if;
  update public.profiles set suspended = false where user_id in (o, f, s);
  /* every stamp below is spoken in UTC; section 4 says so again after it changes zone */
  perform set_config('timezone', 'UTC', true);

  /* ================================================================ 1. who holds what, and the shape */
  begin
    /* exactly park_map_put's ACL, role by role */
    foreach tx in array array['anon', 'authenticated', 'service_role'] loop
      perform pg_temp.ok(
        has_function_privilege(tx, 'public.park_map_put_expecting(text,jsonb,timestamptz)', 'execute')
          = has_function_privilege(tx, 'public.park_map_put(text,jsonb)', 'execute'),
        '1: ' || tx || ' holds on it what it holds on park_map_put');
    end loop;
    perform pg_temp.ok(not has_function_privilege('anon', 'public.park_map_put_expecting(text,jsonb,timestamptz)', 'execute'),
      '1: anon cannot execute it');
    perform pg_temp.ok(has_function_privilege('authenticated', 'public.park_map_put_expecting(text,jsonb,timestamptz)', 'execute'),
      '1: authenticated can execute it');
    perform pg_temp.ok(not exists (
        select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         where p.oid = 'public.park_map_put_expecting(text,jsonb,timestamptz)'::regprocedure
           and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
      '1: PUBLIC does not hold execute on it');
    perform pg_temp.ok((select p.prosecdef from pg_proc p
                         where p.oid = 'public.park_map_put_expecting(text,jsonb,timestamptz)'::regprocedure),
      '1: it is security definer');
    select array_to_string(p.proconfig, ',') into got from pg_proc p
     where p.oid = 'public.park_map_put_expecting(text,jsonb,timestamptz)'::regprocedure;
    select array_to_string(p.proconfig, ',') into old_got from pg_proc p
     where p.oid = 'public.park_map_put(text,jsonb)'::regprocedure;
    perform pg_temp.ok(got = old_got, '1: with park_map_put''s own pinned search_path',
      coalesce(got, 'none') || ' / ' || coalesce(old_got, 'none'));
    perform pg_temp.ok(pg_get_function_result('public.park_map_put_expecting(text,jsonb,timestamptz)'::regprocedure)
                       = 'timestamp with time zone',
      '1: it answers a timestamptz, the stamp it wrote');
    perform pg_temp.ok(pg_get_function_identity_arguments('public.park_map_put_expecting(text,jsonb,timestamptz)'::regprocedure)
                       = 'p_name text, p_body jsonb, p_expected timestamp with time zone',
      '1: it takes the name, the body and the copy it expects');
    /* a second signature under either name would leave PostgREST unable to choose */
    foreach tx in array array['park_map_put_expecting', 'park_map_put'] loop
      select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
       where ns.nspname = 'public' and p.proname = tx;
      perform pg_temp.ok(n = 1, '1: one signature only: ' || tx, n::text);
    end loop;
    /* block K of visibility-guards.sql asks this of every member-callable writer, and runs on a
       schema this draft is not in */
    perform pg_temp.ok((select p.prosrc ~ 'is_suspended' from pg_proc p
                         where p.oid = 'public.park_map_put_expecting(text,jsonb,timestamptz)'::regprocedure),
      '1: it carries the suspension guard the standing check looks for');
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '1: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 2. expecting no copy */
  begin
    perform pg_temp.act_as(o);
    t1 := public.park_map_put_expecting('Meadow', b1, null);
    perform pg_temp.ok(t1 is not null, '2: no copy, and none expected: written, answering its stamp');
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.park_maps m
     where m.owner = o and m.name = 'Meadow' and m.body = b1 and m.updated_at = t1;
    perform pg_temp.ok(n = 1, '2: the row holds that body, and the stamp answered to the microsecond', n::text);
    was := pg_temp.stored(o, 'Meadow');

    perform pg_temp.act_as(o);
    got := pg_temp.refusal(pg_temp.put('Meadow', b2, null));
    perform pg_temp.ok(got like 'PT409: %', '2: a copy there and none expected: refused as a lost race',
      coalesce(got, 'it went through'));
    d := pg_temp.found(pg_temp.put('Meadow', b2, null));
    perform pg_temp.ok(d = to_json(t1) #>> '{}', '2: and the refusal names the copy the account holds', d);
    /* the name is trimmed before anything is compared, as park_map_put trims it */
    got := pg_temp.refusal(pg_temp.put('  Meadow  ', b2, null));
    perform pg_temp.ok(got like 'PT409: %', '2: a padded name is the same name', coalesce(got, 'it went through'));
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(pg_temp.stored(o, 'Meadow') = was, '2: and the copy is untouched, byte for byte',
      pg_temp.stored(o, 'Meadow'));
    select count(*) into n from public.park_maps m where m.owner = o;
    perform pg_temp.ok(n = 1, '2: one map, not two', n::text);
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '2: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 3. expecting a copy */
  begin
    perform pg_temp.act_as_postgres();
    select m.id::text into mid from public.park_maps m where m.owner = o and m.name = 'Meadow';
    perform pg_temp.act_as(o);
    t2 := public.park_map_put_expecting('Meadow', b2, t1);
    perform pg_temp.ok(t2 > t1, '3: the copy it names: written, stamped later than the copy it replaced',
      coalesce(t2::text, 'no stamp'));
    perform pg_temp.act_as_postgres();
    /* the same id, because an open park points at the map by it (park_rooms.map_id) */
    select count(*) into n from public.park_maps m
     where m.owner = o and m.name = 'Meadow' and m.body = b2 and m.updated_at = t2 and m.id::text = mid;
    perform pg_temp.ok(n = 1, '3: the row holds the new body and the stamp answered, under the same id', n::text);
    was := pg_temp.stored(o, 'Meadow');

    perform pg_temp.act_as(o);
    got := pg_temp.refusal(pg_temp.put('Meadow', b3, t1));
    perform pg_temp.ok(got like 'PT409: %', '3: the copy it replaced, named again: refused',
      coalesce(got, 'it went through'));
    d := pg_temp.found(pg_temp.put('Meadow', b3, t1));
    perform pg_temp.ok(d = to_json(t2) #>> '{}', '3: and the refusal names the copy that is there now', d);
    got := pg_temp.refusal(pg_temp.put('Meadow', b3, t2 - interval '1 microsecond'));
    perform pg_temp.ok(got like 'PT409: %', '3: a microsecond early is another copy', coalesce(got, 'it went through'));
    got := pg_temp.refusal(pg_temp.put('Meadow', b3, t2 + interval '1 microsecond'));
    perform pg_temp.ok(got like 'PT409: %', '3: and so is a microsecond late', coalesce(got, 'it went through'));
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(pg_temp.stored(o, 'Meadow') = was, '3: and after all three the copy is untouched, byte for byte',
      pg_temp.stored(o, 'Meadow'));

    /* a copy named under a name the account does not hold: nothing is made in its place */
    perform pg_temp.act_as(o);
    got := pg_temp.refusal(pg_temp.put('Nowhere', b3, t2));
    perform pg_temp.ok(got like 'PT409: %', '3: a copy named that is not there: refused', coalesce(got, 'it went through'));
    d := pg_temp.found(pg_temp.put('Nowhere', b3, t2));
    perform pg_temp.ok(d = 'none', '3: and the refusal says the account holds none', d);
    /* deleted since it was read */
    t := public.park_map_put_expecting('Gone', b1, null);
    perform public.park_map_drop('Gone');
    got := pg_temp.refusal(pg_temp.put('Gone', b2, t));
    perform pg_temp.ok(got like 'PT409: %', '3: a copy deleted since it was read: refused, not made again',
      coalesce(got, 'it went through'));
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.park_maps m where m.owner = o and m.name in ('Nowhere', 'Gone');
    perform pg_temp.ok(n = 0, '3: neither name was written', n::text);
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '3: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 4. to the microsecond */
  begin
    perform pg_temp.act_as_postgres();
    update public.park_maps m set updated_at = '2026-12-01 10:00:00.123456+00'
     where m.owner = o and m.name = 'Meadow';
    was := pg_temp.stored(o, 'Meadow');
    perform pg_temp.act_as(o);
    /* what a browser's Date would send back: the same moment, three digits short */
    got := pg_temp.refusal(pg_temp.put('Meadow', b3, '2026-12-01T10:00:00.123Z'));
    perform pg_temp.ok(got like 'PT409: %', '4: the stamp cut to milliseconds is another copy',
      coalesce(got, 'it went through'));
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(pg_temp.stored(o, 'Meadow') = was, '4: and nothing was written');

    /* what the browser is handed: park_map_mine's row in to_json's text form, sent back as it came */
    perform pg_temp.act_as(o);
    select to_json(m.updated_at) #>> '{}' into tx from public.park_map_mine() m where m.name = 'Meadow';
    perform pg_temp.ok(tx = '2026-12-01T10:00:00.123456+00:00', '4: the list hands the browser all six digits', tx);
    t := public.park_map_put_expecting('Meadow', b3, tx::timestamptz);
    perform pg_temp.ok(t > '2026-12-01 10:00:00.123456+00'::timestamptz, '4: and sent back as it came, it names the copy',
      coalesce(t::text, 'refused'));
    /* the page recognises its own copy by comparing these two strings */
    perform pg_temp.ok((select to_json(m.updated_at)::text from public.park_map_mine() m where m.name = 'Meadow')
                       = to_json(t)::text,
      '4: the stamp answered and the list''s stamp for that copy are the same text', to_json(t)::text);

    /* in another zone the text changes and the copy does not. ⚠️ PINNED TO A WINTER STAMP FIRST:
       the write above stamped the run's own clock, and New York is -05:00 only in winter, so read
       from that stamp this said -04:00 from March to November and failed the right draft for most
       of every year (found in review) */
    perform pg_temp.act_as_postgres();
    update public.park_maps m set updated_at = '2026-12-01 10:00:00.654321+00'
     where m.owner = o and m.name = 'Meadow';
    t := '2026-12-01 10:00:00.654321+00';
    perform pg_temp.act_as(o);
    perform set_config('timezone', 'America/New_York', true);
    select to_json(m.updated_at) #>> '{}' into tx from public.park_map_mine() m where m.name = 'Meadow';
    perform pg_temp.ok(tx = '2026-12-01T05:00:00.654321-05:00', '4: (the list did speak in another zone)', tx);
    t2 := public.park_map_put_expecting('Meadow', b1, tx::timestamptz);
    perform pg_temp.ok(t2 > t, '4: and that text names the same copy', coalesce(t2::text, 'refused'));
    perform set_config('timezone', 'UTC', true);

    /* a stamp ending in zeros is written short, and the short text still names it */
    perform pg_temp.act_as_postgres();
    update public.park_maps m set updated_at = '2026-12-01 10:00:00.120000+00'
     where m.owner = o and m.name = 'Meadow';
    perform pg_temp.act_as(o);
    select to_json(m.updated_at) #>> '{}' into tx from public.park_map_mine() m where m.name = 'Meadow';
    perform pg_temp.ok(tx = '2026-12-01T10:00:00.12+00:00', '4: trailing zeros are dropped from the text', tx);
    t := public.park_map_put_expecting('Meadow', b2, tx::timestamptz);
    perform pg_temp.ok(t is not null, '4: and the short text still names the copy');
  exception when others then
    perform pg_temp.act_as_postgres();
    perform set_config('timezone', 'UTC', true);
    perform pg_temp.ok(false, '4: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 5. many writes in one transaction */
  begin
    perform pg_temp.act_as(o);
    t := public.park_map_put_expecting('Pond', b1, null);
    t_first := t;
    n := 0;
    for i in 1..50 loop
      prev := t;
      t := public.park_map_put_expecting('Pond', jsonb_build_object('i', i), prev);
      if t is null or t <= prev then n := n + 1; end if;
    end loop;
    perform pg_temp.ok(n = 0, '5: fifty writes in one transaction, each stamped later than the copy it replaced',
      n || ' were not');
    perform pg_temp.ok(t > now(), '5: (the stamps are the clock, not the time the transaction began)',
      t::text || ' against ' || now()::text);
    got := pg_temp.refusal(pg_temp.put('Pond', b2, t_first));
    perform pg_temp.ok(got like 'PT409: %', '5: and the first stamp names no copy any more',
      coalesce(got, 'it went through'));
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '5: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 6. another member's map of the same name */
  begin
    perform pg_temp.act_as_postgres();
    was := pg_temp.stored(o, 'Meadow');
    perform pg_temp.act_as(f);
    tf := public.park_map_put_expecting('Meadow', b3, null);
    perform pg_temp.ok(tf is not null, '6: a map of the same name on another account is no conflict');
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(pg_temp.stored(o, 'Meadow') = was, '6: and the first member''s copy is untouched');
    select m.updated_at into t from public.park_maps m where m.owner = o and m.name = 'Meadow';
    was_f := pg_temp.stored(f, 'Meadow');

    /* each member's stamp names only their own copy */
    perform pg_temp.act_as(f);
    got := pg_temp.refusal(pg_temp.put('Meadow', b1, t));
    perform pg_temp.ok(got like 'PT409: %', '6: another member''s stamp names nothing of yours',
      coalesce(got, 'it went through'));
    d := pg_temp.found(pg_temp.put('Meadow', b1, t));
    perform pg_temp.ok(d = to_json(tf) #>> '{}', '6: and the refusal tells you about your own copy, never theirs', d);
    perform pg_temp.act_as(o);
    got := pg_temp.refusal(pg_temp.put('Meadow', b1, tf));
    perform pg_temp.ok(got like 'PT409: %', '6: in either direction', coalesce(got, 'it went through'));
    t2 := public.park_map_put_expecting('Meadow', b1, t);
    perform pg_temp.ok(t2 > t, '6: while your own stamp still writes your own copy', coalesce(t2::text, 'refused'));
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(pg_temp.stored(f, 'Meadow') = was_f, '6: and theirs is untouched, byte for byte',
      pg_temp.stored(f, 'Meadow'));
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '6: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 7. nobody, and a token with nobody in it */
  begin
    perform pg_temp.act_as_anon();
    got := pg_temp.refusal(pg_temp.put('Meadow', b1, null));
    perform pg_temp.ok(got like '42501: %', '7: anon may not call it at all', coalesce(got, 'it went through'));
    perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
    perform set_config('role', 'authenticated', true);
    got := pg_temp.refusal(pg_temp.put('Meadow', b1, null));
    old_got := pg_temp.refusal(pg_temp.old_put('Meadow', b1));
    perform pg_temp.ok(position('sign in first' in coalesce(got, '')) > 0,
      '7: a token with no member in it: refused', coalesce(got, 'it went through'));
    perform pg_temp.ok(got = old_got, '7: in the words park_map_put uses', coalesce(old_got, 'it went through'));
    perform pg_temp.act_as_postgres();
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '7: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 8. a suspended member */
  begin
    perform pg_temp.act_as_postgres();
    insert into public.park_maps (owner, name, body, updated_at)
    values (s, 'Kept before', b1, '2026-11-01 09:00:00.654321+00');
    was := pg_temp.stored(s, 'Kept before');
    update public.profiles set suspended = true where user_id = s;
    perform pg_temp.act_as(s);
    for c in select * from (values
      ('a new map', 'Fresh', null::timestamptz),
      ('their own copy, named exactly', 'Kept before', '2026-11-01 09:00:00.654321+00'::timestamptz)
    ) v(what, nm, ex) loop
      got := pg_temp.refusal(pg_temp.put(c.nm, b2, c.ex));
      old_got := pg_temp.refusal(pg_temp.old_put(c.nm, b2));
      perform pg_temp.ok(position('your account is suspended' in coalesce(got, '')) > 0,
        '8: suspended, ' || c.what || ': refused', coalesce(got, 'it went through'));
      perform pg_temp.ok(got = old_got, '8: suspended, ' || c.what || ': in the words park_map_put uses',
        coalesce(old_got, 'it went through'));
    end loop;
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(pg_temp.stored(s, 'Kept before') = was, '8: and their map is untouched');
    select count(*) into n from public.park_maps m where m.owner = s;
    perform pg_temp.ok(n = 1, '8: and nothing new was made', n::text);
    update public.profiles set suspended = false where user_id = s;
    delete from public.park_maps m where m.owner = s;
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '8: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 9. every rule park_map_put keeps */
  begin
    perform pg_temp.act_as(f);
    /* the name, and the table's own CHECKs: each refused by both, in the same words */
    for c in select * from (values
      ('a blank name', '   ', small, 'a map needs a name'),
      ('no name at all', null, small, 'a map needs a name'),
      ('a name of 81 characters', repeat('n', 81), small, 'park_maps_name_len'),
      ('a body past 2MB', 'Huge', to_jsonb(repeat('x', 2097151)), 'park_maps_body_size'),
      ('no body at all', 'Empty', null::jsonb, 'not-null')
    ) v(what, nm, body, words) loop
      got := pg_temp.refusal(pg_temp.put(c.nm, c.body, null));
      old_got := pg_temp.refusal(pg_temp.old_put(c.nm, c.body));
      perform pg_temp.ok(position(c.words in coalesce(got, '')) > 0, '9: ' || c.what || ': refused',
        coalesce(got, 'it went through'));
      perform pg_temp.ok(got = old_got, '9: ' || c.what || ': in park_map_put''s words',
        coalesce(old_got, 'it went through'));
    end loop;
    /* the rules come before the compare: no stamp, right or wrong, is a way past one */
    got := pg_temp.refusal(pg_temp.put('   ', small, '2026-01-01 00:00:00+00'));
    perform pg_temp.ok(position('a map needs a name' in coalesce(got, '')) > 0, '9: a stamp is no way past a rule',
      coalesce(got, 'it went through'));

    /* sixteen maps: f holds Meadow, and fifteen more */
    perform pg_temp.act_as_postgres();
    insert into public.park_maps (owner, name, body)
    select f, 'Sixteen ' || g, small from generate_series(1, 15) g;
    select m.updated_at into t from public.park_maps m where m.owner = f and m.name = 'Sixteen 1';
    perform pg_temp.act_as(f);
    got := pg_temp.refusal(pg_temp.put('Seventeenth', small, null));
    old_got := pg_temp.refusal(pg_temp.old_put('Seventeenth', small));
    perform pg_temp.ok(position('sixteen maps already' in coalesce(got, '')) > 0, '9: a seventeenth map: refused',
      coalesce(got, 'it went through'));
    perform pg_temp.ok(got = old_got, '9: a seventeenth map: in park_map_put''s words', coalesce(old_got, 'it went through'));
    got := pg_temp.refusal(pg_temp.put('Seventeenth', small, t));
    perform pg_temp.ok(position('sixteen maps already' in coalesce(got, '')) > 0,
      '9: a seventeenth map with a stamp: the rule first, not the compare', coalesce(got, 'it went through'));
    /* counted excluding the name being written, so one of the sixteen can still be replaced */
    t2 := public.park_map_put_expecting('Sixteen 1', b1, t);
    perform pg_temp.ok(t2 > t, '9: one of the sixteen, over its own stamp: written', coalesce(t2::text, 'refused'));

    /* 12MB in all: s holds six maps of 2,000,002 bytes each */
    perform pg_temp.act_as_postgres();
    insert into public.park_maps (owner, name, body)
    select s, 'Big ' || g, to_jsonb(repeat('x', 2000000)) from generate_series(1, 6) g;
    select m.updated_at into t from public.park_maps m where m.owner = s and m.name = 'Big 1';
    perform pg_temp.act_as(s);
    got := pg_temp.refusal(pg_temp.put('Seventh', to_jsonb(repeat('x', 600000)), null));
    old_got := pg_temp.refusal(pg_temp.old_put('Seventh', to_jsonb(repeat('x', 600000))));
    perform pg_temp.ok(position('more than 12MB' in coalesce(got, '')) > 0, '9: past 12MB in all: refused',
      coalesce(got, 'it went through'));
    perform pg_temp.ok(got = old_got, '9: past 12MB in all: in park_map_put''s words', coalesce(old_got, 'it went through'));
    /* the controls: a map that fits, and a replacement whose old bytes are not counted against it */
    t2 := public.park_map_put_expecting('Seventh', to_jsonb(repeat('x', 500000)), null);
    perform pg_temp.ok(t2 is not null, '9: a map that fits the budget: written');
    t2 := public.park_map_put_expecting('Big 1', to_jsonb(repeat('y', 2000000)), t);
    perform pg_temp.ok(t2 > t, '9: one of the big ones, replaced by as many bytes: written', coalesce(t2::text, 'refused'));
    perform pg_temp.act_as_postgres();
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '9: stopped early', sqlstate || ': ' || sqlerrm);
  end;

  /* ================================================================ 10. the bundles still calling park_map_put */
  begin
    perform pg_temp.act_as_postgres();
    select m.updated_at into t from public.park_maps m where m.owner = o and m.name = 'Meadow';
    perform pg_temp.act_as(o);
    got := pg_temp.refusal(pg_temp.old_put('Meadow', b3));
    perform pg_temp.ok(got is null, '10: park_map_put still replaces by name, for a bundle open since before', got);
    got := pg_temp.refusal(pg_temp.old_put('Brand new', b3));
    perform pg_temp.ok(got is null, '10: and still keeps a new map', got);
    perform pg_temp.act_as_postgres();
    select count(*) into n from public.park_maps m
     where m.owner = o and m.name = 'Meadow' and m.body = b3 and m.updated_at <> t;
    perform pg_temp.ok(n = 1, '10: what it wrote is there, under a different stamp', n::text);
    /* so a page holding the stamp from before that write is refused rather than let over it */
    perform pg_temp.act_as(o);
    got := pg_temp.refusal(pg_temp.put('Meadow', b1, t));
    perform pg_temp.ok(got like 'PT409: %', '10: and a page holding the stamp before it is refused',
      coalesce(got, 'it went through'));
    perform pg_temp.act_as_postgres();
  exception when others then
    perform pg_temp.act_as_postgres();
    perform pg_temp.ok(false, '10: stopped early', sqlstate || ': ' || sqlerrm);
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
  /* a section that recorded nothing asked nothing, which is not a pass */
  select string_agg(sec, ', ') into v_silent
    from unnest(array['1','2','3','4','5','6','7','8','9','10']) sec
   where not exists (select 1 from pg_temp.checks ch where ch.label like sec || ':%');
  if v_silent is not null then
    raise exception 'PARK MAP CAS ASKED NOTHING in section(s) %', v_silent;
  end if;
  if v_failed > 0 then
    raise exception E'PARK MAP CAS FAILED -- % of % check(s):\n%', v_failed, v_asked, v_list;
  end if;
  raise notice 'park map compare-and-swap: all % checks hold', v_asked;
end $$;

select 'park map compare-and-swap holds' as result, count(*) as checks from pg_temp.checks;

rollback;
