/**
 * Onion skin: faint ghosts, under each pad's own ink, of the keyframes either side of it, so a
 * shape can be lined up with the drawing it comes from and the one it becomes. Pure, so
 * morphOnion.test.ts can ask which pad ghosts which without a canvas.
 *
 * ⚠️ A GHOST IS ONLY A PICTURE. It is painted on a layer of its own under the pad's canvas, and is
 * never part of a drawing: not a stroke, not in a pad's count or its Undo, not in the morph, the
 * filmstrip or an export.
 */

/** the keyframes pad `i` of `count` ghosts: the one before it and the one after, each null past an
 *  end — the first pad has only an after and the last only a before; the row does not wrap round */
export function ghostsOf(
  i: number,
  count: number,
): { before: number | null; after: number | null } {
  return { before: i > 0 ? i - 1 : null, after: i + 1 < count ? i + 1 : null }
}

/**
 * How each ghost is drawn. ⚠️ TOLD APART BY SHAPE, NOT ONLY BY COLOUR (each is in its own keyframe's
 * tint, and two neighbours can share one): the drawing before is solid, the drawing after is
 * dashed. The after is a little less faint, because a dash is mostly gap.
 * ⚠️ AND FAINT ENOUGH TO BE A GHOST, NOT SO FAINT IT IS GONE. At 0.3 the drawing before read under
 * 2:1 against the pad for Coral (1.65), Rose and Lilac — on a phone in daylight, nothing to line a
 * shape up with. At 0.4 and 0.5 every tint's ghost is 2.1:1 to 4.7:1 against the pad's dark,
 * where its own ink is 8.3:1 to 17.3:1 (morphOnion.test.ts asks it of each tint).
 */
export const GHOST = {
  before: { alpha: 0.4 },
  after: { alpha: 0.5 },
} as const

/**
 * The after ghost's dashes, in backing pixels, for a line `width` pixels wide: a dash half as long
 * again as the line is wide and a gap as wide, so the pattern reads as dashes at every brush and
 * pad size — and never under 4 px of either, which a Fine line on the smallest pad would be.
 */
export function ghostDash(width: number): [number, number] {
  return [Math.max(4, 1.5 * width), Math.max(4, width)]
}
