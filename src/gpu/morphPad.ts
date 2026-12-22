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
export const addStroke = (pad: Pad, stroke: Stroke): Pad => addStrokes(pad, [stroke])

/**
 * Several strokes as ONE change, which one Undo takes back: a mirrored stroke's two halves
 * (`withMirror`). Strokes with no points are left out.
 * ⚠️ ALL OR NONE: refused whole when the pad has not room for every one of them, never trimmed to
 * fit — half a mirrored stroke is a drawing nobody drew, and the pad would say nothing about it.
 */
export function addStrokes(pad: Pad, strokes: Drawing): Pad {
  const drawn = strokes.filter((s) => s.points.length > 0)
  if (drawn.length === 0 || drawn.length > roomIn(pad)) return pad
  return change(pad, [...pad.strokes, ...drawn])
}

export const isFull = (pad: Pad) => pad.strokes.length >= MAX_STROKES

/** how many more strokes the pad can take */
export const roomIn = (pad: Pad) => Math.max(0, MAX_STROKES - pad.strokes.length)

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

/* ---------------------------------------------------------------------------- mirror -- */

/**
 * A spot reflected left to right about the pad's vertical centre line: x becomes −x, y stays. The
 * line is x = 0 because drawing space is centred (morph.ts), so a reflection is one sign. `0 − x`
 * rather than `−x`, so a spot on the line stays 0 and never becomes −0.
 */
export const mirrorPoint = ([x, y]: Pt): Pt => [0 - x, y]

/** a stroke reflected about the centre line: every point, the pen's width as it was */
export const mirrorStroke = (s: Stroke): Stroke => ({
  points: s.points.map(mirrorPoint),
  radius: s.radius,
})

/**
 * Whether a stroke lies ON the centre line as far as the pen can tell: every point nearer to it
 * than half the shortest step a pen records (MIN_STEP), so its reflection is within one such step
 * of it — under a pixel on the smallest pad.
 */
export const onAxis = (s: Stroke) => s.points.every(([x]) => Math.abs(x) < MIN_STEP / 2)

/**
 * What a stroke drawn with Mirror on leaves: the stroke as drawn, and its reflection.
 *
 * ⚠️ A STROKE ON THE LINE IS KEPT ONCE: its reflection is the same ink, and a second copy of it is
 * not nothing. Melt never sees the copy — a field is the distance to the NEAREST ink, so it is the
 * same to the last bit — but Glide does. A morph turns a drawing of ONE stroke to meet the other
 * side (correspond), and two strokes are paired in the order drawn, so the copy takes that away
 * and the points travel further; each copy gets half the points; fading to an empty pad, every
 * segment of the copy lies on the original at part ink, which the filmstrip and the export stack
 * (the stage blends with max and does not); and it spends one of the pad's MAX_STROKES on nothing.
 * Measured 22 Dec 2026: docs/OPEN-DECISIONS.md, 38b.
 */
export const withMirror = (s: Stroke): Drawing => (onAxis(s) ? [s] : [s, mirrorStroke(s)])

/* ------------------------------------------------------------------------------ pens -- */

/**
 * The strokes being drawn right now, one per pointer.
 *
 * ⚠️ ONE PEN PER POINTER ID, the Kaleidoscope's lesson: with a single "last point", a second finger
 * on the pad drew a line across the gap to the first. Each pointer keeps its own path, and lifting
 * it hands back that path alone.
 */
export type Pen = {
  points: Pt[]
  radius: number
  /** drawing with Mirror on: the reflection goes as it goes, and is left with it (`penLift`) */
  mirror: boolean
}
export type Pens = Map<number, Pen>

/** the shortest step a pen records, in drawing units — about two-thirds of a pixel on the
 *  smallest pad, so a slow hand does not pile up points that add nothing */
export const MIN_STEP = 0.01

/**
 * A press: a pen with one point, which lifted where it is is a dot. ⚠️ WHETHER IT MIRRORS IS DECIDED
 * HERE AND KEPT: Mirror switched while a finger is still down changes the next stroke, so what
 * the pen painted as it went is what it leaves.
 */
export function penDown(pens: Pens, id: number, p: Pt, radius: number, mirror = false) {
  pens.set(id, { points: [p], radius, mirror })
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

/** the pointer lifted: everything its pen leaves, ready for `addStrokes` as one change — its
 *  stroke, and that stroke's reflection if it was mirroring (`withMirror`) — or null if it was
 *  never down here */
export function penLift(pens: Pens, id: number): Drawing | null {
  const mirror = pens.get(id)?.mirror ?? false
  const s = penUp(pens, id)
  return s && (mirror ? withMirror(s) : [s])
}

/** what a pen still down shows on its pad: its stroke so far, and its reflection while mirroring */
export function penInk(pen: Pen): Drawing {
  const s = { points: pen.points, radius: pen.radius }
  return pen.mirror ? [s, mirrorStroke(s)] : [s]
}
