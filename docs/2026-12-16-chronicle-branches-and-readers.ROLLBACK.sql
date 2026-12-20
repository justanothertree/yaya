-- ROLLBACK for docs/applied/2026-12-16-chronicle-branches-and-readers.DRAFT.sql. The draft is applied (migration `chronicle_branches_and_readers`, 20 Dec 2026); this is not.
--
-- PART 1 puts the four readers back byte for byte (docs/2026-12-16-chronicle-readers-rollback/, which
-- is production's text as read on 16 Dec) and drops the helper they called. After it, the readers'
-- md5s are the four the draft's guard checks for.
--
-- PART 2 removes the branches themselves. ⚠️ ASK EVAN FIRST before running it in production: it
-- deletes every branch and every filing, which nothing can bring back. Run PART 1 alone to undo the
-- readers and keep the branches; while no writer exists, the branches table is empty anyway.

-- ── PART 1: the readers ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.chronicle_friends_log(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_me uuid := auth.uid();
  v_from timestamptz;
  v_to   timestamptz;
begin
  if v_me is null then raise exception 'not authenticated'; end if;

  -- the window is a convenience, never a boundary -- clamped so a caller cannot ask for the
  -- whole history of everybody they know in one round trip
  v_to   := least(coalesce(p_to, clock_timestamp()), clock_timestamp());
  v_from := greatest(coalesce(p_from, v_to - interval '7 days'), v_to - interval '31 days');
  if v_from >= v_to then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(t order by t.started_at desc, t.who, t.activity)
    from (
      select e.id::text                                     as id,
             p.username::text                               as who,
             coalesce(p.first_name, p.username::text)        as name,
             a.name                                          as activity,
             a.cat, a.colour,
             e.started_at, e.ended_at, e.amount, a.metric
        from public.chronicle_entries e
        join public.chronicle_activities a
          on a.id = e.activity and a.owner = e.owner
        join public.profiles p
          on p.user_id = e.owner and coalesce(p.suspended, false) = false
       where e.owner <> v_me
         and e.ended_at is not null
         and e.started_at < v_to
         and e.ended_at   > v_from
         and not a.auto
         and public.can_see_item(e.owner, a.visibility,
                                 'chronicle_activity', a.id::text)
         and public.are_friends(v_me, e.owner)
         and public.chronicle_shares_timeline(e.owner)
       order by e.started_at desc
       limit 400
    ) t
  ), '[]'::jsonb);
end $function$
;

