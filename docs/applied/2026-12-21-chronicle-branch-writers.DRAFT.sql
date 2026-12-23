-- ✅ APPLIED to production 22 Dec 2026 as migration `chronicle_branch_writers`, version
-- 20261222102935: md5(statements[1]) = 19a0d89c3824dc94b7a7fd1bbc8d0208, this file's body. The
-- record is supabase/migrations/20261222102935_chronicle_branch_writers.sql.
--
-- (as drafted) Part 4A of the Chronicle branches (OPEN-DECISIONS §34, §43): the branch
-- management and filing RPCs, everything except `chronicle_branch_set_private`, which is Part 4B and
-- ships on its own.
--
-- WHAT IT ADDS, on top of `chronicle_branches_and_readers` (20261220065946, applied 20 Dec):
--   readers   chronicle_branches_mine()      your branches, flat, with what is filed in each
--             chronicle_filed_mine()         where each of your filed things is
--   writers   chronicle_branch_save          create, rename, describe, keywords/synonyms/root words,
--                                            colour, order. Never the parent and never privacy.
--             chronicle_branch_move          reparent, with the depth, cycle and name guards
--             chronicle_branch_archive       archive / bring back. Privacy untouched (§34a)
--             chronicle_branch_drop          delete; what was in it becomes unfiled. ASKS FIRST
--                                            when that would start showing something
--             chronicle_file                 file or unfile an activity, goal, routine or day
--                                            note. ASKS FIRST when that would start showing it
--   helpers   chronicle_terms_clean, chronicle_branch_is_archived (no member executes either)
--   and it takes EXECUTE away from `authenticated` on the three non-RPC functions 20261220065946
--   left it on (chronicle_terms_ok and the two trigger functions; §34's second finding).
--
-- WHY IT IS SAFE TO SHIP BEFORE 4B. Every branch is private (the column defaults to true, nothing
-- here can set it, and the downhill trigger keeps a child of a private branch private), and the
-- four readers already hide whatever a private branch holds. So with this applied a member can
-- build a tree and file things in it, and the only change anybody else can see is LESS: a shared
-- activity filed in a branch stops reaching friends. The two ways back out (unfiling, dropping)
-- would make it reach them again, so both return how many things would start showing and change
-- nothing until the caller passes p_confirm = true. The app sends that only after the person has
-- seen the count and said yes.
--
-- THE RULES IT KEEPS, each one asked of a real database by supabase/tests/chronicle-branch-writers.sql
-- in db guards:
--   * no session, a suspended member, another member's branch or thing: refused, nothing changed
--   * private by default, and no writer here can make anything less private
--   * archiving never changes privacy, either way (§34a)
--   * a goal is filed only by its own branch_id; filing its activity moves nothing else (§34b)
--   * 100 branches a member, archived ones counted; 4 deep; names unique among siblings in any case
--   * no branch inside itself or its own descendants, checked under a per-member lock so two moves
--     at once cannot build a cycle between them, and two creates at once cannot pass the cap
--   * nothing new is filed in an archived branch, or created or moved under one
--   * a note on a session is not filed: it goes where its activity goes
--   * EXECUTE: anon none; members the seven RPCs; the helpers nobody but their owner
--
-- WHAT DIFFERS FROM THE APPROVED DRAFT (chronicle-branches.DRAFT.sql §6–§7), and why:
--   * "would this start showing?" asks chronicle_branch_is_hidden (the walk up the tree the readers
--     use) instead of one branch's own flag, so the writers and the readers cannot disagree
--   * every writer takes the member's advisory lock and refuses a suspended member (the draft's
--     archive did neither; standing guard K would have named it)
--   * a null name on an edit keeps the name, as null keeps every other field; a parent on an edit
--     that is not the current one is refused rather than silently ignored
--   * `narrowed` means it STOPS reaching people (was visible, now hidden), not "is in a private
--     branch", so moving between two private branches does not tell anybody something changed
--   * archived branches take nothing new (§43a), and chronicle_filed_mine is new: the tree needs to
--     know where things are without anybody changing the live *_mine readers
--
-- NOT IN THIS FILE: chronicle_branch_set_private (Part 4B, its own migration and release).
-- Rollback: docs/2026-12-21-chronicle-branch-writers.ROLLBACK.sql. Checks:
-- docs/2026-12-21-chronicle-branch-writers.checks.sql.

