-- ✅ APPLIED to production 27 Dec 2026 at 6:57 PM EST as migration
-- `new_reviews_and_pools_can_be_saved`, version 20261227235735. Production recorded
-- md5(statements[1]) = eb942844f9b9cb5df77a13dcef285b4e, this file's body byte for byte. Evan, 27 Dec
-- 2026: "you are explicitly approved to apply these 3 verified drafts (one at a time, verifying
-- each)"; this is the third, applied with #612.
--
-- A member who is not an admin can save a new review and a new pool (OPEN-DECISIONS §57). The
-- reasoning is in docs/applied/2026-12-25-new-reviews-and-pools-can-be-saved.DRAFT.sql; the way back
-- is docs/2026-12-25-new-reviews-and-pools-can-be-saved.ROLLBACK.sql, which db guards runs.
--
-- Read just before it: both SELECT policies were the text the draft expects, and 103 policies in
-- all. After: the same 103, the other 101 unchanged to the character, and these two reading the
-- row they are handed, with the same command and role. movie_visible and pool_visible are
-- untouched, and so are the 185 reviews and 3 pools. No member was simulated in production: what
-- each person can see and save is asked in db guards' throwaway database.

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
