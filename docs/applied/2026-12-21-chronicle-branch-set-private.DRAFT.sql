-- ✅ APPLIED to production 22 Dec 2026 as migration `chronicle_branch_set_private`, version
-- 20261222103006: md5(statements[1]) = cdcf9eb57b447f8b283745a8f6538345, this file's body. The
-- record is supabase/migrations/20261222103006_chronicle_branch_set_private.sql.
--
-- (as drafted) Part 4B of the Chronicle branches (OPEN-DECISIONS §34, §43):
-- chronicle_branch_set_private, the one switch that can make a branch open. It ships LAST and ON
-- ITS OWN, after the readers (20261220065946) and the writers (Part 4A,
-- docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql) are live and green.
--
-- WHAT IT DOES. chronicle_branch_set_private(p_id, p_private, p_confirm default false) returns
-- { ok, private, widens }:
--   * ON (p_private true) is always immediate, and everything below follows: the downhill trigger
--     makes every branch inside it private in the same statement. Nothing asks, because hiding more
--     never needs asking.
--   * OFF (p_private false) is the only thing in Chronicle that can make a branch's things reach
--     people again, so it asks first. `widens` counts the activities and goals filed DIRECTLY in
--     this branch whose own level is wider than Only me: those, and only those, would start showing.
--     With widens > 0 and no p_confirm nothing changes and ok is false. The app sends
--     p_confirm = true only after the person has seen that count and said yes.
--   * OFF never opens anything else. The branches inside stay private (un-privating is the one
--     direction the trigger does not carry), so their things stay hidden. An item's own level is
--     never touched: Only me stays Only me, certain friends stays its list. And under a private
--     parent nothing can open at all — the trigger keeps it private — so the answer is
--     { ok: true, private: true, widens: 0 } without asking and without changing anything.
--   * Archiving is not asked about, either way (§34a): an archived branch is opened or closed like
--     any other.
--
-- Rollback: docs/2026-12-21-chronicle-branch-set-private.ROLLBACK.sql (drops the switch; branches
-- members opened stay open, and the ROLLBACK says how to close them again if that is wanted).
-- Checks: docs/2026-12-21-chronicle-branch-set-private.checks.sql.

-- ── 0. THE GUARD ───────────────────────────────────────────────────────────────────────────────
-- Written against production with Part 4A applied: the helper, the four readers and the nine 4A
-- functions exactly as db guards built them. If any differs, nothing is created.
do $mig$
declare v_bad text;
begin
  select string_agg(w.fn || ' ' || coalesce(md5(pg_get_functiondef(p.oid)), 'missing'), ', ')
    into v_bad
    from (values ('chronicle_branch_is_hidden',   'ab824061ccc56bad2cfee7a524c4bc80'),
                 ('chronicle_friends_log',        '2b19f7c6f90260b119c640f318447255'),
                 ('chronicle_sharing_mine',       'd933d0c64d6aecdb80884d7008acfedb'),
                 ('feed_recent',                  'cfa59aaed478322ec2b983f583fe341c'),
                 ('get_member_chronicle',         '6639e3616423d2bc152e689f69f10631'),
                 ('chronicle_branches_mine',      '6202843b08d6d4689fe595db7e7c5c42'),
                 ('chronicle_filed_mine',         '62bb08359fc18115c65e692cfbb2fbe5'),
                 ('chronicle_terms_clean',        '2e17e1c1e72d367cdbef1ac58e3fb51e'),
                 ('chronicle_branch_is_archived', '7d18c6b0ad00b599fd18e054ef3e30c4'),
                 ('chronicle_branch_save',        '9fedbd1ef1a46343ddf50fe3aebe2372'),
                 ('chronicle_branch_move',        '532a17fcd586bfd5f8d7c36218ef9bd7'),
                 ('chronicle_branch_archive',     '7f5f1f95150a8809900f2099d6f369c8'),
                 ('chronicle_branch_drop',        '777e1f6bf741f6c994adaf7c88687488'),
                 ('chronicle_file',               '24d09bbaafc1f03670dd387b85d11203')) as w(fn, want)
    left join pg_proc p
      on p.proname = w.fn and p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   where p.oid is null or md5(pg_get_functiondef(p.oid)) <> w.want;
  if v_bad is not null then
    raise exception 'not the helper, readers and writers this was written against: %', v_bad;
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                and p.proname = 'chronicle_branch_set_private') then
    raise exception 'already there: chronicle_branch_set_private';
  end if;
