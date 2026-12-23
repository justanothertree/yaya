import type { SupabaseClient } from '@supabase/supabase-js'
import { errText } from '../ui/errText'

/**
 * The last step of joining with an invite: `complete_member_signup`, which redeems the invite,
 * writes the profile and the role, and makes whoever sent the link your friend.
 *
 * ⚠️ IT USED TO RUN ON ONE PATH OF TWO. AcceptInvite called it only when `signUp` came back with a
 * session, which is what happens while email confirmation is off. With confirmation on, `signUp`
 * returns no session, the page said "your username and profile will be saved on first sign-in" —
 * and nothing saved them: the invite token, the username and the name were never written down
 * anywhere, and no sign-in ever asked. The account would exist with no profile, no role and no
 * friend. Measured on 16 Dec 2026 it had never happened (all 15 accounts were confirmed the moment
 * they were made, so confirmation is off), which is the only reason nobody was stranded.
 *
 * So signing up now leaves what the call needs on the account itself (`user_metadata`, below), and
 * the app's sign-in listener finishes whatever is pending, on whichever path the session arrived.
 *
 * ⚠️ NOTHING HERE IS TRUSTED THAT THE PERSON COULD NOT SEND THEMSELVES. `user_metadata` is writable
 * by its own user, so it is only ever a note of what they typed: the token is checked by the server
 * (unused, unexpired, locked for the write), and the username and name are the form's own values.
 * Anybody holding the link could call the function directly with the same arguments.
 */

/** What signing up leaves on the account for the step after it. */
export const PENDING = { token: 'invite_token', username: 'invite_username' } as const

/** `displayName` is null for somebody who gave none: they go by their username, and the profile
 *  must hold NO name for that to work, because every fallback to @username is `??` or `coalesce`
 *  and both take an empty string, or a copy of the handle, as a name. */
export type Pending = {
  token: string
  username: string
  displayName: string | null
  email: string | null
}

/** The part of a Supabase user this reads. */
export type SignupUser = {
  id: string
  email?: string | null
  user_metadata?: Record<string, unknown> | null
}

/** The client, as the app holds it; a test stands in for it with a cast. */
export type SignupClient = Pick<SupabaseClient, 'rpc' | 'from' | 'auth'>

export type Finished =
  /** nothing was pending */
  | { outcome: 'none' }
  /** this call finished it; `claimWhy` is why the reserved Snake name was not claimed, if it was not */
  | { outcome: 'done'; claimWhy: string | null }
  /** it was already finished, by an earlier sign-in or another tab */
  | { outcome: 'already' }
  /** not finished, and still pending: the next sign-in asks again */
  | { outcome: 'refused'; why: string }

const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : null)

/** What is pending on this account, read from what signing up left on it. */
export function pendingOf(user: SignupUser): Pending | null {
  const meta = user.user_metadata ?? {}
  const token = text(meta[PENDING.token])
  const username = text(meta[PENDING.username])
  if (!token || !username) return null
  return {
    token,
    username,
    /* ⚠️ NO NAME STAYS NO NAME. This filled a blank with the username, from when the invite page
       required a name. It is optional now (§37), and a blank arrives here as a missing
       `full_name` — so the handle written in as a first name would have made the two ways of
       joining disagree: null with confirmation off, "pixelfox" with it on. */
    displayName: text(meta.full_name),
    email: user.email ?? null,
  }
}

/**
 * ⚠️ ONE CALL PER ACCOUNT PER PAGE. A session arriving fires more than one auth event (the initial
 * session, the sign-in, the metadata cleared below), and AcceptInvite finishes the same account
 * on its own — so every caller shares the one promise, and an account finished here is not asked
 * again. Across tabs the server is what keeps it to once: the invite is locked for the write, and
 * a second redemption is refused, which `finishSignup` then reads as already done.
 *
 * ⚠️ AND A LATE CALLER GETS THE ANSWER, NOT "NOTHING PENDING". What is kept is the RESULT, not
 * the fact that it finished. If App's sign-in listener gets there first and the whole run is over
 * before AcceptInvite asks, AcceptInvite still hears `done` with the reason a reserved Snake name
 * was not claimed. Kept as a yes/no, it heard `none`, and a welcome page that is never shown again
 * said nothing about scores left under a handle nobody owns.
 */
const running = new Map<string, Promise<Finished>>()
const finished = new Map<string, Finished>()

/** For tests: forget what this page has finished. */
export function forgetFinished() {
  running.clear()
  finished.clear()
}

