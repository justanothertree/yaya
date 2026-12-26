import { MAX_FRAMES, MAX_STROKES } from './strokes'

/**
 * What the paint room's frame bar says about the frame you are on.
 *
 * ⚠️ THIS IS HOW THE BLANK FRAME WAS ALLOWED BACK. "+ frame" used to land you on an empty page, and
 * the first thing anybody did there was pick up what they could see and move it — which was the
 * background, on every frame at once, so "nothing was added". The answer then was to copy the frame
 * and turn on Select every time. There are two buttons now, and neither takes the brush out of your
 * hand, so the page has to say what the old button prevented: that this frame is empty, and that
 * what is showing on it belongs to all of them.
 *
 * ⚠️ AND IT IS SAID ON THE PAGE, NEVER IN A `title`. A phone has no tooltips, and the greyed
 * buttons beside this line are greyed for one of the reasons in it.
 */
export type FrameNow = {
  /** which frame, from 0 */
  at: number
  /** how many there are, with any blank ones at the end */
  reel: number
  /** every line on the page */
  lines: number
  /** how many of those are on this frame and no other */
  own: number
  /** and on the frame before it, which is none on the first */
  last: number
  /** ⬚ Select is on, so a drag moves things rather than drawing */
  selecting: boolean
  /** something showing here is on every frame */
  behind: boolean
}

/**
 * Whether a copy of this many lines still fits.
 *
 * ⚠️ REFUSED BEFORE IT IS MADE. A list past the limit is cut the next time the picture is opened,
 * not now, so the last frame you drew would be missing tomorrow and nothing would have said so.
 */
export const copyFits = (lines: number, more: number): boolean => lines + more <= MAX_STROKES

export function frameLine(n: FrameNow): string | null {
  const said: string[] = []
  if (!n.own) {
    /* only when the button would answer: on the first frame there is no last one */
    const fromLast = n.last > 0 && copyFits(n.lines, n.last)
    said.push(`Frame ${n.at + 1} is empty.`)
    if (n.selecting && n.behind)
      said.push('What you see is behind every frame, so moving it moves it everywhere.')
    else said.push(fromLast ? 'Draw on it, or press ⧉ From last.' : 'Draw on it.')
  }
  if (n.reel >= MAX_FRAMES) said.push(`${MAX_FRAMES} frames is the most a drawing holds.`)
  const copy = n.own || n.last
  if (copy && !copyFits(n.lines, copy))
    said.push(`A copy would make ${n.lines + copy} lines. A drawing holds ${MAX_STROKES}.`)
  return said.length ? said.join(' ') : null
}
