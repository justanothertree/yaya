-- Read-only checks for docs/applied/2026-12-16-chronicle-branches-and-readers.DRAFT.sql. Nothing here
-- writes. ✅ Both were read on 20 Dec 2026, before and after `chronicle_branches_and_readers`
-- (20261220065946), and every value matched.

-- ── CHECK A, before applying: production is the text the draft was written against ───────────
-- Expect exactly these, read from production on 16 Dec and rebuilt byte for byte in CI:
--   chronicle_friends_log   7276a266d1bcf7cb6ccccdbc9b10c139   prosrc 377de6b6bdea3c6ed6cf15bf3a86a46a
--   chronicle_sharing_mine  58f5b3931aaceccdfa0c2c0acd78558f   prosrc 702f1932689bcdd33b16f0171dbe9b89
--   feed_recent             2b4cfe33a631366d31700c80969d5492   prosrc 5fe92f634f8f7dc53a3fc6f99acb9a6f
--   get_member_chronicle    3a8bb9d910481e5775ece8a4d06c8188   prosrc ae31965d4220269491da5b0b1f59f6ed
-- and nothing the draft creates. If anything differs, stop: the draft refuses anyway, and its
-- anchors and rollback were taken from something else.
select p.proname, md5(pg_get_functiondef(p.oid)) as def_md5, md5(p.prosrc) as src_md5
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   and p.proname in ('chronicle_friends_log', 'chronicle_sharing_mine', 'feed_recent', 'get_member_chronicle')
 order by 1;
select to_regclass('public.chronicle_branches') is null as no_branches_table,
       to_regprocedure('public.chronicle_branch_is_hidden(uuid)') is null as no_helper,
       not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and column_name = 'branch_id'
                      and table_name like 'chronicle%') as no_branch_columns;

-- ── CHECK B, after applying ─────────────────────────────────────────────────────────────────
-- Expect the readers as CI built them with the draft (db guards on chronicle/reader-branch-check):
--   chronicle_branch_is_hidden  ab824061ccc56bad2cfee7a524c4bc80
--   chronicle_friends_log       2b19f7c6f90260b119c640f318447255
--   chronicle_sharing_mine      d933d0c64d6aecdb80884d7008acfedb
--   feed_recent                 cfa59aaed478322ec2b983f583fe341c
--   get_member_chronicle        6639e3616423d2bc152e689f69f10631
-- the helper executable by nobody but its owner, the table deny-all and empty, and every
-- branch_id null, so no member sees any change.
select p.proname, md5(pg_get_functiondef(p.oid)) as def_md5,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as member
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   and p.proname in ('chronicle_branch_is_hidden', 'chronicle_friends_log', 'chronicle_sharing_mine',
                     'feed_recent', 'get_member_chronicle')
 order by 1;
-- Expect: anon false on all five; member false on the helper, true on the four readers.
select (select relrowsecurity from pg_class where oid = 'public.chronicle_branches'::regclass) as rls_on,
       (select count(*) from pg_policy where polrelid = 'public.chronicle_branches'::regclass) as policies,
       (select count(*) from public.chronicle_branches) as branches,
       (select string_agg(r || ':' || pr, ',')
          from unnest(array['anon', 'authenticated']) r,
               unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) pr
         where has_table_privilege(r, 'public.chronicle_branches', pr)) as stray_grants,
       (select count(*) from public.chronicle_activities where branch_id is not null)
     + (select count(*) from public.chronicle_goals where branch_id is not null)
     + (select count(*) from public.chronicle_routines where branch_id is not null)
     + (select count(*) from public.chronicle_notes where branch_id is not null) as filed;
-- Expect: rls_on true, policies 0, branches 0, stray_grants null, filed 0.
