/**
 * Which way a sign hangs from its ring in the map maker, so it stays on the field.
 *
 * ⚠️ BECAUSE A DOOR BELONGS AT AN EDGE, AND THE EDGE IS WHERE ITS SIGN WAS CUT OFF. A sign hangs
 * centred under its ring, and the field clips whatever leaves it. Measured at 360 wide on
 * 23 Dec 2026, on a field 284 by 178: a door on the left edge lost the first 15px of its sign,
 * one on the right edge the last 15 (32 with a long name), and a door on the bottom edge lost the
 * whole sign — which left exactly the plain green dot the sign was added to replace, in the one
 * place a door is most likely to be put.
 *
 * So the sign leans away from the nearest edge: flush with the ring's left side in the left of
 * the map, flush with its right side in the right, and above the ring near the bottom. Pure, and
 * asked of the place in the WORLD (0 to 1), so it says the same thing at every zoom — a sign that
 * swapped sides as the view moved would be a sign that jumped under the thumb.
 *
 * The stylesheet has the other half: `.is-west`, `.is-east` and `.is-low` on `.map-door` and
 * `.map-spawn`, beside the sign's own rule.
 */

/** Left of this, a centred sign of the widest kind would cross the left edge on a phone. */
export const SIGN_WEST = 0.3
/** Right of this, the same on the other side. */
export const SIGN_EAST = 0.7
/** Below this, a sign under the ring would cross the bottom edge on a phone. */
export const SIGN_LOW = 0.8

/** The classes that lean a sign back onto the field, or '' where it has room as it is. */
export function signSide(at: { x: number; y: number }): string {
  const side = at.x < SIGN_WEST ? ' is-west' : at.x > SIGN_EAST ? ' is-east' : ''
  return side + (at.y > SIGN_LOW ? ' is-low' : '')
}