-- ── 0. THE GUARD ───────────────────────────────────────────────────────────────────────────────
-- Written against production as Check B of 20261220065946 read it: the helper and the four readers
-- that hide a private branch's things. If any differs, the writers would be shipping onto readers
-- nobody has checked them against, so nothing is created.
do $mig$
declare v_bad text;
begin
  select string_agg(w.fn || ' ' || coalesce(md5(pg_get_functiondef(p.oid)), 'missing'), ', ')
    into v_bad
    from (values ('chronicle_branch_is_hidden', 'ab824061ccc56bad2cfee7a524c4bc80'),
                 ('chronicle_friends_log',      '2b19f7c6f90260b119c640f318447255'),
                 ('chronicle_sharing_mine',     'd933d0c64d6aecdb80884d7008acfedb'),
                 ('feed_recent',                'cfa59aaed478322ec2b983f583fe341c'),
                 ('get_member_chronicle',       '6639e3616423d2bc152e689f69f10631')) as w(fn, want)
    left join pg_proc p
      on p.proname = w.fn and p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   where p.oid is null or md5(pg_get_functiondef(p.oid)) <> w.want;
  if v_bad is not null then
    raise exception 'not the helper and readers this was written against: %', v_bad;
  end if;
  select string_agg(p.proname, ', ') into v_bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('chronicle_branches_mine', 'chronicle_filed_mine', 'chronicle_terms_clean',
                       'chronicle_branch_is_archived', 'chronicle_branch_save', 'chronicle_branch_move',
                       'chronicle_branch_archive', 'chronicle_branch_drop', 'chronicle_file',
                       'chronicle_branch_set_private', 'chronicle_branch_open');
  if v_bad is not null then
    raise exception 'already there: %', v_bad;
  end if;
end $mig$;

