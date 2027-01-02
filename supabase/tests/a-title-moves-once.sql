-- A title moves once: out of no circuit, by whoever added it, into a circuit they are in
-- (docs/2027-01-01-a-title-moves-once.DRAFT.sql). Asked as real members under RLS, through the
-- statements the app sends.
--
-- ⛔ NEEDS THE DRAFT LOADED FIRST. Without it this goes red: today's database lets a creator put a
-- title into a circuit they are not in, lets any member of two circuits carry one circuit's titles
-- into the other, and lets an app loaded before a move put the title back. db-guards.yml asks it
-- that question first, so a pass afterwards means something. It also loads
-- 20261227235735_new_reviews_and_pools_can_be_saved, so that the policies are production's; the
-- answers are the same without it. This runs only where a throwaway database has been built from the
-- baseline and seed, and it rolls back. NEVER against production: it writes.
--
-- THE CAST: two ordinary members (`creator` and `mate`) who share the circuits Ours and Ours too,
-- both made by `creator`, so `mate` owns neither; an `outsider`, in Theirs alone; and the site's
-- `admin`, a friend of the creator, in Admins alone.
--
-- WHAT IT ASKS:
--   A  the creator moves a private title into their circuit, and then exactly that circuit's
--      members can see it and its rating. Before the move, nobody but the creator could. So does a
--      member who did not make the circuit they move theirs into
--   B  the creator cannot move it into a circuit they are not in, a friend's included
--   C  a member of two circuits cannot carry a title from one to the other, whether or not the
--      title says who added it
--   D  the creator cannot move it back out, or on to another circuit of theirs
--   E  an edit sent with the circuit from before the move is saved, and leaves the circuit alone;
--      so does a mate's edit, and nobody's edit makes them its creator
--   F  the admin has no more say than anybody: not over somebody's private title, and not over one
--      that does not say who added it. Nor a suspended creator, nor a request from nobody
--   G  deleting still works: a title, and a circuit with everything in it
--   H  work with nobody signed in still moves titles, as the owner and as the service role
--   I  the function runs, and may be called, as it was, and the trigger is there
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
create temp table who(k text primary key, uid uuid, claims text);
create temp table circle(k text primary key, id uuid);
create temp table sight(k text, seen text);
grant select, insert on fails, sight to authenticated, service_role;
grant select on who, circle to authenticated, service_role;

insert into who (k, uid) values
  ('admin', '00000000-0000-4000-a000-000000000001'),
  ('creator', '00000000-0000-4000-a000-000000000002'),
  ('mate', '00000000-0000-4000-a000-000000000003'),
  ('outsider', '00000000-0000-4000-a000-0000000000d4');
update who set claims = json_build_object('sub', uid::text, 'role', 'authenticated')::text;
-- signed in, and nobody: a request whose claims name no account
insert into who (k, uid, claims) values ('nobody', null, '{"role":"authenticated"}');

