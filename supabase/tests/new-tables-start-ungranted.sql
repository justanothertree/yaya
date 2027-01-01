-- A new table in `public` starts with nothing granted to anon or authenticated
-- (docs/2027-01-01-new-tables-start-ungranted.DRAFT.sql).
--
-- ⛔ NEEDS THE DRAFT LOADED FIRST. Without it this goes red; db-guards.yml asks it that question
-- first, so a pass afterwards means something. It runs only in a throwaway database and rolls
-- back. NEVER against production: it creates tables.
--
-- WHAT IT ASKS, of objects created the way a forgetful migration creates them:
--   A  a new table, partitioned table, view and materialized view give anon and authenticated
--      none of the eight privileges, each asked by name
--   B  reading and writing the new table as either role is refused
--   C  service_role still gets all eight
--   D  an explicit grant still opens a new table
--   E  replacing a view that exists keeps that view's grants
--   F  the defaults for new sequences, new functions and `finance` tables are as they were
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);

create table public.zz_probe_table (id int);
create table public.zz_probe_part (id int) partition by range (id);
create view public.zz_probe_view as select id from public.zz_probe_table;
create materialized view public.zz_probe_matview as select id from public.zz_probe_table;
create table public.zz_probe_open (id int);
create sequence public.zz_probe_seq;
create function public.zz_probe_fn() returns int language sql as 'select 1';
create table finance.zz_probe_fin (id int);

create temp table held as
select r.rel, g.who,
       coalesce(string_agg(p.priv, ',' order by p.priv collate "C")
                  filter (where has_table_privilege(g.who, r.rel, p.priv)), '') as privs
  from unnest(array['public.zz_probe_table', 'public.zz_probe_part', 'public.zz_probe_view',
                    'public.zz_probe_matview', 'finance.zz_probe_fin']) r(rel)
 cross join unnest(array['anon', 'authenticated', 'service_role']) g(who)
 cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                         'TRIGGER', 'MAINTAIN']) p(priv)
 group by 1, 2;

-- A
insert into fails
select 'A a new relation is granted', rel || ' to ' || who || ': ' || privs
  from held where rel like 'public.%' and who <> 'service_role' and privs <> '';

-- B
do $$
declare
  who text;
  stmt text;
begin
  foreach who in array array['anon', 'authenticated'] loop
    foreach stmt in array array['select count(*) from public.zz_probe_table',
                                'insert into public.zz_probe_table values (1)'] loop
      begin
        execute format('set local role %I', who);
        execute stmt;
        reset role;
        insert into fails values ('B a client role reached a new table', who || ': ' || stmt);
      exception when insufficient_privilege then
        reset role;
        if sqlerrm not like 'permission denied for table zz_probe_table%' then raise; end if;
      end;
    end loop;
  end loop;
end $$;

-- C
insert into fails
select 'C service_role lost a default', rel || ': ' || privs
  from held where rel like 'public.%' and who = 'service_role'
   and privs <> 'DELETE,INSERT,MAINTAIN,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE';

-- D
grant select on public.zz_probe_open to authenticated;
do $$
begin
  set local role authenticated;
  perform count(*) from public.zz_probe_open;
  reset role;
exception when insufficient_privilege then
  reset role;
  insert into fails values ('D an explicit grant did not open a new table', sqlerrm);
end $$;

-- E
do $$
declare
  v_was text := (select relacl::text from pg_class where oid = 'public.leaderboard_with_trophies'::regclass);
begin
  if not has_table_privilege('anon', 'public.leaderboard_with_trophies', 'select') then
    raise exception 'NEW TABLES FIXTURE: leaderboard_with_trophies has no grant to keep';
  end if;
  execute 'create or replace view public.leaderboard_with_trophies as '
       || pg_get_viewdef('public.leaderboard_with_trophies'::regclass);
  if (select relacl::text from pg_class where oid = 'public.leaderboard_with_trophies'::regclass)
     is distinct from v_was then
    insert into fails values ('E replacing a view moved its grants', v_was);
  end if;
end $$;

-- F
insert into fails
select 'F another default moved', 'sequence for ' || who
  from unnest(array['anon', 'authenticated']) who
 where not (has_sequence_privilege(who, 'public.zz_probe_seq', 'usage')
        and has_sequence_privilege(who, 'public.zz_probe_seq', 'select')
        and has_sequence_privilege(who, 'public.zz_probe_seq', 'update'));
-- asked of the ACL itself: PUBLIC's own EXECUTE would answer yes for every role
insert into fails
select 'F another default moved', 'function for ' || who
  from unnest(array['anon', 'authenticated']) who
 where not exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) x
                    where p.oid = 'public.zz_probe_fn()'::regprocedure and x.grantee = who::regrole);
insert into fails
select 'F another default moved', 'finance for authenticated: ' || privs
  from held where rel = 'finance.zz_probe_fin' and who = 'authenticated' and privs <> 'INSERT,SELECT,UPDATE';

do $$
begin
  if exists (select 1 from fails) then
    raise exception 'NEW TABLES FAILED: %',
      (select string_agg(check_name || ' — ' || detail, E'\n  ' order by check_name, detail) from fails);
  end if;
end $$;
select 'new tables start ungranted: all checks passed' as result;

rollback;
