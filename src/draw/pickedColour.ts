import { NONE } from './strokes'

const RGB = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i

/**
 * The colour "Copy a colour" takes from one pixel of the picture.
 *
 * ⚠️ THE PAPER IS NOT IN THAT PIXEL. It stands behind the picture rather than being painted into it
 * (see `bg` in the room), so a pixel on blue paper with nothing drawn on it is empty — and pointing
 * at blue and getting Transparent, a brush that rubs out, is not the colour somebody pointed at.
 * Nor is thin paint: half a red over blue is purple on the screen and pure red in the pixel. With
 * paper there, this puts the pixel back over it and answers with what is seen.
 *
 * With no paper it is what it always was: an empty pixel is Transparent, which is a colour here,
 * and thin paint gives the ink it was drawn in, because what shows through is not in the picture.
 */
export function pickedColour(px: ArrayLike<number>, paper: string | null): string {
  const under = RGB.exec(paper ?? '')
  if (!under && px[3] < 8) return NONE
  const a = px[3] / 255
  const seen = [0, 1, 2].map((i) =>
    under ? Math.round(px[i] * a + parseInt(under[i + 1], 16) * (1 - a)) : px[i],
  )
  return '#' + seen.map((n) => n.toString(16).padStart(2, '0')).join('')
}
