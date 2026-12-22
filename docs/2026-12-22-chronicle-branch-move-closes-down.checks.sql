-- Read-only checks for docs/applied/2026-12-22-chronicle-branch-move-closes-down.DRAFT.sql (§35u).
-- Safe on production: they read the catalogue and count rows, and change nothing. ✅ Both were read
-- on 22 Dec 2026, before and after `chronicle_branch_move_closes_down` (20261222102728), and every
-- value matched.

-- ── CHECK A, before applying ────────────────────────────────────────────────────────────────────
-- Expect private_down's columns to be {private} and open_under_private 0. If it is not 0, stop:
-- the draft's guard will refuse, and a repair is a write to members' rows.
select t.tgname, pg_get_triggerdef(t.oid) as def,
       array(select a.attname::text from unnest(t.tgattr::int2[]) k
               join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = k order by a.attname) as cols
  from pg_trigger t
 where t.tgrelid = 'public.chronicle_branches'::regclass and not t.tgisinternal
 order by t.tgname;
select count(*) as open_under_private
  from public.chronicle_branches c
  join public.chronicle_branches p on p.id = c.parent_id
 where not c.private and public.chronicle_branch_is_hidden(p.id);

-- ── CHECK B, after applying ─────────────────────────────────────────────────────────────────────
-- Expect private_down's columns {parent_id,private}, its WHEN clause unchanged, private_sync
-- unchanged, and open_under_private 0 — now and always.
-- (the same two queries as check A)
