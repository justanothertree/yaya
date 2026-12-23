-- Read-only checks for docs/applied/2026-12-21-chronicle-branch-set-private.DRAFT.sql (Part 4B). Nothing here
-- writes. ✅ Both were read on 22 Dec 2026, before and after `chronicle_branch_set_private`
-- (20261222103006), with 4A's Check B already passed, and every value matched.

-- ── CHECK A, before applying: production is what 4A left ──────────────────────────────────────
-- Expect the fourteen functions the draft's guard names, with exactly the md5s written in that guard
-- (the five from 20261220065946 and the nine from 4A as db guards built them). If any differs, stop:
-- the draft refuses anyway.
select p.proname, md5(pg_get_functiondef(p.oid)) as def_md5
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   and p.proname in ('chronicle_branch_is_hidden', 'chronicle_friends_log', 'chronicle_sharing_mine',
                     'feed_recent', 'get_member_chronicle', 'chronicle_branches_mine', 'chronicle_filed_mine',
                     'chronicle_terms_clean', 'chronicle_branch_is_archived', 'chronicle_branch_save',
                     'chronicle_branch_move', 'chronicle_branch_archive', 'chronicle_branch_drop', 'chronicle_file')
 order by 1;
-- Expect: no_switch true and open_branches 0. Without the switch nobody can have opened a branch,
-- so a branch that is open means something other than these drafts has written to the table.
select to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is null as no_switch,
       (select count(*) from public.chronicle_branches where not private) as open_branches;

-- ── CHECK B, after applying ─────────────────────────────────────────────────────────────────
-- Expect the switch as db guards built it (run 50990633420 on chronicle/branch-hardening,
-- 9f5d03af, printed by the "Run the Chronicle branch privacy switch checks" step as "the switch: …";
-- Part 4F made it lock the rows it counts, which moved it from 0e1de62a…):
--   chronicle_branch_set_private  0ad74cd8c424e2956b6b8c959e5ec628
-- with anon false and member true; and the fourteen above unchanged. If the draft changes, take the
-- figure from the newest green run.
select p.proname, md5(pg_get_functiondef(p.oid)) as def_md5,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as member
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   and p.proname = 'chronicle_branch_set_private';
-- Expect: open_branches 0 (applying it opens nothing), and open_under_private 0, now and always:
-- an open branch under a private one would mean the trigger that keeps a child private had failed.
select (select count(*) from public.chronicle_branches where not private) as open_branches,
       (select count(*) from public.chronicle_branches c
          join public.chronicle_branches p on p.id = c.parent_id and p.owner = c.owner
         where not c.private and p.private) as open_under_private;
