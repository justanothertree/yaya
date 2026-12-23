-- ROLLBACK for docs/applied/2026-12-21-chronicle-branch-set-private.DRAFT.sql (Part 4B, OPEN-DECISIONS §43).
-- The draft is applied (migration `chronicle_branch_set_private`, 22 Dec 2026); this is not.
-- ⛔ Run only with Evan's yes. Roll this back BEFORE Part 4A's rollback,
-- which refuses while chronicle_branch_set_private exists.
--
-- PART 1 takes the switch away and touches no member's data. A branch somebody opened STAYS open:
-- the readers already treat an open branch as hiding nothing, so dropping the switch only stops
-- anybody opening or closing one from now on. db guards proves PART 1 leaves every chronicle
-- function exactly as it was before the draft.
--
-- PART 2 closes every open branch again. It is commented out because it changes members' own
-- choices (in the safe direction: things only stop showing). Ask Evan before running it.

-- ── PART 1 ─────────────────────────────────────────────────────────────────────────────────────
drop function if exists public.chronicle_branch_set_private(uuid, boolean, boolean);

-- ── PART 2 (ASK EVAN FIRST) ────────────────────────────────────────────────────────────────────
-- update public.chronicle_branches set private = true, updated_at = now() where not private;
