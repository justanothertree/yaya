import { goHere } from '../nav/followHere'
import { MINIONS_AT } from '../nav/places'

/** what somebody came to Paint from the games room to make — see PaintRoom's `errand` */
export type Errand = 'minion' | 'map'

/**
 * Back where the errand started, once, and never from a page somebody simply walked to.
 *
 * ⚠️ TO MINIONS_AT, NOT `minions`, which is an alias — and an alias is rewritten to a bare
 * `#games` before the games room mounts, so this landed on the games MENU in any tab that had
 * not arrived on `#minions` itself. See MINIONS_AT.
 *
 * ⚠️ THROUGH goHere, NOT A WRITE TO THE HASH, because on the canvas the bar is often already
 * there. Paint's own "delete one in 🐾 Minions" link is one way it gets there: press it from a
 * full store, make room, click back into the Paint window and finish — and the bar still says
 * MINIONS_AT. Writing that over itself is no navigation, so the return brought nothing forward
 * and opened nothing; from `#games` it opened Minions in a window the canvas never panned to.
 *
 * ⚠️ OUT HERE, NOT IN PaintRoom, so WHERE it goes can be asked without the room — in
 * PaintNote.test.tsx, beside the link it has to agree with. WHEN it goes is the room's business
 * (see goBackIfSent: after the save's commit, never inside its click), and that is asked of the
 * mounted room in PaintRoom.errand.test.tsx. This used to say the room could not be mounted
 * outside a browser; it can, in happy-dom, and the timing bug was only visible that way.
 *
 * ⚠️ MINIONS IS THE DEFAULT, NOT THE ONLY END. A game with nobody to play as sends people here too
 * (NeedsMinion), and somebody who came from a friend's scrap goes back to that scrap: `to` is what
 * errandEnds read out of the address they arrived on.
 */
export function backIfSent(
  errand: { current: Errand | null },
  from: Errand,
  to: `#${string}` = MINIONS_AT,
): boolean {
  if (errand.current !== from) return false
  errand.current = null
  goHere(to)
  return true
}
