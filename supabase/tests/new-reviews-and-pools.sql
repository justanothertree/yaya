-- A member who is not an admin can save a new review and a new pool, and nobody can see anything
-- they could not see before. Asked of the real policies as two members and the admin.
--
-- ⛔ NEEDS supabase/migrations/20261227235735_new_reviews_and_pools_can_be_saved.sql LOADED FIRST.
-- Without it this goes red, for the two saves that production refused until 27 Dec 2026;
-- db-guards.yml asks it that question first, so a pass afterwards means something. It runs only
-- where a throwaway database has been built from the baseline and seed, and it rolls back. NEVER
-- against production: it writes.
--
-- ⚠️ NOT AS THE ADMIN, WHICH IS HOW THIS WAS MISSED TWICE. Both policies end `or is_admin()`, so
-- every check made as the owner passed while every member was refused. The saves are asked as the
-- seeded friend, who is in no admin table, and block 0 refuses to run if that stops being true.
--
-- WHAT IT ASKS:
--   A  the friend saves a new review the way supabase-js `.upsert()` does: into their circuit, and
--      into no circuit at all. It is there, it is theirs, and it can be rated
--   B  the same save again edits it and does not double it; so does saving a review somebody else
--      put on the circuit's board
--   C  the plain insert the app sends for a new row, which works with or without the draft
--   D  what is still refused: a review into a circuit you are not in, an edit to one you cannot
--      see, and anything at all while suspended
--   E  who sees what: exact lists, for the friend, the stranger and the admin
--   F  the policy and `movie_visible` agree about every review, as each of the three; and the same
--      for pools and `pool_visible`
--   G  pools: made by upsert and by insert, renamed, never made in somebody else's name
--   H  one SELECT policy each, for signed-in people only
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
create temp table who(k text primary key, uid uuid, claims text);
grant select, insert on fails to authenticated;
grant select on who to authenticated;

insert into who (k, uid) values
  ('admin', '00000000-0000-4000-a000-000000000001'),
  ('friend', '00000000-0000-4000-a000-000000000002'),
  ('stranger', '00000000-0000-4000-a000-000000000003');
update who set claims = json_build_object('sub', uid::text, 'role', 'authenticated')::text;

\set be_admin 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''admin''), true) is not null as as_admin; set local role authenticated;'
\set be_friend 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''friend''), true) is not null as as_friend; set local role authenticated;'
\set be_stranger 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''stranger''), true) is not null as as_stranger; set local role authenticated;'

-- ── 0. the fixtures are who they are said to be ───────────────────────────────────────────────
do $$
begin
  if (select count(*) from public.profiles p join who w on w.uid = p.user_id
       where not coalesce(p.suspended, false)) <> 3 then
    raise exception 'NEW REVIEWS FIXTURE: the three seeded members are not all there and in good standing';
  end if;
  if (select array_agg(w.k order by w.k) from who w
        join public.admin_users a on a.user_id = w.uid) is distinct from array['admin'] then
    raise exception 'NEW REVIEWS FIXTURE: exactly the seeded admin must be an admin';
  end if;
  if not public.are_friends((select uid from who where k = 'admin'), (select uid from who where k = 'friend')) then
    raise exception 'NEW REVIEWS FIXTURE: the admin and the friend must be friends';
  end if;
end $$;

-- two circuits: `mine` is the admin's with the friend in it, `theirs` is the admin's with the
-- stranger in it. ⚠️ The reviews below have NO creator, as 178 of production's 185 do.
insert into public.circuit_groups (id, name, created_by) values
  ('00000000-0000-4000-b000-0000000000a1', 'Mine', (select uid from who where k = 'admin')),
  ('00000000-0000-4000-b000-0000000000a2', 'Theirs', (select uid from who where k = 'admin'));
insert into public.circuit_group_members (group_id, user_id) values
  ('00000000-0000-4000-b000-0000000000a1', (select uid from who where k = 'admin')),
  ('00000000-0000-4000-b000-0000000000a1', (select uid from who where k = 'friend')),
  ('00000000-0000-4000-b000-0000000000a2', (select uid from who where k = 'stranger'));
