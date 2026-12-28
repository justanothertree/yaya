/**
 * Where a door's signpost goes: above the door or below it, and how far sideways.
 *
 * ⚠️ PURE, AND IN PIXELS OF THE FIELD, so it can be asked a question without a browser — the
 * field's own box, the door's ring and the sign's measured size are all it knows, and a sign that
 * hangs off the field is a number here rather than something to squint at in a pane.
 *
 * ⚠️ WHY THERE IS ANYTHING TO DECIDE. The name used to sit under the ring at 0.65rem (10.4px on
 * a phone), centred on the door and placed by CSS alone — so a door near the right edge had half
 * its name cut off by the field, and one near the bottom had all of it. Asked for after a live
 * playtest (build 177d306, 22 Dec 2026) as a signpost you can read: floating above the door, at
 * a size a phone can show, and always whole.
 */

/** the air between the ring and the sign, in pixels of the field — DoorSign turns it into the
 *  stylesheet's */
export const SIGN_GAP = 4
/** how close to the field's edge a sign may come, in pixels */
export const SIGN_EDGE = 4

export type Signpost = {
  /** false when no part of the door is on the field: a sign with no door under it points nowhere */
  shown: boolean
  side: 'above' | 'below'
  /** pixels to move the sign from centred on the door; negative is to the left */
  nudge: number
}

export function signpostAt(a: {
  /** the door's centre, from the field's top left */
  x: number
  y: number
  /** half the ring */
  r: number
  /** the sign, as measured — 0 before it has been */
  w: number
  h: number
  fieldW: number
  fieldH: number
}): Signpost {
  /* ⚠️ A FIELD NOBODY HAS MEASURED YET says nothing about its edges, so the sign goes where it
     goes when nothing is in the way. The park measures its field in an effect, after the first
     render — and "not shown" for that render would be a sign that never got measured itself. */
  if (a.fieldW <= 0 || a.fieldH <= 0) return { shown: true, side: 'above', nudge: 0 }

  const shown = a.x + a.r > 0 && a.x - a.r < a.fieldW && a.y + a.r > 0 && a.y - a.r < a.fieldH

  /* ⚠️ ABOVE WHENEVER IT FITS THERE, and below only for a door near the top. When it fits on
     neither side — a ring nearly as tall as the field — it takes the side with more room, which
     clips less of it. */
  const roomAbove = a.y - a.r - SIGN_GAP - SIGN_EDGE
  const roomBelow = a.fieldH - SIGN_EDGE - (a.y + a.r + SIGN_GAP)
  const side = roomAbove >= a.h || (roomBelow < a.h && roomAbove >= roomBelow) ? 'above' : 'below'

  /* ⚠️ SIDEWAYS BY ONLY AS MUCH AS IT TAKES, so a sign with room stays exactly over its door and
     one at the edge stops at the edge. A sign wider than the whole field cannot be inside it, so
     it is centred in the field: both ends clipped a little rather than one end lost. */
  const centred = a.x - a.w / 2
  const least = SIGN_EDGE
  const most = a.fieldW - SIGN_EDGE - a.w
  const left = most < least ? (a.fieldW - a.w) / 2 : Math.min(most, Math.max(least, centred))
  return { shown, side, nudge: left - centred }
}
