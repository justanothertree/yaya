-- ✅ APPLIED to production 27 Dec 2026 as migration `a_colour_is_a_hex_colour`, version 20261227235711:
-- md5(statements[1]) = 9999b35c9205bedb14cba2f80ed4f1a7, this file's body. The record is
-- supabase/migrations/20261227235711_a_colour_is_a_hex_colour.sql, and db guards runs that
-- one, with the rollback, against supabase/tests/a-colour-is-a-hex-colour.sql.
--
-- (as drafted, 22 Dec 2026, OPEN-DECISIONS §62)
--
-- `circuit_people.color` is plain text with no rule, and the owner of a person can write any
-- string into it: `authenticated` holds INSERT and UPDATE on the table, and the policies ask only
-- whose row it is. Every place a person's colour is drawn hands it to a style
-- (`background: p.color`), and `url(https://…)` is a valid background, so a stored value like
-- that makes the browser of everybody who opens the board fetch an address the owner chose.
--
-- The client stopped trusting the column on the way IN on 22 Dec (safeColor,
-- src/circuit/catColors.ts). That covers this client. This is the half that covers everything
-- else: the rule on the TABLE, where every way in has to pass it. Five ways in were counted:
-- `add_self_to_circuit` (writes `p_color` unchecked), `_circuit_add_self` (writes a constant),
-- an owner's own INSERT and UPDATE through the API, and an upsert, which is both.
-- `admin_decide_person_claim` and `set_person_visibility` write the table and never the colour.
-- Every one of them ASSERTS a colour and none measures one, which is what makes a CHECK the
-- right place for it (CLAUDE.md §2, "count the write paths").
--
-- ⚠️ THE RULE IS safeColor'S, NOT THE SIX-DIGIT ONE the three other colour rules here use
-- (`chronicle_activities.colour`, `chronicle_branches.colour`, `set_my_profile_look`). The client
-- sends a person's whole row back on every edit of their grid, and for a person whose stored
-- colour is NULL or was not a colour, what it sends is safeColor's fallback, `#888`. A six-digit
-- rule would refuse that, and with it every grid edit by anybody whose colour is NULL. So the
-- two rules have to admit the same strings: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, in either
-- case, and nothing else. supabase/tests/hex-colour-cases.json is one list of strings put to
-- both this constraint (in CI) and safeColor (in vitest), so neither can drift alone. Which rule
-- is Evan's to choose (§62a); the six-digit one needs the client's fallback changed with it.
--
-- NULL passes, as it does in the two Chronicle rules: the column is nullable, the client reads
-- NULL as "no colour", and CI's own seed holds two people with none.
--
-- Measured read-only in production on 22 Dec 2026: 11 rows, every one `#rrggbb`, so the
-- constraint validates as it stands. It still asks again when it runs, and refuses by NAMING the
-- rows rather than with Postgres's bare "violated by some row".
--
-- ⚠️ IT REFUSES IF IT HAS ALREADY RUN, rather than passing quietly: a second run that did
-- nothing would look the same as a first run that worked.

do $mig$
declare
  v_bad int;
  v_ids text;
begin
  if exists (select 1 from pg_constraint
              where conrelid = 'public.circuit_people'::regclass
                and conname = 'circuit_people_color_check') then
    raise exception 'circuit_people_color_check is already there';
  end if;
  select count(*), string_agg(id, ', ' order by id) into v_bad, v_ids
    from public.circuit_people
   where color is not null
     and color !~ '^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$';
  if v_bad > 0 then
    raise exception 'circuit_people.color: % row(s) are not a hex colour: %', v_bad, v_ids;
  end if;
end $mig$;

alter table public.circuit_people
  add constraint circuit_people_color_check
  check (color is null or color ~ '^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$');
