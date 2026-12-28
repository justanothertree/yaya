/**
 * A morph pad's drawing, and its undo. Pure, so morphPad.test.ts can draw, clear and undo without a
 * canvas. The drawing lives in React state rather than in the engine, which is what lets it
 * survive the stage's Try again: that remounts the GPU half and nothing here.
 */
import { MAX_STROKES, type Drawing, type Pt, type Stroke } from './morph'

/** how many changes Undo can take back */
export const HISTORY = 50

/**
 * A drawing and the drawings it replaced, newest last.
 *
 * ⚠️ UNDO TAKES BACK A CHANGE, NOT A STROKE. A stroke, a Clear, a preset and a swap are each one
 * change, so Undo after Clear brings the drawing back — the button a person reaches for the moment
 * Clear turns out to be a mistake. Each entry is the whole previous drawing, which costs nothing:
 * strokes are never changed once drawn, so every entry shares them with the next.
 */
export type Pad = { strokes: Drawing; past: readonly Drawing[] }

/** a pad holding `strokes`, with nothing to undo — how the toy opens */
export const padOf = (strokes: Drawing = []): Pad => ({ strokes, past: [] })

const change = (pad: Pad, strokes: Drawing): Pad => ({
  strokes,
  past: [...pad.past, pad.strokes].slice(-HISTORY),
})

/**
 * One more stroke — unless it has no points, or the pad is full. ⚠️ FULL IS REFUSED, NOT TRIMMED:
 * a pad cut into POINTS points cannot show more than MAX_STROKES strokes, and quietly dropping
 * the first would change a drawing nobody touched. `isFull` lets the demo say so.
 */
export function addStroke(pad: Pad, stroke: Stroke): Pad {
  if (stroke.points.length === 0 || isFull(pad)) return pad
  return change(pad, [...pad.strokes, stroke])
}

export const isFull = (pad: Pad) => pad.strokes.length >= MAX_STROKES

/** an empty pad stays as it is: a Clear of nothing would leave an Undo that does nothing */
export const clearPad = (pad: Pad): Pad => (pad.strokes.length ? change(pad, []) : pad)

/** the whole drawing at once — a preset, or the other pad's in a swap. The same drawing again
 *  (the same preset pressed twice) is no change, for the same reason as clearing nothing. */
export const setStrokes = (pad: Pad, strokes: Drawing): Pad =>
  strokes === pad.strokes ? pad : change(pad, strokes)

export function undo(pad: Pad): Pad {
  if (pad.past.length === 0) return pad
  return { strokes: pad.past[pad.past.length - 1], past: pad.past.slice(0, -1) }
}

export const canUndo = (pad: Pad) => pad.past.length > 0

/** A and B change places, one change on each pad, so each pad's Undo takes back its own half. */
export const swapPads = (a: Pad, b: Pad): [Pad, Pad] => [
  setStrokes(a, b.strokes),
  setStrokes(b, a.strokes),
]

/** how a pad is named to somebody who cannot see it: which shape, and how much is drawn */
export function padLabel(name: string, strokes: number): string {
  if (strokes === 0) return `${name}, empty`
  const count = `${strokes} stroke${strokes === 1 ? '' : 's'}`
  return strokes >= MAX_STROKES ? `${name}, ${count}, full` : `${name}, ${count}`
}

/* ------------------------------------------------------------------------------ pens -- */

/**
 * The strokes being drawn right now, one per pointer.
 *
 * ⚠️ ONE PEN PER POINTER ID, the Kaleidoscope's lesson: with a single "last point", a second finger
 * on the pad drew a line across the gap to the first. Each pointer keeps its own path, and lifting
 * it hands back that path alone.
 */
export type Pen = { points: Pt[]; radius: number }
export type Pens = Map<number, Pen>

/** the shortest step a pen records, in drawing units — about two-thirds of a pixel on the
 *  smallest pad, so a slow hand does not pile up points that add nothing */
export const MIN_STEP = 0.01

/** a press: a pen with one point, which lifted where it is is a dot */
export function penDown(pens: Pens, id: number, p: Pt, radius: number) {
  pens.set(id, { points: [p], radius })
}

/** the pointer moved; whether its pen recorded a point (and so whether there is new ink to show) */
export function penMove(pens: Pens, id: number, p: Pt): boolean {
  const pen = pens.get(id)
  if (!pen) return false
  const last = pen.points[pen.points.length - 1]
  if (Math.hypot(p[0] - last[0], p[1] - last[1]) < MIN_STEP) return false
  pen.points.push(p)
  return true
}

/** the pointer lifted: its stroke, ready for `addStroke` — or null if it was never down here */
export function penUp(pens: Pens, id: number): Stroke | null {
  const pen = pens.get(id)
  if (!pen) return null
  pens.delete(id)
  return { points: pen.points, radius: pen.radius }
}
