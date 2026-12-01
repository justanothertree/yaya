import { read, sessionOf, type Read } from '../lib/read'

/**
 * Account and admin reads, each answering "could not ask" as a failure (Supabase failure audit:
 * AccountSettings, AdminPanel, ImportPanel, InviteFriends). The shapes these replaced read a
 * failure as an answer: the details card hidden as if you were not a member, "You're not in a
 * circuit yet", every one of a member's features drawn off, every bug report from "a member", the
 * capped review list taken for the whole backlog, and the invite button gone as if signed out.
 */

type Answer = { data: unknown; error: unknown; status?: number }
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<Answer> }
type Auth = { auth: { getSession: () => PromiseLike<unknown> } }

async function rows<T>(q: PromiseLike<Answer>): Promise<Read<T[]>> {
  const r = await read(q)
  if (!r.ok) return r
  return Array.isArray(r.data)
    ? { ok: true, data: r.data as T[] }
    : { ok: false, why: 'not a list', transient: false }
}

/** Your own details; null is a real "no profile row" (get_my_profile RETURNS TABLE). */
export async function loadMyDetails<T = Record<string, unknown>>(sb: Rpc): Promise<Read<T | null>> {
  const r = await rows<T>(sb.rpc('get_my_profile'))
  return r.ok ? { ok: true, data: r.data[0] ?? null } : r
}

/** The circuits you are in. my_circuits RETURNS TABLE, so none is `[]` and null is a failure. */
export const loadMyCircuits = <T = Record<string, unknown>>(sb: Rpc) =>
  rows<T>(sb.rpc('my_circuits'))

/** A member's feature switches, for the admin who is about to change them. */
export async function loadMemberFeatures(
  sb: Rpc,
  userId: string,
): Promise<Read<Record<string, boolean>>> {
  const r = await rows<{ feature: string; enabled: boolean }>(
    sb.rpc('admin_member_features', { p_user_id: userId }),
  )
  if (!r.ok) return r
  return { ok: true, data: Object.fromEntries(r.data.map((f) => [f.feature, f.enabled])) }
}

/**
 * The usernames behind bug reports, by account id — those that have one. Takes the query rather
 * than the client: a SupabaseClient checked against a hand-written `from().select().in()` shape
 * is more than TypeScript will instantiate.
 */
export async function loadReporterNames(
  q: PromiseLike<Answer>,
): Promise<Read<Record<string, string>>> {
  const r = await rows<{ user_id: string; username: string | null }>(q)
  if (!r.ok) return r
  const map: Record<string, string> = {}
  for (const p of r.data) if (p.username) map[p.user_id] = p.username
  return { ok: true, data: map }
}

/**
 * How many trades wait in all — the review list is capped at 200, so its length is not the
 * answer. ⚠️ A failure used to fall back to that length, which is the exact thing the review's own
 * comment says it must never show.
 */
export async function loadBacklogSize(sb: Rpc): Promise<Read<number>> {
  const r = await read(sb.rpc('admin_attention'))
  if (!r.ok) return r
  const n = (r.data as { undecided?: unknown }).undecided
  return typeof n === 'number'
    ? { ok: true, data: n }
    : { ok: false, why: 'no count', transient: false }
}

/** Whether somebody is signed in. A read that failed or threw is not "signed out". */
export async function loadSignedIn(sb: Auth): Promise<Read<boolean>> {
  try {
    const s = sessionOf((await sb.auth.getSession()) as Parameters<typeof sessionOf>[0])
    return s.state === 'unknown'
      ? { ok: false, why: 'session', transient: true }
      : { ok: true, data: s.state === 'signed-in' }
  } catch (e) {
    return { ok: false, why: String(e), transient: true }
  }
}
