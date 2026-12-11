-- ✅ APPLIED to production 11 Dec 2026 at 3:13 PM EST as migration `park_map_put_expecting`,
-- version 20261211201305 (stamped 11 Dec in UTC). Production recorded md5(statements[1]) =
-- 1d42770c9b70cb8eaed9b43955207c90, this file's body byte for byte. Evan, 11 Dec 2026: "YES, apply
-- park_map_put_expecting to production exactly as shown in your report (one function, no table or
-- row changes)".
--
-- A write of a map to the account that names the copy it expects to replace, and answers with the
-- copy it wrote. One new function: park_map_put, the park_maps table and their grants are as they
-- were, so a bundle already open in somebody's tab keeps working until it reloads. The reasoning,
-- rule by rule, is in docs/applied/2026-12-10-park-map-compare-and-swap.DRAFT.sql.
--
-- Read back after applying: security definer, search_path=public, EXECUTE held by authenticated
-- and service_role and by neither anon nor PUBLIC.
-- TESTED: supabase/tests/park-map-cas.sql and supabase/tests/park-map-cas-race.sh, run by
-- .github/workflows/db-guards.yml against this function and then against wrong versions of it.
-- ROLLBACK: drop function public.park_map_put_expecting(text, jsonb, timestamptz); and only while no
-- deployed bundle calls it.

create function public.park_map_put_expecting(p_name text, p_body jsonb, p_expected timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  mine int;
  held bigint;
  coming int;
  wrote timestamptz;
  holding timestamptz;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if coalesce(public.is_suspended(auth.uid()), false) then
    raise exception 'your account is suspended';
  end if;
  if exists (select 1 from public.profiles p
             where p.user_id = auth.uid() and coalesce(p.suspended, false) = true) then
    raise exception 'account suspended';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'a map needs a name';
  end if;

  coming := octet_length(p_body::text);

  -- ⚠️ BOTH COUNTED EXCLUDING THE NAME BEING WRITTEN, so saving over a map you already have is
  -- never refused for being one too many, nor for bytes you are about to replace.
  select count(*), coalesce(sum(octet_length(m.body::text)), 0)
    into mine, held
  from public.park_maps m
  where m.owner = auth.uid() and m.name <> trim(p_name);

  if mine >= 16 then
    raise exception 'that is sixteen maps already — delete one first';
  end if;
  if held + coming > 12582912 then
    raise exception 'that would be more than 12MB of maps — delete one to make room';
  end if;

  -- ⚠️ THE COMPARE IS PART OF THE WRITE, never a statement before it: a check followed by a write
  -- lets two writes from one read both through. And the stamp is the clock, never now().
  if p_expected is null then
    insert into public.park_maps (owner, name, body, updated_at)
    values (auth.uid(), trim(p_name), p_body, clock_timestamp())
    on conflict (owner, name) do nothing
    returning updated_at into wrote;
  else
    update public.park_maps m
       set body = p_body,
           updated_at = greatest(clock_timestamp(), m.updated_at + interval '1 microsecond')
     where m.owner = auth.uid() and m.name = trim(p_name) and m.updated_at = p_expected
    returning m.updated_at into wrote;
  end if;

  if wrote is null then
    select m.updated_at into holding
      from public.park_maps m
     where m.owner = auth.uid() and m.name = trim(p_name);
    raise exception 'that map changed on your account since it was read'
      using errcode = 'PT409',
            detail = coalesce(to_json(holding) #>> '{}', 'none'),
            hint = 'read your maps again';
  end if;
  return wrote;
end;
$$;

revoke all on function public.park_map_put_expecting(text, jsonb, timestamptz) from public, anon;
grant execute on function public.park_map_put_expecting(text, jsonb, timestamptz) to authenticated, service_role;
