-- ⛔ SCRATCH BRANCH chronicle/ci-probe-readers ONLY — never to be merged.
\pset format unaligned
\pset tuples_only on
select '#### READER ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') md5 '
       || md5(pg_get_functiondef(p.oid)) || ' bytes ' || octet_length(pg_get_functiondef(p.oid))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('chronicle_friends_log', 'feed_recent', 'get_member_chronicle', 'chronicle_sharing_mine')
 order by 1;
with a(fn, label, anchor, want) as (values
  ('chronicle_friends_log', '1 friends_log', E'\n         and not a.auto\n         and public.can_see_item(e.owner, a.visibility,\n', 1),
  ('feed_recent', '2 feed_recent own block', E'\n       and not a.auto\n       and public.item_reaches_anyone(v_me, a.visibility,\n', 1),
  ('get_member_chronicle', '3a card time/top-five/now', 'and (v_target = v_viewer or not a.auto)', 3),
  ('get_member_chronicle', '3b card goals strip', E'where gl.owner = v_target\n         and public.can_see_item(v_target, gl.visibility,\n                                 ''chronicle_goal'', gl.id::text)\n', 1),
  ('get_member_chronicle', '3c card goal counts', E'where g.owner = v_target\n    and public.can_see_item(v_target, g.visibility,\n                            ''chronicle_goal'', g.id::text);', 1))
select '#### ANCHOR ' || a.label || ' want ' || a.want || ' got '
       || coalesce(((length(x.d) - length(replace(x.d, a.anchor, ''))) / length(a.anchor))::text, 'NO FUNCTION')
  from a left join lateral (
    select pg_get_functiondef(p.oid) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = a.fn) x on true
 order by a.label;
select '#### CARD mentions of can_see_item ' || ((length(d) - length(replace(d, 'can_see_item', ''))) / 12)
       || ', of ''chronicle_activity'' ' || ((length(d) - length(replace(d, '''chronicle_activity''', ''))) / 20)
       || ', of ''chronicle_goal'' ' || ((length(d) - length(replace(d, '''chronicle_goal''', ''))) / 16)
  from (select pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'get_member_chronicle') x;
select '#### CENSUS ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') definer=' || p.prosecdef
       || ' member=' || has_function_privilege('authenticated', p.oid, 'execute')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prokind = 'f'
   and p.prosrc ~ 'chronicle_(activities|goals)'
   and p.prosrc ~ '(can_see_item|item_reaches_anyone)'
 order by 1;
select '#### TABLE ' || c.relname || ' rls=' || c.relrowsecurity
       || ' policies=' || (select count(*) from pg_policy pl where pl.polrelid = c.oid)
       || ' grants=' || coalesce((select string_agg(r || ':' || pr, ',')
          from unnest(array['anon', 'authenticated']) r,
               unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) pr
         where has_table_privilege(r, c.oid, pr)), 'none')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'chronicle\_%'
 order by 1;
