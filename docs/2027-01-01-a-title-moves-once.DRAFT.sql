-- ⏸ DRAFT, NOT APPLIED. 1 Jan 2027. Applying it to production needs Evan's yes: it replaces the
-- trigger function that runs on every title added or edited in Ratings. CI loads it into its
-- throwaway database and asks it there (supabase/tests/a-title-moves-once.sql, run by
-- db-guards.yml), with its rollback (docs/2027-01-01-a-title-moves-once.ROLLBACK.sql).
--
-- ⚠️ RUN IT WHOLE, IN ONE TRANSACTION (apply_migration, or psql -1).
--
-- THE RULE: a title moves once. It goes out of no circuit ("Just me"), when the person who added it
-- asks, into a circuit they are in. Its ratings, notes and photos go with it, because who can see a
-- rating is who can see its title. That is what the app offers and says before it does it. The app
-- works without this file; this makes the database hold the same rule for everything else that can
-- send a request. OPEN-DECISIONS §113 has the choices in it.
--
-- WHAT THE DATABASE ALLOWS TODAY. The update policy asks who may edit a title, and it has no say
-- over what the circuit is changed to, so:
--   * whoever added a title can put it, and its ratings, in front of ANY circuit, one they are not
--     in included
--   * any member of two circuits can carry one circuit's titles into the other, and show the second
--     what the first said
--   * an app loaded before a title moved sends the old circuit back with its next edit, and the
--     title goes back to where it was
--
-- WHAT CHANGES: one `if` in `circuit_movie_stamp_creator`, the function that already pins who added
-- a title. No table, policy, grant or trigger is touched, and no row is written.
--
-- ⚠️ THE CIRCUIT IS PUT BACK, THE EDIT IS NOT REFUSED. Every app loaded before today sends the
-- circuit it knows with every edit of a title. Refusing would lose somebody's edit for a column
-- they never touched. So the rest of the edit is saved and the answer carries the real circuit,
-- which is what the app reads back after a move.
--
-- ⚠️ AN ADMIN IS A MEMBER LIKE ANYBODY HERE. Moving a title shows people's ratings to other people,
-- and being the admin stopped being a way into a circuit's things on 30 Oct
-- (20261030141136, phase_three_the_admin_stops_reading_by_default). Admin upkeep runs in the SQL
-- editor, with nobody signed in, and that still moves anything.
--
-- ⚠️ NOBODY SIGNED IN MEANS UPKEEP ONLY WHILE A VISITOR CANNOT UPDATE THE TABLE. `auth.uid()` is
-- null for a migration and for the service role, and would be for `anon` too. `anon` holds no grant
-- on circuit_movies, and the update policy gives nothing to a request without an account; the guard
-- below refuses if a visitor could ever update it.
--
-- WHO WRITES circuit_movies, all of it read on 1 Jan 2027:
--   * the app, through the insert, update and delete policies
--   * `delete_circuit`, which deletes a circuit's titles. It is the only function that names the
--     table in a write; this trigger does not run on a delete
--   * deleting a circuit any other way, which deletes its titles through the foreign key
--   * deleting an account, which sets `created_by` to null through the foreign key. That is an
--     update, and the line that pins `created_by` undoes it today and still does. Not changed here
--   * migrations: 20261103182532 emptied `ratings`, with nobody signed in
--
-- WHAT IT LEAVES ALONE:
--   * INSERT. Where a new title may start is the insert policy's: a circuit you are in, or none, and
--     for the admin any circuit
--   * a suspended member, who is already refused by circuit_movies_not_suspended
--   * somebody else's rating on a title being moved. Only its creator may rate a title in no circuit
--     (the admin can see its name, and not rate it), so nobody else has, and nobody signed in can send
--     a title back to no circuit once this is in. Check A counts any that already went
--
-- ⚠️ IT REFUSES IF THE LIVE FUNCTION IS NOT THE ONE IT WAS WRITTEN FROM, and a second run refuses
-- too. The comparison leaves out carriage returns.
--
-- ── CHECK A, before applying (read-only) ─────────────────────────────────────────────────────
-- Expect def_md5 41f50f563b759946360457c9e3069614, anon false, member false. If it differs, stop.
--   select md5(replace(pg_get_functiondef(p.oid), chr(13), '')) as def_md5,
--          position(chr(13) in p.prosrc) > 0 as crlf,
--          has_function_privilege('anon', p.oid, 'execute') as anon,
--          has_function_privilege('authenticated', p.oid, 'execute') as member
--     from pg_proc p where p.oid = 'public.circuit_movie_stamp_creator()'::regprocedure;
-- Expect rated_by_others 0. On 1 Jan 2027 there were 195 titles, 17 of them with a creator and none
-- in no circuit.
--   select count(*) as titles, count(m.created_by) as with_creator,
--          count(*) filter (where m.group_id is null) as in_no_circuit,
--          count(*) filter (where m.group_id is null and exists (
--            select 1 from public.circuit_ratings r
--             where r.movie_id = m.id and r.user_id is distinct from m.created_by)) as rated_by_others
--     from public.circuit_movies m;
--
-- ── CHECK B, after applying (read-only) ──────────────────────────────────────────────────────
-- Expect the first query of Check A again, with def_md5 3e5e5b695a14b37860402ef04551c538 and crlf false.
--
-- UNDO: docs/2027-01-01-a-title-moves-once.ROLLBACK.sql. It puts today's function back.

