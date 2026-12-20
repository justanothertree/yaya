-- ✅ APPLIED to production 20 Dec 2026 as migration `chronicle_branches_and_readers`, version
-- 20261220065946: md5(statements[1]) = 74ecb8d557f1ac8e05783c68fc235baf, this file's body. The
-- record is supabase/migrations/20261220065946_chronicle_branches_and_readers.sql.
--
-- (as drafted) The plan is OPEN-DECISIONS §34, and the readers' text before it is
-- docs/2026-12-16-chronicle-readers-rollback/.
--
-- Private Chronicle branches, and the four readers that must respect them, in one migration, so no
-- branch can exist before every reader knows what one means.
--
-- §1–§4 are Evan's approved draft of 15 Dec (chronicle-branches.DRAFT.sql), as written: the
-- word-list check, the table, private-runs-downhill, and branch_id on activities, goals, routines
-- and day notes. §5 replaces that draft's chronicle_branch_open with chronicle_branch_is_hidden:
-- one helper, one spelling of the rule (§34d), and it walks up the tree as a second lock behind the
-- trigger. §6 patches the readers by exact substitution, each anchor counted against production's
-- text before it was written down. §7 is the census: it raises if a reader lost its gate, or if any
-- function reads a chronicle activity's or goal's tier without it.
--
-- THE RULE: a thing filed in a private branch, or under one, reaches nobody but its owner, whatever
-- its own sharing level says. That level is left as it is underneath. A sitting is filed through its
-- activity. A goal is hidden only by its OWN branch, never by its activity's (Evan, 16 Dec). Archiving
-- never changes any of this (Evan, 16 Dec). Unfiled things, which is every row today, behave exactly
-- as before; CI compares the readers' output before and after, and it is identical.
--
-- NOT HERE, by the order Evan approved: chronicle_branches_mine and the writers (save, move,
-- archive, file, drop, set_private) ship only after this is applied and green, set_private last of
-- all. Until then nobody can make a branch (the table is deny-all and nothing writes it), so every
-- branch_id stays null and no member sees any change.
--
-- It refuses to run unless the four readers are the exact text production holds (md5 of
-- pg_get_functiondef, read from production on 16 Dec) and nothing it creates exists yet.

-- ── 0. THE GUARD ───────────────────────────────────────────────────────────────────────────────
do $mig$
declare v_bad text;
begin
  select string_agg(w.fn || ' ' || coalesce(md5(pg_get_functiondef(p.oid)), 'missing'), ', ')
    into v_bad
    from (values ('chronicle_friends_log',  '7276a266d1bcf7cb6ccccdbc9b10c139'),
                 ('feed_recent',            '2b4cfe33a631366d31700c80969d5492'),
                 ('get_member_chronicle',   '3a8bb9d910481e5775ece8a4d06c8188'),
                 ('chronicle_sharing_mine', '58f5b3931aaceccdfa0c2c0acd78558f')) as w(fn, want)
    left join pg_proc p
      on p.proname = w.fn and p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   where p.oid is null or md5(pg_get_functiondef(p.oid)) <> w.want;
  if v_bad is not null then
    raise exception 'a reader is not the text this was written against: %', v_bad;
  end if;
  if to_regclass('public.chronicle_branches') is not null then
    raise exception 'chronicle_branches is already there';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and column_name = 'branch_id'
                and table_name in ('chronicle_activities', 'chronicle_goals',
                                   'chronicle_routines', 'chronicle_notes')) then
    raise exception 'a chronicle table already has a branch_id';
  end if;
end $mig$;

-- ── 1. A HELPER FOR THE THREE WORD LISTS ────────────────────────────────────────────────────
-- Used by CHECK constraints (a CHECK cannot hold a subquery). Not granted to anyone: the only
-- writers are SECURITY DEFINER functions, which run as the owner.
create or replace function public.chronicle_terms_ok(p text[])
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p is not null
     and cardinality(p) <= 20
     and coalesce((select bool_and(t is not null and t = lower(btrim(t))
                                   and char_length(t) between 1 and 32)
                     from unnest(p) as t), true)