CREATE OR REPLACE FUNCTION public.feed_recent(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_per_member integer DEFAULT 40, p_scope text DEFAULT 'you_and_friends'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_me   uuid := auth.uid();
  v_from timestamptz;
  v_to   timestamptz;
  v_rows jsonb := '[]'::jsonb;
  v_all  boolean;
  r      record;
begin
  if v_me is null then raise exception 'not authenticated'; end if;

  /* ⚠️ SCOPE IS A FILTER, NOT A BOUNDARY, and the difference decides what an unknown value does.
     Every event in here has already been through `can_see` by way of `get_member_activity`, so
     neither scope can show anybody anything the other would have hidden -- `all_members` is not
     a wider permission, it is a wider list of people to ask. That is why an unrecognised scope
     RAISES instead of quietly falling back to the narrow one: a typo is a programming mistake,
     silently narrowing would hide it, and there is no over-sharing to fail closed against. */
  p_scope := coalesce(nullif(btrim(p_scope), ''), 'you_and_friends');
  if p_scope not in ('you_and_friends', 'all_members') then
    raise exception 'unknown feed scope: %', p_scope;
  end if;
  v_all := p_scope = 'all_members';

  v_to   := least(coalesce(p_to, clock_timestamp()), clock_timestamp());
  v_from := greatest(coalesce(p_from, v_to - interval '14 days'), v_to - interval '31 days');
  if v_from >= v_to then return '[]'::jsonb; end if;
  p_per_member := least(greatest(coalesce(p_per_member, 40), 1), 100);

  for r in
    select p.user_id,
           p.username::text as who,
           coalesce(p.first_name, p.username::text) as name
      from public.profiles p
     where coalesce(p.suspended, false) = false
       and public.feed_may_show(p.user_id)
       /* `you_and_friends` is you plus accepted friends. are_friends answers NULL for a question
          about two other people, which cannot happen here because one side is always v_me. */
       and (v_all
            or p.user_id = v_me
            or coalesce(public.are_friends(v_me, p.user_id), false))
     order by p.username
  loop
    v_rows := v_rows || coalesce((
      select jsonb_agg(q.e || jsonb_build_object('who', r.who, 'name', r.name,
                                                 'mine', r.user_id = v_me))
        from (
          select e
            from jsonb_array_elements(
                   public.get_member_activity(r.who, greatest(p_per_member, 200))) e
           where e ? 'at'
             and (e->>'at')::timestamptz >= v_from
             and (e->>'at')::timestamptz <  v_to
           order by (e->>'at')::timestamptz desc
           limit p_per_member
        ) q(e)
    ), '[]'::jsonb);
  end loop;

  /* Sittings are friends-only wherever they appear -- `chronicle_friends_log` asks only about
     friends by construction -- so this block is the same under both scopes. `all_members` does
     not widen it, because a sitting-by-sitting timeline is not a members-tier thing. */
  v_rows := v_rows || coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind',   'sitting',      'id',     s->>'id',
             'who',    s->>'who',      'name',   s->>'name',
             'at',     s->>'started_at', 'until', s->>'ended_at',
             'detail', s->>'activity', 'score',  null,
             'colour', s->'colour',    'amount', s->'amount',
             'metric', s->'metric',    'mine',   false))
      from jsonb_array_elements(public.chronicle_friends_log(v_from, v_to)) s
      join public.profiles p on p.username::text = s->>'who'
     where public.feed_may_show(p.user_id)
  ), '[]'::jsonb);

  v_rows := v_rows || coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind',   'sitting',       'id',     e.id::text,
             'who',    p.username::text,
             'name',   coalesce(p.first_name, p.username::text),
             'at',     e.started_at,    'until',  e.ended_at,
             'detail', a.name,          'score',  null,
             'colour', to_jsonb(a.colour), 'amount', to_jsonb(e.amount),
             'metric', to_jsonb(a.metric), 'mine', true))
      from public.chronicle_entries e
      join public.chronicle_activities a on a.id = e.activity and a.owner = e.owner
      join public.profiles p on p.user_id = e.owner
     where e.owner = v_me
       and e.ended_at is not null
       and e.started_at < v_to
       and e.ended_at   > v_from
       and not a.auto
       and public.item_reaches_anyone(v_me, a.visibility,
                                      'chronicle_activity', a.id::text)
       and public.chronicle_shares_timeline(v_me)
  ), '[]'::jsonb);

  /* ⚠️ THINGS MADE, AND COMMENTS -- docs/2026-11-14-feed-made-and-comments.DRAFT.sql. One set
     rather than a call per member, of the same people the loop above asks about by the same three
     rules. Each source keeps the rule its own room's reader applies, so the Feed never shows a
     comment or a block that room would not. Never in get_member_activity: that one also feeds
     public pages, which signed-out visitors load. */
  v_rows := v_rows || coalesce((
    select jsonb_agg(x.e)
      from (
        select ev.e || jsonb_build_object('who', p.username::text,
                                          'name', coalesce(p.first_name, p.username::text),
                                          'mine', p.user_id = v_me) as e,
               row_number() over (partition by ev.actor, ev.e->>'kind'
                                  order by (ev.e->>'at')::timestamptz desc) as n
          from (
            /* a comment on a workout: clc_select's rule, and the RESTRICTIVE policy beside it */
            select c.user_id as actor,
                   jsonb_build_object('kind', 'comment', 'id', 'workout:' || c.id::text,
                                      'at', c.created_at, 'detail', public.feed_preview(c.body),
                                      'score', null, 'on', 'workout', 'about', cp.name,
                                      'about_who', null,
                                      'about_mine', cp.owner_user_id = v_me) as e
              from public.circuit_log_comments c
              join public.circuit_logs l on l.id = c.log_id
              join public.circuit_people cp on cp.id = l.person_id
             where c.created_at >= v_from and c.created_at < v_to
               and not coalesce(public.is_suspended(v_me), false)
               and public.circuit_can_see_log(c.log_id)
            union all
            /* a note on a Lab toy: lab_comments_page's rules, never a removed one */
            select c.user_id,
                   jsonb_build_object('kind', 'comment', 'id', 'lab:' || c.id::text,
                                      'at', c.created_at, 'detail', public.feed_preview(c.body),
                                      'score', null, 'on', 'lab', 'about', c.demo_id,
                                      'about_who', null, 'about_mine', false)
              from public.lab_comments c
              join public.lab_demos d on d.id = c.demo_id
             where c.created_at >= v_from and c.created_at < v_to
               and c.removed_at is null
               and not d.hidden
               and public.lab_can_read_comment(c.user_id, false)
            union all
            /* a note in a guestbook: list_profile_notes' rules */
            select n.author_user_id,
                   jsonb_build_object('kind', 'comment', 'id', 'guestbook:' || n.id::text,
                                      'at', n.created_at, 'detail', public.feed_preview(n.body),
                                      'score', null, 'on', 'guestbook',
                                      'about', coalesce(o.first_name, o.username::text),
                                      'about_who', o.username::text,
                                      'about_mine', n.profile_user_id = v_me)
              from public.profile_notes n
              join public.profiles o on o.user_id = n.profile_user_id
             where n.created_at >= v_from and n.created_at < v_to
               and coalesce(o.suspended, false) = false
               and public.guestbook_open_to(n.profile_user_id)
            union all
            /* something made, put on a page: the block's own level. Your own shows only while it
               reaches somebody, as your own sittings do, so seeing it here means it is out there. */
            select s.owner,
                   jsonb_build_object('kind', 'made', 'id', s.id::text,
                                      'at', s.first_shown_at, 'detail', s.block_type,
                                      'score', null)
              from public.profile_showcase s
             where s.first_shown_at >= v_from and s.first_shown_at < v_to
               and exists (
                 select 1 from public.profile_blocks b
                  where b.user_id = s.owner and b.block_type = s.block_type
                    and md5(b.config::text) = s.config_md5
                    and case when b.user_id = v_me
                             then public.item_reaches_anyone(v_me, b.visibility,
                                                             'profile_block', b.id::text)
                             else public.can_see_item(b.user_id, b.visibility,
                                                      'profile_block', b.id::text)
                        end)
            union all
            /* ⚠️ A MATCH BY TURNS, FINISHED -- docs/2026-11-16-feed-finished-matches.DRAFT.sql.
               The winner's row (the challenger's for a draw, or for a win together), never a
               loss. The other player is named only to somebody who can see both of them: one of
               the two, or a friend of both. Anybody else reads "a friend". */
            select a.actor,
                   jsonb_build_object('kind', 'match', 'id', m.id::text,
                                      'at', m.finished_at, 'detail', m.demo_id, 'score', null,
                                      'outcome', case when m.result->>'winner' = 'draw' then 'drew'
                                                      when m.mode = 'together' then 'together'
                                                      else 'won' end,
                                      'how', m.result->>'how',
                                      'result', m.result->>'score',
                                      'other', case when a.named
                                                    then coalesce(o.first_name, o.username::text) end,
                                      'other_who', case when a.named then o.username::text end,
                                      'other_mine', o.user_id = v_me)
              from public.lab_matches m
              join public.lab_demos d on d.id = m.demo_id
              cross join lateral (
                select w.actor,
                       case when w.actor = m.player_a then m.player_b else m.player_a end as other
                  from (select case when m.mode = 'versus' and m.result->>'winner' = '1'
                                    then m.player_b else m.player_a end as actor) w
              ) w
              join public.profiles o on o.user_id = w.other
              cross join lateral (
                select w.actor,
                       coalesce(o.suspended, false) = false
                       and (v_me in (m.player_a, m.player_b)
                            or (coalesce(public.are_friends(v_me, m.player_a), false)
                                and coalesce(public.are_friends(v_me, m.player_b), false)))
                         as named
              ) a
             where m.status = 'finished'
               and m.finished_at >= v_from and m.finished_at < v_to
               and not d.hidden
               -- a win or a draw; together, only the two of them beating the computer
               and (m.result->>'winner' = 'draw'
                    or (m.mode = 'versus' and m.result->>'winner' in ('0', '1'))
                    or (m.mode = 'together' and m.result->>'winner' = '0'))
          ) ev
          join public.profiles p on p.user_id = ev.actor
         where coalesce(p.suspended, false) = false
           and public.feed_may_show(p.user_id)
           and (v_all
                or p.user_id = v_me
                or coalesce(public.are_friends(v_me, p.user_id), false))
      ) x
     where x.n <= p_per_member
  ), '[]'::jsonb);

  return coalesce((
    select jsonb_agg(q.e order by (q.e->>'at')::timestamptz desc)
      from (select e
              from jsonb_array_elements(v_rows) e
             order by (e->>'at')::timestamptz desc
             limit 300) q(e)
  ), '[]'::jsonb);
