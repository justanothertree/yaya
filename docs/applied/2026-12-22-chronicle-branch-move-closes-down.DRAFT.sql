-- ✅ APPLIED to production 22 Dec 2026 as migration `chronicle_branch_move_closes_down`, version
-- 20261222102728: md5(statements[1]) = 6904b458a2a6d5fbd95524617a37834d, this file's body. The
-- record is supabase/migrations/20261222102728_chronicle_branch_move_closes_down.sql.
--
-- (as drafted) A MOVE UNDER A PRIVATE BRANCH CLOSES EVERYTHING INSIDE IT (Part 4F, OPEN-DECISIONS
-- §35u). It went on before Part 4A (docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql),
-- whose move is the first writer that can reach the gap this closes.
--
-- WHY. The tree's one privacy rule is that nothing is open inside a private branch. Part 2 keeps it
-- with two triggers on chronicle_branches:
--   chronicle_branches_private_sync   BEFORE INSERT OR UPDATE OF parent_id, private
--     a branch whose parent is private becomes private
--   chronicle_branches_private_down   AFTER UPDATE OF private, WHEN (new.private AND NOT old.private)
--     a branch that becomes private closes its children (and they, theirs)
-- chronicle_branch_move sets parent_id, sort and updated_at. When it moves an OPEN branch under a
-- private one, the BEFORE trigger makes it private — and the AFTER trigger does not fire, because a
-- column-specific trigger fires on the columns NAMED IN THE UPDATE, and a change a BEFORE trigger
-- makes is not one of them (Postgres, CREATE TRIGGER: "changes made to the row's contents by
-- BEFORE UPDATE triggers are not considered"). So its open children stay open inside a private
-- branch. Hidden for now, because readers walk up the tree; but a later move of that child to the
-- trunk brings it out OPEN, and anything filed in it starts showing with nobody asked. 4B's switch
-- assumes the rule holds too: opening the parent counts only what is filed in the parent.
-- Found by the 4F review, reachable as soon as an open branch can exist under 4A: through 4B's
-- switch, or a restored file (4E).
--
-- THE FIX is one word in the second trigger: AFTER UPDATE OF parent_id, private. Its WHEN clause
-- already asks the right question — did this row just become private — so a move under an OPEN
-- branch still closes nothing. The function is unchanged.
--
-- No member's data is touched. The guard refuses if any branch is ALREADY open inside a private
-- one: repairing that would be a write to members' rows, which needs Evan's yes of its own.

-- ── 0. THE GUARD ─────────────────────────────────────────────────────────────────────────────────
do $guard$
declare
  v_cols text[];
  v_bad int;
begin
  select array(select a.attname::text
                 from unnest(t.tgattr::int2[]) k
                 join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = k
                order by a.attname)
    into v_cols
    from pg_trigger t
   where t.tgrelid = 'public.chronicle_branches'::regclass
     and t.tgname = 'chronicle_branches_private_down'
     and not t.tgisinternal
     and t.tgfoid = 'public.chronicle_branch_private_down()'::regprocedure
     and t.tgqual is not null;
  if v_cols = array['parent_id', 'private'] then
    raise exception 'already there: a move closes down';
  end if;
  if v_cols is distinct from array['private'] then
    raise exception 'not the trigger this was written against: chronicle_branches_private_down on %',
      coalesce(v_cols::text, 'nothing');
  end if;
  select count(*) into v_bad
    from public.chronicle_branches c
    join public.chronicle_branches p on p.id = c.parent_id
   where not c.private and public.chronicle_branch_is_hidden(p.id);
  if v_bad > 0 then
    raise exception 'a branch is already open inside a private one (%); repairing that writes to members'' rows and needs Evan''s yes',
      v_bad;
  end if;
end $guard$;

-- ── 1. THE TRIGGER ───────────────────────────────────────────────────────────────────────────────
drop trigger chronicle_branches_private_down on public.chronicle_branches;
create trigger chronicle_branches_private_down
  after update of parent_id, private on public.chronicle_branches
  for each row when (new.private and not old.private)
  execute function public.chronicle_branch_private_down();

-- ── 2. THE CENSUS ────────────────────────────────────────────────────────────────────────────────
do $census$
declare
  v_def text;
begin
  select pg_get_triggerdef(t.oid) into v_def
    from pg_trigger t
   where t.tgrelid = 'public.chronicle_branches'::regclass and t.tgname = 'chronicle_branches_private_down';
  if v_def is null
     or v_def !~ 'AFTER UPDATE OF parent_id, private ON public\.chronicle_branches FOR EACH ROW WHEN \(\(new\.private AND \(NOT old\.private\)\)\)' then
    raise exception 'the trigger is not the one this draft makes: %', coalesce(v_def, 'missing');
  end if;
  if (select pg_get_triggerdef(t.oid) from pg_trigger t
       where t.tgrelid = 'public.chronicle_branches'::regclass and t.tgname = 'chronicle_branches_private_sync')
     !~ 'BEFORE INSERT OR UPDATE OF parent_id, private ON public\.chronicle_branches FOR EACH ROW' then
    raise exception 'chronicle_branches_private_sync is not the one Part 2 made';
  end if;
end $census$;
