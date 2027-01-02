-- Who sees a new member's ratings, in Feed, on their page and signed out: what production does now,
-- asked as real people. It proposes no change. It is here so that a change to any of it is noticed.
--
-- ⛔ NEEDS PRODUCTION'S OWN FUNCTIONS, which are newer than the 4 Nov dump; db-guards.yml brings the
-- database up to them and checks the ones it knows the text of. It runs only where a throwaway
-- database has been built from the baseline and seed, and it rolls back. NEVER against production:
-- it writes.
--
-- ⚠️ THREE RULES DECIDE IT, and each can hide a rating on its own:
--   * feed_may_show: Feed shows somebody to others once they are recorded as an adult, or opted in
--   * the member's own Activity setting, which starts at Only me
--   * movie_visible: a rating goes where its title goes. That is the title's circuit, or for a title
--     in no circuit, whoever added it
-- So recording an age shows nothing by itself: a new account still shares its activity with nobody.
--
-- ⚠️ EVERY ZERO HAS A PARTNER. "Nobody sees it" is also what an empty Feed says, so the same rating
-- is shown to somebody in the next block, with one thing changed.
--
-- THE CAST: `newcomer`, who signs up here on the admin's invite, which makes the two of them
-- friends. `friend`, a friend in no circuit of theirs. `mate`, a friend in their circuit. `sharer`,
-- in their circuit and not a friend. `admin`, a friend, and in no circuit of theirs.
--
-- WHAT IT ASKS:
--   A  as signing up leaves them, in no circuit: their rating of a title of their own is in their
--      own Feed and on their own page, and nobody else's
--   B  in a circuit, sharing activity with friends, still no age recorded: the circuit can open the
--      rating on its board, and a mate on their page. In Feed, still nobody but them
--   C  recorded as an adult: a mate sees the circuit's rating in Feed and not the private one. A
--      friend outside the circuit, and the admin, see neither. With Activity at Only me, where it
--      starts, the mate does not see it either. A mate who is not a friend sees it once Activity is
--      set to members
--   D  no age, opted in: the same for friends, and nothing for anybody further out
--   E  a minor who has not opted in: in Feed, nobody but them
--   F  signed out: a title in no circuit is never on the public board, or on a public page, and a
--      circuit is on the board only while everybody in it is public
-- On failure it raises, naming every check that failed. A green run prints one row.

begin;

create temp table fails(check_name text, detail text);
create temp table who(k text primary key, uid uuid, claims text);
create temp table seen(part text, k text, feed text, page text, board text);
grant select, insert on fails, seen to authenticated, anon;
grant select on who to authenticated, anon;

insert into who (k, uid) values
  ('admin', '00000000-0000-4000-a000-000000000001'),
  ('friend', '00000000-0000-4000-a000-000000000002'),
  ('mate', '00000000-0000-4000-a000-000000000003'),
  ('sharer', '00000000-0000-4000-a000-0000000000c4'),
  ('newcomer', '00000000-0000-4000-a000-0000000000c5');
update who set claims = json_build_object('sub', uid::text, 'role', 'authenticated')::text;

\set be_admin 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''admin''), true) is not null as as_admin; set local role authenticated;'
\set be_friend 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''friend''), true) is not null as as_friend; set local role authenticated;'
\set be_mate 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''mate''), true) is not null as as_mate; set local role authenticated;'
\set be_sharer 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''sharer''), true) is not null as as_sharer; set local role authenticated;'
\set be_newcomer 'reset role; select set_config(''request.jwt.claims'', (select claims from who where k = ''newcomer''), true) is not null as as_newcomer; set local role authenticated;'
\set be_signed_out 'reset role; select set_config(''request.jwt.claims'', ''{"role":"anon"}'', true) is not null as signed_out; set local role anon;'

-- ── 0. the cast ───────────────────────────────────────────────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
select w.uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       w.k || '@example.test', '', now(), now(), now()
  from who w where w.k in ('sharer', 'newcomer');
insert into public.player_registry (player_name) values ('seedsharer');
insert into public.profiles (user_id, username, first_name, age_band)
values ((select uid from who where k = 'sharer'), 'seedsharer', 'Sharer', 'adult');
insert into public.invites (token, class, label, created_by)
values ('00000000-0000-4000-c000-0000000000c1', 'friend', 'Somebody new', (select uid from who where k = 'admin'));

