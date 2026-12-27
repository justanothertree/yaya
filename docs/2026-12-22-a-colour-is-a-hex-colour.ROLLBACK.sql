-- The way back from docs/applied/2026-12-22-a-colour-is-a-hex-colour.DRAFT.sql (applied 27 Dec 2026
-- as `a_colour_is_a_hex_colour`; this is not): the constraint off, and nothing else, because the
-- draft adds nothing else. db-guards.yml runs this after the draft and requires the table's
-- constraints to be exactly what they were before it, so the way back is a tested one. It raises if
-- the constraint is not there, rather than passing on a database the draft never reached.
--
-- ⚠️ ROLLING BACK REOPENS THE COLUMN TO ANY TEXT: the owner of a person can again store a value
-- like `url(https://…)` in it. This client would draw it as grey (safeColor); anything else that
-- reads the column would be handed it as it stands.

alter table public.circuit_people drop constraint circuit_people_color_check;
