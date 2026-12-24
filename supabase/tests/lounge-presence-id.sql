-- The Lounge's opaque presence id (migration 20261130*_lounge_presence_ids), asked as every kind of
-- caller: who may call my_lounge_presence_id and read its table, what it answers, and when the
-- answer changes. Each case is a real call under a real role with real claims.
--
-- HOW TO RUN: db-guards.yml applies the migration in one transaction, as production ran it, then
-- runs this file. Everything here is in one transaction that rolls back; it leaves nothing behind.
-- It raises, listing every failed case, if anything is wrong, and says how many it asked otherwise.
--
-- WHY IT EXISTS: Lounge presence was keyed by the member's account id, and a presence key is
-- visible to everybody on the channel — so every Lounge member could read the account behind each
-- alias straight out of presenceState(). The id this function issues replaces it, and is worth
-- exactly as much as these three properties:
--   · it is NOT the account id, and nobody but its owner is ever given it;
--   · it is the SAME across calls, so one person in two tabs is still one person in the room;
--   · it CHANGES with the Lounge name, so a new name cannot be linked to the old one by its key.
--
-- ⚠️ IT REFUSES TO PASS BY ASKING NOTHING: block 0 checks the function, the table and the seed's
-- members are there before anything is asked of them.

begin;

do $$
declare
  o  uuid := '00000000-0000-4000-a000-000000000001'; -- seedowner
  f  uuid := '00000000-0000-4000-a000-000000000002'; -- seedfriend
  nobody uuid := '00000000-0000-4000-a000-0000000000ff'; -- a token for an account with no profile
  fails text[] := '{}';
  asked int := 0;
  a1 uuid; a2 uuid; a3 uuid; a4 uuid; b1 uuid;
  t text;
  priv text;
begin
 begin
  /* ---------------------------------------------------------------- 0. the fixtures are real */
  if to_regprocedure('public.my_lounge_presence_id()') is null then
    raise exception 'FIXTURE: my_lounge_presence_id() does not exist; is the migration applied?';
  end if;
  if to_regclass('public.lounge_presence_ids') is null then
    raise exception 'FIXTURE: public.lounge_presence_ids does not exist';
  end if;
  if (select count(*) from public.profiles where user_id in (o, f)) <> 2 then
    raise exception 'FIXTURE: the seed''s owner and friend do not both have profiles';
  end if;
  update public.profiles set lounge_display_name = 'Blue Heron' where user_id = o;
  update public.profiles set lounge_display_name = 'Night Owl' where user_id = f;

  /* ---------------------------------------------------------------- 1. who holds what */
  asked := asked + 1;
  if has_function_privilege('anon', 'public.my_lounge_presence_id()', 'execute') then
    fails := array_append(fails, '1: anon can execute my_lounge_presence_id');
  end if;
  asked := asked + 1;
  if not has_function_privilege('authenticated', 'public.my_lounge_presence_id()', 'execute') then
    fails := array_append(fails, '1: authenticated cannot execute my_lounge_presence_id');
  end if;
  asked := asked + 1;
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              where p.oid = 'public.my_lounge_presence_id()'::regprocedure
                and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    fails := array_append(fails, '1: PUBLIC holds execute on my_lounge_presence_id');
  end if;
  /* every table privilege, because RLS does not cover TRUNCATE (CLAUDE.md §3) */
  foreach t in array array['anon', 'authenticated'] loop
    foreach priv in array array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
      asked := asked + 1;
      if has_table_privilege(t, 'public.lounge_presence_ids', priv) then
        fails := array_append(fails, format('1: %s holds %s on lounge_presence_ids', t, priv));
      end if;
    end loop;
  end loop;
  asked := asked + 1;
  if not (select relrowsecurity from pg_class where oid = 'public.lounge_presence_ids'::regclass) then
    fails := array_append(fails, '1: RLS is off on lounge_presence_ids');
  end if;

  /* ---------------------------------------------------------------- 2. a guest, calling it */
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  asked := asked + 1;
  begin
    perform public.my_lounge_presence_id();
    fails := array_append(fails, '2: a guest was issued a presence id');
  exception when insufficient_privilege then null;
  end;
  perform set_config('role', 'postgres', true);

  /* ---------------------------------------------------------------- 3. what a member is told */
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  a1 := public.my_lounge_presence_id();
  a2 := public.my_lounge_presence_id();
  asked := asked + 1;
  if a1 is null then fails := array_append(fails, '3: a member with a Lounge name was issued nothing'); end if;
  asked := asked + 1;
  if a1 = o then fails := array_append(fails, '3: the presence id IS the account id'); end if;
  asked := asked + 1;
  if a1 is distinct from a2 then
    fails := array_append(fails, '3: asking twice under one name gave two ids — two tabs would be two people');
  end if;
  asked := asked + 1;
  begin
    perform 1 from public.lounge_presence_ids;
    fails := array_append(fails, '3: a member could read lounge_presence_ids directly');
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', f, 'role', 'authenticated')::text, true);
  b1 := public.my_lounge_presence_id();
  asked := asked + 1;
  if b1 is null or b1 = a1 or b1 = f then
    fails := array_append(fails, '3: the friend was not issued an id of their own');
  end if;

  /* ---------------------------------------------------------------- 4. a new name, a new id */
  perform set_config('role', 'postgres', true);
  update public.profiles set lounge_display_name = 'Quiet Fox' where user_id = o;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  a3 := public.my_lounge_presence_id();
  a4 := public.my_lounge_presence_id();
  asked := asked + 1;
  if a3 is null or a3 = a1 then
    fails := array_append(fails, '4: a new Lounge name kept the old id, so the two names can be linked');
  end if;
  asked := asked + 1;
  if a3 is distinct from a4 then
    fails := array_append(fails, '4: the new name''s id is not stable');
  end if;
  /* the friend, untouched, keeps theirs */
  perform set_config('request.jwt.claims', json_build_object('sub', f, 'role', 'authenticated')::text, true);
  asked := asked + 1;
  if public.my_lounge_presence_id() is distinct from b1 then
    fails := array_append(fails, '4: somebody else''s rename changed the friend''s id');
  end if;

  /* ---------------------------------------------------------------- 5. the edges */
  perform set_config('request.jwt.claims', json_build_object('sub', nobody, 'role', 'authenticated')::text, true);
  asked := asked + 1;
  if public.my_lounge_presence_id() is not null then
    fails := array_append(fails, '5: an account with no Lounge name was issued an id');
  end if;
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  asked := asked + 1;
  begin
    perform public.my_lounge_presence_id();
    fails := array_append(fails, '5: a token with no sub was issued an id');
  exception when sqlstate '28000' then null;
  end;
  perform set_config('role', 'postgres', true);

 exception when others then
  fails := array_append(fails, 'UNEXPECTED after ' || asked || ' cases: ' || sqlerrm);
 end;
  perform set_config('role', 'postgres', true);
  if array_length(fails, 1) > 0 then
    raise exception E'lounge presence id: % of % cases failed:\n  %', array_length(fails, 1), asked,
      array_to_string(fails, E'\n  ');
  end if;
  raise notice 'lounge presence id: all % cases hold', asked;
end;
$$;

rollback;
