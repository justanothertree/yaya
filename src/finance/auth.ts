import type { Session, Subscription, User } from '@supabase/supabase-js'
import { VAPID_PUBLIC_KEY } from '../notify/vapid'
import { sameWho, whoIn, type ResetLink, type Who } from '../auth/resetLink'
import {
  getSupabaseClient,
  getSupabaseClientOrNull,
  isSessionDefinitelyDead,
  makePassingClient,
  wasNotAnswered,
} from './client'

/**
 * Session helpers.
 *
 * RLS policies that reference `auth.uid()` only work when a valid user session
 * exists and the browser is sending the JWT (handled by supabase-js automatically).
 */

export async function getUser(): Promise<User | null> {
  const sb = getSupabaseClient()
  const { data, error } = await sb.auth.getUser()
  if (error) throw error
  return data.user
}

/** The locally-persisted session's user — no network round-trip, so it resolves
 *  near-instantly on boot. Use for UI gating (nav tabs); RLS still guards all data,
 *  and the auth listener corrects if the session turns out stale. */
export async function getSessionUser(): Promise<User | null> {
  const sb = getSupabaseClient()
  const { data } = await sb.auth.getSession()
  return data.session?.user ?? null
}

/**
 * The live session's user — and, when there isn't one, whether that is FINAL.
 *
 * ⚠️ getSessionUser() throws the error away, which is the whole difficulty: "no session"
 * covers both a refresh the server rejected and a refresh that never left the building. The
 * caller has to tell them apart before deciding whether to bin the stored token.
 */
export async function readLiveSession(): Promise<{ user: User | null; dead: boolean }> {
  const sb = getSupabaseClient()
  const { data, error } = await sb.auth.getSession()
  if (data.session?.user) return { user: data.session.user, dead: false }
  return { user: null, dead: isSessionDefinitelyDead(error) }
}

/** Synchronous peek at the persisted session's user id — no client, no network, no
 *  await. For boot-time decisions (nav shape, which Circuit adapter) before supabase-js
 *  even initializes. A stale value only mispaints for a beat: RLS still guards every
 *  byte, and the auth listener corrects the UI. */
export function peekPersistedUserId(): string | null {
  return peekPersistedSession()?.uid ?? null
}

/** The same peek, with which of their sign-ins it is and the address it was made with. */
export function peekPersistedSession(): (Who & { email: string | null }) | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !/^sb-.+-auth-token$/.test(k)) continue
      const raw = localStorage.getItem(k)
      if (!raw) continue
      const s = JSON.parse(raw) as {
        user?: { id?: string; email?: string }
        access_token?: string
        expires_at?: number
        refresh_token?: string
      }
      if (!s.user?.id) continue
      // usable if still valid or refreshable
      if ((s.expires_at ?? 0) * 1000 > Date.now() || s.refresh_token)
        return {
          uid: s.user.id,
          sid: whoIn(s.access_token ?? '')?.sid ?? null,
          email: s.user.email ?? null,
        }
    }
  } catch {
    /* ignore */
  }
  return null
}

/**
 * Did this fail because of WHO WE ARE, rather than because of what we asked for?
 *
 * ⚠️ Postgres words, not ours. 42501 is insufficient_privilege, which PostgREST returns as
 * 403, and its message is the literal "permission denied for function get_my_portfolio" — which
 * is what the Investments page printed in red at a member whose session had quietly died. The
 * shape is worth naming because the words are not something to show anybody.
 */
export function isAuthDenial(e: unknown): boolean {
  const code = (e as { code?: unknown })?.code
  if (code === '42501' || code === 'PGRST301') return true
  const msg = (e as { message?: unknown })?.message
  return typeof msg === 'string' && /permission denied for |jwt (expired|.*invalid)/i.test(msg)
}

/**
 * Enforces “authenticated-only” usage for finance operations.
 *
 * Even if SELECT is allowed in Supabase, this prevents accidental anonymous reads
 * of user-specific tables from the UI.
 */
export async function requireUser(): Promise<User> {
  const user = await getUser()
  if (!user)
    throw new Error('[finance] Not authenticated. Sign in required for finance operations.')
  return user
}

export async function signInWithPassword(email: string, password: string): Promise<void> {
  const sb = getSupabaseClient()
  const { error } = await sb.auth.signInWithPassword({ email, password })
  if (error) throw error
}

/** Everywhere this member is signed in, unless told only here. */
export async function signOut(scope: 'global' | 'local' = 'global'): Promise<void> {
  const sb = getSupabaseClient()
  /* ⚠️ THIS BROWSER'S PHONE ALERTS GO FIRST, WHILE THE TOKEN STILL WORKS. Signing out does not
     unsubscribe anything by itself, so the alerts — with whatever a message said in them — went on
     arriving on a browser its member had left. Best effort and capped (FORGET_WITHIN_MS), so it
     can cost sign-out a moment and never the sign-out itself; with no VAPID key it asks nothing.
     Loaded only when there is a key, so the module stays out of the entry chunk while the feature
     is off (it was 3 kB of it). */
  if (VAPID_PUBLIC_KEY) {
    try {
      const { makeAlerts, realBrowser } = await import('../notify/phoneAlerts')
      await makeAlerts(
        VAPID_PUBLIC_KEY,
        async (fn, args) => await sb.rpc(fn, args),
        realBrowser,
      ).forgetHere()
    } catch {
      /* a chunk that would not load must not stop anybody signing out */
    }
  }
  const { error } = await sb.auth.signOut({ scope })
  if (error) throw error
}

