import { resetIn, type Who } from './resetLink'

/**
 * A new password that is still owed.
 *
 * ⚠️ WRITTEN DOWN, BECAUSE THE LINK IS A REAL SIGN-IN. Once it is opened the browser is signed in,
 * and every reload, every other tab and tomorrow's visit would be too. Somebody who closed the page
 * without choosing a password would be back where they started, with the one they cannot remember.
 * So what is owed is kept beside the session, and the gate asks for it until it is paid.
 *
 * ⚠️ BY THE SESSION, NOT ONLY BY THE MEMBER. Signing out and in again the ordinary way is a new
 * session and owes nothing, and neither does anybody else who signs in here.
 *
 * ⚠️ THIS IS A SCREEN, NOT A LOCK. Whoever holds the email holds the account, and the database
 * checks every call either way. It makes sure the person is asked, and nothing more.
 */
const KEY = 'auth.reset.owed.v1'

/** how this page was opened, read before anything can change the address */
export const ARRIVED = typeof window === 'undefined' ? null : resetIn(window.location.href)

/** for a browser that will not keep anything, where the session is not kept either */
let unkept: Who | null = null

export function owed(): Who | null {
  if (unkept) return unkept
  try {
    const who = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Who> | null
    return typeof who?.uid === 'string' ? { uid: who.uid, sid: who.sid ?? null } : null
  } catch {
    return null
  }
}

export function owe(who: Who | null): void {
  unkept = null
  try {
    if (who) localStorage.setItem(KEY, JSON.stringify(who))
    else localStorage.removeItem(KEY)
  } catch {
    unkept = who
  }
}

/** Does the sign-in this browser has now still owe a password? */
export function owes(now: Who | null): boolean {
  const o = owed()
  return !!o && !!now && o.uid === now.uid && o.sid === now.sid
}
