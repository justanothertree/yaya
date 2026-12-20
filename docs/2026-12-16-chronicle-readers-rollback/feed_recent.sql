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
