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