do $$
begin
  if (select count(*) from public.profiles p join who w on w.uid = p.user_id
       where not coalesce(p.suspended, false)) <> 4 then
    raise exception 'FEED FIXTURE: the members the newcomer will meet are not all there and in good standing';
  end if;
  if (select array_agg(w.k order by w.k) from who w
        join public.admin_users a on a.user_id = w.uid) is distinct from array['admin'] then
    raise exception 'FEED FIXTURE: exactly the seeded admin must be an admin';
  end if;
end $$;

/* which of the newcomer's ratings this person is shown: in each Feed tab, and on their page */
create function pg_temp.names(p_rows jsonb) returns text language sql stable as $fn$
  select coalesce(string_agg(distinct split_part(e->>'id', ':', 1), ' '
                             order by split_part(e->>'id', ':', 1)), 'none')
    from jsonb_array_elements(p_rows) e where e->>'kind' = 'rating' and e->>'id' like 'fm-%'
$fn$;
create function pg_temp.tab(p_scope text) returns text language sql stable as $fn$
  select pg_temp.names(coalesce((
    select jsonb_agg(e) from jsonb_array_elements(public.feed_recent(null, null, 40, p_scope)) e
     where e->>'who' = 'seednewcomer'), '[]'::jsonb))
$fn$;
create function pg_temp.look(p_part text, p_k text) returns void language sql as $fn$
  insert into seen values (p_part, p_k,
    'You and friends: ' || pg_temp.tab('you_and_friends') || ', All members: ' || pg_temp.tab('all_members'),
    pg_temp.names(public.get_member_activity('seednewcomer', 50)),
    coalesce((select string_agg(r.movie_id, ' ' order by r.movie_id) from public.circuit_ratings r
               where r.movie_id in ('fm-alone', 'fm-circuit')), 'none'))
$fn$;
create function pg_temp.want(p_part text, p_k text, p_friends text, p_all text, p_page text, p_board text)
returns void language sql as $fn$
  insert into fails
  select p_part || ' ' || p_k || ': ' || x.place, 'expected ' || x.want || ', found ' || coalesce(x.got, 'nothing asked')
    from (select 1) one
    left join seen s on s.part = p_part and s.k = p_k
   cross join lateral (values
     ('their Feed', 'You and friends: ' || p_friends || ', All members: ' || p_all, s.feed),
     ('the newcomer''s page', p_page, s.page),
     ('the ratings they can open', p_board, s.board)) as x(place, want, got)
   where x.got is distinct from x.want
$fn$;

/* which of this file's titles are on the signed-out Circuit board */
create function pg_temp.board() returns text language sql stable as $fn$
  select coalesce(string_agg(m->>'id', ' ' order by m->>'id'), 'none')
    from jsonb_array_elements(public.circuit_public()->'movies') m where m->>'id' like 'fm-%'
$fn$;

-- ── A. signed up, and nothing else ────────────────────────────────────────────────────────────
:be_newcomer
select public.complete_member_signup('00000000-0000-4000-c000-0000000000c1', 'seednewcomer', 'Newcomer');
do $$
begin
  insert into public.circuit_movies (id, title, kind, date, rt, group_id)
  values ('fm-alone', 'Watched alone', 'movie', '2026-12-20', null, null);
  insert into public.circuit_ratings (movie_id, user_id, score, icons, review)
  values ('fm-alone', auth.uid(), 77, '["🍿"]', '{"note":"mine alone"}');
exception when others then
  insert into fails values ('A somebody in no circuit could not rate a title of their own', sqlerrm);
end $$;
reset role;
insert into fails
select 'A a new account does not start as it did', x.is_now
  from (select 'age ' || coalesce(p.age_band, 'not recorded') || ', opted in ' || p.feed_opt_in
            || ', activity ' || p.activity_visibility
            || ', circuits ' || (select count(*) from public.circuit_group_members m where m.user_id = p.user_id)
            || ', friends ' || (select count(*) from public.friendships f
                                 where p.user_id in (f.user_a, f.user_b) and f.status = 'accepted') as is_now
          from public.profiles p where p.user_id = (select uid from who where k = 'newcomer')) x
 where x.is_now <> 'age not recorded, opted in false, activity private, circuits 0, friends 1';
-- the friend and the mate they make afterwards
insert into public.friendships (user_a, user_b, requested_by, status, responded_at)
select least(n.uid, w.uid), greatest(n.uid, w.uid), n.uid, 'accepted', now()
  from who w, who n where w.k in ('friend', 'mate') and n.k = 'newcomer';

