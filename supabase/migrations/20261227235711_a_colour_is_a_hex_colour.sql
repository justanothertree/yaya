-- ✅ APPLIED to production 27 Dec 2026 at 6:57 PM EST as migration `a_colour_is_a_hex_colour`, version
-- 20261227235711. Production recorded md5(statements[1]) = 9999b35c9205bedb14cba2f80ed4f1a7,
-- this file's body byte for byte. Evan, 27 Dec 2026: "you are explicitly approved to apply these 3
-- verified drafts (one at a time, verifying each)"; this is the second, applied once #596 was merged.
--
-- A person's colour in the Circuit is empty or a hex colour (OPEN-DECISIONS §62). The reasoning is in
-- docs/applied/2026-12-22-a-colour-is-a-hex-colour.DRAFT.sql; the way back is
-- docs/2026-12-22-a-colour-is-a-hex-colour.ROLLBACK.sql, which db guards runs.
--
-- Read just before it: 11 people, none without a colour, none the rule would refuse, and 2
-- constraints on the table. After: the same 11 people, and one constraint more, valid, admitting
-- exactly the four lengths. No row was written.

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
