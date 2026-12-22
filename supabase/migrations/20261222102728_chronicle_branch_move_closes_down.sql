-- ✅ APPLIED to production 22 Dec 2026 at 5:27 AM EST as migration `chronicle_branch_move_closes_down`,
-- version 20261222102728. Production recorded md5(statements[1]) = 6904b458a2a6d5fbd95524617a37834d,
-- this file's body byte for byte. Evan, 22 Dec 2026: "Apply all four", to applying the four branch
-- drafts in order from the tip of #578: this, the writers, the privacy switch, then the export and
-- import. This went first, so no writer that can move a branch was ever live without it.
--
-- A move under a private branch closes everything inside it (OPEN-DECISIONS §35u): the downhill
-- trigger now fires when a branch's parent changes as well as when its own flag does. The
-- reasoning, the guard and the proof are in
-- docs/applied/2026-12-22-chronicle-branch-move-closes-down.DRAFT.sql and db guards on #578.
--
-- Check A before it: the downhill trigger watched the flag alone, the sync trigger was Part 2's, and
-- there were no branches at all. Check B after it: the downhill trigger watches the parent and the
-- flag with its condition unchanged, the sync trigger is untouched, and no branch is open inside a
-- private one.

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
