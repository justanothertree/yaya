-- ✅ APPLIED to production 27 Dec 2026 as migration `new_reviews_and_pools_can_be_saved`, version
-- 20261227235735: md5(statements[1]) = eb942844f9b9cb5df77a13dcef285b4e, this file's body. The record is
-- supabase/migrations/20261227235735_new_reviews_and_pools_can_be_saved.sql, and db guards runs
-- that one, with the rollback, against supabase/tests/new-reviews-and-pools.sql.
--
-- (as drafted, 25 Dec 2026, OPEN-DECISIONS §57: it changes two row policies)
--
-- ⚠️ A MEMBER COULD NOT ADD A REVIEW. AGAIN. Josh, on #ratings: type a title, press Add, watch it
-- appear and vanish. Postgres says
--
--     42501: new row violates row-level security policy for table "circuit_movies"
--
-- docs/2026-09-13-a-review-could-never-be-added.sql explained it the first time, and all of that is
-- still true. In short: the app saved with supabase-js `.upsert()`, which is INSERT ... ON CONFLICT
-- DO UPDATE. A statement that might update has to satisfy the SELECT policy as well as the INSERT
-- one, for a row that is not in the table yet. `movie_visible(id)` answers by LOOKING THE ROW UP in
-- the table, does not find it, and says no.
--
-- That was fixed by having the policy read the row's own columns. Then on 3 Nov
-- 20261103182421_the_film_policy_catches_up_with_the_function pointed the policy back at
-- `movie_visible(id)`, for a good reason: the rule was written out in two places and only one of
-- them had been corrected. It put the self-lookup back with it. `or is_admin()` was kept, so it
-- went on working for the one account that would have noticed. Counted read-only in production on
-- 25 Dec 2026: seven reviews carry a creator (the column arrived the same day), all seven an
-- admin's.
--
-- ⚠️ SO THIS WRITES THE RULE OUT A SECOND TIME, WHICH IS WHAT 3 NOV WAS AVOIDING, and the answer to
-- that is a test instead of a comment. new-reviews-and-pools.sql asks, as three different people
-- and for every review there is, that the policy and `movie_visible` give the same answer. The next
-- change to one of them without the other turns CI red.
--
-- ⚠️ NOBODY SEES ANYTHING NEW. For a row already in the table the branches below are
-- `movie_visible`'s own: your circuit's, yours, or one you have rated. They differ only for a row
-- that is not there yet. The rating branch runs with the reader's own privileges, and your own
-- rating of a film is always yours to read (circuit_ratings_select goes through `movie_visible`,
-- which has the same branch).
--
-- ⚠️ `pools` HAS THE SAME SHAPE. `pools_select` asks `pool_visible(id)`, which looks the pool up in
-- `pools`, and `savePool` was an upsert too, so a member making a pool from the same page was
-- refused the same way. (CI asks today's policies first, and that is what they answer.) One branch
-- is added here: a
-- pool you own is yours to see, read from the row. `pool_visible` already says that about a pool
-- that exists, so again nobody sees anything new. Every other table the app upserts into was read
-- on 25 Dec 2026: circuit_watchlist, pool_votes and circuit_ratings ask about a DIFFERENT table's
-- row, which is there; circuit_people has the self-lookup, but the app only ever saves a person
-- who already exists.
--
-- The app stopped needing this on the same branch: a new review or pool is sent as a plain insert,
-- which never consults the SELECT policy (src/circuit/supabaseAdapter.ts, `saveNew`). This is the
-- rule itself put right, for a tab still running the old code and for whatever upserts here next.
--
-- ⚠️ IT REFUSES IF THE POLICIES ARE NOT WHAT IT EXPECTS, rather than replacing something newer than
-- it has read. ALTER POLICY keeps each one's name, command and role, and there is no moment without
-- a policy.

do $guard$
declare
  v_movies text;
  v_pools text;
begin
  select replace(pg_get_expr(polqual, polrelid), 'public.', '') into v_movies
    from pg_policy
   where polrelid = 'public.circuit_movies'::regclass and polname = 'circuit_movies_select';
  if v_movies is distinct from '(movie_visible(id) OR is_admin())' then
    raise exception 'circuit_movies_select is not the policy this was written against: %',
      coalesce(v_movies, 'there is none');
  end if;
  select replace(pg_get_expr(polqual, polrelid), 'public.', '') into v_pools
    from pg_policy where polrelid = 'public.pools'::regclass and polname = 'pools_select';
  if v_pools is distinct from '(pool_visible(id) OR is_admin())' then
    raise exception 'pools_select is not the policy this was written against: %',
      coalesce(v_pools, 'there is none');
  end if;
end
$guard$;

/* ⚠️ EVERY BRANCH READS THE ROW IT IS HANDED. Do not replace this with `movie_visible(id)`: that
   function looks the row up in this table, and a row being added is not in it — see the header.
   `movie_visible` stays as it is for circuit_ratings, where it asks about another table's row. */
alter policy circuit_movies_select on public.circuit_movies
  using (
    public.circuit_is_member(group_id)
    or created_by = (select auth.uid())
    or exists (
      select 1
        from public.circuit_ratings r
       where r.movie_id = circuit_movies.id
         and r.user_id = (select auth.uid())
    )
    or public.is_admin()
  );

/* the owner branch first and from the row, for the same reason; the friends and the picked people
   stay `pool_visible`'s to answer, because they only ever ask about a pool that exists */
alter policy pools_select on public.pools
  using (
    owner_user_id = (select auth.uid())
    or public.pool_visible(id)
    or public.is_admin()
  );
