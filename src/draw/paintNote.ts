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
 * Pure so a test can ask it, and that test also asks the store whether each sentence is still
 * true — see paintNote.test.ts. PaintRoom.note.test.tsx asks the room that shows it.
 */
export function paintNote(v: PaintViewer): string {
  if (!v.financeOn || !v.authed)
    return 'What you keep stays in this browser — sign in and it follows your account.'
  if (v.suspended) return 'What you keep stays in this browser while your account is paused.'
  return 'What you keep follows your account.'
}
