-- A move under a private branch closes everything inside it (Part 4F, OPEN-DECISIONS §43u).
--
-- ⛔ NEEDS docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql APPLIED FIRST (it calls 4A's move),
-- and refuses to run otherwise. It runs only on a throwaway database (the `db guards` job) and
-- rolls back. NEVER against production: it writes branches.
--
-- Without docs/applied/2026-12-22-chronicle-branch-move-closes-down.DRAFT.sql it FAILS, naming M: that is
-- the gap the draft closes, and db guards asks it of the database before the draft goes on.
--
-- WHAT IT ASKS:
--   M  an OPEN branch with open branches inside it, moved under a private one, comes out private
--      all the way down; and moving the middle one back to the trunk does not open it
--   K  the control: the same shape moved under an OPEN branch stays open all the way down, so the
--      fix closes only what the rule says it must
--   N  nothing of the owner's is open inside a private branch afterwards
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
grant select, insert on fails to authenticated, anon;
create temp table who as select '00000000-0000-4000-a000-000000000001'::uuid as owner;
grant select on who to authenticated, anon;

\set be_owner 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select owner from who), ''role'', ''authenticated'')::text, true) is not null as as_owner; set local role authenticated;'

do $$
begin
  if to_regprocedure('public.chronicle_branch_move(uuid, uuid, integer)') is null then
    raise exception 'apply the 4A draft before this file';
  end if;
end $$;

-- ── the tree, parents first, each flag set as written ───────────────────────────────────────────
insert into public.chronicle_branches (id, owner, parent_id, name, private) values
  ('00000000-0000-4000-b000-0000000000a1', (select owner from who), null, 'Move: shut', true),
  ('00000000-0000-4000-b000-0000000000a2', (select owner from who), null, 'Move: open', false),
  ('00000000-0000-4000-b000-0000000000a3', (select owner from who), '00000000-0000-4000-b000-0000000000a2', 'Move: open child', false),
  ('00000000-0000-4000-b000-0000000000a4', (select owner from who), '00000000-0000-4000-b000-0000000000a3', 'Move: open grandchild', false),
  ('00000000-0000-4000-b000-0000000000a5', (select owner from who), null, 'Move: open host', false),
  ('00000000-0000-4000-b000-0000000000a6', (select owner from who), null, 'Move: open guest', false),
  ('00000000-0000-4000-b000-0000000000a7', (select owner from who), '00000000-0000-4000-b000-0000000000a6', 'Move: open guest child', false);

insert into fails
select 'set-up: ' || name || ' is not as written', ''
  from public.chronicle_branches
 where owner = (select owner from who) and name like 'Move: open%' and private;

-- ── M. UNDER A PRIVATE BRANCH ───────────────────────────────────────────────────────────────────
:be_owner
select public.chronicle_branch_move('00000000-0000-4000-b000-0000000000a2', '00000000-0000-4000-b000-0000000000a1', null) is not null as moved;
reset role;
insert into fails
select 'M ' || name || ' stayed open under a private branch', ''
  from public.chronicle_branches
 where id in ('00000000-0000-4000-b000-0000000000a2', '00000000-0000-4000-b000-0000000000a3',
              '00000000-0000-4000-b000-0000000000a4')
   and not private;

:be_owner
select public.chronicle_branch_move('00000000-0000-4000-b000-0000000000a3', null, null) is not null as moved;
reset role;
insert into fails
select 'M Move: open child came back to the trunk open', ''
  from public.chronicle_branches where id = '00000000-0000-4000-b000-0000000000a3' and not private;
insert into fails
select 'M Move: open grandchild came out open with its parent', ''
  from public.chronicle_branches where id = '00000000-0000-4000-b000-0000000000a4' and not private;

-- ── K. UNDER AN OPEN BRANCH: nothing closes ─────────────────────────────────────────────────────
:be_owner
select public.chronicle_branch_move('00000000-0000-4000-b000-0000000000a6', '00000000-0000-4000-b000-0000000000a5', null) is not null as moved;
reset role;
insert into fails
select 'K ' || name || ' was closed by a move under an open branch', ''
  from public.chronicle_branches
 where id in ('00000000-0000-4000-b000-0000000000a6', '00000000-0000-4000-b000-0000000000a7')
   and private;

-- ── N. THE STANDING RULE ────────────────────────────────────────────────────────────────────────
insert into fails
select 'N ' || c.name || ' is open inside a private branch', ''
  from public.chronicle_branches c
  join public.chronicle_branches p on p.id = c.parent_id
 where c.owner = (select owner from who) and not c.private and public.chronicle_branch_is_hidden(p.id);

-- ── the report ─────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'chronicle branch move closes down: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), '; ') from fails);
  end if;
end $$;
select 'chronicle branch move closes down: all checks passed' as result;

rollback;
