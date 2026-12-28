-- Rollback for docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql (Part 4A). Run in one transaction.
-- The draft is applied (migration `chronicle_branch_writers`, 22 Dec 2026); this is not. ⛔ Only with
-- Evan's yes, and only after the rollbacks of 4E and 4B, which call what this removes.
-- db guards runs PART 1 after the draft and checks the catalogue comes back exactly as
-- 20261220065946 left it.
--
-- If Part 4B (chronicle_branch_set_private) is applied, roll IT back first: this refuses while it
-- is there, because 4B's switch is written against these writers.

-- ── PART 1: the writers go; every member's branches and filings stay ──────────────────────────
-- Safe at any time. What members made stays exactly as it is: the four readers go on hiding
-- whatever is filed in a private branch, and every branch is private, so nothing anybody can see
-- changes. Members simply cannot make, move or file anything until the writers come back.
do $rb$
begin
  if to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is not null then
    raise exception 'roll back Part 4B (chronicle_branch_set_private) before this';
  end if;
end $rb$;

drop function if exists public.chronicle_file(text, uuid, uuid, boolean);
drop function if exists public.chronicle_branch_drop(uuid, boolean);
drop function if exists public.chronicle_branch_archive(uuid, boolean);
drop function if exists public.chronicle_branch_move(uuid, uuid, integer);
drop function if exists public.chronicle_branch_save(uuid, uuid, text, text, text[], text[], text[], text, integer);
drop function if exists public.chronicle_filed_mine();
drop function if exists public.chronicle_branches_mine();
drop function if exists public.chronicle_branch_is_archived(uuid);
drop function if exists public.chronicle_terms_clean(text[]);

-- The three grants the draft took away, put back so this is the exact way back to what
-- 20261220065946 left. None of the three can do anything when a member calls it; leaving them
-- revoked is also fine, and is the better state if this rollback is ever kept for good.
grant execute on function public.chronicle_terms_ok(text[]) to authenticated;
grant execute on function public.chronicle_branch_private_sync() to authenticated;
grant execute on function public.chronicle_branch_private_down() to authenticated;

-- ── PART 2: ⛔ ASK EVAN FIRST — it deletes members' data and cannot be undone ──────────────────
-- Only if every branch members made is to go as well. Unfiling widens: anything shared at its own
-- level that a branch was hiding starts showing to friends again. Count it before deciding:
--   select count(*) from public.chronicle_activities where branch_id is not null and visibility <> 'private';
--   select count(*) from public.chronicle_goals      where branch_id is not null and visibility <> 'private';
--
-- update public.chronicle_activities set branch_id = null where branch_id is not null;
-- update public.chronicle_goals      set branch_id = null where branch_id is not null;
-- update public.chronicle_routines   set branch_id = null where branch_id is not null;
-- update public.chronicle_notes      set branch_id = null where branch_id is not null;
-- delete from public.chronicle_branches;
