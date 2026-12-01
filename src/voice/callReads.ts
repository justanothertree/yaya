import { read, type Read } from '../lib/read'

/**
 * A profile call's reads, each answering "could not ask" as a failure (Supabase failure audit,
 * ProfileCall.tsx and CallRoster.tsx). get_profile_room, list_profile_room_invites and
 * get_usernames_for_users all RETURN TABLE, so an empty answer is `[]` and null is only a failure.
 */

type Answer = { data: unknown; error: unknown; status?: number }
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<Answer> }

export type ProfileRoom = {
  room_id: string
  audience: string
  is_owner: boolean
  open_since: string | null
}
export type Invitee = { username: string; name: string }

async function rows<T>(q: PromiseLike<Answer>): Promise<Read<T[]>> {
  const r = await read(q)
  if (!r.ok) return r
  return Array.isArray(r.data)
    ? { ok: true, data: r.data as T[] }
    : { ok: false, why: 'not a table', transient: false }
}

/**
 * The call on a page, or null for "no call you may see". ⚠️ The server answers no row for both "no
 * call" and "a call you may not join", on purpose (ProfileCall's header) — so null is a real answer
 * and only a failure is new: it used to read as no call, and the owner was offered Start over one
 * that was open.
 */
export async function loadProfileRoom(
  sb: Rpc,
  username: string,
): Promise<Read<ProfileRoom | null>> {
  const r = await rows<ProfileRoom>(sb.rpc('get_profile_room', { p_username: username }))
  return r.ok ? { ok: true, data: r.data[0] ?? null } : r
}

/** Who may come into your call. A failure used to read as "nobody is invited yet". */
export const loadRoomInvites = (sb: Rpc) => rows<Invitee>(sb.rpc('list_profile_room_invites'))

/** Whose page each person in a call is, by account id. */
export async function loadUsernames(sb: Rpc, ids: string[]): Promise<Read<Record<string, string>>> {
  const r = await rows<{ user_id: string; username: string }>(
    sb.rpc('get_usernames_for_users', { p_user_ids: ids }),
  )
  if (!r.ok) return r
  return { ok: true, data: Object.fromEntries(r.data.map((row) => [row.user_id, row.username])) }
}