$$;
revoke all on function public.chronicle_terms_ok(text[]) from public, anon;

-- ── 2. THE TABLE ────────────────────────────────────────────────────────────────────────────
create table if not exists public.chronicle_branches (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null references public.profiles(user_id) on delete cascade,
  parent_id   uuid,                                  -- null = a top-level branch (child of the trunk)
  name        text not null,
  description text not null default '',
  keywords    text[] not null default '{}',          -- exact words that mean this area
  synonyms    text[] not null default '{}',          -- other words / short phrases for it
  root_words  text[] not null default '{}',          -- stems, matched as prefixes: "run" -> running
  -- ONE flag replaces the old visibility + private pair. true = nothing filed here reaches any
  -- friend, timeline or feed, whatever the item's own tier says. Private unless told otherwise.
  private     boolean not null default true,
  sort        integer not null default 0,
  colour      text,                                  -- same shape as chronicle_activities.colour
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- lets a child and an item name (id, owner) together, so a branch can never be filed under, or
  -- inside, another member's tree even if a function forgets to check
  constraint chronicle_branches_owner_id unique (id, owner),
  constraint chronicle_branches_parent_fkey
    foreign key (parent_id, owner) references public.chronicle_branches (id, owner),
  constraint chronicle_branches_not_its_own_parent check (parent_id is distinct from id),
  constraint chronicle_branches_name_check
    check (char_length(btrim(name)) between 1 and 60),
  constraint chronicle_branches_description_check
    check (char_length(description) <= 500),
  constraint chronicle_branches_colour_check
    check (colour is null or colour ~ '^#[0-9a-fA-F]{6}$'),
  constraint chronicle_branches_keywords_ok   check (public.chronicle_terms_ok(keywords)),
  constraint chronicle_branches_synonyms_ok   check (public.chronicle_terms_ok(synonyms)),
  constraint chronicle_branches_root_words_ok check (public.chronicle_terms_ok(root_words)),
  constraint chronicle_branches_sort_sane     check (sort between 0 and 100000)
);

alter table public.chronicle_branches enable row level security;
revoke all on table public.chronicle_branches from public, anon, authenticated;

create index if not exists chronicle_branches_mine on public.chronicle_branches (owner, parent_id, sort);
-- two siblings may not share a name (any case), archived ones included — same rule as activities
create unique index if not exists chronicle_branches_sibling_name
  on public.chronicle_branches (owner, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));
-- OPTIONAL — see the notes: matching is client-side over <= 100 rows, so nothing reads these yet.
create index if not exists chronicle_branches_keywords_gin   on public.chronicle_branches using gin (keywords);
create index if not exists chronicle_branches_synonyms_gin   on public.chronicle_branches using gin (synonyms);
create index if not exists chronicle_branches_root_words_gin on public.chronicle_branches using gin (root_words);

-- ── 3. PRIVATE RUNS DOWNHILL ────────────────────────────────────────────────────────────────
-- Invariant the readers lean on: a branch inside a private branch is private. Then "is this item
-- hidden by its branch?" is ONE row's flag, never a walk up the tree. The safe direction only:
-- un-privating a parent does not un-private its children.
create or replace function public.chronicle_branch_private_sync()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' or tg_op = 'UPDATE' then
    if new.parent_id is not null and exists (
         select 1 from public.chronicle_branches p
          where p.id = new.parent_id and p.owner = new.owner and p.private) then
      new.private := true;
    end if;
  end if;
  return new;
end $$;

create or replace function public.chronicle_branch_private_down()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- each child update fires this again, so the whole subtree (depth <= 4) follows
  update public.chronicle_branches
     set private = true, updated_at = now()
   where parent_id = new.id and owner = new.owner and not private;
  return null;
end $$;

-- trigger functions cannot be called as RPCs, but nothing should hold execute that it cannot use
revoke all on function public.chronicle_branch_private_sync() from public, anon;
revoke all on function public.chronicle_branch_private_down() from public, anon;

