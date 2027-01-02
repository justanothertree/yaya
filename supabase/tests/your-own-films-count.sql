-- On your own page the 🎬 Movies card counts every film you have rated, and nobody else is told of the
-- ones they are not shown (docs/2027-01-01-your-own-films-count-on-your-page.DRAFT.sql). Asked of
-- get_member_profile as real members, who add and rate their titles under RLS with the statements the
-- app sends.
--
-- ⛔ NEEDS 20270101044038_movies_card_counts_ratings AND THE DRAFT LOADED FIRST. Without the draft it
-- goes red, for your own page and nothing else: somebody in no circuit who has rated films is told 0.
-- db-guards.yml asks it that question first, so a pass afterwards means something. It runs only where
-- a throwaway database has been built from the baseline and seed, and it rolls back. NEVER against
-- production: it writes.
--
-- THE CAST: `alone`, in no circuit; `both`, who keeps titles in circuits and in none; their
-- `friend`, who shares no circuit with either; `mate`, in two circuits with `both`, who asks at the
-- end to be their friend and then is one; a `stranger`, who is neither; and the site's `admin`, who
-- is neither too.
--
-- HOW IT ASKS: one thing happens at a time (somebody rates a film, or a beer, or leaves a circuit),
-- and after each, all six are asked for all six pages. It says who should be told of one film more
-- or one fewer, and everybody else must be told the same number as a moment before.
--
-- WHAT IT ASKS:
--   A  your own page: every film you have rated counts, in a circuit, in none, or in one you have
--      left. A beer or a TV show does not, nor a film you have not rated. Moving a title to a circuit
--      does not count it twice
--   B  somebody else's page: only films in circuits you are both in, as before. Not a friend, not a
--      circuit mate, not one who is both or who has asked to be, not a stranger and not the admin is
--      told that there is anything else
--   C  a page with its Activity at "Only me", where a new account starts: its owner is told the same
--      number, and nobody else is told of any
--   D  nobody is told of more films than they could open themselves
--   E  the function runs, and may be called, as it was
-- It also prints each of the 36 answers whole. db-guards.yml compares them with production's: only
-- the number on your own page may differ. On failure it raises, naming every check that failed.

begin;

create temp table fails(check_name text, detail text);
create temp table who(k text primary key, name text, uid uuid, claims text);
create temp table last_told(viewer text, page text, n int, primary key (viewer, page));
grant select, insert on fails to authenticated;
grant select on who to authenticated;
grant select, update on last_told to authenticated;

insert into who (k, name, uid) values
  ('admin', 'seedowner', '00000000-0000-4000-a000-000000000001'),
  ('stranger', 'seedstranger', '00000000-0000-4000-a000-000000000003'),
  ('alone', 'seedalone', '00000000-0000-4000-a000-0000000000c1'),
  ('both', 'seedboth', '00000000-0000-4000-a000-0000000000c2'),
  ('mate', 'seedmate', '00000000-0000-4000-a000-0000000000c3'),
  ('friend', 'seedpal', '00000000-0000-4000-a000-0000000000c4');
update who set claims = json_build_object('sub', uid::text, 'role', 'authenticated')::text;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
select uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       name || '@example.test', '', now(), now(), now()
  from who where k in ('alone', 'both', 'mate', 'friend');
insert into public.player_registry (player_name) select name from who where k in ('alone', 'both', 'mate', 'friend');
-- ⚠️ Activity at Members, so that everybody gets past it. A page that keeps the reader out says 0
-- whatever it counts, and every "nobody else is told" below would pass on that alone
insert into public.profiles (user_id, username, first_name, age_band, activity_visibility, created_at)
select uid, name, initcap(k), 'adult', 'members', '2026-12-01' from who where k in ('alone', 'both', 'mate', 'friend');
update public.profiles set age_band = 'adult', activity_visibility = 'members'
 where user_id in (select uid from who where k in ('admin', 'stranger'));
