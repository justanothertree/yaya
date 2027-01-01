-- The way back from docs/2027-01-01-new-tables-start-ungranted.DRAFT.sql: the five privileges
-- `anon` and `authenticated` were given on each new table before it, and no others. TRUNCATE,
-- TRIGGER and REFERENCES stay out, as the 27 Oct 2026 sweep left them. db-guards.yml runs this
-- after the draft and requires the same defaults it started with. It refuses unless the default
-- is the one the draft leaves. One statement, so it applies whole or not at all.
--
-- ⚠️ ROLLING BACK PUTS THE GAP BACK: the next table whose migration forgets its revoke is granted
-- to both client roles again. It touches no existing table. A table created while the draft was
-- in force keeps the grants it has, and needs an explicit `grant` if it should have more.

do $mig$
begin
  if current_user <> 'postgres' then
    raise exception 'must run as postgres, whose defaults this changes; am %', current_user;
  end if;
  if exists (select 1 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) x
              where d.defaclrole = 'postgres'::regrole
                and d.defaclnamespace in (0, 'public'::regnamespace)
                and d.defaclobjtype = 'r'
                and x.grantee in (0, 'anon'::regrole, 'authenticated'::regrole)) then
    raise exception 'new tables in public are already granted to a client role; nothing to roll back';
  end if;

  alter default privileges for role postgres in schema public
    grant select, insert, update, delete, maintain on tables to anon, authenticated;
end
$mig$;
