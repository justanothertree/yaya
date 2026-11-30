/**
 * One way to read from Supabase: a failure stays a failure.
 *
 * supabase-js 2.x does not throw. A failed call RESOLVES as `{ data: null, error, status }`, and
 * the Supabase failure audit (docs/2026-11-27-supabase-failure-audit.md) found 91 sites that read
 * that `null` — or the `[]` written after `?? ` — as an answer: no friends, no guests, nothing
 * published. Each told a member something false about their own data as if it were true. This is
 * #471's rule, "only a real answer is believed", as a type: a caller cannot get data out of a
 * failure without writing the word `ok` (docs/2026-11-28-supabase-read-helper-proposal.md).
 */

export type Read<T> = { ok: true; data: T } | { ok: false; why: string; transient: boolean }

type Answer<T> = { data: T | null; error: unknown; status?: number }

/**
 * Whether a failure is worth asking again: offline (0), a token mid-refresh (401), a timeout
 * (408), a rate limit (429), or the server (5xx). The same rule `lookRefused` publishes by, so a
 * read and a write agree about what "try later" means.
 */
export const transientStatus = (s: number | undefined) =>
  s === undefined || s === 0 || s === 401 || s === 408 || s === 429 || s >= 500

const messageOf = (e: unknown) =>
  e && typeof e === 'object' && 'message' in e && typeof e.message === 'string'
    ? e.message
    : String(e)

/**
 * Await a supabase-js query or rpc. `none` names what "no row" means for a call where that is a
 * real answer — `.maybeSingle()` — and without it a null answer is a failure, because a list or a
 * flag never legitimately comes back as nothing.
 */
export async function read<T>(q: PromiseLike<Answer<T>>, opts?: { none: T }): Promise<Read<T>> {
  let res: Answer<T>
  try {
    res = await q
  } catch (e) {
    return { ok: false, why: messageOf(e), transient: true }
  }
  if (res.error)
    return { ok: false, why: messageOf(res.error), transient: transientStatus(res.status) }
  if (res.data === null || res.data === undefined) {
    if (opts) return { ok: true, data: opts.none }
    return { ok: false, why: 'no answer', transient: true }
  }
  return { ok: true, data: res.data }
}

export type Session<U> =
  | { state: 'signed-in'; user: U }
  | { state: 'signed-out' }
  | { state: 'unknown' }

/**
 * Read `auth.getSession()` or `auth.getUser()`. ⚠️ COULD NOT ASK IS NOT SIGNED OUT: a refresh that
 * fails on the network comes back as `{ session: null, error }`, and 21 sites read it as a
 * signed-out visitor — a member's own board offered as a sandbox, their chooser gone.
 */
export function sessionOf<U>(res: {
  data: { session?: { user: U } | null; user?: U | null } | null
  error: unknown
}): Session<U> {
  /* getUser with no session at all answers AuthSessionMissingError: that is a real "signed out",
     the one error here that is an answer rather than a failure to ask */
  const missing =
    !!res.error &&
    typeof res.error === 'object' &&
    (res.error as { name?: unknown }).name === 'AuthSessionMissingError'
  if (res.error && !missing) return { state: 'unknown' }
  const user = res.data?.session?.user ?? res.data?.user ?? null
  return user ? { state: 'signed-in', user } : { state: 'signed-out' }
}

/**
 * A load's promise, with a rejection turned into a failed read. ⚠️ `read()` already catches, but a
 * screen can hand `useRead` any promise — a session read chained by hand, say — and one that
 * rejected used to leave the screen at "loading" for ever, with Retry stuck on "Retrying…" (found in
 * review: auth-js rethrows a full localStorage or a throwing auth listener out of getSession).
 */
export function settled<T>(p: PromiseLike<Read<T>>): Promise<Read<T>> {
  return Promise.resolve(p).then(
    (r) => r,
    (e: unknown) => ({ ok: false as const, why: messageOf(e), transient: true }),
  )
}