-- ── 1. THE THREE NON-RPC FUNCTIONS LOSE `authenticated` ─────────────────────────────────────────
-- 20261220065946 revoked them from public and anon only, and the schema's default ACL had already
-- given every new function to authenticated (§34's second finding). None can do anything when a
-- member calls it, but nothing should hold EXECUTE it has no use for (CLAUDE.md §3). Safe for the
-- table: a CHECK runs its function as whoever is writing, and the only writers are SECURITY
-- DEFINER functions running as their owner; a trigger function's EXECUTE is asked only when the
-- trigger is created.
revoke all on function public.chronicle_terms_ok(text[]) from public, anon, authenticated;
revoke all on function public.chronicle_branch_private_sync() from public, anon, authenticated;
revoke all on function public.chronicle_branch_private_down() from public, anon, authenticated;

-- ── 2. HELPERS ─────────────────────────────────────────────────────────────────────────────────
-- Tidy a word list: trim, lower-case, drop blanks, drop repeats keeping first-seen order. The
-- approved draft's text exactly.
create or replace function public.chronicle_terms_clean(p text[])
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(array(
    select t from (
      select lower(btrim(x)) as t, min(o) as first_at
        from unnest(coalesce(p, '{}'::text[])) with ordinality as u(x, o)
       where btrim(coalesce(x, '')) <> ''
       group by 1) s
     order by first_at), '{}'::text[])
$$;
revoke all on function public.chronicle_terms_clean(text[]) from public, anon, authenticated;

-- Is this branch, or one above it, archived? Null is false. Only the writers ask, and they run as
-- the owner, so nobody else executes it. A missing row reads as archived: the writers have already
-- refused a branch that is not yours, so it is the safe answer if that ever stops being true.
create or replace function public.chronicle_branch_is_archived(p_branch uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select case
    when p_branch is null then false
    when not exists (select 1 from public.chronicle_branches b where b.id = p_branch) then true
    else exists (
      with recursive up(id, parent_id, archived, n) as (
        select b.id, b.parent_id, b.archived_at is not null, 1
          from public.chronicle_branches b where b.id = p_branch
        union all
        select p.id, p.parent_id, p.archived_at is not null, up.n + 1
          from public.chronicle_branches p join up on p.id = up.parent_id
         where up.n < 8                    -- branches nest 4 deep; this only guarantees it stops
      )
      select 1 from up where archived)
  end
$$;
revoke all on function public.chronicle_branch_is_archived(uuid) from public, anon, authenticated;

-- ── 3. THE READERS ─────────────────────────────────────────────────────────────────────────────
-- Your branches as a flat list; the room builds the tree. `hidden` is the readers' own answer
-- (this branch or one above it is private), so the privacy badge can never disagree with what a
-- friend is actually shown. `filed` counts what is filed directly here, live things only.
create or replace function public.chronicle_branches_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'parent', b.parent_id, 'name', b.name, 'description', b.description,
             'keywords', to_jsonb(b.keywords), 'synonyms', to_jsonb(b.synonyms),
             'rootWords', to_jsonb(b.root_words), 'private', b.private,
             'hidden', public.chronicle_branch_is_hidden(b.id), 'sort', b.sort,
             'colour', b.colour, 'archived', b.archived_at is not null,
             'filed', jsonb_build_object(
               'activities', (select count(*) from public.chronicle_activities a
                               where a.branch_id = b.id and a.owner = b.owner and a.archived_at is null),
               'goals',      (select count(*) from public.chronicle_goals g
                               where g.branch_id = b.id and g.owner = b.owner and g.done_at is null),
               'routines',   (select count(*) from public.chronicle_routines r
                               where r.branch_id = b.id and r.owner = b.owner),
               'notes',      (select count(*) from public.chronicle_notes n
                               where n.branch_id = b.id and n.owner = b.owner)))
           order by b.sort, lower(b.name), b.id)
      from public.chronicle_branches b
     where b.owner = auth.uid()
  ), '[]'::jsonb);
end $$;
revoke all on function public.chronicle_branches_mine() from public, anon;
grant execute on function public.chronicle_branches_mine() to authenticated;

-- Where each of your filed things is: [{ kind, id, branch }], unfiled things left out. Its own
-- reader rather than a key added to chronicle_activities_mine and the rest, so no live reader is
-- replaced to get it.
create or replace function public.chronicle_filed_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not authenticated'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('kind', f.kind, 'id', f.id, 'branch', f.branch)
                     order by f.kind, f.id)
      from (select 'activity' as kind, a.id, a.branch_id as branch
              from public.chronicle_activities a where a.owner = v_me and a.branch_id is not null
            union all
            select 'goal', g.id, g.branch_id
              from public.chronicle_goals g where g.owner = v_me and g.branch_id is not null
            union all
            select 'routine', r.id, r.branch_id
              from public.chronicle_routines r where r.owner = v_me and r.branch_id is not null
            union all
            select 'note', n.id, n.branch_id
              from public.chronicle_notes n where n.owner = v_me and n.branch_id is not null) f
  ), '[]'::jsonb);
end $$;
revoke all on function public.chronicle_filed_mine() from public, anon;
grant execute on function public.chronicle_filed_mine() to authenticated;

-- ── 4. THE WRITERS ─────────────────────────────────────────────────────────────────────────────
-- Every one: a session, not suspended, then the member's own lock for the rest of the transaction.
-- The lock is what makes the cap, the depth and the cycle checks true: without it two moves at once
-- (A under B, B under A) each find no cycle and both commit one. The key is per member, so nobody
-- waits on anybody else.

