-- The way back from docs/applied/2026-12-25-new-reviews-and-pools-can-be-saved.DRAFT.sql (applied
-- 27 Dec 2026 as `new_reviews_and_pools_can_be_saved`; this is not): both SELECT policies to the
-- text they had before it. db-guards.yml runs this after the draft and requires both expressions to
-- be what they were, so the way back is a tested one.
--
-- ⚠️ ROLLING BACK PUTS THE REFUSAL BACK for anything that saves a new review or a new pool as an
-- upsert: a browser tab opened before the app's own fix. The app since then sends a plain insert.

alter policy circuit_movies_select on public.circuit_movies
  using (public.movie_visible(id) or public.is_admin());

alter policy pools_select on public.pools
  using (public.pool_visible(id) or public.is_admin());
