-- ⛔ DRAFT — WAITING ON EVAN'S YES. NOT APPLIED, AND NOT TO BE APPLIED TO PRODUCTION WITHOUT IT.
-- Evan, 10 Dec 2026: "Map compare-and-swap: write the migration and tests in your worktree, and
-- show me the SQL. Don't apply it to production without my explicit yes." Nothing in this file is
-- to run anywhere but the `db guards` CI job's throwaway database, which loads it inside the test's
-- own transaction and rolls it back with the test (supabase/tests/park-map-cas.sql), then commits it
-- there for the race alone and drops it again (supabase/tests/park-map-cas-race.sh).
--
-- A write of a map to the account that names the copy it expects to replace, and answers with the
-- copy it wrote.
--
-- WHY. park_map_put replaces by name and checks nothing about which copy it replaces, so a map kept
-- on a phone was written over from a laptop by a press that said Keep. The map maker and the park
-- now ask park_map_mine at every press before they write (src/park/MapMaker.tsx's keep, and
-- ParkRoom's ⇪ Share), which leaves two round trips no client can close, one each side of the write:
--   * between the ask and the write, a phone's Keep of the same name is gone over at once;
--   * between the write and the read after it, a phone's Keep is what that read sees, and the page
--     records it as its own copy, so it is gone over at the next press instead.
-- The upsert keeps the row id and answers with nothing that says which copy it wrote, so nothing in
-- the browser can tell the two copies apart. This closes both. The write names the copy it may
-- replace and is refused if that is not what the account holds; and it answers with its own
-- updated_at, so the page can recognise its own copy in the next read.
--
-- WHAT. One new function, park_map_put_expecting(p_name, p_body, p_expected):
--   p_expected null          "I believe the account has no map by this name": written only if so.
--   p_expected a timestamp   "replace only the copy whose updated_at is exactly this".
--   Otherwise NOTHING is written, and it raises 'that map changed on your account since it was
--   read' with SQLSTATE PT409 (PostgREST answers HTTP 409) and a DETAIL saying what the account
--   holds now: that copy's updated_at in to_json's text form, or 'none'.
--   On success it returns the updated_at it wrote.
--
-- ⚠️ A NEW NAME, NOT A NEW PARAMETER, AND NOTHING THAT EXISTS IS TOUCHED. Bundles already open in
-- somebody's tab call park_map_put(p_name, p_body), and they must go on working, unchanged, until
-- they reload. A third parameter with a default is a second signature under the same name, and
-- PostgREST cannot always choose between overloads; the profile page version dropped and recreated
-- its function for that reason (docs/applied/2026-11-22-profile-page-version.DRAFT.sql), which this
-- cannot do without breaking the old bundles. So: no DROP, no ALTER, and park_map_put's body, RLS
-- and grants are as they were.
--
-- ⚠️ EVERY RULE park_map_put KEEPS, IN ITS WORDS AND ITS ORDER, BEFORE ANYTHING IS COMPARED. Signed
-- in; not suspended, by both of its checks; a name; sixteen maps and 12MB, both counted excluding
-- the name being written. The table's own CHECKs (2MB a body, 1 to 80 characters a name) apply to
-- both alike. The body below is park_map_put's, line for line, down to the write. The test asks
-- each rule of both functions and requires the same answer from each.
--
-- ⚠️ A REFUSAL, NOT A RETURNED "no". A caller that reads only `error`, which is what
-- saveMapToAccount did until now, would take a returned `{ written: false }` as success and say Kept
-- about a map that was never written: the silent half-save CLAUDE.md §4 describes. Raised, a lost
-- race cannot be mistaken for anything but a refusal, and PT409 tells it apart from every other one
-- without matching words: P0001 for the rules above, 23514 for the CHECKs, PGRST202 from a server
-- without this function. It is the house's own shape too: save_my_profile_blocks answers a page that
-- changed with 'page changed', PT409.
--
-- ⚠️ ONE STATEMENT COMPARES AND WRITES, SO TWO WRITES FROM ONE READ CANNOT BOTH WIN. Under READ
-- COMMITTED, the named case is a single UPDATE … WHERE updated_at = p_expected: a second transaction
-- with the same expectation waits on the first one's row lock, then re-checks its WHERE against the
-- version the first committed, finds a different updated_at, updates nothing, and is refused. The
-- null case is INSERT … ON CONFLICT (owner, name) DO NOTHING on park_maps_one_name_per_owner: the
-- second waits for the first's insert to commit, then does nothing, and is refused. A check in one
-- statement and a write in another would let both through, and no single-transaction test can see
-- the difference, which is why supabase/tests/park-map-cas-race.sh runs two real sessions.
--
-- ⚠️ THE STAMP IS CLOCK TIME, AND ALWAYS LATER THAN THE ONE IT REPLACES. park_map_put stamps now(),
-- the time its TRANSACTION began, so two writes in one transaction share a stamp, and a page holding
-- the first would be let over the second. clock_timestamp() moves within a transaction, and the
-- greatest() below makes a replacement strictly later than the copy it replaced even when the clock
-- has not moved on, or has stepped back. So the stamp a write answers with names that write.
--
-- ⚠️ MICROSECONDS. updated_at is timestamptz and a browser's Date holds milliseconds, so the client
-- hands back the server's own string untouched (src/park/mapsCloud.ts). A stamp that went through
-- `new Date()` loses its last three digits and is refused for ever. The test sends back the text
-- form to_json gives, in UTC and in another zone, and requires it to name the same copy. PostgREST
-- builds its JSON in Postgres, so park_map_mine's rows and this function's answer should both carry
-- that form; that last step is the one no test here reaches, and a mismatch costs the page one extra
-- confirming press, never a write (see keep in MapMaker.tsx).
--
-- PRIVILEGES: exactly park_map_put's. authenticated and service_role may execute; anon and PUBLIC
-- may not. `revoke … from public` does not cover anon in this project (CLAUDE.md §3), so both are
-- named; production's default ACL hands anon EXECUTE on every new function, which is why the CI
-- step puts those defaults back before loading this.
--
-- ⚠️ THE CLIENT DEPENDS ON THIS, SO ITS BRANCH CANNOT MERGE FIRST. Before this exists, a new bundle's
-- Keep and Share are refused with PGRST202 (no such function): signed in, a Keep is then kept in the
-- browser only, with PostgREST's own sentence after it, and a Share shows that sentence and writes
-- nothing. After it, an old bundle still calls park_map_put and still writes blind, as it does
-- today, until it reloads.
--
-- TESTED, in CI only: supabase/tests/park-map-cas.sql and supabase/tests/park-map-cas-race.sh, run
-- by .github/workflows/db-guards.yml with this file loaded, then against wrong versions of it, each
-- of which must go red.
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