insert into public.circuit_movies (id, title, kind, date, rt, group_id) values
  ('rv-old', 'On our board', 'movie', '2026-08-01', '91%', '00000000-0000-4000-b000-0000000000a1'),
  -- in a circuit the friend has left, and rated by them while they were in it
  ('rv-left', 'Rated then left', 'meal', '2026-08-02', null, '00000000-0000-4000-b000-0000000000a2'),
  -- in that same circuit, rated by the friend's friend and never by them
  ('rv-vouched', 'A friend rated this', 'beer', '2026-08-03', null, '00000000-0000-4000-b000-0000000000a2');
insert into public.circuit_ratings (movie_id, user_id, score, icons, review) values
  ('rv-left', (select uid from who where k = 'friend'), 73, '["🍿"]', '{"note":"kept"}'),
  ('rv-vouched', (select uid from who where k = 'admin'), 88, '["🔥"]', '{"note":"vouched"}');
-- pools of the admin's: one for friends, one for the people picked, one for nobody else
insert into public.pools (id, owner_user_id, name, audience) values
  ('00000000-0000-4000-c000-0000000000a1', (select uid from who where k = 'admin'), 'For friends', 'friends'),
  ('00000000-0000-4000-c000-0000000000a2', (select uid from who where k = 'admin'), 'For the picked', 'selected'),
  ('00000000-0000-4000-c000-0000000000a3', (select uid from who where k = 'admin'), 'Just me', 'just_me');
insert into public.pool_people (pool_id, user_id) values
  ('00000000-0000-4000-c000-0000000000a2', (select uid from who where k = 'stranger'));

/* the statement PostgREST makes of `.upsert(row)`: every column sent is set again from the new row */
create function pg_temp.upsert_review(p_id text, p_title text, p_group uuid) returns text
language plpgsql as $fn$
begin
  insert into public.circuit_movies (id, title, kind, date, rt, group_id)
  values (p_id, p_title, 'meal', '2026-12-25', '88%', p_group)
  on conflict (id) do update set id = excluded.id, title = excluded.title, kind = excluded.kind,
    date = excluded.date, rt = excluded.rt, group_id = excluded.group_id;
  return 'ok';
exception when others then return sqlstate || ' ' || sqlerrm;
end $fn$;

create function pg_temp.upsert_pool(p_id uuid, p_name text, p_audience text, p_owner uuid) returns text
language plpgsql as $fn$
begin
  insert into public.pools (id, name, audience, owner_user_id)
  values (p_id, p_name, p_audience, p_owner)
  on conflict (id) do update set id = excluded.id, name = excluded.name,
    audience = excluded.audience, owner_user_id = excluded.owner_user_id;
  return 'ok';
exception when others then return sqlstate || ' ' || sqlerrm;
end $fn$;

/* what the reader can see, of the rows that are there whichever policy is loaded, so that block E is
   about sight and not about saving */
create function pg_temp.sees() returns text language sql stable as $fn$
  select coalesce((select string_agg(id, ' ' order by id) from public.circuit_movies
                    where id in ('rv-old', 'rv-left', 'rv-vouched', 'rv-insert')), 'none')
    || ' | ' ||
    coalesce((select string_agg(right(id::text, 2), ' ' order by id) from public.pools
               where id::text like '00000000-0000-4000-c000-%'
                 and right(id::text, 2) in ('a1', 'a2', 'a3', 'b4')), 'none')
$fn$;

