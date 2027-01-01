-- ⏸ DRAFT, NOT APPLIED. 1 Jan 2027. Applying it to production needs Evan's yes: it changes what
-- every table created in `public` from then on starts with. CI loads it into its throwaway
-- database and asks it there (supabase/tests/new-tables-start-ungranted.sql, run by
-- db-guards.yml), with its rollback (docs/2027-01-01-new-tables-start-ungranted.ROLLBACK.sql).
-- The reasoning is OPEN-DECISIONS §109.
--
-- It is one statement, so it applies whole or not at all, however it is run.
--
-- WHAT IS WRONG. A table created by `postgres` in `public` starts with SELECT, INSERT, UPDATE,
-- DELETE and MAINTAIN granted to `anon` and `authenticated` (`arwdm`). The 27 Oct sweep
-- (20261027104647) took TRUNCATE, TRIGGER and REFERENCES out of that default and left these. So
-- deny-all is something each migration has to remember. A table that forgets and has RLS on is
-- held shut by RLS alone; a table that forgets RLS too is open; and a VIEW that forgets reads
-- past RLS as its owner.
--
-- WHAT CHANGES: one entry in pg_default_acl, the one for tables `postgres` creates in `public`.
-- `anon` and `authenticated` come out of it. `revoke all` covers MAINTAIN as well, which the
-- dashboard's "Automatically expose new tables" switch leaves behind. Postgres applies this entry
-- to tables, partitioned tables, views, materialized views and foreign tables alike.
--
-- WHAT DOES NOT CHANGE:
--   * every existing table and view, with its grants, column grants, RLS and policies. The block
--     below reads them before and after and refuses if any moved. 34 of production's 75 tables
--     and views in `public` grant something to a client role (1 Jan 2027), and keep it.
--   * `service_role`'s default, as in the 27 Oct sweep: server-side code keeps its access.
--   * any other role in the same entry, such as `yaya_backup` (scripts/db-backup/backup-role.sql).
--   * the defaults for new sequences and new functions, and the defaults of other schemas.
--   * `create or replace view` on a view that exists: that keeps the view's grants.
--
-- ⚠️ WHAT CANNOT BE CHANGED FROM HERE. pg_default_acl holds a second entry for tables in `public`,
-- for objects created by `supabase_admin`, and it still gives both roles all eight privileges
-- (`arwdDxtm`, TRUNCATE included). `postgres` is not a superuser and is not a member of
-- `supabase_admin`, so it cannot amend that entry. Only Supabase can. `postgres` owned all 75
-- tables and views in `public` on 1 Jan 2027 and `supabase_admin` none. An extension installed
-- into `public` is the likely way such an object would appear; install extensions in `extensions`.
--
-- WHAT IT ASKS OF LATER MIGRATIONS. A new table or view the browser reads directly needs an
-- explicit `grant` beside its policies. Without one the API answers 42501, permission denied.
-- Dropping and recreating an existing table or view makes a new one, so its grants must be
-- written again. Keep writing the per-table `revoke` on deny-all tables: CI still replays
-- migrations under the permissive defaults, on purpose, so that a forgotten revoke is seen.
--
-- WHAT RELIES ON THE OLD DEFAULT: nothing found on 1 Jan 2027. No function in `public` or
-- `finance` and no cron job creates a table or view there, and no event trigger grants on one.
-- Replaying the migrations since the 4 Nov dump, and the one pending draft that creates a table,
-- with and without this change gave the same grants on every relation.
--
-- ⚠️ IT REFUSES IF THE CLIENT ROLES' DEFAULT IS NOT THE ONE IT WAS WRITTEN FROM. Supabase has
-- announced that it will revoke the four Data API privileges on existing projects itself. If
-- that, or the dashboard switch, has happened first, this stops and should be rewritten.
--
-- ── CHECK A, before applying (read-only) ─────────────────────────────────────────────────────
-- Expect postgres `{postgres=arwdDxtm/postgres,anon=arwdm/postgres,authenticated=arwdm/postgres,
-- service_role=arwdDxtm/postgres}` and supabase_admin `arwdDxtm` for all four. No `(global)` row.
--   select pg_get_userbyid(d.defaclrole) as created_by,
--          coalesce(n.nspname, '(global)') as schema, d.defaclacl::text
--     from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace
--    where d.defaclobjtype = 'r' and (n.nspname = 'public' or d.defaclnamespace = 0)
--    order by 1;
-- Keep the answer to this one. On 1 Jan 2027 it was 75 and 93d1172b7284e9940aa0bd725f475899; a
-- later migration may have moved it, and only before against after matters.
--   select count(*), md5(string_agg(c.relname || ':' || coalesce(c.relacl::text, ''), ','
--                                   order by c.relname collate "C"))
--     from pg_class c
--    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f');
--
-- ── CHECK B, after applying (read-only) ──────────────────────────────────────────────────────
-- The first query again. Expect postgres `{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}`
-- and supabase_admin unchanged. The second query must answer exactly what it did before.
--
-- UNDO: docs/2027-01-01-new-tables-start-ungranted.ROLLBACK.sql.
--
-- WHEN IT IS APPLIED, these stop being true of tables `postgres` creates, and are for the change
-- that records it: CLAUDE.md §3 ("And nobody granted those 13"), the paragraph over the
-- pg_default_acl query in docs/rpc-inventory.md, the `arwdm` line in
-- docs/2026-11-21-database-backup-and-restore.md, and the comment over the deny-all check in
-- supabase/tests/visibility-guards.sql. The check in db-guards.yml already sets the earlier
-- default itself, so it goes on working.

