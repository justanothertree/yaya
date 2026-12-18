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
