-- Read-only checks for docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql (Part 4A). Nothing here
-- writes. ✅ Both were read on 22 Dec 2026, before and after `chronicle_branch_writers`
-- (20261222102935), and every value matched.

-- ── CHECK A, before applying: production is what 20261220065946 left ────────────────────────────
-- Expect exactly these (Check B of 20261220065946, read 20 Dec 2026):
--   chronicle_branch_is_hidden  ab824061ccc56bad2cfee7a524c4bc80
--   chronicle_friends_log       2b19f7c6f90260b119c640f318447255
--   chronicle_sharing_mine      d933d0c64d6aecdb80884d7008acfedb
--   feed_recent                 cfa59aaed478322ec2b983f583fe341c
--   get_member_chronicle        6639e3616423d2bc152e689f69f10631
-- If any differs, stop: the draft refuses anyway, and these writers were proven against those.
select p.proname, md5(pg_get_functiondef(p.oid)) as def_md5
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   and p.proname in ('chronicle_branch_is_hidden', 'chronicle_friends_log', 'chronicle_sharing_mine',
                     'feed_recent', 'get_member_chronicle')
 order by 1;
-- Expect zero rows: nothing the draft creates is there yet.
select p.proname
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('chronicle_branches_mine', 'chronicle_filed_mine', 'chronicle_terms_clean',
                     'chronicle_branch_is_archived', 'chronicle_branch_save', 'chronicle_branch_move',
                     'chronicle_branch_archive', 'chronicle_branch_drop', 'chronicle_file',
                     'chronicle_branch_set_private', 'chronicle_branch_open');
-- Expect: branches 0 and filed 0 (no member can have made one), and members still executing the
-- three non-RPC functions (true, true, true) — which the draft takes away.
select (select count(*) from public.chronicle_branches) as branches,
       (select count(*) from public.chronicle_activities where branch_id is not null)
     + (select count(*) from public.chronicle_goals where branch_id is not null)
     + (select count(*) from public.chronicle_routines where branch_id is not null)
     + (select count(*) from public.chronicle_notes where branch_id is not null) as filed,
       has_function_privilege('authenticated', 'public.chronicle_terms_ok(text[])', 'execute') as terms_ok,
       has_function_privilege('authenticated', 'public.chronicle_branch_private_sync()', 'execute') as sync,
       has_function_privilege('authenticated', 'public.chronicle_branch_private_down()', 'execute') as down;

-- ── CHECK B, after applying ─────────────────────────────────────────────────────────────────
-- Expect the nine functions as CI built them (db guards run 50966148519 on chronicle/branch-writers,
-- e6635b77, printed by the "Run the Chronicle branch writer checks" step as "after the writers: …"),
-- except chronicle_branch_drop and chronicle_file, which Part 4F changed (they lock the rows they
-- count: db guards run 50990633420 on chronicle/branch-hardening, 9f5d03af, the same step), and
-- the five above unchanged:
--   chronicle_branch_archive      7f5f1f95150a8809900f2099d6f369c8
--   chronicle_branch_drop         777e1f6bf741f6c994adaf7c88687488
--   chronicle_branch_is_archived  7d18c6b0ad00b599fd18e054ef3e30c4
--   chronicle_branch_move         532a17fcd586bfd5f8d7c36218ef9bd7
--   chronicle_branch_save         9fedbd1ef1a46343ddf50fe3aebe2372
--   chronicle_branches_mine       6202843b08d6d4689fe595db7e7c5c42
--   chronicle_file                24d09bbaafc1f03670dd387b85d11203
--   chronicle_filed_mine          62bb08359fc18115c65e692cfbb2fbe5
--   chronicle_terms_clean         2e17e1c1e72d367cdbef1ac58e3fb51e
-- If the draft changes, these change with it: take them from the newest green run.
select p.proname, md5(pg_get_functiondef(p.oid)) as def_md5,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as member
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   and p.proname in ('chronicle_branches_mine', 'chronicle_filed_mine', 'chronicle_terms_clean',
                     'chronicle_branch_is_archived', 'chronicle_branch_save', 'chronicle_branch_move',
                     'chronicle_branch_archive', 'chronicle_branch_drop', 'chronicle_file',
                     'chronicle_terms_ok', 'chronicle_branch_private_sync', 'chronicle_branch_private_down',
                     'chronicle_branch_is_hidden', 'chronicle_friends_log', 'chronicle_sharing_mine',
                     'feed_recent', 'get_member_chronicle')
 order by 1;
-- Expect: anon false on all seventeen; member true on the seven RPCs (branches_mine, filed_mine,
-- branch_save, branch_move, branch_archive, branch_drop, file) and the four readers, false on the six
-- helpers (terms_clean, branch_is_archived, terms_ok, private_sync, private_down, branch_is_hidden).
-- chronicle_branch_set_private must not be there.
select to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is null as no_set_private,
       (select relrowsecurity from pg_class where oid = 'public.chronicle_branches'::regclass) as rls_on,
       (select count(*) from pg_policy where polrelid = 'public.chronicle_branches'::regclass) as policies,
       (select string_agg(r || ':' || pr, ',')
          from unnest(array['anon', 'authenticated']) r,
               unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) pr
         where has_table_privilege(r, 'public.chronicle_branches', pr)) as stray_grants,
       (select count(*) from public.chronicle_branches where not private) as open_branches;
-- Expect: no_set_private true, rls_on true, policies 0, stray_grants null, open_branches 0.