end $mig$;

-- ── 1. THE SWITCH ──────────────────────────────────────────────────────────────────────────────
create or replace function public.chronicle_branch_set_private(p_id uuid, p_private boolean, p_confirm boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_now boolean; v_parent uuid; v_widens int := 0; v_stored boolean;
begin
  if v_me is null then raise exception 'not authenticated'; end if;
  if coalesce(public.is_suspended(v_me), false) then raise exception 'your account is suspended'; end if;
  if p_private is null then raise exception 'say whether it is private or open'; end if;

  perform pg_advisory_xact_lock(hashtextextended('chronicle_branches/' || v_me::text, 0));

  select private, parent_id into v_now, v_parent from public.chronicle_branches where id = p_id and owner = v_me;
  if not found then raise exception 'no such branch'; end if;

  if p_private = v_now then
    return jsonb_build_object('ok', true, 'private', v_now, 'widens', 0);
  end if;

  if not p_private then
    -- under a private branch nothing can open: the trigger would put it straight back
    if public.chronicle_branch_is_hidden(v_parent) then
      return jsonb_build_object('ok', true, 'private', true, 'widens', 0);
    end if;
    -- only what is filed directly here: the branches inside stay private, and so do their things.
    -- Locked before counting, as dropping a branch does: a level changed in another tab is
    -- counted, or waits until this has finished.
    perform 1 from public.chronicle_activities where branch_id = p_id and owner = v_me for update;
    perform 1 from public.chronicle_goals      where branch_id = p_id and owner = v_me for update;
    select (select count(*) from public.chronicle_activities a
             where a.branch_id = p_id and a.owner = v_me and a.visibility <> 'private')
         + (select count(*) from public.chronicle_goals g
             where g.branch_id = p_id and g.owner = v_me and g.visibility <> 'private')
      into v_widens;
    if v_widens > 0 and not coalesce(p_confirm, false) then
      return jsonb_build_object('ok', false, 'private', true, 'widens', v_widens);
    end if;
  end if;

  -- ON: the downhill trigger closes every branch inside in the same statement
  update public.chronicle_branches
     set private = p_private, updated_at = now()
   where id = p_id and owner = v_me
  returning private into v_stored;
  return jsonb_build_object('ok', true, 'private', v_stored, 'widens', case when v_stored then 0 else v_widens end);
end $$;
revoke all on function public.chronicle_branch_set_private(uuid, boolean, boolean) from public, anon;
grant execute on function public.chronicle_branch_set_private(uuid, boolean, boolean) to authenticated;

-- ── 2. THE CENSUS ──────────────────────────────────────────────────────────────────────────────
do $mig$
begin
  if has_function_privilege('anon', 'public.chronicle_branch_set_private(uuid, boolean, boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.chronicle_branch_set_private(uuid, boolean, boolean)', 'execute') then
    raise exception 'chronicle_branch_set_private has the wrong grants';
  end if;
  if (select regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', ' ', 'gs'), '--[^' || chr(10) || ']*', ' ', 'g')
        from pg_proc p where p.oid = 'public.chronicle_branch_set_private(uuid, boolean, boolean)'::regprocedure)
     !~ ('is_suspended\(v_me\).*pg_advisory_xact_lock\(hashtextextended\(''chronicle_branches/''.*'
         || 'chronicle_activities where branch_id = p_id and owner = v_me for update;\s+'
         || 'perform 1 from public\.chronicle_goals\s+where branch_id = p_id and owner = v_me for update;.*'
         || 'v_widens > 0 and not coalesce\(p_confirm, false\)') then
    raise exception 'chronicle_branch_set_private lost its suspension check, its lock or its asking first';
  end if;
end $mig$;