-- Create (p_id null) or edit. NULL LEAVES A FIELD ALONE; '' clears the description or colour and
-- '{}' clears a list — the house rule from chronicle_activity_save. Parent and privacy are NOT
-- here: move is its own writer and privacy is 4B's, so a save that forgets a field can never
-- reparent or un-private a branch.
create or replace function public.chronicle_branch_save(
  p_id uuid, p_parent uuid, p_name text, p_description text default null,
  p_keywords text[] default null, p_synonyms text[] default null, p_root_words text[] default null,
  p_colour text default null, p_sort integer default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    uuid := auth.uid();
  v_name  text := btrim(p_name);
  v_desc  text := btrim(p_description);
  v_kw    text[] := case when p_keywords   is null then null else public.chronicle_terms_clean(p_keywords)   end;
  v_sy    text[] := case when p_synonyms   is null then null else public.chronicle_terms_clean(p_synonyms)   end;
  v_rw    text[] := case when p_root_words is null then null else public.chronicle_terms_clean(p_root_words) end;
  v_id    uuid;
  v_n     int;
  v_depth int;
  v_pid   uuid;
  v_old   text;
begin
  if v_me is null then raise exception 'not authenticated'; end if;
  if coalesce(public.is_suspended(v_me), false) then raise exception 'your account is suspended'; end if;
  if v_name = '' or (p_id is null and v_name is null) then raise exception 'a branch needs a name'; end if;
  if char_length(v_name) > 60 then raise exception 'a branch name is at most 60 characters'; end if;
  if char_length(v_desc) > 500 then raise exception 'a description is at most 500 characters'; end if;
  if p_colour is not null and btrim(p_colour) <> '' and btrim(p_colour) !~ '^#[0-9a-fA-F]{6}$' then
    raise exception 'a colour is six hex digits, like #3a7d44';
  end if;
  if p_sort is not null and (p_sort < 0 or p_sort > 100000) then
    raise exception 'that is not a place in the list';
  end if;
  -- one sentence per word list, never the constraint's name
  if (select bool_or(cardinality(x) > 20) from (values (v_kw), (v_sy), (v_rw)) as v(x)) then
    raise exception 'that is more than 20 words in one list';
  end if;
  if exists (select 1 from unnest(coalesce(v_kw, '{}') || coalesce(v_sy, '{}') || coalesce(v_rw, '{}')) w
              where char_length(w) > 32) then
    raise exception 'a word or phrase here is at most 32 characters';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('chronicle_branches/' || v_me::text, 0));

  if p_id is null then
    select count(*) into v_n from public.chronicle_branches where owner = v_me;
    if v_n >= 100 then
      raise exception 'that is 100 branches, counting archived ones — drop one to make another';
    end if;
    if p_parent is not null then
      -- depth of the parent: walk up from it, my own rows only
      with recursive up(id, parent_id, lvl) as (
        select id, parent_id, 1 from public.chronicle_branches where id = p_parent and owner = v_me
        union all
        select b.id, b.parent_id, up.lvl + 1
          from public.chronicle_branches b join up on b.id = up.parent_id and b.owner = v_me
         where up.lvl < 8)
      select max(lvl) into v_depth from up;
      if v_depth is null then raise exception 'no such branch to put it in'; end if;
      if v_depth >= 4 then raise exception 'branches nest at most 4 deep'; end if;
      if public.chronicle_branch_is_archived(p_parent) then
        raise exception 'that branch is archived — bring it back first';
      end if;
    end if;
    if exists (select 1 from public.chronicle_branches
                where owner = v_me and parent_id is not distinct from p_parent
                  and lower(btrim(name)) = lower(v_name)) then
      raise exception 'you already have a branch called % there', v_name;
    end if;
    -- `private` is not named: the column's default (true) and the downhill trigger decide it
    insert into public.chronicle_branches
      (owner, parent_id, name, description, keywords, synonyms, root_words, colour, sort)
    values (v_me, p_parent, v_name, coalesce(v_desc, ''),
            coalesce(v_kw, '{}'), coalesce(v_sy, '{}'), coalesce(v_rw, '{}'),
            nullif(btrim(coalesce(p_colour, '')), ''), coalesce(p_sort, 0))
    returning id into v_id;
    return v_id;
  end if;

  select parent_id, name into v_pid, v_old from public.chronicle_branches where id = p_id and owner = v_me;
  if not found then raise exception 'no such branch'; end if;
  if p_parent is not null and p_parent is distinct from v_pid then
    raise exception 'that would move the branch — move it instead';
  end if;
  v_name := coalesce(v_name, v_old);
  if exists (select 1 from public.chronicle_branches
              where owner = v_me and parent_id is not distinct from v_pid
                and lower(btrim(name)) = lower(v_name) and id <> p_id) then
    raise exception 'you already have a branch called % there', v_name;
  end if;
  update public.chronicle_branches
     set name        = v_name,
         description = coalesce(v_desc, description),
         keywords    = coalesce(v_kw, keywords),
         synonyms    = coalesce(v_sy, synonyms),
         root_words  = coalesce(v_rw, root_words),
         colour      = case when p_colour is null then colour else nullif(btrim(p_colour), '') end,
         sort        = coalesce(p_sort, sort),
         updated_at  = now()
   where id = p_id and owner = v_me;
  return p_id;
