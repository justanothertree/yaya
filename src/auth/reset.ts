import { resetIn, sameWho, type Who } from './resetLink'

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
 * ⚠️ AND A LIST OF THEM, NOT ONE. A second link is written down just before it is signed in, and with
 * one slot that let the first go: closed in between, the browser was still signed in by the first
 * and the slot named the second. One for a session nobody holds does nothing. The newest is first,
 * and that is the one the browser is signed in with, so it is never the one cut off the end.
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
 *
 * `sent`: a password went off and nobody answered, so the one they have now may be the new one.
 */
type Marks = { leaving?: true; sent?: true }
export type Owed = Who & Marks

/** for a browser that will not keep anything */
let unkept: Owed[] | null = null

function all(): Owed[] {
  if (unkept) return unkept
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(kept)) return []
    return (kept as Partial<Owed>[]).flatMap((o) =>
      typeof o?.uid === 'string'
        ? [
            {
              uid: o.uid,
              sid: o.sid ?? null,
              ...(o.leaving && { leaving: true as const }),
              ...(o.sent && { sent: true as const }),
            },
          ]
        : [],
    )
  } catch {
    return []
  }
}

function keep(list: Owed[]): boolean {
  unkept = null
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list.slice(0, KEPT)))
    else localStorage.removeItem(KEY)
    return true
  } catch {
    unkept = list
    return false
  }
}

/** What this sign-in still owes, if it does. */
export const owed = (who: Who | null): Owed | undefined =>
  who ? all().find((o) => sameWho(o, who)) : undefined

/** Written down, with these marks and no others. False when only this tab will remember it. */
export function owe({ uid, sid }: Who, marks: Marks = {}): boolean {
  const one: Owed = { uid, sid, ...marks }
  return keep([one, ...all().filter((o) => !sameWho(o, one))])
}

/** Paid, or signed out of. Only this one: another tab may be opening a link of its own. */
export function settle(who: Who | null): void {
  if (who) keep(all().filter((o) => !sameWho(o, who)))
}