insert into public.friendships (user_a, user_b, requested_by, status, responded_at)
select least(f.uid, w.uid), greatest(f.uid, w.uid), f.uid, 'accepted', now()
  from who f, who w where f.k = 'friend' and w.k in ('alone', 'both');

-- `ours` and `left` hold both and their mate, until both leave `left`
insert into public.circuit_groups (id, name, created_by) values
  ('00000000-0000-4000-b000-0000000000c1', 'Ours', (select uid from who where k = 'mate')),
  ('00000000-0000-4000-b000-0000000000c2', 'Left', (select uid from who where k = 'both'));
insert into public.circuit_group_members (group_id, user_id) values
  ('00000000-0000-4000-b000-0000000000c1', (select uid from who where k = 'both')),
  ('00000000-0000-4000-b000-0000000000c1', (select uid from who where k = 'mate')),
  ('00000000-0000-4000-b000-0000000000c2', (select uid from who where k = 'both')),
  ('00000000-0000-4000-b000-0000000000c2', (select uid from who where k = 'mate'));

/* from here, whoever is asking is `p_k`, signed in */
create function pg_temp.be(p_k text) returns void language sql as $fn$
  select set_config('request.jwt.claims', (select claims from who where k = p_k), true)
$fn$;

/* a page as the app is given it */
create function pg_temp.page(p_viewer text, p_page text) returns jsonb language plpgsql as $fn$
begin
  perform pg_temp.be(p_viewer);
  return public.get_member_profile((select name from who where k = p_page));
end $fn$;

-- ── 0. the fixtures are who they are said to be ───────────────────────────────────────────────
do $$
declare v_in record;
begin
  if (select array_agg(w.k order by w.k) from who w
        join public.admin_users a on a.user_id = w.uid) is distinct from array['admin'] then
    raise exception 'OWN FILMS FIXTURE: exactly the seeded admin must be an admin';
  end if;
  if (select string_agg(a.k || ' and ' || b.k, ', ' order by a.k, b.k) from who a join who b on a.k < b.k
        join public.friendships f on f.user_a = least(a.uid, b.uid) and f.user_b = greatest(a.uid, b.uid))
     is distinct from 'alone and friend, both and friend' then
    raise exception 'OWN FILMS FIXTURE: the friend must have two friends, and nobody else any';
  end if;
  if exists (select 1 from public.circuit_group_members m join who w on w.uid = m.user_id where w.k in ('alone', 'friend', 'stranger')) then
    raise exception 'OWN FILMS FIXTURE: somebody who should be in no circuit is in one';
  end if;
  if exists (select 1 from public.circuit_ratings r join who w on w.uid = r.user_id) then
    raise exception 'OWN FILMS FIXTURE: somebody here has rated something already';
  end if;
  for v_in in select v.k as viewer, p.* from who v, who w join public.profiles p on p.user_id = w.uid loop
    perform pg_temp.be(v_in.viewer);
    if not public.can_see_item(v_in.user_id, v_in.activity_visibility, 'profile_activity', v_in.user_id::text) then
      raise exception 'OWN FILMS FIXTURE: % is kept out of a page, and would be told 0 whatever it counts', v_in.viewer;
    end if;
  end loop;
end $$;

/* After something has happened: everybody in `p_more` is told one film more on `p_page`'s page,
   everybody in `p_fewer` one fewer, and nobody is told anything else, there or on any other page.
   What is remembered is what was told and not what should have been, so one fault is one line. */
create function pg_temp.told(p_what text, p_page text, p_more text[], p_fewer text[] default '{}') returns void
language plpgsql as $fn$
declare
  c record;
  v_n int;
  v_open int;
  v_want int;
