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
 * ⚠️ AND A LIST OF THEM, NOT ONE. A second link is written down before anybody knows whether it
 * works, and with one slot that let the first go: the browser was still signed in by the first, and
 * the slot named the second. One for a session nobody holds does nothing, so a link that turns out
 * to be no good has nothing to take back.
 *
 * ⚠️ THIS IS A SCREEN, NOT A LOCK. Whoever holds the email holds the account, and the database
 * checks every call either way. It makes sure the person is asked, and nothing more.
 */
const KEY = 'auth.reset.owed.v1'
const KEPT = 5

/** how this page was opened, read before anything can change the address */
export const ARRIVED = typeof window === 'undefined' ? null : resetIn(window.location.href)

/**
 * `leaving`: they have pressed "Not now, sign out". It is owed still, because the page can be closed
 * before the sign-out is done. It is there for the other tabs, which would take the session ending
 * for a link that ran out.
 */
export type Owed = Who & { leaving?: true }

const same = (a: Who, b: Who) => a.uid === b.uid && a.sid === b.sid

/** for a browser that will not keep anything, where the session is not kept either */
let unkept: Owed[] | null = null

function all(): Owed[] {
  if (unkept) return unkept
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(kept)) return []
    return (kept as Partial<Owed>[]).flatMap((o) =>
      typeof o?.uid === 'string'
        ? [{ uid: o.uid, sid: o.sid ?? null, ...(o.leaving ? { leaving: true as const } : {}) }]
        : [],
    )
  } catch {
    return []
  }
}

function keep(list: Owed[]): void {
  unkept = null
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list.slice(0, KEPT)))
    else localStorage.removeItem(KEY)
  } catch {
    unkept = list
  }
}

/** What this sign-in still owes, if it does. */
export const owed = (who: Who | null): Owed | undefined =>
  who ? all().find((o) => same(o, who)) : undefined

export function owe({ uid, sid }: Who, leaving?: true): void {
  const one: Owed = leaving ? { uid, sid, leaving } : { uid, sid }
  keep([one, ...all().filter((o) => !same(o, one))])
}

/** Paid, or signed out of. Only this one: another tab may be opening a link of its own. */
export function settle(who: Who | null): void {
  if (who) keep(all().filter((o) => !same(o, who)))
}
