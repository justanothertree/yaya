-- ROLLBACK for docs/applied/2026-12-22-chronicle-branches-travel.DRAFT.sql (Part 4E, OPEN-DECISIONS §35p–r).
-- The draft is applied (migration `chronicle_branches_travel`, 22 Dec 2026); this is not.
-- ⛔ Run only with Evan's yes. Roll this back BEFORE Part 4A's rollback:
-- the import it leaves behind calls 4A's chronicle_terms_clean.
--
-- PART 1 puts chronicle_export and chronicle_import back exactly as they were: the draft's own
-- eighteen substitutions, each new text swapped back for its old one, last first, each asserted to
-- match exactly once. db guards proves the two functions come back byte for byte (md5) and every
-- other chronicle function is untouched. It changes no member's data: branches and filings that a
-- restore put back stay where they are, and a file written meanwhile still restores (an older
-- import ignores `branches` and `branch`, and puts the things in it back unfiled).
--
-- ⚠️ THAT LAST POINT IS A PRIVACY POINT, and the reason there is no PART 2. After this rollback a
-- file holding things filed in a private branch restores them UNFILED, at their own levels: the
-- exact exposure this draft exists to close. Nothing about rolling back makes that worse than it
-- is today, but it is worth knowing before anybody restores a newer file onto a rolled-back site.

-- ── PART 1 ─────────────────────────────────────────────────────────────────────────────────────
do $mig$
declare
  r record;
  v_src text;
  v_hits int;
  v_done int := 0;