begin
  for c in select * from last_told order by viewer, page loop
    v_n := (pg_temp.page(c.viewer, c.page) ->> 'movies_rated')::int;
    v_want := case when c.page <> p_page then 0
                   when c.viewer = any (p_more) then 1
                   when c.viewer = any (p_fewer) then -1
                   else 0 end;
    if v_n is distinct from c.n + v_want then
      insert into fails values (
        case when c.viewer = c.page then 'A ' else 'B ' end || p_what,
        case when c.viewer = c.page then c.viewer || ', on their own page'
             else c.viewer || ', on the page of ' || c.page end
          || ': expected ' || (c.n + v_want) || ', told ' || coalesce(v_n::text, 'nothing'));
    end if;
    -- the films of theirs this person could open for themselves, through the row policies
    select count(*) into v_open from public.circuit_ratings r join public.circuit_movies m on m.id = r.movie_id
     where r.user_id = (select w.uid from who w where w.k = c.page) and m.kind = 'movie';
    if v_n > v_open then
      insert into fails values ('D more films than they could open: ' || p_what,
        c.viewer || ', on the page of ' || c.page || ': told ' || v_n || ', can open ' || v_open);
    end if;
    update last_told set n = v_n where viewer = c.viewer and page = c.page;
  end loop;
end $fn$;

/* a member adds a title, and rates it unless `p_rating` is null: what the app sends, as them */
create function pg_temp.adds(p_who text, p_id text, p_kind text, p_group uuid, p_rating jsonb) returns void
language plpgsql as $fn$
begin
  perform pg_temp.be(p_who);
  insert into public.circuit_movies (id, title, kind, date, rt, group_id)
  values (p_id, p_id, p_kind, '2026-12-20', null, p_group);
  if p_rating is not null then
    insert into public.circuit_ratings (movie_id, user_id, score, icons, review)
    values (p_id, auth.uid(), (p_rating ->> 'score')::int, p_rating -> 'icons', p_rating -> 'review');
  end if;
end $fn$;

insert into last_told select v.k, p.k, 0 from who v, who p;
set local role authenticated;

select pg_temp.told('nobody has rated anything', 'nobody', '{}');

-- ── A and B, one thing at a time. First somebody in no circuit ────────────────────────────────
select pg_temp.adds('alone', 'of-alone-film', 'movie', null, '{"score":81,"review":{"note":"mine alone"}}');
select pg_temp.told('a film in no circuit', 'alone', '{alone}');
select pg_temp.adds('alone', 'of-alone-beer', 'beer', null, '{"score":64}');
select pg_temp.told('a beer in no circuit', 'alone', '{}');
select pg_temp.adds('alone', 'of-alone-show', 'tv', null, '{"score":66}');
select pg_temp.told('a TV show in no circuit', 'alone', '{}');
select pg_temp.adds('alone', 'of-alone-vibe', 'movie', null, '{"icons":["🍿"]}');
select pg_temp.told('a film in no circuit, with a vibe and no score', 'alone', '{alone}');
select pg_temp.adds('alone', 'of-alone-unrated', 'movie', null, null);
select pg_temp.told('a film in no circuit, not rated yet', 'alone', '{}');

-- then somebody with titles in both
select pg_temp.adds('both', 'of-ours-film', 'movie', '00000000-0000-4000-b000-0000000000c1', '{"score":70}');
select pg_temp.told('a film in a circuit', 'both', '{both,mate}');
select pg_temp.adds('both', 'of-ours-beer', 'beer', '00000000-0000-4000-b000-0000000000c1', '{"score":71}');
select pg_temp.told('a beer in a circuit', 'both', '{}');
select pg_temp.adds('both', 'of-both-film', 'movie', null, '{"score":72}');
select pg_temp.told('a film in no circuit, by somebody in a circuit', 'both', '{both}');
select pg_temp.adds('both', 'of-both-stays', 'movie', null, '{"score":73}');
select pg_temp.told('another film in no circuit, by somebody in a circuit', 'both', '{both}');
select pg_temp.adds('both', 'of-both-beer', 'beer', null, '{"score":74}');
select pg_temp.told('a beer in no circuit, by somebody in a circuit', 'both', '{}');

-- the app's "Move to circuit": now its circuit is told, and your own page already was
select pg_temp.be('both');
update public.circuit_movies set group_id = '00000000-0000-4000-b000-0000000000c1' where id = 'of-both-film';
select pg_temp.told('a film moved out of no circuit into one', 'both', '{mate}');

