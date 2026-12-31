import { calendarAt } from '../circuit/dates'
import { read, sessionOf, type Read } from '../lib/read'
import type { ActivityItem } from '../sections/activityLine'
import type { Achievement, ProfileTrophy } from '../sections/ProfileBlocks'
import type { ProfileData } from './profileData'

/**
 * What a profile page reads besides its blocks, each answering "could not ask" as a failure — the
 * shapes these replaced took `data` and read every failure as "nothing here": "Nothing to show
 * yet", "0 trophies", no People card (docs/2026-11-27-supabase-failure-audit.md, Profile.tsx).
 * Kept out of the component so a failed read can be asked about with a stand-in client.
 *
 * Every list here comes back `'[]'::jsonb` or an empty table when there is nothing — measured on
 * the live definitions, 30 Nov 2026 — so null is only ever a failure, and `read()` needs no `none`.
 */

type Answer = { data: unknown; error: unknown; status?: number }
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<Answer> }
type Auth = { auth: { getSession: () => PromiseLike<unknown> } }

/** A person in the directory, as list_member_directory returns them. */
export type Person = { user_id?: string; username: string; name: string; is_friend?: boolean }

/** a list read, where anything but a list is a failure rather than something to draw */
async function list<T>(q: PromiseLike<Answer>): Promise<Read<T[]>> {
  const r = await read(q)
  if (!r.ok) return r
  return Array.isArray(r.data)
    ? { ok: true, data: r.data as T[] }
    : { ok: false, why: 'not a list', transient: false }
}

/**
 * ⚠️ A WORKOUT'S `at` IS A DAY THE SERVER DRESSED AS AN INSTANT. `circuit_logs.date` has no clock,
 * and `get_member_activity` casts it to that date's UTC midnight — west of UTC, the evening before,
 * so the Activity block dated a workout a day early. It is re-anchored to the logged day's local
 * midnight (`calendarAt`), as the Feed's reader does; every other kind carries a real clock.
 *
 * ⚠️ AND THE LIST IS PUT BACK IN ORDER AFTERWARDS, found in review. The server's `order by at desc`
 * was made on the stamps this moves, so a rating made at 7:30pm on 30 Nov here (00:30Z) arrived
 * above a workout logged for 1 Dec (00:00Z) and stayed there once the workout moved to 1 Dec —
 * an earlier date above a later one. The Feed re-sorts in `mergeEvents`; this list has nothing
 * downstream that would, so it is sorted here. A stable sort, so a list with no workout in it is
 * exactly what the server sent.
 */