type Heard = (userId: string, r: Finished) => void
const hearing = new Set<Heard>()

/**
 * Be told when a run on this page leaves the account with its profile: `done`, or `already` when
 * another tab finished it. Told once per run, never for an answer handed out from the cache.
 *
 * ⚠️ THE APP DOES NOT WAIT FOR THE RUN, AND WHAT READ THE PROFILE MEANWHILE HAS ALREADY ANSWERED.
 * App's sign-in listener starts `finishSignup` and moves on, so useMe's `get_my_profile` can reach
 * the database before `complete_member_signup` has written the row, and hear "no profile". The
 * sign-in events after it are all the same user, which useMe rightly reads nothing again for, so
 * "My profile" stayed out of the menu until a reload. This is how a reader asks again.
 */
export function onSignupFinished(fn: Heard): () => void {
  hearing.add(fn)
  return () => {
    hearing.delete(fn)
  }
}

function tell(userId: string, r: Finished) {
  for (const fn of [...hearing]) {
    try {
      fn(userId, r)
    } catch (e: unknown) {
      console.warn('[signup] a listener failed: ' + errText(e))
    }
  }
}

async function hasProfile(sb: SignupClient, uid: string): Promise<boolean | null> {
  try {
    const { data, error } = await sb
      .from('profiles')
      .select('user_id')
      .eq('user_id', uid)
      .maybeSingle()
    return error ? null : data != null
  } catch {
    return null
  }
}

/** Takes the note off the account, so no later sign-in reads it. A failure only costs one read. */
async function clearPending(sb: SignupClient) {
  try {
    const { error } = await sb.auth.updateUser({
      data: { [PENDING.token]: null, [PENDING.username]: null },
    })
    if (error)
      console.warn('[signup] the finished invite stays noted on the account: ' + errText(error))
  } catch (e: unknown) {
    console.warn('[signup] the finished invite stays noted on the account: ' + errText(e))
  }
}

async function run(sb: SignupClient, user: SignupUser, pending: Pending): Promise<Finished> {
  /* asked first, so an account that is finished is never sent through the redemption again */
  const before = await hasProfile(sb, user.id)
  if (before === null) return { outcome: 'refused', why: 'could not read your profile' }
  if (before) {
    await clearPending(sb)
    return { outcome: 'already' }
  }

  let why: string | null = null
  try {
    const { error } = await sb.rpc('complete_member_signup', {
      p_token: pending.token,
      p_username: pending.username,
      p_display_name: pending.displayName,
      p_contact_email: pending.email,
    })
    if (error) why = errText(error)
  } catch (e: unknown) {
    why = errText(e)
  }
  if (why) {
    /* another tab may have won the race for the same invite: then it is finished all the same */
    if ((await hasProfile(sb, user.id)) === true) {
      await clearPending(sb)
      return { outcome: 'already' }
    }
    return { outcome: 'refused', why }
  }

  await clearPending(sb)
  // A leaderboard name was reserved for this member before they had an account (see
  // player_registry). Claim it now so their existing Snake scores are theirs from the first
  // sign-in. Best-effort: a failure here must never undo finishing signup. ⚠️ But it is read: a
  // refused call RESOLVES, and so does a dropped connection, so an error is the claim not
  // happening — and the caller says where to claim it by hand.
  let claimWhy: string | null = null
  try {
    const { error } = await sb.rpc('claim_my_reserved_snake_name')
    if (error) claimWhy = errText(error)
  } catch (e: unknown) {
    claimWhy = errText(e)
  }
  if (claimWhy) console.warn('[invite] your Snake name was not claimed: ' + claimWhy)
  return { outcome: 'done', claimWhy }
}

/**
 * Finish joining for this account if anything is pending. `pending` is the form's own values when
 * the caller has them (AcceptInvite); otherwise it is read from the account.
 */
export function finishSignup(
  sb: SignupClient,
  user: SignupUser,
  pending: Pending | null = pendingOf(user),
): Promise<Finished> {
  const over = finished.get(user.id)
  if (over) return Promise.resolve(over)
  if (!pending) return Promise.resolve({ outcome: 'none' })
  const live = running.get(user.id)
  if (live) return live
  const p = run(sb, user, pending).then((r) => {
    running.delete(user.id)
    if (r.outcome === 'done' || r.outcome === 'already') {
      finished.set(user.id, r)
      tell(user.id, r)
    } else if (r.outcome === 'refused')
      console.warn('[signup] joining is not finished yet: ' + r.why)
    return r
  })
  running.set(user.id, p)
  return p
}