:be_newcomer
select pg_temp.look('A', 'newcomer');
:be_friend
select pg_temp.look('A', 'friend');
:be_mate
select pg_temp.look('A', 'mate');
:be_admin
select pg_temp.look('A', 'admin');
reset role;
select pg_temp.want('A', 'newcomer', 'fm-alone', 'fm-alone', 'fm-alone', 'fm-alone');
select pg_temp.want('A', w.k, 'none', 'none', 'none', 'none') from who w where w.k in ('friend', 'mate', 'admin');

-- ── B. in a circuit, sharing with friends, and no age recorded ────────────────────────────────
insert into public.circuit_groups (id, name, created_by, join_code)
values ('00000000-0000-4000-b000-0000000000c1', 'Their circuit', (select uid from who where k = 'mate'), 'fmjoincode01');
insert into public.circuit_group_members (group_id, user_id)
select '00000000-0000-4000-b000-0000000000c1', w.uid from who w where w.k in ('mate', 'sharer');
:be_newcomer
select public.join_circuit('fmjoincode01') is not null as joined;
select public.set_my_activity_visibility('friends');
insert into public.circuit_movies (id, title, kind, date, rt, group_id)
values ('fm-circuit', 'Watched together', 'movie', '2026-12-21', null, '00000000-0000-4000-b000-0000000000c1');
insert into public.circuit_ratings (movie_id, user_id, score) values ('fm-circuit', auth.uid(), 88);
select pg_temp.look('B', 'newcomer');
:be_friend
select pg_temp.look('B', 'friend');
:be_mate
select pg_temp.look('B', 'mate');
:be_sharer
select pg_temp.look('B', 'sharer');
:be_admin
select pg_temp.look('B', 'admin');
reset role;
select pg_temp.want('B', 'newcomer', 'fm-alone fm-circuit', 'fm-alone fm-circuit', 'fm-alone fm-circuit', 'fm-alone fm-circuit');
select pg_temp.want('B', 'mate', 'none', 'none', 'fm-circuit', 'fm-circuit');
select pg_temp.want('B', 'sharer', 'none', 'none', 'none', 'fm-circuit');
select pg_temp.want('B', w.k, 'none', 'none', 'none', 'none') from who w where w.k in ('friend', 'admin');

-- ── C. recorded as an adult ───────────────────────────────────────────────────────────────────
:be_admin
select public.admin_set_feed_consent('seednewcomer', 'adult') is not null as recorded;
select pg_temp.look('C', 'admin');
:be_friend
select pg_temp.look('C', 'friend');
:be_mate
select pg_temp.look('C', 'mate');
:be_sharer
select pg_temp.look('C', 'sharer');
:be_newcomer
select public.set_my_activity_visibility('private');
:be_mate
select pg_temp.look('C, sharing with nobody,', 'mate');
:be_newcomer
select public.set_my_activity_visibility('members');
:be_sharer
select pg_temp.look('C, sharing with members,', 'sharer');
:be_friend
select pg_temp.look('C, sharing with members,', 'friend');
:be_admin
select pg_temp.look('C, sharing with members,', 'admin');
reset role;
select pg_temp.want('C', 'mate', 'fm-circuit', 'fm-circuit', 'fm-circuit', 'fm-circuit');
select pg_temp.want('C', 'sharer', 'none', 'none', 'none', 'fm-circuit');
select pg_temp.want('C', w.k, 'none', 'none', 'none', 'none') from who w where w.k in ('friend', 'admin');
select pg_temp.want('C, sharing with nobody,', 'mate', 'none', 'none', 'none', 'fm-circuit');
select pg_temp.want('C, sharing with members,', 'sharer', 'none', 'fm-circuit', 'fm-circuit', 'fm-circuit');
select pg_temp.want('C, sharing with members,', w.k, 'none', 'none', 'none', 'none') from who w where w.k in ('friend', 'admin');

