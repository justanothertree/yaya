import { sureOf } from './supabaseAnswer.mjs'

/**
 * The relay's admin gate: what `is_admin` answered, and what a door says when it is not a yes.
 *
 * ⚠️ AN OUTAGE IS NOT A REFUSAL, AND IT IS NOT A YES EITHER. `isAdmin` answered false for a 5xx, a
 * timeout and a thrown fetch exactly as for a real "not an admin", so during a Supabase blip every
 * admin route told the admin "admin only" — and ImportPanel parsed that body as the relay's health
 * and threw during render, taking the Admin page down (docs/2026-11-27-supabase-failure-audit.md,
 * ws-server.js:1156). The rule is the one signIn.mjs and parkHost.mjs keep: only a real answer is
 * believed. A doubt keeps the door shut and says so, as a 503 the client can tell from a 403.
 */

/**
 * 'yes' for an admin, 'no' for somebody who is not one (or whose token was refused), 'unsure' for
 * anything Supabase did not answer. ⚠️ A 2xx IS AN ANSWER ONLY IF IT IS A BOOLEAN: is_admin is an
 * EXISTS and never answers null, so anything else is a question still open.
 */
export function adminOf(statusOrError, body) {
  const sure = sureOf(statusOrError)
  if (sure !== 'yes') return sure
  if (body === true) return 'yes'
  if (body === false) return 'no'
  return 'unsure'
}

/** What a door answers when the gate did not say yes. */
export function refusalFor(answer) {
  return answer === 'no'
    ? { status: 403, body: { error: 'admin only' } }
    : { status: 503, body: { error: 'could not check' } }
}