do $guard$
declare
  v_def text := replace(pg_get_functiondef('public.circuit_movie_stamp_creator()'::regprocedure), chr(13), '');
begin
  if md5(v_def) = '3e5e5b695a14b37860402ef04551c538' then
    raise exception 'circuit_movie_stamp_creator already moves a title only once';
  end if;
  if md5(v_def) <> '41f50f563b759946360457c9e3069614' then
    raise exception 'circuit_movie_stamp_creator is not the text this was written against: %', md5(v_def);
  end if;
  if to_regprocedure('public.circuit_is_member(uuid)') is null then
    raise exception 'circuit_is_member(uuid) is not there, and this asks it';
  end if;
  if has_table_privilege('anon', 'public.circuit_movies', 'update')
     or has_any_column_privilege('anon', 'public.circuit_movies', 'update') then
    raise exception 'a visitor may update circuit_movies, and this lets nobody-signed-in move a title';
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
    /* ⚠️ A TITLE MOVES ONCE: out of no circuit, by whoever added it, into a circuit they are in.
       Its ratings go with it, so anything else keeps the circuit it has. It is put back and not
       refused: an app loaded before a move sends the old circuit with every edit, and that edit
       is somebody's. No is_admin(): an admin is a member like anybody here. With nobody signed in
       this is a migration or the service role, and it moves what it likes.
       `is not distinct from`, because with `=` a title that does not say who added it makes the
       whole test null, and null would let the move through. */
    if new.group_id is distinct from old.group_id
       and auth.uid() is not null
       and not (
         old.group_id is null
         and old.created_by is not distinct from auth.uid()
         and public.circuit_is_member(new.group_id)
       )
    then
      new.group_id := old.group_id;
    end if;
  end if;
  return new;
end $function$;

-- what is there now: this function and no other text, called by nobody it was not, and still run by
-- the table's one trigger on every insert and update
do $check$
declare
  v_md5 text := md5(replace(pg_get_functiondef('public.circuit_movie_stamp_creator()'::regprocedure), chr(13), ''));
  v_fn oid := 'public.circuit_movie_stamp_creator()'::regprocedure;
begin
  if v_md5 <> '3e5e5b695a14b37860402ef04551c538' then
    raise exception 'circuit_movie_stamp_creator came out as %, not the text this was tested as', v_md5;
  end if;
  if has_function_privilege('anon', v_fn, 'execute') or has_function_privilege('authenticated', v_fn, 'execute') then
    raise exception 'circuit_movie_stamp_creator can be called from outside the database';
  end if;
  /* tgtype 23 is a row trigger, before, on insert and update */
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.circuit_movies'::regclass and t.tgfoid = v_fn
                    and t.tgtype = 23 and t.tgenabled = 'O' and t.tgqual is null and t.tgattr::text = '') then
    raise exception 'circuit_movies does not run circuit_movie_stamp_creator before every insert and update';
  end if;
end
$check$;