-- ── D. no age, and opted in ───────────────────────────────────────────────────────────────────
-- their Activity is still set to members; with no age recorded it reaches friends at most
:be_admin
select public.admin_set_feed_consent('seednewcomer', 'unknown', true) is not null as recorded;
select pg_temp.look('D', 'admin');
:be_friend
select pg_temp.look('D', 'friend');
:be_mate
select pg_temp.look('D', 'mate');
:be_sharer
select pg_temp.look('D', 'sharer');
reset role;
select pg_temp.want('D', 'mate', 'fm-circuit', 'fm-circuit', 'fm-circuit', 'fm-circuit');
select pg_temp.want('D', 'sharer', 'none', 'none', 'none', 'fm-circuit');
select pg_temp.want('D', w.k, 'none', 'none', 'none', 'none') from who w where w.k in ('friend', 'admin');

-- ── E. a minor, not opted in ──────────────────────────────────────────────────────────────────
:be_admin
select public.admin_set_feed_consent('seednewcomer', 'minor', false) is not null as recorded;
select pg_temp.look('E', 'admin');
:be_friend
select pg_temp.look('E', 'friend');
:be_mate
select pg_temp.look('E', 'mate');
:be_sharer
select pg_temp.look('E', 'sharer');
:be_newcomer
select pg_temp.look('E', 'newcomer');
reset role;
select pg_temp.want('E', 'newcomer', 'fm-alone fm-circuit', 'fm-alone fm-circuit', 'fm-alone fm-circuit', 'fm-alone fm-circuit');
select pg_temp.want('E', 'mate', 'none', 'none', 'fm-circuit', 'fm-circuit');
select pg_temp.want('E', 'sharer', 'none', 'none', 'none', 'fm-circuit');
select pg_temp.want('E', w.k, 'none', 'none', 'none', 'none') from who w where w.k in ('friend', 'admin');

-- ── F. signed out ─────────────────────────────────────────────────────────────────────────────
-- the admin is the one person here who may be public: a circuit of theirs alone is on the board
insert into public.circuit_groups (id, name, created_by)
values ('00000000-0000-4000-b000-0000000000c2', 'Open circuit', (select uid from who where k = 'admin'));
insert into public.circuit_group_members (group_id, user_id)
values ('00000000-0000-4000-b000-0000000000c2', (select uid from who where k = 'admin'));
insert into public.circuit_person_groups (person_id, group_id)
values ('seed-person-1', '00000000-0000-4000-b000-0000000000c2');
:be_admin
insert into public.circuit_movies (id, title, kind, date, rt, group_id) values
  ('fm-open', 'On the public board', 'movie', '2026-12-22', null, '00000000-0000-4000-b000-0000000000c2'),
  ('fm-admin-alone', 'The admin watched this alone', 'movie', '2026-12-22', null, null);
reset role;
insert into public.circuit_ratings (movie_id, user_id, score)
select v.id, (select uid from who where k = 'admin'), v.score
  from (values ('fm-open', 70), ('fm-admin-alone', 71)) as v(id, score);

:be_signed_out
do $$
begin
  if pg_temp.board() <> 'fm-open' then
    insert into fails values ('F the public board', 'expected fm-open alone, found ' || pg_temp.board());
  end if;
  if public.circuit_public()::text ~ 'alone' then
    insert into fails values ('F a title in no circuit is somewhere on the public board', '');
  end if;
  if public.get_public_profile('seedowner') is null then
    insert into fails values ('F the public page is not there to be asked', '');
  end if;
  if public.get_public_profile('seedowner')::text ~ 'alone'
     or public.get_public_activity('seedowner', 50)::text ~ 'alone' then
    insert into fails values ('F a title in no circuit is on a public page', '');
  end if;
end $$;
reset role;
-- one person who is not public joins it, and the whole circuit leaves the board
insert into public.circuit_person_groups (person_id, group_id)
values ('seed-person-2', '00000000-0000-4000-b000-0000000000c2');
:be_signed_out
do $$
begin
  if pg_temp.board() <> 'none' then
    insert into fails values ('F a circuit with somebody private in it is on the public board', pg_temp.board());
  end if;
end $$;
reset role;
insert into fails
select 'F no circuit counts as a public one', '' where public.circuit_group_is_public(null);
insert into fails
select 'F circuit_group_is_public can be called from outside', string_agg(r, ', ')
  from unnest(array['anon', 'authenticated']) r
 where has_function_privilege(r, 'public.circuit_group_is_public(uuid)', 'execute') having count(*) > 0;

-- ── the report ────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'FEED AND NEW MEMBERS FAILED: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), E'\n  ' order by check_name) from fails);
  end if;
end $$;
select 'feed and new members: all checks passed' as result;

rollback;