\set be_admin 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''admin''), true) is not null as as_admin; set local role authenticated;'
\set be_creator 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''creator''), true) is not null as as_creator; set local role authenticated;'
\set be_mate 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''mate''), true) is not null as as_mate; set local role authenticated;'
\set be_outsider 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''outsider''), true) is not null as as_outsider; set local role authenticated;'
\set be_nobody 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''nobody''), true) is not null as as_nobody; set local role authenticated;'
\set be_service 'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', true) is not null as as_service; set local role service_role;'
-- the owner of the tables with no claims at all, which is how a migration runs
\set be_owner 'reset role; select set_config(''request.jwt.claims'', '''', true) is not null as as_owner;'

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
values ('00000000-0000-4000-a000-0000000000d4', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'outsider@example.test', '', now(), now(), now());
insert into public.player_registry (player_name) values ('seedoutsider');
insert into public.profiles (user_id, username, first_name, age_band)
values ('00000000-0000-4000-a000-0000000000d4', 'seedoutsider', 'Outsider', 'adult');

-- ── 0. the fixtures are who they are said to be ───────────────────────────────────────────────
do $$
begin
  if (select count(*) from public.profiles p join who w on w.uid = p.user_id
       where not coalesce(p.suspended, false)) <> 4 then
    raise exception 'TITLE MOVES FIXTURE: the four members are not all there and in good standing';
  end if;
  if (select array_agg(w.k order by w.k) from who w
        join public.admin_users a on a.user_id = w.uid) is distinct from array['admin'] then
    raise exception 'TITLE MOVES FIXTURE: exactly the seeded admin must be an admin';
  end if;
  if not public.are_friends((select uid from who where k = 'admin'), (select uid from who where k = 'creator')) then
    raise exception 'TITLE MOVES FIXTURE: the admin and the creator must be friends';
  end if;
end $$;

insert into circle (k, id) values
  ('ours', '00000000-0000-4000-b000-0000000000d1'),
  ('ours too', '00000000-0000-4000-b000-0000000000d2'),
  ('theirs', '00000000-0000-4000-b000-0000000000d3'),
  ('admins', '00000000-0000-4000-b000-0000000000d4');
insert into public.circuit_groups (id, name, created_by)
select c.id, c.k, w.uid
  from circle c
  join who w on w.k = case c.k when 'theirs' then 'outsider' when 'admins' then 'admin' else 'creator' end;
insert into public.circuit_group_members (group_id, user_id, role)
select c.id, w.uid, v.role
  from (values ('ours', 'creator', 'owner'), ('ours', 'mate', 'member'),
               ('ours too', 'creator', 'owner'), ('ours too', 'mate', 'member'),
               ('theirs', 'outsider', 'owner'), ('admins', 'admin', 'owner')) as v(circle, k, role)
  join circle c on c.k = v.circle join who w on w.k = v.k;

-- ⚠️ no creator, as 178 of production's 195 have none; the trigger stamps whoever is signed in, and
-- here nobody is
insert into public.circuit_movies (id, title, kind, group_id) values
  ('tm-old', 'On our board since before', 'movie', (select id from circle where k = 'ours')),
  ('tm-lost', 'Private, and nobody knows whose', 'movie', null),
  ('tm-service', 'Moved by the service role', 'movie', (select id from circle where k = 'ours')),
  ('tm-goes', 'Goes with its circuit', 'movie', (select id from circle where k = 'ours')),
  ('tm-theirs', 'In their circuit', 'movie', (select id from circle where k = 'theirs'));

/* where a title is stored, whoever asks: what somebody cannot see must still be checked */
create function pg_temp.at(p_id text) returns text language sql stable security definer as $fn$
  select coalesce((select case when m.group_id is null then 'no circuit'
                               else coalesce((select c.k from circle c where c.id = m.group_id), 'somewhere else') end
                     from public.circuit_movies m where m.id = p_id), 'no such title')
$fn$;

/* the app's Move: one column, and the row asked back. What it says is what the app is told. */
create function pg_temp.move(p_id text, p_to text) returns text language plpgsql as $fn$
declare got uuid; n int;
begin
  update public.circuit_movies set group_id = (select id from circle where k = p_to)
   where id = p_id returning group_id into got;
  get diagnostics n = row_count;
  if n = 0 then return 'nothing'; end if;
  return case when got is null then 'no circuit'
              else coalesce((select k from circle where id = got), 'somewhere else') end;
exception when others then return sqlstate || ' ' || sqlerrm;
end $fn$;

/* the statement PostgREST makes of an app's `.upsert(row)`: every column sent is set again from the
   row it holds, the circuit included */
create function pg_temp.edit(p_id text, p_title text, p_kind text, p_circle text) returns text language plpgsql as $fn$
begin
  insert into public.circuit_movies (id, title, kind, date, rt, group_id)
  values (p_id, p_title, p_kind, '2026-12-25', '88%', (select id from circle where k = p_circle))
  on conflict (id) do update set id = excluded.id, title = excluded.title, kind = excluded.kind,
    date = excluded.date, rt = excluded.rt, group_id = excluded.group_id;
  return 'ok';
exception when others then return sqlstate || ' ' || sqlerrm;
end $fn$;

/* what this person can see of one title: the title, and how many of its ratings */
create function pg_temp.sees(p_id text) returns text language sql stable as $fn$
  select case when exists (select 1 from public.circuit_movies where id = p_id) then 'title' else 'no title' end
    || ', ' || (select count(*) from public.circuit_ratings where movie_id = p_id) || ' rated'
$fn$;

/* an attempt that must leave the title where it is, in what is stored and in what the app is told.
   `p_told` is for somebody whose request reaches no row at all. */
create function pg_temp.stays(p_check text, p_id text, p_to text, p_home text, p_told text default null)
returns void language plpgsql as $fn$
declare told text := pg_temp.move(p_id, p_to);
begin
  if told <> coalesce(p_told, p_home) or pg_temp.at(p_id) <> p_home then
    insert into fails values (p_check, 'told ' || told || ', stored in ' || pg_temp.at(p_id));
  end if;
end $fn$;

-- ── the creator's own titles, added the way the app adds one ──────────────────────────────────
:be_creator
insert into public.circuit_movies (id, title, kind, date, rt, group_id) values
  ('tm-move', 'Just me, for now', 'movie', '2026-12-20', null, null),
  ('tm-astray', 'Not for them', 'movie', '2026-12-20', null, null),
  ('tm-friend', 'Not for a friend''s circuit', 'movie', '2026-12-20', null, null),
  ('tm-admin', 'Not for the admin either', 'movie', '2026-12-20', null, null),
  ('tm-suspended', 'While suspended', 'movie', '2026-12-20', null, null),
  ('tm-nobody', 'Asked for by nobody', 'movie', '2026-12-20', null, null),
  ('tm-owner', 'Moved by a migration', 'movie', '2026-12-20', null, null),
  ('tm-bin', 'Private, then binned', 'movie', '2026-12-20', null, null),
  ('tm-moved-bin', 'Moved, then binned by a mate', 'movie', '2026-12-20', null, null),
  ('tm-ours', 'Ours, and added by the creator', 'movie', '2026-12-20', null, (select id from circle where k = 'ours')),
  ('tm-ours-2', 'Ours, and staying', 'movie', '2026-12-20', null, (select id from circle where k = 'ours'));
insert into public.circuit_ratings (movie_id, user_id, score, icons, review) values
  ('tm-move', auth.uid(), 81, '["🍿"]', '{"note":"mine alone, until it moves"}'),
  ('tm-astray', auth.uid(), 64, null, null);

-- ── A. moving it once ─────────────────────────────────────────────────────────────────────────
insert into sight values ('1 before, the creator', pg_temp.sees('tm-move'));
:be_mate
insert into sight values ('2 before, a mate', pg_temp.sees('tm-move'));
:be_outsider
insert into sight values ('3 before, an outsider', pg_temp.sees('tm-move'));
:be_admin
insert into sight values ('4 before, the admin', pg_temp.sees('tm-move'));
:be_creator
do $$
declare id text; told text;
begin
  foreach id in array array['tm-move', 'tm-moved-bin'] loop
    told := pg_temp.move(id, 'ours');
    if told <> 'ours' or pg_temp.at(id) <> 'ours' then
      insert into fails values ('A the creator could not move their own title into their circuit',
        'told ' || told || ', stored in ' || pg_temp.at(id));
    end if;
  end loop;
end $$;
insert into sight values ('5 after, the creator', pg_temp.sees('tm-move'));
:be_mate
insert into sight values ('6 after, a mate', pg_temp.sees('tm-move'));
-- and a member moves one of their own into a circuit somebody else made, which is most moves
insert into public.circuit_movies (id, title, kind, date, rt, group_id)
values ('tm-mates', 'A mate''s own', 'movie', '2026-12-20', null, null);
do $$
declare told text := pg_temp.move('tm-mates', 'ours');
begin
  if told <> 'ours' or pg_temp.at('tm-mates') <> 'ours' then
    insert into fails values ('A a member could not move their own title into a circuit they did not make',
      'told ' || told || ', stored in ' || pg_temp.at('tm-mates'));
  end if;
end $$;
:be_outsider
insert into sight values ('7 after, an outsider', pg_temp.sees('tm-move'));
:be_admin
insert into sight values ('8 after, the admin', pg_temp.sees('tm-move'));
:be_owner
/* ⚠️ THE ADMIN SEES THE TITLE AND NOT THE RATING, moved or not: circuit_movies_select ends
   `or is_admin()` and circuit_ratings_select does not. That is today's rule, recorded here, not one
   this draft makes. */
insert into fails
select 'A who can see it is wrong, ' || substr(w.k, 3), 'expected ' || w.want || ', found ' || coalesce(s.seen, 'nothing')
  from (values ('1 before, the creator', 'title, 1 rated'), ('2 before, a mate', 'no title, 0 rated'),
               ('3 before, an outsider', 'no title, 0 rated'), ('4 before, the admin', 'title, 0 rated'),
               ('5 after, the creator', 'title, 1 rated'), ('6 after, a mate', 'title, 1 rated'),
               ('7 after, an outsider', 'no title, 0 rated'), ('8 after, the admin', 'title, 0 rated')) as w(k, want)
  left join sight s on s.k = w.k
 where s.seen is distinct from w.want;

-- ── B. not into a circuit they are not in ─────────────────────────────────────────────────────
:be_creator
select pg_temp.stays('B a creator moved a title into a circuit they are not in', 'tm-astray', 'theirs', 'no circuit');
select pg_temp.stays('B a creator moved a title into a friend''s circuit', 'tm-friend', 'admins', 'no circuit');
:be_outsider
do $$
begin
  if pg_temp.sees('tm-astray') <> 'no title, 0 rated' then
    insert into fails values ('B that circuit can see it', pg_temp.sees('tm-astray'));
  end if;
end $$;

-- ── C. not between circuits, by a member of both ──────────────────────────────────────────────
:be_mate
select pg_temp.stays('C a member carried a title to another circuit of theirs', 'tm-ours', 'ours too', 'ours');
select pg_temp.stays('C a member carried a title nobody is recorded as adding', 'tm-old', 'ours too', 'ours');

-- ── D. and its creator moves it once, not back and not on ─────────────────────────────────────
:be_creator
select pg_temp.stays('D the creator moved it on to another circuit of theirs', 'tm-ours-2', 'ours too', 'ours');
select pg_temp.stays('D the creator took it back out of its circuit', 'tm-ours-2', null, 'ours');

-- ── E. an app loaded before the move ──────────────────────────────────────────────────────────
do $$
declare got text;
begin
  got := pg_temp.edit('tm-move', 'Just me, renamed by an old tab', 'food', null);
  if got <> 'ok' then
    insert into fails values ('E an edit from before the move was refused', got);
  else
    -- every column the edit changes, so that no part of it can be dropped with the circuit
    select concat_ws(', ', title, kind, date, rt) into got from public.circuit_movies where id = 'tm-move';
    if got is distinct from 'Just me, renamed by an old tab, food, 2026-12-25, 88%' then
      insert into fails values ('E an edit from before the move was lost', 'found ' || coalesce(got, 'nothing'));
    end if;
  end if;
  if pg_temp.at('tm-move') <> 'ours' then
    insert into fails values ('E an edit from before the move put the title back', pg_temp.at('tm-move'));
  end if;
end $$;
:be_mate
do $$
declare got text := pg_temp.edit('tm-ours', 'Ours, renamed by a mate', 'movie', 'ours');
begin
  if got <> 'ok' or (select title from public.circuit_movies where id = 'tm-ours')
                    is distinct from 'Ours, renamed by a mate' then
    insert into fails values ('E a mate could not edit a title on their board', got);
  end if;
  if pg_temp.at('tm-ours') <> 'ours' then
    insert into fails values ('E a mate''s edit moved the title', pg_temp.at('tm-ours'));
  end if;
  update public.circuit_movies set created_by = auth.uid() where id = 'tm-ours';
end $$;
:be_owner
insert into fails select 'E an edit changed who added it', id
  from public.circuit_movies
 where id in ('tm-move', 'tm-ours') and created_by is distinct from (select uid from who where k = 'creator');

-- ── F. the admin, a suspended creator, and nobody ─────────────────────────────────────────────
:be_admin
select pg_temp.stays('F the admin moved somebody''s private title into their own circuit', 'tm-admin', 'admins', 'no circuit');
select pg_temp.stays('F the admin moved a private title nobody is recorded as adding', 'tm-lost', 'admins', 'no circuit');
select pg_temp.stays('F the admin moved a circuit''s title into their own', 'tm-theirs', 'admins', 'theirs');
:be_nobody
select pg_temp.stays('F a request from nobody moved a title', 'tm-nobody', 'ours', 'no circuit', 'nothing');
:be_owner
update public.profiles set suspended = true where user_id = (select uid from who where k = 'creator');
:be_creator
select pg_temp.stays('F a suspended creator moved a title', 'tm-suspended', 'ours', 'no circuit', 'nothing');
:be_owner
update public.profiles set suspended = false where user_id = (select uid from who where k = 'creator');

-- ── H. nobody signed in: a migration, and the service role ────────────────────────────────────
do $$
declare told text;
begin
  told := pg_temp.move('tm-owner', 'ours too');
  if told <> 'ours too' then insert into fails values ('H a migration could not move a title', told); end if;
  told := pg_temp.move('tm-owner', null);
  if told <> 'no circuit' then insert into fails values ('H a migration could not take a title out', told); end if;
end $$;
:be_service
do $$
declare told text := pg_temp.move('tm-service', 'ours too');
begin
  if told <> 'ours too' then insert into fails values ('H the service role could not move a title', told); end if;
end $$;

-- ── G. deleting ───────────────────────────────────────────────────────────────────────────────
:be_creator
do $$
declare n int;
begin
  delete from public.circuit_movies where id = 'tm-bin';
  get diagnostics n = row_count;
  if n <> 1 then insert into fails values ('G a creator could not delete their private title', n || ' deleted'); end if;
end $$;
:be_mate
do $$
declare n int;
begin
  delete from public.circuit_movies where id = 'tm-moved-bin';
  get diagnostics n = row_count;
  if n <> 1 then insert into fails values ('G a member could not delete a title that moved to their circuit', n || ' deleted'); end if;
end $$;
:be_creator
do $$
begin
  perform public.delete_circuit((select id from circle where k = 'ours'));
exception when others then insert into fails values ('G a circuit could not be deleted', sqlerrm);
end $$;
:be_owner
insert into fails select 'G something outlived its circuit', id
  from public.circuit_movies where group_id = (select id from circle where k = 'ours') or id = 'tm-goes';
insert into fails select 'G something else went with the circuit', v.id
  from (values ('tm-service'), ('tm-theirs'), ('tm-astray')) as v(id)
 where pg_temp.at(v.id) = 'no such title';

-- ── I. how it runs, and who may call it ───────────────────────────────────────────────────────
insert into fails
select 'I circuit_movie_stamp_creator is not called or run as it was', x.is_now
  from (select 'anon ' || has_function_privilege('anon', p.oid, 'execute')
            || ', authenticated ' || has_function_privilege('authenticated', p.oid, 'execute')
            || ', service_role ' || has_function_privilege('service_role', p.oid, 'execute')
            || ', definer ' || p.prosecdef || ', ' || coalesce(array_to_string(p.proconfig, ' '), 'no search_path') as is_now
          from pg_proc p where p.oid = 'public.circuit_movie_stamp_creator()'::regprocedure) x
 where x.is_now <> 'anon false, authenticated false, service_role true, definer true, search_path=public, pg_temp';
insert into fails
select 'I the trigger is not the one it was', coalesce(string_agg(pg_get_triggerdef(t.oid) || ' ' || t.tgenabled::text, '; '), 'there is none')
  from pg_trigger t
 where t.tgrelid = 'public.circuit_movies'::regclass and not t.tgisinternal
having coalesce(string_agg(pg_get_triggerdef(t.oid) || ' ' || t.tgenabled::text, '; '), '') <>
  'CREATE TRIGGER circuit_movies_stamp_creator BEFORE INSERT OR UPDATE ON public.circuit_movies FOR EACH ROW EXECUTE FUNCTION circuit_movie_stamp_creator() O';

-- ── the report ────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'A TITLE MOVES ONCE FAILED: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), E'\n  ' order by check_name) from fails);
  end if;
end $$;
select 'a title moves once: all checks passed' as result;

rollback;
