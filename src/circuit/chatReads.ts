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

/**
 * Your account id — for presence and for calls. ⚠️ A SESSION READ THAT FAILED IS NOT "SIGNED OUT":
 * a refresh that failed on the network answers `session: null`, which used to give `me = null` —
 * presence off and calls hidden, with nothing said.
 *
 * ⚠️ AND IT DOES NOT WAIT ON THE PROFILE. The first version of this read the id and the name as one,
 * so a failed NAME took presence with it and every friend was drawn offline (found in review).
 */
export async function loadMyId(sb: Auth): Promise<Read<string | null>> {
  let session
  try {
    session = sessionOf((await sb.auth.getSession()) as Parameters<typeof sessionOf>[0])
  } catch (e) {
    return { ok: false, why: String(e), transient: true }
  }
  if (session.state === 'unknown') return { ok: false, why: 'session', transient: true }
  return {
    ok: true,
    data: session.state === 'signed-in' ? (session.user as { id: string }).id : null,
  }
}

/**
 * The name a call announces you by. A failed read used to leave it at 'You', so a call introduced
 * you to everybody in it as "You"; now a call is not offered until it has answered.
 */
export async function loadMyName(sb: Rpc): Promise<Read<string>> {
  const profile = await read(sb.rpc('get_my_profile'))
  if (!profile.ok) return profile
  const row = (Array.isArray(profile.data) ? profile.data[0] : profile.data) as {
    first_name?: string | null
    username?: string | null
  } | null
  /* the order the server's display_name() resolves in, as far as get_my_profile returns it — a
     member with no profile row at all is a real answer, and the one place 'You' is still said */
  return { ok: true, data: row?.first_name || row?.username || 'You' }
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
