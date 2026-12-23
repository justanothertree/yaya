-- ROLLBACK for docs/applied/2026-12-22-chronicle-branch-move-closes-down.DRAFT.sql (Part 4F, §43u).
-- The draft is applied (migration `chronicle_branch_move_closes_down`, 22 Dec 2026); this is not.
-- ⛔ Run only with Evan's yes. It puts the trigger back as
-- Part 2 made it: AFTER UPDATE OF private. No member's data is touched.
--
-- ⚠️ THAT REOPENS THE GAP the draft closed: with 4A applied, a move under a private branch can
-- again leave an open branch inside it. Roll back 4A's writers first, or not at all.

do $guard$
declare
  v_cols text[];
begin
  select array(select a.attname::text
                 from unnest(t.tgattr::int2[]) k
                 join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = k
                order by a.attname)
    into v_cols
    from pg_trigger t
   where t.tgrelid = 'public.chronicle_branches'::regclass
     and t.tgname = 'chronicle_branches_private_down'
     and not t.tgisinternal;
  if v_cols is distinct from array['parent_id', 'private'] then
    raise exception 'not the trigger the draft made: chronicle_branches_private_down on %',
      coalesce(v_cols::text, 'nothing');
  end if;
end $guard$;

drop trigger chronicle_branches_private_down on public.chronicle_branches;
create trigger chronicle_branches_private_down
  after update of private on public.chronicle_branches
  for each row when (new.private and not old.private)
  execute function public.chronicle_branch_private_down();