-- a mate rates it too: theirs, and not yours again
select pg_temp.be('mate');
insert into public.circuit_ratings (movie_id, user_id, score) values ('of-both-film', auth.uid(), 12);
select pg_temp.told('a mate rates a film of yours', 'mate', '{mate,both}');
select pg_temp.adds('mate', 'of-mate-film', 'movie', null, '{"score":13}');
select pg_temp.told('a film in no circuit, by the mate', 'mate', '{mate}');

-- a film in a circuit you leave stays on your own page, because you rated it and can still open it.
-- The mate who is still there is told of one fewer, as today: it is not in a circuit you are both in
select pg_temp.adds('both', 'of-left-film', 'movie', '00000000-0000-4000-b000-0000000000c2', '{"score":75}');
select pg_temp.told('a film in a second circuit', 'both', '{both,mate}');
reset role;
delete from public.circuit_group_members
 where group_id = '00000000-0000-4000-b000-0000000000c2' and user_id = (select uid from who where k = 'both');
set local role authenticated;
select pg_temp.told('a film in a circuit you have left', 'both', '{}', '{mate}');

-- somebody in a circuit with you who is your friend too. Asking tells neither of the two anything,
-- and nor does saying yes
reset role;
insert into public.friendships (user_a, user_b, requested_by, status)
select least(m.uid, b.uid), greatest(m.uid, b.uid), m.uid, 'pending'
  from who m, who b where m.k = 'mate' and b.k = 'both';
set local role authenticated;
select pg_temp.told('a mate asks to be friends', 'both', '{}');
reset role;
update public.friendships f set status = 'accepted', responded_at = now()
  from who m, who b where m.k = 'mate' and b.k = 'both'
   and f.user_a = least(m.uid, b.uid) and f.user_b = greatest(m.uid, b.uid);
set local role authenticated;
select pg_temp.told('a mate who is a friend too', 'both', '{}');

-- ── every answer, whole ───────────────────────────────────────────────────────────────────────
select v.k || ' asks for ' || p.k || ': ' || pg_temp.page(v.k, p.k)::text as answer
  from who v, who p order by v.k, p.k;

-- ── C. Activity at "Only me" ──────────────────────────────────────────────────────────────────
reset role;
update public.profiles set activity_visibility = 'private' where user_id in (select uid from who where k in ('alone', 'both'));
set local role authenticated;
insert into fails
select 'C Activity at Only me', x.viewer || ', on the page of ' || x.page || ': expected ' || x.want || ', told ' || coalesce(x.n::text, 'nothing')
  from (select v.k as viewer, p.k as page, (pg_temp.page(v.k, p.k) ->> 'movies_rated')::int as n,
               case when v.k <> p.k then 0 when p.k = 'alone' then 2 else 4 end as want
          from who v, who p where p.k in ('alone', 'both')) x
 where x.n is distinct from x.want;
reset role;

-- ── E. who may call it, and how it runs ───────────────────────────────────────────────────────
-- ⚠️ a function with no settings has null there, and null <> anything fails nobody: hence the word
insert into fails
select 'E the function is not called or run as it was', x.is_now
  from (select 'anon ' || has_function_privilege('anon', p.oid, 'execute')
            || ', authenticated ' || has_function_privilege('authenticated', p.oid, 'execute')
            || ', service_role ' || has_function_privilege('service_role', p.oid, 'execute')
            || ', definer ' || p.prosecdef || ', ' || p.provolatile::text
            || ', ' || coalesce(array_to_string(p.proconfig, ' '), 'no search_path') as is_now
          from pg_proc p where p.oid = 'public.get_member_profile(text)'::regprocedure) x
 where x.is_now <> 'anon false, authenticated true, service_role true, definer true, v, search_path=public';

-- ── the report ────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from fails) then
    raise exception 'YOUR OWN FILMS FAILED: %',
      (select string_agg(check_name || coalesce(' — ' || nullif(detail, ''), ''), E'\n  ' order by check_name, detail) from fails);
  end if;
end $$;
select 'every film of yours counts on your own page: all checks passed' as result;

rollback;