end $$;
revoke all on function public.chronicle_branch_save(uuid, uuid, text, text, text[], text[], text[], text, integer) from public, anon;
grant execute on function public.chronicle_branch_save(uuid, uuid, text, text, text[], text[], text[], text, integer) to authenticated;

-- Move a branch (and everything under it) to a new parent, or to the top with p_parent null.
-- Returns the privacy it ended with: under a private branch it becomes private (the trigger).
-- Moving can never make anything less private: a branch's own flag only ever goes to true here,
-- and whatever is under it moves with it.
create or replace function public.chronicle_branch_move(p_id uuid, p_parent uuid, p_sort integer default null)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_name text; v_height int; v_cycle boolean; v_pdepth int := 0;
begin
  if v_me is null then raise exception 'not authenticated'; end if;
  if coalesce(public.is_suspended(v_me), false) then raise exception 'your account is suspended'; end if;
  if p_sort is not null and (p_sort < 0 or p_sort > 100000) then
    raise exception 'that is not a place in the list';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('chronicle_branches/' || v_me::text, 0));

  select name into v_name from public.chronicle_branches where id = p_id and owner = v_me;
  if not found then raise exception 'no such branch'; end if;

  -- the branch and everything below it: how tall, and does it contain the target?
  with recursive d(id, lvl) as (
    select id, 1 from public.chronicle_branches where id = p_id and owner = v_me
    union all
    select c.id, d.lvl + 1 from public.chronicle_branches c join d on c.parent_id = d.id and c.owner = v_me
     where d.lvl < 8)
  select max(lvl), coalesce(bool_or(id = p_parent), false) into v_height, v_cycle from d;
  if v_cycle then raise exception 'a branch cannot go inside itself'; end if;

  if p_parent is not null then
    with recursive up(id, parent_id, lvl) as (
      select id, parent_id, 1 from public.chronicle_branches where id = p_parent and owner = v_me
      union all
      select b.id, b.parent_id, up.lvl + 1
        from public.chronicle_branches b join up on b.id = up.parent_id and b.owner = v_me
       where up.lvl < 8)
    select max(lvl) into v_pdepth from up;
    if v_pdepth is null then raise exception 'no such branch to move it into'; end if;
    if public.chronicle_branch_is_archived(p_parent) then
      raise exception 'that branch is archived — bring it back first';
    end if;
  end if;
  if v_pdepth + v_height > 4 then raise exception 'that would nest branches more than 4 deep'; end if;
  if exists (select 1 from public.chronicle_branches
              where owner = v_me and parent_id is not distinct from p_parent
                and lower(btrim(name)) = lower(v_name) and id <> p_id) then
    raise exception 'you already have a branch called % there', v_name;
  end if;

  update public.chronicle_branches
     set parent_id = p_parent, sort = coalesce(p_sort, sort), updated_at = now()
   where id = p_id and owner = v_me;
  return (select private from public.chronicle_branches where id = p_id);
