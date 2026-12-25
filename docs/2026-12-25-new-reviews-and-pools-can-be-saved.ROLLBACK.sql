-- The way back from docs/2026-12-25-new-reviews-and-pools-can-be-saved.DRAFT.sql: both SELECT
-- policies to the text they had before it. db-guards.yml runs this after the draft and requires
-- both expressions to be what they were, so the way back is a tested one.
--
-- ⚠️ ROLLING BACK PUTS THE REFUSAL BACK for anything that saves a new review or a new pool as an
-- upsert: a browser tab opened before the app's own fix. The app since then sends a plain insert.

alter policy circuit_movies_select on public.circuit_movies
  using (public.movie_visible(id) or public.is_admin());

alter policy pools_select on public.pools
  using (public.pool_visible(id) or public.is_admin());