export async function updateUserEmail(email: string): Promise<User> {
  const sb = getSupabaseClient()
  const { data, error } = await sb.auth.updateUser({ email })
  if (error) throw error
  if (!data.user) throw new Error('[finance] Failed to update user email (no user returned).')
  return data.user
}

export async function updateUserPassword(password: string): Promise<User> {
  const sb = getSupabaseClient()
  const { data, error } = await sb.auth.updateUser({ password })
  if (error) throw error
  if (!data.user) throw new Error('[finance] Failed to update user password (no user returned).')
  return data.user
}

/**
 * Save the password a reset link owes, for that sign-in and no other. False when this browser is
 * signed in as somebody else by now, and then nothing was sent.
 *
 * ⚠️ NOT updateUserPassword, WHICH THE SITE'S OWN CLIENT SENDS. That one puts its session back when
 * the answer comes, however late: somebody who gave up waiting and signed out was signed in again.
 * It also saves for whoever is signed in as it goes, and this page has said whose it is.
 */
export async function saveOwedPassword(
  who: Who,
  password: string,
  signal: AbortSignal,
): Promise<boolean> {
  /* renews one that is nearly out of date, where everything else here can use it */
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error) throw error
  const held = data.session
  if (held && !sameWho(whoIn(held.access_token), who)) return false
  const { auth } = makePassingClient(signal)
  const taken = await auth.setSession({
    access_token: held?.access_token ?? '',
    refresh_token: held?.refresh_token ?? '',
  })
  if (taken.error) throw taken.error
  const saved = await auth.updateUser({ password })
  if (saved.error) throw saved.error
  return true
}

/** what the link came to, kept because asking may have used the link up */
let good: Session | null = null

/**
 * Sign in with what a reset email left in the address.
 *
 * `unanswered` is the one worth trying again. `spent` is the server saying no. `before` is asked once
 * the link is known to be good, right before the browser is signed in with it, and can still refuse.
 *
 * ⚠️ ASKED ON A CLIENT OF ITS OWN FIRST. Given a sign-in the server will not have, the library throws
 * away the one this browser already holds, so an old link opened again signed somebody out of a
 * perfectly good one.
 */
export async function openResetLink(
  link: ResetLink,
  before: () => boolean,
): Promise<'in' | 'spent' | 'unanswered'> {
  try {
    if (!good) {
      const { data, error } = await makePassingClient().auth.setSession({
        access_token: link.access,
        refresh_token: link.refresh,
      })
      if (!data.session) return wasNotAnswered(error) ? 'unanswered' : 'spent'
      good = data.session
    }
    if (!before()) return 'unanswered'
    const { data, error } = await getSupabaseClient().auth.setSession(good)
    if (data.session) return 'in'
    return wasNotAnswered(error) ? 'unanswered' : 'spent'
  } catch {
    /* the library gives a refusal back; what it throws is something else going wrong */
    return 'unanswered'
  }
}

/**
 * Send a password-reset email.
 *
 * ⚠️ Deliberately says nothing about whether the address exists. Answering that turns the sign-in
 * page into a way to test whether someone is a member here, which for a site whose members are
 * one person's friends and family is a real leak — "is <name> in this circle?" — not a
 * theoretical one. The caller shows the same sentence either way.
 *
 * ⚠️ THE DESTINATION IS A QUERY PARAM, AND IT HAS TO BE. This used to ask for
 * `…/#account-settings`, and it had never once worked: supabase-js runs the IMPLICIT flow (still
 * the library default), which hands back the session in the URL FRAGMENT — so the browser was
 * given `/#account-settings#access_token=…`. A URL has exactly one fragment, everything after the
 * FIRST `#`, so the library parsed `account-settings#access_token=…` and found its first key was
 * named `account-settings#access_token`. No key called `access_token` meant it did not recognise
 * the page as a callback at all: no session, no error, no message, and a route this app has never
 * heard of. A query param cannot collide with the fragment, so the tokens get it to themselves.
 *
 * ⚠️ And the address must be on the project's Redirect URLs allow-list, or GoTrue silently
 * DISCARDS it and falls back to the Site URL — which is how every link this ever sent ended up
 * pointing at `http://localhost:3000`, a dev server on the reader's own machine.
 */
export async function sendPasswordReset(email: string): Promise<void> {
  const sb = getSupabaseClient()
  const redirectTo = `${window.location.origin}${window.location.pathname}?reset=1`
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo })
  // Rate limiting and genuinely broken configuration are worth surfacing; "no such user" is not,
  // and Supabase does not report it here anyway. With no answer at all the library's own words are
  // `{}`, "Failed to fetch", or what JSON.parse says about a page of HTML.
  if (error && (!error.status || !isSessionDefinitelyDead(error)))
    throw new Error('No answer. Check your connection and try again.')
  if (error) throw error
}

/**
 * ⚠️ MOUNTED ON EVERY PAGE, so it must not throw on a build with no Supabase env. PresenceBeacon
 * and App subscribe as the site loads, and `getSupabaseClient()` throws when the env is missing —
 * so a checkout without `.env.local` used to put every room, home included, behind its error
 * boundary for the sake of a subscription that could never fire. With no client there is nobody
 * to sign in, which is exactly what a subscription that never fires says: the callers already
 * treat "no event yet" as signed out. With the env present this is the same call as before.
 */
export function onAuthStateChange(callback: (event: string, session: Session | null) => void): {
  data: { subscription: Pick<Subscription, 'unsubscribe'> }
} {
  const sb = getSupabaseClientOrNull()
  if (!sb) return { data: { subscription: { unsubscribe: () => {} } } }
  return sb.auth.onAuthStateChange((event, session) => callback(event, session))
}