end $$;
revoke all on function public.chronicle_branch_move(uuid, uuid, integer) from public, anon;
grant execute on function public.chronicle_branch_move(uuid, uuid, integer) to authenticated;

-- Archive (true) or bring back (false). §34a: archiving never changes privacy, in either direction.
-- An archived private branch still hides what is in it; nothing here touches `private`, and the
-- privacy triggers fire on parent and privacy changes only. The branches under it keep their own
-- flags, so bringing one back restores exactly what was there.
create or replace function public.chronicle_branch_archive(p_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not authenticated'; end if;
  if coalesce(public.is_suspended(v_me), false) then raise exception 'your account is suspended'; end if;
  if p_archived is null then raise exception 'say whether to archive it or bring it back'; end if;
  perform pg_advisory_xact_lock(hashtextextended('chronicle_branches/' || v_me::text, 0));
  update public.chronicle_branches
     set archived_at = case when p_archived then coalesce(archived_at, now()) else null end,
         updated_at  = now()
   where id = p_id and owner = v_me;
  if not found then raise exception 'no such branch'; end if;
end $$;
revoke all on function public.chronicle_branch_archive(uuid, boolean) from public, anon;
grant execute on function public.chronicle_branch_archive(uuid, boolean) to authenticated;

-- File one thing in a branch, or p_branch null to unfile it. Kinds: activity, goal, routine, note
-- (a DAY note — a note on a sitting goes where its activity goes). A sitting is filed through its
-- activity. A goal is filed only by its own branch_id, whatever its activity's branch (§34b).
-- Returns { ok, branch, narrowed, widens }:
--   narrowed  it reached people at its own level and now reaches nobody (it went into a hidden
--             branch). Immediate: hiding more never needs asking. The room says so.
--   widens    1 when it would START reaching people (it leaves a hidden branch for an open one or
--             for unfiled, and its own level is wider than Only me). Then NOTHING changes, ok is
--             false, and the same call with p_confirm = true does it.
create or replace function public.chronicle_file(p_kind text, p_id uuid, p_branch uuid, p_confirm boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_old uuid; v_tier text; v_entry uuid;
  v_shared boolean; v_was_hidden boolean; v_now_hidden boolean; v_widens boolean;
begin
  if v_me is null then raise exception 'not authenticated'; end if;
  if coalesce(public.is_suspended(v_me), false) then raise exception 'your account is suspended'; end if;
  if p_kind is null or p_kind not in ('activity', 'goal', 'routine', 'note') then
    raise exception 'only an activity, a goal, a routine or a day note can be filed';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('chronicle_branches/' || v_me::text, 0));

  if p_branch is not null then
    perform 1 from public.chronicle_branches where id = p_branch and owner = v_me;
    if not found then raise exception 'no such branch'; end if;
    if public.chronicle_branch_is_archived(p_branch) then
      raise exception 'that branch is archived — bring it back first';
    end if;
  end if;

  -- locked as it is read: a level changed in another tab lands first and is asked about, or
  -- waits until this has finished (the same race as dropping a branch)
  if p_kind = 'activity' then
    select branch_id, visibility::text into v_old, v_tier
      from public.chronicle_activities where id = p_id and owner = v_me for update;
  elsif p_kind = 'goal' then
    select branch_id, visibility::text into v_old, v_tier
      from public.chronicle_goals where id = p_id and owner = v_me for update;
  elsif p_kind = 'routine' then
    select branch_id into v_old from public.chronicle_routines where id = p_id and owner = v_me;
  else
    select branch_id, entry into v_old, v_entry from public.chronicle_notes where id = p_id and owner = v_me;
  end if;
  if not found then raise exception 'no such % to file', p_kind; end if;
  if v_entry is not null then
    raise exception 'a note on a session goes where its activity goes';
  end if;

  if v_old is not distinct from p_branch then
    return jsonb_build_object('ok', true, 'branch', p_branch, 'narrowed', false, 'widens', 0);
  end if;

  -- routines and notes have no level of their own and reach nobody, so they never widen
  v_shared     := coalesce(v_tier, 'private') <> 'private';
  v_was_hidden := public.chronicle_branch_is_hidden(v_old);
  v_now_hidden := public.chronicle_branch_is_hidden(p_branch);
  v_widens     := v_shared and v_was_hidden and not v_now_hidden;
  if v_widens and not coalesce(p_confirm, false) then
    return jsonb_build_object('ok', false, 'branch', v_old, 'narrowed', false, 'widens', 1);
  end if;

  if p_kind = 'activity' then
    update public.chronicle_activities set branch_id = p_branch where id = p_id and owner = v_me;
  elsif p_kind = 'goal' then
    update public.chronicle_goals set branch_id = p_branch where id = p_id and owner = v_me;
  elsif p_kind = 'routine' then
    update public.chronicle_routines set branch_id = p_branch where id = p_id and owner = v_me;
  else
    update public.chronicle_notes set branch_id = p_branch where id = p_id and owner = v_me and entry is null;
  end if;
  return jsonb_build_object('ok', true, 'branch', p_branch,
    'narrowed', v_shared and v_now_hidden and not v_was_hidden,
    'widens', case when v_widens then 1 else 0 end);
end $$;
revoke all on function public.chronicle_file(text, uuid, uuid, boolean) from public, anon;
grant execute on function public.chronicle_file(text, uuid, uuid, boolean) to authenticated;

-- Drop a branch. Refuses while it has branches inside. Whatever was filed in it becomes unfiled.
-- If the branch was hiding something whose own level reaches people, unfiling would START showing
-- it, so nothing happens until p_confirm and the answer says how many. Returns { ok, widens }.
create or replace function public.chronicle_branch_drop(p_id uuid, p_confirm boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_me uuid := auth.uid(); v_widens int := 0;
begin
  if v_me is null then raise exception 'not authenticated'; end if;
  if coalesce(public.is_suspended(v_me), false) then raise exception 'your account is suspended'; end if;

  perform pg_advisory_xact_lock(hashtextextended('chronicle_branches/' || v_me::text, 0));

  perform 1 from public.chronicle_branches where id = p_id and owner = v_me;
  if not found then raise exception 'no such branch'; end if;
  if exists (select 1 from public.chronicle_branches where parent_id = p_id and owner = v_me) then
    raise exception 'it has branches inside it — move or drop them first';
  end if;
  if public.chronicle_branch_is_hidden(p_id) then
    -- ⚠️ LOCK WHAT IS FILED HERE BEFORE COUNTING IT. The level setters do not take the branch
    -- lock, so another tab can make a thing in here friends between the count and the unfiling:
    -- counted Only me, unfiled at friends, nobody asked (the 4F review). Locked, that change
    -- either lands first and is counted, or waits until this has finished.
    perform 1 from public.chronicle_activities where branch_id = p_id and owner = v_me for update;
    perform 1 from public.chronicle_goals      where branch_id = p_id and owner = v_me for update;
    select (select count(*) from public.chronicle_activities a
             where a.branch_id = p_id and a.owner = v_me and a.visibility <> 'private')
         + (select count(*) from public.chronicle_goals g
             where g.branch_id = p_id and g.owner = v_me and g.visibility <> 'private')
      into v_widens;
    if v_widens > 0 and not coalesce(p_confirm, false) then
      return jsonb_build_object('ok', false, 'widens', v_widens);
    end if;
  end if;
  update public.chronicle_activities set branch_id = null where branch_id = p_id and owner = v_me;
  update public.chronicle_goals      set branch_id = null where branch_id = p_id and owner = v_me;
  update public.chronicle_routines   set branch_id = null where branch_id = p_id and owner = v_me;
  update public.chronicle_notes      set branch_id = null where branch_id = p_id and owner = v_me;
  delete from public.chronicle_branches where id = p_id and owner = v_me;
  return jsonb_build_object('ok', true, 'widens', v_widens);
end $$;
revoke all on function public.chronicle_branch_drop(uuid, boolean) from public, anon;
grant execute on function public.chronicle_branch_drop(uuid, boolean) to authenticated;

-- ── 5. THE CENSUS ──────────────────────────────────────────────────────────────────────────────
-- Asked of the catalogue as this file leaves it, so a grant the default ACL slipped back in, or a
-- writer that lost its suspension check, fails the apply instead of shipping:
--   * anon executes none of the nine; members exactly the seven RPCs and none of the six helpers
--   * every writer refuses a suspended member and takes the lock (comments stripped first)
--   * drop and file lock the rows they count, twice each
--   * chronicle_branch_set_private is not here: it is 4B, on its own
do $mig$
declare v_bad text;
begin
  select string_agg(w.fn || case when p.oid is null then ' is missing'
                                 when w.member then ' must be callable by members and not anon'
                                 else ' must not be callable' end, ', ')
    into v_bad
    from (values ('chronicle_branches_mine', true), ('chronicle_filed_mine', true),
                 ('chronicle_branch_save', true), ('chronicle_branch_move', true),
                 ('chronicle_branch_archive', true), ('chronicle_branch_drop', true),
                 ('chronicle_file', true),
                 ('chronicle_terms_clean', false), ('chronicle_branch_is_archived', false),
                 ('chronicle_terms_ok', false), ('chronicle_branch_private_sync', false),
                 ('chronicle_branch_private_down', false), ('chronicle_branch_is_hidden', false)) as w(fn, member)
    left join pg_proc p on p.proname = w.fn and p.pronamespace = 'public'::regnamespace
   where p.oid is null
      or has_function_privilege('anon', p.oid, 'execute')
      or has_function_privilege('authenticated', p.oid, 'execute') <> w.member;
  if v_bad is not null then raise exception 'a branch function has the wrong grants: %', v_bad; end if;

  select string_agg(p.proname, ', ') into v_bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('chronicle_branch_save', 'chronicle_branch_move', 'chronicle_branch_archive',
                       'chronicle_branch_drop', 'chronicle_file')
     and (regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', ' ', 'gs'), '--[^' || chr(10) || ']*', ' ', 'g')
            !~ 'is_suspended\(v_me\)'
       or regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', ' ', 'gs'), '--[^' || chr(10) || ']*', ' ', 'g')
            !~ 'pg_advisory_xact_lock\(hashtextextended\(''chronicle_branches/''');
  if v_bad is not null then raise exception 'a branch writer lost its suspension check or its lock: %', v_bad; end if;

  -- the two that count what would start showing lock those rows first (the 4F review)
  select string_agg(p.proname, ', ') into v_bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('chronicle_branch_drop', 'chronicle_file')
     and regexp_count(regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', ' ', 'gs'), '--[^' || chr(10) || ']*', ' ', 'g'),
                      '\mfor update\M') <> 2;
  if v_bad is not null then raise exception 'a branch writer counts what it has not locked: %', v_bad; end if;

  if to_regprocedure('public.chronicle_branch_set_private(uuid, boolean, boolean)') is not null then
    raise exception 'chronicle_branch_set_private ships on its own (Part 4B), not with this';
  end if;
end $mig$;
