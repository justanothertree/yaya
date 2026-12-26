/**
 * How the paper zooms: what a wheel, a pinch, a key and a button each do to the view.
 *
 * ⚠️ PURE, AND THAT IS THE WHOLE REASON IT IS A FILE. These rules lived inside a wheel listener in
 * PaintRoom, where the only thing that could ask them a question was a wheel. No DOM, no React and
 * no storage in here; the room does the listening and the drawing.
 */

/** the ends of the slider, one notch of a wheel, one press of + or - */
export const ZOOM = { min: 1, max: 12, notch: 1.15, press: 1.25 } as const

/** How far in, and which point of the paper (0 to 1 both ways) sits in the top-left corner. */
export type PaperView = { scale: number; x: number; y: number }

const held = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/**
 * Is this wheel a request to zoom, rather than to scroll the page?
 *
 * ⚠️ `ctrlKey` IS ALSO HOW A TRACKPAD PINCH ARRIVES, with nobody holding Ctrl: the browser sends
 * a pinch as a wheel event with the flag set. So this one line is the mouse rule and the pinch.
 */
export const wheelZooms = (e: { ctrlKey: boolean; metaKey: boolean }): boolean =>
  e.ctrlKey || e.metaKey

/**
 * ⚠️ ONLY ON THE WAY OUT. A scale of 1.0000000002 leaves Fit lit beside a readout saying 1.0×, so
 * the last step out lands on exactly 1. Doing the same on the way IN would mean a slow pinch,
 * 0.3% an event, is put back to 1 every time and can never start.
 */
const settled = (from: number, next: number) => {
  const v = held(next, ZOOM.min, ZOOM.max)
  return v < from && v < ZOOM.min * 1.005 ? ZOOM.min : v
}

/**
 * The scale after one wheel event.
 *
 * ⚠️ IT FOLLOWS THE SIZE OF THE EVENT, UP TO ONE NOTCH. It was a flat 1.15 whatever arrived,
 * which is right for a mouse and wrong for a pinch: a pinch is dozens of small events, and each
 * was worth a whole notch. Chromium sends a pinch as about -100 × ln(magnification), so
 * exp(-px / 100) is the magnification the fingers made. The cap is what keeps a mouse exactly as
 * it was: a notch is 100 or 120 px, or 3 lines in Firefox, and all three are past it.
 */
export const wheelScale = (scale: number, e: { deltaY: number; deltaMode: number }): number => {
  if (!Number.isFinite(e.deltaY) || e.deltaY === 0) return scale
  /* 1 is lines and 2 is pages; Firefox reports a mouse in lines */
  const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 800 : 1)
  return settled(scale, scale * held(Math.exp(-px / 100), 1 / ZOOM.notch, ZOOM.notch))
}

/** The scale after one press of + (1) or - (-1). */
export const pressScale = (scale: number, dir: 1 | -1): number =>
  settled(scale, dir > 0 ? scale * ZOOM.press : scale / ZOOM.press)

/**
 * The view after zooming to `next` with the paper under one point of the screen kept still.
 * `fx` and `fy` say which point, as fractions of the board.
 *
 * ⚠️ TOWARD THE POINTER, NOT THE MIDDLE. Zooming about the centre means the thing you are looking
 * at slides away as you go in, and you spend the whole time chasing it.
 *
 * The corner is held so the view never shows past the paper, which is why zooming out near an
 * edge does let go of the point: there is nothing beyond it to show.
 */
export const zoomAbout = (v: PaperView, fx: number, fy: number, next: number): PaperView => {
  const room = 1 - 1 / next
  const corner = (at: number, f: number) => {
    /* at the same scale nothing moves, not even by a rounding error */
    const to = next === v.scale ? at : at + held(f, 0, 1) / v.scale - held(f, 0, 1) / next
    return held(to, 0, room)
  }
  return { scale: next, x: corner(v.x, fx), y: corner(v.y, fy) }
}

/**
 * Which way a key zooms: 1 in, -1 out, 0 for a key that is nothing to do with it.
 *
 * ⚠️ `=` COUNTS AS + BECAUSE IT IS THE SAME KEY. On most keyboards + is Shift and =, and nobody
 * thinks of it as a chord. ⚠️ AND NEVER WITH Ctrl, Cmd OR Alt: those are the browser's own page
 * zoom, which this room has no business taking.
 */
export const zoomKey = (e: {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
}): 1 | -1 | 0 => {
  if (e.ctrlKey || e.metaKey || e.altKey) return 0
  if (e.key === '+' || e.key === '=') return 1
  if (e.key === '-' || e.key === '_') return -1
  return 0
}

/**
 * What the paper says the first time somebody scrolls over it.
 *
 * Both keys are named, as the map maker's own line does, so nothing here guesses the computer.
 */
export const WHEEL_HINT = 'Hold Ctrl (or ⌘) and scroll to zoom. + and - work too.'

/** Once a visit, and never again on a device where somebody has zoomed the new way. */
export const wheelHintDue = (s: { learned: boolean; shownThisVisit: boolean }): boolean =>
  !s.learned && !s.shownThisVisit