do $mig$
declare
  v_client constant oid[] := array[0::oid, 'anon'::regrole::oid, 'authenticated'::regrole::oid];
  v_want constant text :=
    'anon:DELETE,INSERT,MAINTAIN,SELECT,UPDATE authenticated:DELETE,INSERT,MAINTAIN,SELECT,UPDATE';
  v_now text;
  v_before text;
  v_after text;
  v_rest constant text := $q$
    select md5(concat_ws('|',
      (select string_agg(concat_ws(':', c.oid, c.relname, c.relowner, c.relacl, c.relrowsecurity,
                                   c.relforcerowsecurity), ',' order by c.oid)
         from pg_class c),
      (select string_agg(concat_ws(':', a.attrelid, a.attnum, a.attacl), ',' order by a.attrelid, a.attnum)
         from pg_attribute a where a.attacl is not null),
      (select string_agg(p::text, ',' order by p.oid) from pg_policy p),
      (select string_agg(concat_ws(':', f.oid, f.proacl), ',' order by f.oid) from pg_proc f),
      (select string_agg(concat_ws(':', d.defaclrole, d.defaclnamespace, d.defaclobjtype,
                                   x.grantee, x.privilege_type, x.is_grantable), ','
                         order by d.defaclrole, d.defaclnamespace, d.defaclobjtype, x.grantee,
                                  x.privilege_type collate "C")
         from pg_default_acl d cross join lateral aclexplode(d.defaclacl) x
        where not (d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
                   and d.defaclobjtype = 'r' and x.grantee = any($1)))))
  $q$;
begin
  if current_user <> 'postgres' then
    raise exception 'must run as postgres, whose defaults this changes; am %', current_user;
  end if;

  if exists (select 1 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) x
              where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0
                and d.defaclobjtype = 'r' and x.grantee = any(v_client)) then
    raise exception 'a database-wide default grants new tables to a client role; a revoke in one schema cannot remove it';
  end if;

  select string_agg(g.who || ':' || g.privs, ' ' order by g.who collate "C") into v_now
    from (select case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee)::text end as who,
                 string_agg(x.privilege_type || case when x.is_grantable then '*' else '' end, ','
                            order by x.privilege_type collate "C") as privs
            from pg_default_acl d cross join lateral aclexplode(d.defaclacl) x
           where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
             and d.defaclobjtype = 'r' and x.grantee = any(v_client)
           group by 1) g;
  if v_now is null then
    raise exception 'new tables in public already start ungranted to anon and authenticated';
  end if;
  if v_now <> v_want then
    raise exception 'the default for new tables is not the one this was written from: %', v_now;
  end if;

  execute v_rest into v_before using v_client;

  alter default privileges for role postgres in schema public
    revoke all on tables from anon, authenticated;

  if exists (select 1 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) x
              where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
                and d.defaclobjtype = 'r' and x.grantee = any(v_client)) then
    raise exception 'a client role still holds a default grant on new tables';
  end if;

  execute v_rest into v_after using v_client;
  if v_after is distinct from v_before then
    raise exception 'something other than the client roles'' default moved';
  end if;
end
$mig$;
