import { goHere } from '../nav/followHere'
import { MINIONS_AT } from '../nav/places'

/** what somebody came to Paint from the minions room to make — see PaintRoom's `errand` */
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
 * ⚠️ OUT HERE, NOT IN PaintRoom, so it can be asked in a test — the paint room cannot be mounted
 * outside a browser. Asked in PaintNote.test.tsx, beside the link it has to agree with.
 */
export function backIfSent(errand: { current: Errand | null }, from: Errand): boolean {
  if (errand.current !== from) return false
  errand.current = null
  goHere(MINIONS_AT)
  return true
}