drop trigger if exists chronicle_branches_private_sync on public.chronicle_branches;
create trigger chronicle_branches_private_sync
  before insert or update of parent_id, private on public.chronicle_branches
  for each row execute function public.chronicle_branch_private_sync();

drop trigger if exists chronicle_branches_private_down on public.chronicle_branches;
create trigger chronicle_branches_private_down
  after update of private on public.chronicle_branches
  for each row when (new.private and not old.private)
  execute function public.chronicle_branch_private_down();

-- ── 4. FILING: A NULLABLE branch_id ON THE FOUR THINGS A MEMBER OWNS ────────────────────────
-- Existing rows stay NULL = unfiled. Nothing is backfilled. Adding a nullable column with no
-- default is a metadata-only change; the FK check scans small tables (activities 61 rows, goals 3,
-- routines 1, notes 11 on 15 Dec 2026).
-- (id, owner) is the foreign key, so an item can only be filed in its own member's tree.
do $$
declare t text;
begin
  foreach t in array array['chronicle_activities','chronicle_goals','chronicle_routines','chronicle_notes']
  loop
    execute format('alter table public.%I add column if not exists branch_id uuid', t);
    if not exists (select 1 from pg_constraint where conname = t || '_branch_fkey') then
      execute format(
        'alter table public.%I add constraint %I foreign key (branch_id, owner) '
        'references public.chronicle_branches (id, owner)', t, t || '_branch_fkey');
    end if;
    execute format('create index if not exists %I on public.%I (branch_id) where branch_id is not null',
                   t || '_by_branch', t);
  end loop;
  -- a note on a sitting follows the sitting's activity; only a day note (entry is null) is filed
  if not exists (select 1 from pg_constraint where conname = 'chronicle_note_filed_only_by_day') then
    alter table public.chronicle_notes add constraint chronicle_note_filed_only_by_day
      check (branch_id is null or entry is null);
  end if;
end $$;
-- chronicle_entries gets NO column: a sitting is filed through its activity (see the notes).

