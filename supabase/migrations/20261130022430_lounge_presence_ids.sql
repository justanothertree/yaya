-- ✅ APPLIED to production 29 Nov 2026 at 9:24 PM EST as migration `lounge_presence_ids`, version
-- 20261130022430 (stamped 30 Nov in UTC). Production recorded md5(statements[1]) =
-- 0021168238770a8db91655b67f2e58a2, this file's body byte for byte. Asked for by Evan on 29 Nov:
-- "Key Lounge presence by a server-issued opaque id, so an alias can't be linked back to an account."
--
-- THE HOLE. Lounge presence was keyed by the member's account id: `presence: { key: myId }` on
-- `room:<lounge>` (who is reading) and `vp:<lounge>` (who is in the call), and the Lounge call's
-- own signalling stamped every hello, offer and ice with `from: <account id>` next to the alias.
-- A presence key and a `from` are visible to everybody on the channel, so any Lounge member could
-- read the account behind each alias out of presenceState() — the same link that
-- 2026-08-19-lounge-pseudonymity.sql took out of chat_messages, still standing one layer over.
--
-- THE SHAPE. The house pattern for member data (CLAUDE.md §3): the table is RLS-on, zero policies,
-- no grants — the schema's default ACL hands every new table to anon and authenticated, so it is
-- revoked here rather than assumed — and the only way in is one SECURITY DEFINER function that
-- answers for auth.uid() alone. Nobody is ever told anybody else's id; they see it only as a key
-- on a channel the Lounge already shares.
--
--   · NOT the account id: a random uuid, issued on first ask.
--   · STABLE under one name, so one person in two tabs is one key and counts once — the reason
--     presence was keyed by person rather than per connection in the first place.
--   · NEW WITH EVERY NEW NAME. `issued_for` is md5 of the name the Lounge shows
--     (my_lounge_display_name(), the same chain, so the two cannot disagree), and a different
--     name is a different id — otherwise a new alias could be linked to the old one by its key.
--     md5 rather than the name, so this table never becomes a second copy of somebody's alias.
--   · NULL when there is no name to be present as; the client then announces nothing.
--
-- No relay change: Lounge presence and the call's signalling are Supabase Realtime, and the relay
-- only hands out TURN credentials. Asked case by case in supabase/tests/lounge-presence-id.sql.

create table public.lounge_presence_ids (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  presence_id uuid not null unique,
  issued_for  text not null
);
alter table public.lounge_presence_ids enable row level security;
revoke all on table public.lounge_presence_ids from public, anon, authenticated;

create function public.my_lounge_presence_id()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_name text;
  v_id   uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v_name := public.my_lounge_display_name();
  if v_name is null then
    return null;
  end if;
  insert into public.lounge_presence_ids as l (user_id, presence_id, issued_for)
  values (v_uid, gen_random_uuid(), md5(v_name))
  on conflict (user_id) do update
    set presence_id = excluded.presence_id, issued_for = excluded.issued_for
    where l.issued_for is distinct from excluded.issued_for;
  select l.presence_id into v_id from public.lounge_presence_ids l where l.user_id = v_uid;
  return v_id;
end;
$$;

revoke all on function public.my_lounge_presence_id() from public, anon;
grant execute on function public.my_lounge_presence_id() to authenticated;