-- ── A, B, C. the friend saves reviews ─────────────────────────────────────────────────────────
:be_friend
do $$
declare got text; me uuid := auth.uid(); r record;
begin
  got := pg_temp.upsert_review('rv-new', 'Dumplings', '00000000-0000-4000-b000-0000000000a1');
  if got <> 'ok' then insert into fails values ('A a member could not save a new review in their circuit', got); end if;
  got := pg_temp.upsert_review('rv-new-alone', 'Leftovers', null);
  if got <> 'ok' then insert into fails values ('A a member could not save a new review in no circuit', got); end if;

  if got = 'ok' then
    select * into r from public.circuit_movies where id = 'rv-new';
    if r.id is null then insert into fails values ('A the new review is not there for its maker', '');
    elsif r.created_by is distinct from me then
      insert into fails values ('A the new review does not say who made it', coalesce(r.created_by::text, 'nobody'));
    end if;
    begin
      insert into public.circuit_ratings (movie_id, user_id, score, icons, review, updated_at)
      values ('rv-new-alone', me, 64, '["🥤"]', '{"note":"cold"}', now())
      on conflict (movie_id, user_id) do update set score = excluded.score;
    exception when others then
      insert into fails values ('A the new review could not be rated', sqlerrm);
    end;

    got := pg_temp.upsert_review('rv-new', 'Dumplings, again', '00000000-0000-4000-b000-0000000000a1');
    if got <> 'ok' or (select array_agg(title) from public.circuit_movies where id = 'rv-new')
                      is distinct from array['Dumplings, again'] then
      insert into fails values ('B saving a review again did not edit it', got);
    end if;
  end if;

  got := pg_temp.upsert_review('rv-old', 'On our board, renamed', '00000000-0000-4000-b000-0000000000a1');
  if got <> 'ok' or (select title from public.circuit_movies where id = 'rv-old')
                    is distinct from 'On our board, renamed' then
    insert into fails values ('B a review already on the board could not be edited', got);
  end if;

  begin
    insert into public.circuit_movies (id, title, kind, date, rt, group_id)
    values ('rv-insert', 'Plain insert', 'movie', '2026-12-25', null, '00000000-0000-4000-b000-0000000000a1');
  exception when others then insert into fails values ('C a plain insert of a new review was refused', sqlerrm);
  end;
end $$;

-- ── D. what is still refused ──────────────────────────────────────────────────────────────────
do $$
declare got text;
begin
  got := pg_temp.upsert_review('rv-elsewhere', 'Not my circuit', '00000000-0000-4000-b000-0000000000a2');
  if got not like '42501%' then insert into fails values ('D a review went into a circuit its maker is not in', got); end if;
  got := pg_temp.upsert_review('rv-vouched', 'Taken over', '00000000-0000-4000-b000-0000000000a1');
  if got not like '42501%' then insert into fails values ('D a review nobody showed them was edited', got); end if;
end $$;
:be_stranger
do $$
declare got text;
begin
  got := pg_temp.upsert_review('rv-old', 'Taken over', '00000000-0000-4000-b000-0000000000a2');
  if got not like '42501%' then insert into fails values ('D an outsider edited the circuit''s review', got); end if;
end $$;
reset role;
insert into fails select 'D a refused save changed something', id || ': ' || title
  from public.circuit_movies where title in ('Not my circuit', 'Taken over');

-- ── G. pools ──────────────────────────────────────────────────────────────────────────────────
:be_friend
do $$
declare got text; me uuid := auth.uid(); aud text; n int := 0;
begin
  foreach aud in array array['just_me', 'friends', 'selected'] loop
    n := n + 1;
    got := pg_temp.upsert_pool(('00000000-0000-4000-c000-0000000000b' || n)::uuid, 'Pool ' || aud, aud, me);
    if got <> 'ok' then insert into fails values ('G a member could not save a new pool (' || aud || ')', got); end if;
  end loop;
  begin
    insert into public.pools (id, name, audience, owner_user_id)
    values ('00000000-0000-4000-c000-0000000000b4', 'Plain insert', 'just_me', me);
  exception when others then insert into fails values ('G a plain insert of a new pool was refused', sqlerrm);
  end;
  got := pg_temp.upsert_pool('00000000-0000-4000-c000-0000000000b4', 'Renamed', 'selected', me);
  if got <> 'ok' or (select name || '/' || audience from public.pools where id = '00000000-0000-4000-c000-0000000000b4')
                    is distinct from 'Renamed/selected' then
    insert into fails values ('G a pool could not be renamed by its owner', got);
  end if;
  got := pg_temp.upsert_pool('00000000-0000-4000-c000-0000000000b5', 'Not mine', 'friends',
                             (select uid from who where k = 'stranger'));
  if got not like '42501%' then insert into fails values ('G a pool was made in somebody else''s name', got); end if;
