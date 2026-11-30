import { read, sessionOf, type Read } from '../lib/read'
import type { Overview } from './chatRooms'

/**
 * What Chat reads when it opens, each answering "could not ask" as a failure rather than as an
 * answer (docs/2026-11-27-supabase-failure-audit.md, Chat.tsx). Kept out of the component so a
 * failed read can be asked about with a stand-in client and no browser.
 */

type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<Answer> }
type Answer = { data: unknown; error: unknown; status?: number }
type Auth = { auth: { getSession: () => PromiseLike<unknown> } }

/** Who you are in a call: the account id and the name it announces. */
export type Me = { id: string; name: string }

/**
 * Your account and your name, for calls. ⚠️ BOTH HALVES OR NEITHER. A session read that failed on
 * the network used to give `me = null` — calls hidden and presence off, with nothing said — and a
 * failed profile read left the name at 'You', so a call announced its caller to everybody in it as
 * "You". A call is not offered until both have answered; the screen says which failed and retries.
 */
export async function loadMe(sb: Rpc & Auth): Promise<Read<Me | null>> {
  let session
  try {
    session = sessionOf((await sb.auth.getSession()) as Parameters<typeof sessionOf>[0])
  } catch (e) {
    return { ok: false, why: String(e), transient: true }
  }
  if (session.state === 'unknown') return { ok: false, why: 'session', transient: true }
  if (session.state === 'signed-out') return { ok: true, data: null }
  const id = (session.user as { id: string }).id
  const profile = await read(sb.rpc('get_my_profile'))
  if (!profile.ok) return profile
  const row = (Array.isArray(profile.data) ? profile.data[0] : profile.data) as {
    first_name?: string | null
    username?: string | null
  } | null
  /* the order the server's display_name() resolves in, as far as get_my_profile returns it — a
     member with no profile row at all is a real answer, and the one place 'You' is still said */
  return { ok: true, data: { id, name: row?.first_name || row?.username || 'You' } }
}

/** Your conversations. list_chat_overview RETURNS TABLE, so `[]` is "none" and null is failure. */
export const loadOverview = (sb: Rpc): Promise<Read<Overview[]>> =>
  read(sb.rpc('list_chat_overview') as PromiseLike<{ data: Overview[] | null; error: unknown }>)

/**
 * Whether you are in the Lounge. ⚠️ A FAILURE IS NOT "NO": `data === true` read every failure as
 * "not in", so a member already in the Lounge was offered Join and had no Leave button.
 */
export const loadLoungeIn = (sb: Rpc): Promise<Read<boolean>> =>
  read(sb.rpc('my_lounge_opt_in') as PromiseLike<{ data: boolean | null; error: unknown }>)