begin
  for r in
    select * from (values
      -- ── the export ──
      (1, 'chronicle_export',
       $o$    'activities', coalesce(($o$,
       $n$    /* ⚠️ BRANCHES, PARENTS BEFORE CHILDREN, so a reader can put them back in one pass. The
       names and word lists are the owner's own, in the owner's own file, which already holds
       every note they wrote. `private` is the branch's own flag; the downhill trigger puts back
       what its parents imply. */
    'branches', coalesce((
      with recursive d(id, lvl) as (
        select b.id, 1 from public.chronicle_branches b where b.owner = me and b.parent_id is null
        union all
        select b.id, d.lvl + 1 from public.chronicle_branches b join d on b.parent_id = d.id
         where b.owner = me and d.lvl < 8)
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'parent', b.parent_id, 'name', b.name, 'description', b.description,
               'keywords', to_jsonb(b.keywords), 'synonyms', to_jsonb(b.synonyms),
               'root_words', to_jsonb(b.root_words), 'private', b.private, 'sort', b.sort,
               'colour', b.colour, 'archived_at', b.archived_at,
               'created_at', b.created_at, 'updated_at', b.updated_at)
             order by d.lvl, b.sort, b.created_at, b.id)
        from d join public.chronicle_branches b on b.id = d.id), '[]'::jsonb),
    'activities', coalesce(($n$),
      (2, 'chronicle_export',
       $o$'visibility', a.visibility,$o$,
       $n$'visibility', a.visibility, 'branch', a.branch_id,$n$),
      (3, 'chronicle_export',
       $o$'shared', g.shared, 'visibility', g.visibility,$o$,
       $n$'shared', g.shared, 'visibility', g.visibility, 'branch', g.branch_id,$n$),
      (4, 'chronicle_export',
       $o$'id', r.id, 'name', r.name, 'steps', r.steps,$o$,
       $n$'id', r.id, 'name', r.name, 'steps', r.steps, 'branch', r.branch_id,$n$),
      (5, 'chronicle_export',
       $o$'on_day', dn.on_day, 'at', dn.at, 'body', dn.body)$o$,
       $n$'on_day', dn.on_day, 'at', dn.at, 'body', dn.body, 'branch', dn.branch_id)$n$),

      -- ── the import: what it remembers, what it counts and what it answers ──
      (6, 'chronicle_import',
       $o$refused int := 0; n_note int := 0;$o$,
       $n$refused int := 0; n_note int := 0;
  n_branch int := 0; n_held int := 0; v_branches int; v_depth int; v_held boolean := false;
  v_hidden jsonb := '{}'::jsonb; bx record;$n$),
      (7, 'chronicle_import',
       $o$         + coalesce(jsonb_array_length(p_doc->'day_notes'), 0)$o$,
       $n$         + coalesce(jsonb_array_length(p_doc->'day_notes'), 0)
         + case when jsonb_typeof(p_doc->'branches') = 'array'
                then jsonb_array_length(p_doc->'branches') else 0 end$n$),
      (8, 'chronicle_import',
       $o$'notes', n_note, 'skipped', refused);$o$,
       $n$'notes', n_note, 'branches', n_branch, 'held', n_held, 'skipped', refused);$n$),

      -- ── the import: branches first ──
      (9, 'chronicle_import',
       $o$  select count(*) into v_acts from public.chronicle_activities where owner = me;$o$,
       $n$  /**
   * ⚠️ BRANCHES FIRST, because every kind below may name one, and parents before children, because
   * a branch names its parent. The file is read in the order of its own tree (roots, and anything
   * whose parent the file does not hold, first), so a file edited out of order still goes in. Only
   * the first 200 entries are looked at: a member has at most 100, and walking a hand-made file is
   * the one place this could be made slow. UNION, not UNION ALL, so repeated ids cannot multiply.
   *
   * ⚠️ THE WRITER'S RULES, KEPT. The table holds most of them: a name of 1 to 60, a description of
   * at most 500, a colour, the word lists' shape, one name per place, a parent that is yours, a
   * child of a private branch is private. chronicle_branch_save holds two more, the hundred-branch
   * ceiling (archived ones count) and nesting at most four deep, and they are asked here under its
   * lock. Word lists are tidied with its own chronicle_terms_clean first, so "Gym" and "gym " are
   * one word, as they would be typed. ONE RULE IS DELIBERATELY NOT KEPT: the writer will not grow a
   * branch inside an archived one, and a restore puts an archived branch's children back as they
   * were. They read as archived anyway, since chronicle_branch_is_archived walks up.
   *
   * ⚠️ `private` IS THE FILE'S, AND ANYTHING BUT THE JSON VALUE false IS PRIVATE (the word "false"
   * too, as the app's double reads it). An open branch comes
   * back open because its owner opened it, and its things come back at their own levels, which this
   * function has always restored.
   *
   * `v_hidden` remembers, for every branch id the file names, whether the FILE had it hidden: this
   * one or one above it private, or a parent the file does not hold. The items below ask it.
   */
  perform pg_advisory_xact_lock(hashtextextended('chronicle_branches/' || me::text, 0));
  select count(*) into v_branches from public.chronicle_branches where owner = me;
  for bx in
    with recursive e_all as (
      select t.v, t.ord
        from jsonb_array_elements(case when jsonb_typeof(p_doc->'branches') = 'array'
                                       then p_doc->'branches' else '[]'::jsonb end)
             with ordinality as t(v, ord)),
    e as (select v, ord from e_all where ord <= 200 and jsonb_typeof(v) = 'object'),
    f(ord, id, lvl, hidden) as (
      select e.ord, e.v->>'id', 1,
             (e.v->'private') is distinct from 'false'::jsonb or e.v->>'parent' is not null
        from e
       where e.v->>'parent' is null
          or not exists (select 1 from e p where p.v->>'id' = e.v->>'parent')
      union
      select c.ord, c.v->>'id', f.lvl + 1, f.hidden or (c.v->'private') is distinct from 'false'::jsonb
        from f join e c on c.v->>'parent' = f.id
       where f.lvl < 5)
    select a.v, a.ord, d.lvl, coalesce(d.hidden, true) as hidden
      from e_all a
      left join (select ord, min(lvl) as lvl, bool_or(hidden) as hidden from f group by ord) d
        on d.ord = a.ord
     order by d.lvl nulls last, a.ord
  loop
    begin
      if bx.ord > 200 or jsonb_typeof(bx.v) <> 'object' then
        refused := refused + 1; continue;
      end if;
      if bx.v->>'id' is not null then
        v_hidden := v_hidden || jsonb_build_object(bx.v->>'id',
                      bx.hidden or coalesce((v_hidden->>(bx.v->>'id'))::boolean, false));
      end if;
      if v_branches >= 100 then refused := refused + 1; continue; end if;
      /* a copy writes at most 20 words a list; tidying a hand-made million first is work the
         size of the file never counted (the 4F review), so a list past 50 refuses its branch */
      if exists (select 1 from unnest(array['keywords', 'synonyms', 'root_words']) as wl(wk)
                  where jsonb_typeof(bx.v->wl.wk) = 'array' and jsonb_array_length(bx.v->wl.wk) > 50) then
        refused := refused + 1; continue;
      end if;
      if bx.v->>'parent' is not null then
        with recursive up(id, parent_id, lvl) as (
          select b.id, b.parent_id, 1 from public.chronicle_branches b
           where b.owner = me and b.id::text = bx.v->>'parent'
          union all
          select b.id, b.parent_id, up.lvl + 1
            from public.chronicle_branches b join up on b.id = up.parent_id and b.owner = me
           where up.lvl < 8)
        select max(lvl) into v_depth from up;
        if v_depth is null or v_depth >= 4 then refused := refused + 1; continue; end if;
      end if;
      insert into public.chronicle_branches
        (id, owner, parent_id, name, description, keywords, synonyms, root_words,
         private, sort, colour, archived_at, created_at, updated_at)
      values (
        (bx.v->>'id')::uuid, me, (bx.v->>'parent')::uuid, btrim(bx.v->>'name'),
        coalesce(btrim(bx.v->>'description'), ''),
        public.chronicle_terms_clean(array(select jsonb_array_elements_text(
          case when jsonb_typeof(bx.v->'keywords') = 'array' then bx.v->'keywords' else '[]'::jsonb end))),
        public.chronicle_terms_clean(array(select jsonb_array_elements_text(
          case when jsonb_typeof(bx.v->'synonyms') = 'array' then bx.v->'synonyms' else '[]'::jsonb end))),
        public.chronicle_terms_clean(array(select jsonb_array_elements_text(
          case when jsonb_typeof(bx.v->'root_words') = 'array' then bx.v->'root_words' else '[]'::jsonb end))),
        (bx.v->'private') is distinct from 'false'::jsonb,
        coalesce((bx.v->>'sort')::int, 0),
        nullif(btrim(coalesce(bx.v->>'colour', '')), ''),
        (bx.v->>'archived_at')::timestamptz,
        coalesce((bx.v->>'created_at')::timestamptz, now()),
        coalesce((bx.v->>'updated_at')::timestamptz, now()))
      on conflict (id) do nothing;
      if found then n_branch := n_branch + 1; v_branches := v_branches + 1;
      else refused := refused + 1; end if;
    exception when others then refused := refused + 1;
    end;
  end loop;

  select count(*) into v_acts from public.chronicle_activities where owner = me;$n$),

      -- ── the import: activities ──
      (10, 'chronicle_import',
       $o$      if v_acts >= 200 then refused := refused + 1; continue; end if;$o$,
       $n$      if v_acts >= 200 then refused := refused + 1; continue; end if;
      /* ⚠️ HIDDEN IN THE FILE, HIDDEN HERE. A thing filed in a private branch reached nobody,
         whatever its own level said. If that branch did not come back (its name already taken
         there, the ceiling, a file edited by hand), restoring the thing unfiled would start
         showing it, and a file has nobody to ask. So it comes back Only me, and `held` says so.
         ⚠️ AND THE SAME WHEN THE BRANCH IS STILL HERE BUT HAS BEEN OPENED SINCE. Opening it asked
         about what was filed in it then, not about what a restore puts there later. So the test
         is whether the branch hides it HERE, now: held unless it does, and filed in it either way
         when it is yours. */
      v_held := x->>'branch' is not null
                and coalesce((v_hidden->>(x->>'branch'))::boolean, true)
                and not coalesce((select public.chronicle_branch_is_hidden(b.id)
                                    from public.chronicle_branches b
                                   where b.owner = me and b.id::text = x->>'branch'), false);
      if v_held then
        x := x || '{"visibility": "private", "shared": false, "certain": []}'::jsonb;
      end if;$n$),
      (11, 'chronicle_import',
       $o$shared,
         visibility)
      values ($o$,
       $n$shared,
         visibility, branch_id)
      values ($n$),
      (12, 'chronicle_import',
       $o$me))
      on conflict (id) do nothing;
      if found then
        n_act := n_act + 1; v_acts := v_acts + 1;$o$,
       $n$me),
        (select b.id from public.chronicle_branches b
          where b.owner = me and b.id::text = x->>'branch'))
      on conflict (id) do nothing;
      if found then
        n_act := n_act + 1; v_acts := v_acts + 1; n_held := n_held + v_held::int;$n$),

      -- ── the import: routines ──
      (13, 'chronicle_import',
       $o$insert into public.chronicle_routines (id, owner, name, steps, created_at, updated_at)$o$,
       $n$insert into public.chronicle_routines (id, owner, name, steps, created_at, updated_at, branch_id)$n$),
      (14, 'chronicle_import',
       $o$coalesce((x->>'updated_at')::timestamptz, now()))
      on conflict (id) do nothing;
      if found then n_rout := n_rout + 1;$o$,
       $n$coalesce((x->>'updated_at')::timestamptz, now()),
              (select b.id from public.chronicle_branches b
                where b.owner = me and b.id::text = x->>'branch'))
      on conflict (id) do nothing;
      if found then n_rout := n_rout + 1;$n$),

      -- ── the import: goals ──
      (15, 'chronicle_import',
       $o$      if v_goals >= 500 then refused := refused + 1; continue; end if;$o$,
       $n$      if v_goals >= 500 then refused := refused + 1; continue; end if;
      /* the same as an activity: hidden in the file, hidden here */
      v_held := x->>'branch' is not null
                and coalesce((v_hidden->>(x->>'branch'))::boolean, true)
                and not coalesce((select public.chronicle_branch_is_hidden(b.id)
                                    from public.chronicle_branches b
                                   where b.owner = me and b.id::text = x->>'branch'), false);
      if v_held then
        x := x || '{"visibility": "private", "shared": false, "certain": []}'::jsonb;
      end if;$n$),
      (16, 'chronicle_import',
       $o$           shared, visibility)
        values ($o$,
       $n$           shared, visibility, branch_id)
        values ($n$),
      (17, 'chronicle_import',
       $o$me))
        on conflict (id) do nothing;
        if found then
          n_goal := n_goal + 1; v_goals := v_goals + 1;$o$,
       $n$me),
          (select b.id from public.chronicle_branches b
            where b.owner = me and b.id::text = x->>'branch'))
        on conflict (id) do nothing;
        if found then
          n_goal := n_goal + 1; v_goals := v_goals + 1; n_held := n_held + v_held::int;$n$),

      -- ── the import: day notes ──
      (18, 'chronicle_import',
       $o$insert into public.chronicle_notes (owner, entry, on_day, at, body)
        values (me, null, (x->>'on_day')::date,
                coalesce((x->>'at')::timestamptz, now()), btrim(x->>'body'));$o$,
       $n$insert into public.chronicle_notes (owner, entry, on_day, at, body, branch_id)
        values (me, null, (x->>'on_day')::date,
                coalesce((x->>'at')::timestamptz, now()), btrim(x->>'body'),
                (select b.id from public.chronicle_branches b
                  where b.owner = me and b.id::text = x->>'branch'));$n$)
    ) as v(n, fn, old, new)
    order by n desc
  loop
    select pg_get_functiondef(p.oid) into v_src
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname = r.fn;
    if v_src is null then raise exception 'function % not found', r.fn; end if;

    -- backwards: find the NEW text, put the OLD one back
    v_hits := (length(v_src) - length(replace(v_src, r.new, ''))) / length(r.new);
    if v_hits <> 1 then
      raise exception 'rollback %: expected 1 of the patched text in %, found %', r.n, r.fn, v_hits;
    end if;

    execute replace(v_src, r.new, r.old);
    v_done := v_done + 1;
  end loop;
  if v_done <> 18 then raise exception 'expected to undo 18 patches, undid %', v_done; end if;
end $mig$;
