import type { Viewer } from '../nav/places'

/** who is looking, as far as this line cares — App's own `viewer` is one */
export type PaintViewer = Pick<Viewer, 'financeOn' | 'authed' | 'suspended'>

/**
 * The line under Paint's paper: where a drawing you keep ends up.
 *
 * ⚠️ IT DEPENDS ON WHO IS LOOKING, AND FLATTENING IT IS THE BUG THIS FILE EXISTS FOR.
 * It said "Nothing here is uploaded." to everybody. That was written about drawings living in
 * localStorage, five days after library/cloud.ts had made the gallery a cache of the account —
 * ⬇ Keep saves to the gallery, and the library watcher sends the change on. So for a member it
 * was false, and only a visitor's drawings stay put (until a sign-in's sync sends them — at once
 * on a load's first sign-in, or by the next load after a sign-out mid-visit; App.tsx's
 * `startedSync` says why).
 *
 * ⚠️ AND SIGNED IN IS NOT ENOUGH. A member whose account is paused is signed in, and library_put
 * refuses them (20261103173426_a_suspended_member_stops_writing), so the member's line was false
 * for exactly them. A refused keep stays in this browser and stays owed, so it reaches the account
 * on a load after the pause lifts — which is what "while your account is paused" says.
 *
 * ⚠️ AND A BUILD WITH NO BACKEND HAS NO SIGN-IN. Without the Supabase environment `financeOn` is
 * false, the nav hides Sign in (places.ts) and there is no account for anything to follow — a
 * configuration the README supports on purpose. Folding it into the visitor's case told exactly
 * that build to sign in, so it is asked first and gets the one line with no account in it.
 *
 * ⚠️ DRAWINGS ONLY. The same room's map maker has a Keep of its own, into a store library/cloud.ts
 * does not sync: a visitor's kept map is never carried over by signing in, and a paused member's is
 * refused with nothing left owed. So the visitor's and the paused lines are false about a map, and
 * PaintRoom does not show the line while the map maker is open — MapMaker says where a map went.
 *
 * Pure so a test can ask it, and that test also asks the store whether each sentence is still
 * true — see paintNote.test.ts. PaintRoom.note.test.tsx asks the room that shows it.
 */
export function paintNote(v: PaintViewer): string {
  if (!v.financeOn) return 'What you keep stays in this browser.'
  if (!v.authed) return 'What you keep stays in this browser — sign in and it follows your account.'
  if (v.suspended) return 'What you keep stays in this browser while your account is paused.'
  return 'What you keep follows your account.'
}
