-- A file written WITH branches, put back through the import as production has it today (Part 4E,
-- OPEN-DECISIONS §43p). Runs on a throwaway database BEFORE the 4E draft, and refuses to run after
-- it. NEVER against production: it makes a member and writes their things. It rolls back.
--
-- WHAT IT ASKS: a newer file through an older import is not refused and restores what an older
-- file would have: the things, unfiled, at their own levels. The import ignores `branches` and
-- `branch` and counts nothing it did not try. That last part is also the reason 4E exists — a
-- thing that was hidden in a private branch comes back showing — so this file is the record of
-- what the draft changes, as well as the proof that a site rolled back to today's import still
-- takes a new file.

begin;

create temp table fails(check_name text, detail text);
create temp table docs(k text primary key, v jsonb);
grant select, insert on fails to authenticated, anon;
grant select, insert on docs to authenticated, anon;
create temp table who as select '00000000-0000-4000-a000-0000000000e2'::uuid as me;
grant select on who to authenticated, anon;

\set be_me 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', (select me from who), ''role'', ''authenticated'')::text, true) is not null as as_traveller; set local role authenticated;'

do $$
begin
  if position('''branches'', coalesce((' in pg_get_functiondef('public.chronicle_export()'::regprocedure)) > 0 then
    raise exception 'this asks the import as it is BEFORE the 4E draft; run it before applying that';
  end if;
end $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
values ((select me from who), '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'earlier@example.test', '', now(), now(), now())
on conflict (id) do nothing;
insert into public.player_registry (player_name) values ('seedearlier') on conflict (player_name) do nothing;
insert into public.profiles (user_id, username, first_name, age_band, public_page, activity_visibility)
values ((select me from who), 'seedearlier', 'Earlier', 'adult', false, 'friends')
on conflict (user_id) do nothing;

:be_me
insert into docs values ('put', public.chronicle_import(jsonb_build_object('kind', 'chronicle', 'version', 1,
  'branches', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-4000-b000-000000000051', 'name', 'Earlier: shut', 'private', true)),
  'activities', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-4000-c000-000000000051', 'name', 'Earlier: run', 'cat', 'life',
                       'visibility', 'friends', 'shared', true, 'branch', '00000000-0000-4000-b000-000000000051')),
  'routines', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-4000-e000-000000000051', 'name', 'Earlier: mornings',
                       'branch', '00000000-0000-4000-b000-000000000051')),
  'day_notes', jsonb_build_array(
    jsonb_build_object('on_day', current_date - 1, 'at', now() - interval '1 day', 'body', 'Earlier: a note',
                       'branch', '00000000-0000-4000-b000-000000000051')))));
reset role;

insert into fails
select 'before: put back ' || coalesce(v->>w.k, 'no') || ' ' || w.k, 'not ' || w.want
  from docs, (values ('activities', '1'), ('routines', '1'), ('notes', '1'), ('skipped', '0')) as w(k, want)
 where docs.k = 'put' and (v->>w.k) is distinct from w.want;
insert into fails
select 'before: the answer already speaks of branches', v::text from docs where k = 'put' and (v ? 'branches' or v ? 'held');
insert into fails
select 'before: a branch was made', count(*)::text from public.chronicle_branches
 where owner = (select me from who) having count(*) > 0;
insert into fails
select 'before: Earlier: run came back ' || visibility::text || coalesce(' in ' || branch_id, ''), 'not friends, unfiled'
  from public.chronicle_activities where id = '00000000-0000-4000-c000-000000000051'
   and (visibility <> 'friends' or branch_id is not null);

do $$
begin
  if exists (select 1 from fails) then
    raise exception 'a new file through today''s import: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), '; ') from fails);
  end if;
end $$;
select 'a new file through today''s import: restores as an old one would' as result;

rollback;
