-- ROLLBACK for supabase/migrations/20261130022430_lounge_presence_ids.sql: the function and its table
-- removed. NOT RUN, and ⚠️ it drops a table, so it is Evan's call before it ever is (CLAUDE.md §4).
--
-- Run it only AFTER a client that no longer calls my_lounge_presence_id() is live. A client that
-- still calls it gets an error, reads that as `failed`, and holds the Lounge call and its presence
-- rather than falling back to the account id — safe, but nobody could call in the Lounge. The
-- table holds nothing but random ids and an md5 per member, so nothing is lost that matters.

drop function if exists public.my_lounge_presence_id();
drop table if exists public.lounge_presence_ids;
