-- The way back from docs/2027-01-01-a-title-moves-once.DRAFT.sql: circuit_movie_stamp_creator to the
-- text it had before it, exactly. db-guards.yml runs this after the draft and requires the
-- function's `pg_get_functiondef` md5 to be what it was, so the way back is a tested one. It refuses
-- if the live function is not the draft's.
--
-- ⚠️ RUN IT WHOLE, IN ONE TRANSACTION (apply_migration, or psql -1).
--
-- ⚠️ ROLLING BACK OPENS IT AGAIN: whoever added a title can put it into a circuit they are not in,
-- any member of two circuits can carry titles between them, and an app loaded before a move can put
-- a title back. The app still offers only the one move. Nothing is lost by it: the draft writes no
-- rows, and a title that has moved stays where it is.

do $guard$
declare
  v_md5 text := md5(replace(pg_get_functiondef('public.circuit_movie_stamp_creator()'::regprocedure), chr(13), ''));
begin
  if v_md5 = '41f50f563b759946360457c9e3069614' then
    raise exception 'nothing to roll back: circuit_movie_stamp_creator is the text from before the draft';
  end if;
  if v_md5 <> '3e5e5b695a14b37860402ef04551c538' then
    raise exception 'circuit_movie_stamp_creator is not the draft''s: %', v_md5;
  end if;
end
$guard$;

create or replace function public.circuit_movie_stamp_creator()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  /* stamped on INSERT and pinned on UPDATE -- editing a title must not be a way to take
     ownership of somebody else's film, the same rule watchlist_stamp_adder keeps */
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    new.created_by := old.created_by;
  end if;
  return new;
end $function$;

do $check$
declare
  v_md5 text := md5(replace(pg_get_functiondef('public.circuit_movie_stamp_creator()'::regprocedure), chr(13), ''));
begin
  if v_md5 <> '41f50f563b759946360457c9e3069614' then
    raise exception 'circuit_movie_stamp_creator would not be the text it was before the draft: %', v_md5;
  end if;
end
$check$;