export function workoutsOnTheirDay<T extends { kind: string; at: string }>(items: T[]): T[] {
  const moved = items.map((a) => (a.kind === 'circuit_log' ? { ...a, at: calendarAt(a.at) } : a))
  return moved.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

const onItsDay = (r: Read<ActivityItem[]>): Read<ActivityItem[]> =>
  r.ok ? { ok: true, data: workoutsOnTheirDay(r.data) } : r

export const loadActivity = (sb: Rpc, u: string) =>
  list<ActivityItem>(sb.rpc('get_member_activity', { p_username: u, p_limit: 20 })).then(onItsDay)

/** get_public_activity answers [] for a feed that is private as well as one that is empty — the
 *  copy beside it is worded to be true either way; only a failure is new here. It answers with
 *  get_member_activity's own rows, so a workout there is the same day dressed the same way. */
export const loadPublicActivity = (sb: Rpc, u: string) =>
  list<ActivityItem>(sb.rpc('get_public_activity', { p_username: u, p_limit: 20 })).then(onItsDay)

export const loadTrophies = (sb: Rpc, u: string) =>
  list<ProfileTrophy>(sb.rpc('get_member_trophies', { p_username: u }))

export const loadAchievements = (sb: Rpc, u: string) =>
  list<Achievement>(sb.rpc('list_achievements', { p_username: u }))

export const loadDirectory = (sb: Rpc) => list<Person>(sb.rpc('list_member_directory'))

/**
 * Whether your page is published, and whether it is allowed to be — two switches, read together.
 *
 * ⚠️ `public_page` ALONE DOES NOT OPEN A PAGE. `get_public_profile` serves one only while
 * `may_publish_a_page` admits its owner — today the admin alone — and `set_my_public_page` never
 * asks, so the flag can be on for a page no stranger can load. Read without the second half, the
 * Account card offered "Publish my page" to every member and called the result live, and the
 * editor told them what "a visitor who is not signed in sees". Neither returns null (a `coalesce`
 * and an `exists`), so null is a failure, and a failure of either is a failure of both: "may
 * publish" is never something a read that did not answer gets to say.
 */
export async function loadPublishing(sb: Rpc): Promise<Read<{ on: boolean; may: boolean }>> {
  const [on, may] = await Promise.all([
    read(sb.rpc('get_my_public_page')),
    read(sb.rpc('may_i_publish_a_page')),
  ])
  if (!on.ok) return on
  if (!may.ok) return may
  return typeof on.data === 'boolean' && typeof may.data === 'boolean'
    ? { ok: true, data: { on: on.data, may: may.data } }
    : { ok: false, why: 'not a flag', transient: false }
}

/**
 * "Your page was just published, or made members-only" — so whatever read `loadPublishing` asks
 * again.
 *
 * ⚠️ EACH READER ASKED ONCE, WHEN IT OPENED (found in the third review), and the canvas holds the
 * Account window open beside the Profile window. Publishing from the one left the other's "Seen by
 * → Anyone" note saying a stranger gets no page while get_public_profile was serving it — and the
 * editor's line under an Anyone block saying "until you publish". A window event rather than a
 * prop chain because the switch and its readers sit in different windows of the canvas, the same
 * shape as notifySignal. It reaches this tab only; another tab's page is read when it is opened.
 */
const PUBLISHING_EVT = 'yaya:publishing-changed'

/** call once the switch has answered — the flag has moved on the server */
export function publishingChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PUBLISHING_EVT))
}

/** subscribe; returns the unsubscriber, so it drops straight into a useEffect */
export function onPublishingChanged(fn: () => void): () => void {
  window.addEventListener(PUBLISHING_EVT, fn)
  return () => window.removeEventListener(PUBLISHING_EVT, fn)
}

/**
 * "One of your ratings was just saved, or cleared" — so your own profile, open beside Ratings, asks
 * again. A save that did not land says so too, so whoever hears this must not take a failed read for
 * an answer.
 *
 * ⚠️ THE SAME GAP AS THE SWITCH ABOVE. Activity, trophies and achievements are read when the page
 * opens, and on the canvas it stays open: rating something in the next window left it saying "no
 * ratings yet" until it was closed and opened. Undoing a rating does not send this.
 */
const RATINGS_EVT = 'yaya:ratings-changed'

/** call once the write has settled — the row is on the server, or it never will be */
export function ratingsChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(RATINGS_EVT))
}

/** subscribe; returns the unsubscriber, so it drops straight into a useEffect */
export function onRatingsChanged(fn: () => void): () => void {
  window.addEventListener(RATINGS_EVT, fn)
  return () => window.removeEventListener(RATINGS_EVT, fn)
}

/** the page again, after a friend action — so the head shows the standing it now has */
export const loadMemberProfile = (sb: Rpc, u: string): Promise<Read<ProfileData>> =>
  read(
    sb.rpc('get_member_profile', { p_username: u }) as PromiseLike<{
      data: ProfileData | null
      error: unknown
    }>,
  )

/**
 * Whose page writer this tab uses. ⚠️ A SESSION READ THAT FAILED IS NOT "SIGNED OUT" — a refresh
 * that failed on the network answers `session: null` — and one that THREW used to leave the page
 * at "Opening your page…" for ever, because nothing caught it.
 */
export async function loadWriterUid(sb: Auth): Promise<Read<string | null>> {
  try {
    const s = sessionOf((await sb.auth.getSession()) as Parameters<typeof sessionOf>[0])
    if (s.state === 'unknown') return { ok: false, why: 'session', transient: true }
    return { ok: true, data: s.state === 'signed-in' ? (s.user as { id: string }).id : null }
  } catch (e) {
    return { ok: false, why: String(e), transient: true }
  }
}