end
$function$
;

CREATE OR REPLACE FUNCTION public.get_member_chronicle(p_username text, p_days integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_viewer uuid := auth.uid();
  v_target uuid;
  v_ok boolean;
  v_live boolean;
  v_wants_goals boolean;
  v_days int;
  v_from timestamptz;
  v_to timestamptz := clock_timestamp();
  v_time jsonb;
  v_top jsonb;
  v_now jsonb;
  v_goals jsonb;
  v_reached int;
  v_open int;
begin
  if v_viewer is null then raise exception 'not authenticated'; end if;

  select p.user_id into v_target
  from public.profiles p
  where lower(p.username) = lower(p_username) and coalesce(p.suspended, false) = false;
  if v_target is null then return null; end if;

  -- THE GATE, and both opt-ins, in one pass over the blocks this viewer may see.
  -- v_ok:          is there a chronicle block for them at all?
  -- v_live:        has a block they can see asked to show what is running right now?
  -- v_wants_goals: has a block they can see asked to show goals at all?
  --
  -- Neither opt-in is a parameter, and that is the point: the window (p_days) is not a privacy
  -- boundary, but what somebody is doing this minute and what they are trying to change about
  -- their life are, so a caller cannot ask for either.
  select bool_or(true),
         bool_or(coalesce((b.config->>'live')::boolean, false)),
         bool_or(coalesce((b.config->>'goals')::boolean, false))
    into v_ok, v_live, v_wants_goals
  from public.profile_blocks b
  where b.user_id = v_target and b.block_type = 'chronicle'
    and (v_target = v_viewer or public.can_see_item(v_target, b.visibility, 'profile_block', b.id::text));
  if not coalesce(v_ok, false) then return null; end if;

  v_days := least(greatest(coalesce(p_days, 7), 1), 90);
  v_from := v_to - make_interval(days => v_days);

  -- the overlap sum is chronicle_sum's, character for character
  select coalesce(jsonb_object_agg(t.cat, round(t.mins)), '{}'::jsonb) into v_time
  from (
    select a.cat,
           sum(greatest(0, extract(epoch from (
             least(coalesce(e.ended_at, clock_timestamp()), v_to)
             - greatest(e.started_at, v_from))))) / 60.0 as mins
      from public.chronicle_entries e
      join public.chronicle_activities a on a.id = e.activity and a.owner = v_target
     where e.owner = v_target
       and (v_target = v_viewer or not a.auto)
       and e.started_at < v_to
       and coalesce(e.ended_at, clock_timestamp()) > v_from
     group by a.cat
  ) t
  where t.mins >= 1;

  select coalesce(jsonb_agg(x order by x.mins desc, x.name), '[]'::jsonb) into v_top
  from (
    select a.name, a.cat, a.colour,
           round(sum(greatest(0, extract(epoch from (
             least(coalesce(e.ended_at, clock_timestamp()), v_to)
             - greatest(e.started_at, v_from))))) / 60.0) as mins
      from public.chronicle_entries e
      join public.chronicle_activities a on a.id = e.activity and a.owner = v_target
     where e.owner = v_target
       and (v_target = v_viewer or not a.auto)
       and e.started_at < v_to
       and coalesce(e.ended_at, clock_timestamp()) > v_from
     group by a.id, a.name, a.cat, a.colour
     having sum(greatest(0, extract(epoch from (
              least(coalesce(e.ended_at, clock_timestamp()), v_to)
              - greatest(e.started_at, v_from))))) / 60.0 >= 1
     order by mins desc, a.name
     limit 5
  ) x;

  if v_live then
    select to_jsonb(t) into v_now
    from (
      select a.name, a.cat, a.colour,
             round(extract(epoch from (clock_timestamp() - e.started_at)) / 60.0) as mins
        from public.chronicle_entries e
        join public.chronicle_activities a on a.id = e.activity and a.owner = v_target
       where e.owner = v_target and e.ended_at is null
         and (v_target = v_viewer or not a.auto)
       order by e.started_at desc
       limit 1
    ) t;
  end if;

  -- TWO SWITCHES, BOTH REQUIRED: a visible block asked for goals, and the owner ticked this goal.
  -- Six at most, so a page cannot become a wall of somebody's ambitions. No progress figure: a
  -- goal's window comes from goalWindow in src/chronicle/goal.ts and the server has no copy of it,
  -- which is also why chronicle_tally takes its windows from the caller. What a shared goal says
  -- is what it IS, not how far along.
  if v_wants_goals then
    select coalesce(jsonb_agg(
             jsonb_build_object('title', g.title, 'target', g.target,
                                'unit', g.unit, 'done', g.done)
             order by g.ord), '[]'::jsonb)
      into v_goals
    from (
      select gl.title, gl.target, gl.unit, (case when gl.repeat_every is null then gl.done_at is not null
                  else exists (select 1 from public.chronicle_goal_marks mk
                      where mk.goal = gl.id and mk.scope = gl.scope
                        and mk.done_at is not null
                        and mk.starts_at <= now() and mk.ends_at > now()) end) as done,
             row_number() over (order by gl.priority desc, gl.sort, gl.title) as ord
        from public.chronicle_goals gl
       where gl.owner = v_target
         and public.can_see_item(v_target, gl.visibility,
                                 'chronicle_goal', gl.id::text)
       order by gl.priority desc, gl.sort, gl.title
       limit 6
    ) g;
  end if;

  -- ⚠️ THE SAME PREDICATE AS THE LIST ABOVE, so a goal is COUNTED exactly when it could be
  -- LISTED. These used to count every goal the owner had: a member whose only goal was
  -- Only me told each of their friends they had one on the go. No `v_target = v_viewer`
  -- escape is needed -- can_see answers true for the owner at every tier -- so an owner's
  -- own card still counts everything.
  select count(*) filter (where case when g.repeat_every is null
                                then g.done_at is not null and g.done_at >= v_from
                                else exists (select 1 from public.chronicle_goal_marks mk
                      where mk.goal = g.id and mk.scope = g.scope
                        and mk.done_at is not null
                        and mk.starts_at <= now() and mk.ends_at > now()) end),
         count(*) filter (where case when g.repeat_every is null
                                then g.done_at is null
                                else not exists (select 1 from public.chronicle_goal_marks mk
                      where mk.goal = g.id and mk.scope = g.scope
                        and mk.done_at is not null
                        and mk.starts_at <= now() and mk.ends_at > now()) end)
    into v_reached, v_open
  from public.chronicle_goals g
  where g.owner = v_target
    and public.can_see_item(v_target, g.visibility,
                            'chronicle_goal', g.id::text);

  return jsonb_build_object(
    'days', v_days,
    'time', v_time,
    'top', v_top,
    'now', v_now,
    'goals', coalesce(v_goals, '[]'::jsonb),
    'reached', v_reached,
    'open', v_open
  );
end $function$
;

CREATE OR REPLACE FUNCTION public.chronicle_sharing_mine()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    /* THE TICK, NOT THE REACH -- see `timelineReaches` below for whether it arrives anywhere */
    'timeline', public.chronicle_shares_timeline(auth.uid()),
    'hasCard', exists (select 1 from public.profile_blocks
                        where user_id = auth.uid() and block_type = 'chronicle'),
    'activities', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'cat', a.cat,
                                          'colour', a.colour, 'shared', a.shared,
                                          'reaches', public.item_reaches_anyone(
                                            auth.uid(), a.visibility,
                                            'chronicle_activity', a.id::text),
                                          'visibility', a.visibility)
                       order by public.item_reaches_anyone(
                                  auth.uid(), a.visibility,
                                  'chronicle_activity', a.id::text) desc,
                                a.name)
        from public.chronicle_activities a
       where a.owner = auth.uid() and a.archived_at is null
         and not a.auto), '[]'::jsonb),
    /* the SECOND switch -- a block asking for goals, which is not the timeline's */
    'wantsGoals', exists (select 1 from public.profile_blocks
                            where user_id = auth.uid() and block_type = 'chronicle'
                              and coalesce((config->>'goals')::boolean, false)),
    /* whether the card carrying each switch reaches anybody at all. `item_reaches_anyone`, never
       `can_see_item`: the owner is asking about themselves and can always see their own block. */
    'timelineReaches', exists (select 1 from public.profile_blocks b
                                where b.user_id = auth.uid() and b.block_type = 'chronicle'
                                  and coalesce((b.config->>'timeline')::boolean, false)
                                  and public.item_reaches_anyone(
                                        auth.uid(), b.visibility,
                                        'profile_block', b.id::text)),
    'goalsReach', exists (select 1 from public.profile_blocks b
                           where b.user_id = auth.uid() and b.block_type = 'chronicle'
                             and coalesce((b.config->>'goals')::boolean, false)
                             and public.item_reaches_anyone(
                                   auth.uid(), b.visibility,
                                   'profile_block', b.id::text)),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title,
                                          'done', g.done_at is not null,
                                          'shared', g.shared,
                                          'reaches', public.item_reaches_anyone(
                                            auth.uid(), g.visibility,
                                            'chronicle_goal', g.id::text),
                                          'visibility', g.visibility)
                       order by public.item_reaches_anyone(
                                  auth.uid(), g.visibility,
                                  'chronicle_goal', g.id::text) desc,
                                g.priority desc, g.sort, g.title)
        from public.chronicle_goals g
       where g.owner = auth.uid()), '[]'::jsonb))
  where auth.uid() is not null;
$function$
;

drop function if exists public.chronicle_branch_is_hidden(uuid);

-- ── PART 2: the branches. ⚠️ ASK FIRST ─────────────────────────────────────────────────────────
alter table public.chronicle_notes drop constraint if exists chronicle_note_filed_only_by_day;
alter table public.chronicle_activities drop column if exists branch_id;
alter table public.chronicle_goals drop column if exists branch_id;
alter table public.chronicle_routines drop column if exists branch_id;
alter table public.chronicle_notes drop column if exists branch_id;
drop table if exists public.chronicle_branches;
drop function if exists public.chronicle_branch_private_sync();
drop function if exists public.chronicle_branch_private_down();
drop function if exists public.chronicle_terms_ok(text[]);