-- ── 5. THE ONE QUESTION THE READERS ASK ─────────────────────────────────────────────────────────
-- true = whatever is filed here reaches nobody but its owner, because this branch or one above it is
-- private. Unfiled (null) is false: those behave exactly as before. A branch row that is not there
-- reads as hidden, which the (branch_id, owner) foreign key makes impossible; it is the safe answer
-- if that ever stops being true. The walk up the tree is the second lock behind the downhill
-- trigger: with the trigger the branch's own flag is already enough. Archiving is not asked about,
-- in either direction.
--
-- SECURITY DEFINER with EXECUTE revoked from everybody, as item_reaches_anyone is: the readers are
-- SECURITY DEFINER themselves and call it as its owner, and nobody else has a reason to.
create or replace function public.chronicle_branch_is_hidden(p_branch uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_branch is null then false
    when not exists (select 1 from public.chronicle_branches b where b.id = p_branch) then true
    else exists (
      with recursive up(id, parent_id, private, n) as (
        select b.id, b.parent_id, b.private, 1
          from public.chronicle_branches b where b.id = p_branch
        union all
        select p.id, p.parent_id, p.private, up.n + 1
          from public.chronicle_branches p join up on p.id = up.parent_id
         where up.n < 8                    -- branches nest 4 deep; this only guarantees it stops
      )
      select 1 from up where private)
  end
$$;
revoke all on function public.chronicle_branch_is_hidden(uuid) from public, anon, authenticated;

-- ── 6. THE FOUR READERS LEARN THE RULE ──────────────────────────────────────────────────────────
-- Each anchor was counted in production's text before it was written here, and is counted again as
-- it is replaced: anything but the expected number raises, and nothing is patched. One added
-- condition each, and the readers keep their signatures and return shapes:
--   1   chronicle_friends_log: a sitting on an activity in a hidden branch is skipped, even at friends
--   2   feed_recent, own sittings: yours show in your own Feed only while they reach somebody, and a
--       hidden branch means they reach nobody. Friends' sittings arrive through 1.
--   3-5 get_member_chronicle: time totals, top five and "now" (3), the goals strip (4) and the
--       reached/open counts (5), which must use the same predicate as the strip or a hidden goal is
--       counted and its existence leaks. The owner's own card is unchanged: `v_target = v_viewer`.
--   6-9 chronicle_sharing_mine, the owner's own panel: `reaches` says no for a thing a hidden branch
--       holds back, in the value and the order, and each row also says which branch it is in and
--       whether that branch is what is holding it. Keys are only added.
do $mig$
declare
  r record;
  v_src text;
  v_fn text := '';
  v_hits int;
  v_done int := 0;
begin
  for r in
    select * from (values
      (1, 'chronicle_friends_log', 1,
       E'\n         and not a.auto\n         and public.can_see_item(e.owner, a.visibility,\n',
       E'\n         and not a.auto\n         and not public.chronicle_branch_is_hidden(a.branch_id)\n         and public.can_see_item(e.owner, a.visibility,\n'),
      (2, 'feed_recent', 1,
       E'\n       and not a.auto\n       and public.item_reaches_anyone(v_me, a.visibility,\n',
       E'\n       and not a.auto\n       and not public.chronicle_branch_is_hidden(a.branch_id)\n       and public.item_reaches_anyone(v_me, a.visibility,\n'),
      (3, 'get_member_chronicle', 3,
       E'and (v_target = v_viewer or not a.auto)',
       E'and (v_target = v_viewer or (not a.auto and not public.chronicle_branch_is_hidden(a.branch_id)))'),
      (4, 'get_member_chronicle', 1,
       E'where gl.owner = v_target\n         and public.can_see_item(v_target, gl.visibility,\n                                 \'chronicle_goal\', gl.id::text)\n',
       E'where gl.owner = v_target\n         and public.can_see_item(v_target, gl.visibility,\n                                 \'chronicle_goal\', gl.id::text)\n         and (v_target = v_viewer or not public.chronicle_branch_is_hidden(gl.branch_id))\n'),
      (5, 'get_member_chronicle', 1,
       E'where g.owner = v_target\n    and public.can_see_item(v_target, g.visibility,\n                            \'chronicle_goal\', g.id::text);',
       E'where g.owner = v_target\n    and public.can_see_item(v_target, g.visibility,\n                            \'chronicle_goal\', g.id::text)\n    and (v_target = v_viewer or not public.chronicle_branch_is_hidden(g.branch_id));'),
      (6, 'chronicle_sharing_mine', 1,
       E'                                          \'reaches\', public.item_reaches_anyone(\n                                            auth.uid(), a.visibility,\n                                            \'chronicle_activity\', a.id::text),\n                                          \'visibility\', a.visibility)',
       E'                                          \'reaches\', public.item_reaches_anyone(\n                                            auth.uid(), a.visibility,\n                                            \'chronicle_activity\', a.id::text)\n                                            and not public.chronicle_branch_is_hidden(a.branch_id),\n                                          \'visibility\', a.visibility,\n                                          \'branch\', a.branch_id,\n                                          \'heldByBranch\', public.chronicle_branch_is_hidden(a.branch_id))'),
      (7, 'chronicle_sharing_mine', 1,
       E'                       order by public.item_reaches_anyone(\n                                  auth.uid(), a.visibility,\n                                  \'chronicle_activity\', a.id::text) desc,',
       E'                       order by (public.item_reaches_anyone(\n                                  auth.uid(), a.visibility,\n                                  \'chronicle_activity\', a.id::text)\n                                 and not public.chronicle_branch_is_hidden(a.branch_id)) desc,'),
      (8, 'chronicle_sharing_mine', 1,
       E'                                          \'reaches\', public.item_reaches_anyone(\n                                            auth.uid(), g.visibility,\n                                            \'chronicle_goal\', g.id::text),\n                                          \'visibility\', g.visibility)',
       E'                                          \'reaches\', public.item_reaches_anyone(\n                                            auth.uid(), g.visibility,\n                                            \'chronicle_goal\', g.id::text)\n                                            and not public.chronicle_branch_is_hidden(g.branch_id),\n                                          \'visibility\', g.visibility,\n                                          \'branch\', g.branch_id,\n                                          \'heldByBranch\', public.chronicle_branch_is_hidden(g.branch_id))'),
      (9, 'chronicle_sharing_mine', 1,
       E'                       order by public.item_reaches_anyone(\n                                  auth.uid(), g.visibility,\n                                  \'chronicle_goal\', g.id::text) desc,',
       E'                       order by (public.item_reaches_anyone(\n                                  auth.uid(), g.visibility,\n                                  \'chronicle_goal\', g.id::text)\n                                 and not public.chronicle_branch_is_hidden(g.branch_id)) desc,')

    ) as v(n, fn, want, old, new)
    order by n
  loop
    if r.fn <> v_fn then
      if v_fn <> '' then execute v_src; end if;
      v_fn := r.fn;
      select pg_get_functiondef(p.oid) into strict v_src
        from pg_proc p
       where p.proname = r.fn and p.pronamespace = 'public'::regnamespace and p.prokind = 'f';
    end if;
    v_hits := (length(v_src) - length(replace(v_src, r.old, ''))) / length(r.old);
    if v_hits <> r.want then
      raise exception '%: patch % expected % of its anchor, found %', r.fn, r.n, r.want, v_hits;
    end if;
    v_src := replace(v_src, r.old, r.new);
    v_done := v_done + 1;
  end loop;
  execute v_src;
  if v_done <> 9 then raise exception 'expected 9 patches, made %', v_done; end if;
end $mig$;

-- ── 7. THE CENSUS ──────────────────────────────────────────────────────────────────────────────
-- Asked of every function's source with its comments taken out, because a word in a comment is not
-- a gate. First, each reader carries the gate at least as often as §6 put it there. Second, the
-- sweep: no public function that reads chronicle_activities or chronicle_goals through can_see_item
-- or item_reaches_anyone may lack it. On 16 Dec exactly the four readers matched that, so the
-- allow-list below exempts nothing today; it names the owner-only functions that are allowed to,
-- should one of them ever start asking about a tier. A reader added later without the gate fails
-- here, and in CI, rather than leaking.
do $census$
declare v_bad text;
begin
  with src as (
    select p.proname,
           regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', ' ', 'gs'),
                          '--[^' || chr(10) || ']*', ' ', 'g') as s
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f')
  select string_agg(w.fn || ' has ' || coalesce(
           (length(src.s) - length(replace(src.s, 'chronicle_branch_is_hidden', '')))
             / length('chronicle_branch_is_hidden'), 0) || ', needs ' || w.want, '; ')
    into v_bad
    from (values ('chronicle_friends_log', 1), ('feed_recent', 1),
                 ('get_member_chronicle', 5), ('chronicle_sharing_mine', 6)) as w(fn, want)
    left join src on src.proname = w.fn
   where coalesce((length(src.s) - length(replace(src.s, 'chronicle_branch_is_hidden', '')))
                    / length('chronicle_branch_is_hidden'), 0) < w.want;
  if v_bad is not null then
    raise exception 'a reader is missing its branch gate: %', v_bad;
  end if;

  with src as (
    select p.proname,
           regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', ' ', 'gs'),
                          '--[^' || chr(10) || ']*', ' ', 'g') as s
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f')
  select string_agg(src.proname, ', ' order by src.proname)
    into v_bad
    from src
   where src.s ~ 'chronicle_(activities|goals)'
     and src.s ~ '(can_see_item|item_reaches_anyone)'
     and position('chronicle_branch_is_hidden' in src.s) = 0
     and src.proname <> all (array[
           'chronicle_activity_set_visibility', 'chronicle_goal_set_visibility',
           'chronicle_activity_share', 'chronicle_goal_share',
           'chronicle_activity_save', 'chronicle_goal_save',
           'chronicle_import', 'chronicle_export',
           'chronicle_activities_mine', 'chronicle_goals_mine']::name[]);
  if v_bad is not null then
    raise exception 'reads a chronicle activity or goal tier without the branch gate: %', v_bad;
  end if;
end $census$;