end $$;

-- ── E. who sees what ──────────────────────────────────────────────────────────────────────────
do $$
begin
  if pg_temp.sees() <> 'rv-insert rv-left rv-old | a1 b4' then
    insert into fails values ('E the friend sees the wrong things', pg_temp.sees());
  end if;
end $$;
:be_stranger
do $$
begin
  if pg_temp.sees() <> 'rv-left rv-vouched | a2' then
    insert into fails values ('E the stranger sees the wrong things', pg_temp.sees());
  end if;
end $$;
:be_admin
do $$
begin
  if pg_temp.sees() <> 'rv-insert rv-left rv-old rv-vouched | a1 a2 a3 b4' then
    insert into fails values ('E the admin sees the wrong things', pg_temp.sees());
  end if;
end $$;
reset role;

-- ── F. the policy and the function are one rule ───────────────────────────────────────────────
create temp table every_review as select id from public.circuit_movies;
create temp table every_pool as select id from public.pools;
grant select on every_review, every_pool to authenticated;
do $$
begin
  if (select count(*) from every_review) < 4 or (select count(*) from every_pool) < 4 then
    raise exception 'NEW REVIEWS FIXTURE: too few rows to compare the policies with the functions';
  end if;
end $$;
create function pg_temp.agree(p_who text) returns void language sql as $fn$
  insert into fails
  select 'F the review policy and movie_visible disagree', p_who || ': ' || string_agg(e.id, ' ' order by e.id)
    from every_review e
   where (public.movie_visible(e.id) or public.is_admin())
         is distinct from exists (select 1 from public.circuit_movies m where m.id = e.id)
  having count(*) > 0;
  insert into fails
  select 'F the pool policy and pool_visible disagree', p_who || ': ' || string_agg(right(e.id::text, 2), ' ')
    from every_pool e
   where (public.pool_visible(e.id) or public.is_admin())
         is distinct from exists (select 1 from public.pools p where p.id = e.id)
  having count(*) > 0;
$fn$;
:be_friend
select pg_temp.agree('friend');
:be_stranger
select pg_temp.agree('stranger');
:be_admin
select pg_temp.agree('admin');
reset role;

-- ── D, last: suspended ────────────────────────────────────────────────────────────────────────
update public.profiles set suspended = true where user_id = (select uid from who where k = 'friend');
:be_friend
do $$
declare got text;
begin
  got := pg_temp.upsert_review('rv-suspended', 'While suspended', null);
  if got not like '42501%' then insert into fails values ('D a suspended member saved a review', got); end if;
  got := pg_temp.upsert_pool('00000000-0000-4000-c000-0000000000b6', 'While suspended', 'just_me', auth.uid());
  if got not like '42501%' then insert into fails values ('D a suspended member saved a pool', got); end if;
  if pg_temp.sees() <> 'none | none' then
    insert into fails values ('D a suspended member still sees the board', pg_temp.sees());
  end if;
end $$;
reset role;

-- ── H. the policies ───────────────────────────────────────────────────────────────────────────
insert into fails
select 'H the SELECT policies are not one each, for signed-in people', string_agg(t || ': ' || p, '; ')
  from (select c.relname as t,
               string_agg(pol.polname || ' to ' || array_to_string(array(
                 select rolname from pg_roles where oid = any (pol.polroles) order by rolname), ','), ', '
                 order by pol.polname) as p
          from pg_policy pol join pg_class c on c.oid = pol.polrelid
         where pol.polrelid in ('public.circuit_movies'::regclass, 'public.pools'::regclass)
           and pol.polcmd = 'r' and pol.polpermissive
         group by c.relname) x
having coalesce(string_agg(t || ': ' || p, '; ' order by t), '') <>
  'circuit_movies: circuit_movies_select to authenticated; pools: pools_select to authenticated';

-- ── the report ────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'NEW REVIEWS AND POOLS FAILED: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), E'\n  ' order by check_name) from fails);
  end if;
end $$;
select 'new reviews and pools: all checks passed' as result;

rollback;
