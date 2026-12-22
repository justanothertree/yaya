-- Read-only checks for docs/applied/2026-12-22-chronicle-branches-travel.DRAFT.sql (Part 4E). Nothing here
-- writes, and nothing here simulates a member: in production only the catalogue is asked. ✅ Both
-- were read on 22 Dec 2026, before and after `chronicle_branches_travel` (20261222103111), with 4A
-- and 4B already on, and every value matched.

-- ── CHECK A, before applying: production is what the draft was written against ────────────────
-- Expect exactly the md5s written in the draft's guard:
--   chronicle_export       9bb2b52fbccc5879ead3e617f101f627
--   chronicle_import       e8b9c4d5cf0c62f9a45a3a584f2de66a
--   chronicle_terms_clean  2e17e1c1e72d367cdbef1ac58e3fb51e   (4A, as db guards built it)
-- If any differs, stop: the draft refuses anyway.
select p.proname, md5(pg_get_functiondef(p.oid)) as def_md5
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   and p.proname in ('chronicle_export', 'chronicle_import', 'chronicle_terms_clean')
 order by 1;

-- ── CHECK B, after applying ─────────────────────────────────────────────────────────────────
-- Expect the two functions as db guards built them (printed by the "Run the Chronicle branch
-- export and import checks" step as "the export and import: …"; run 50990633420 on
-- chronicle/branch-hardening, 9f5d03af):
--   chronicle_export  8c80155eaf8cd196cacf0be9bb0a33f4
--   chronicle_import  05f104133f6ccd622662701c35ebf3a4
-- anon false and member true on both, and the markers below all true. If the draft changes, take
-- the figures from the newest green run.
select p.proname, md5(pg_get_functiondef(p.oid)) as def_md5,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as member
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   and p.proname in ('chronicle_export', 'chronicle_import')
 order by 1;
select position('''branches'', coalesce((' in e) > 0                         as export_has_branches,
       position('''branch'', a.branch_id' in e) > 0                          as export_files_activities,
       position('''version'', 1,' in e) > 0                                   as export_still_version_1,
       position('if v_branches >= 100' in i) > 0 and position('v_depth >= 4' in i) > 0
                                                                                as import_keeps_the_rules,
       position('''held'', n_held' in i) > 0                                  as import_answers_held,
       position('not coalesce((select public.chronicle_branch_is_hidden(b.id)' in i) > 0
                                                                                as import_asks_this_account
  from (select pg_get_functiondef('public.chronicle_export()'::regprocedure) as e,
               pg_get_functiondef('public.chronicle_import(jsonb)'::regprocedure) as i) x;
-- Expect open_under_private 0, now and always (unchanged by this draft, asked because a restore now
-- writes branches too).
select count(*) as open_under_private
  from public.chronicle_branches c
  join public.chronicle_branches p on p.id = c.parent_id and p.owner = c.owner
 where not c.private and p.private;
