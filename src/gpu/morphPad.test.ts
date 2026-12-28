import { describe, expect, it } from 'vitest'
import { MAX_STROKES, PRESETS, padPixel, padPoint, sample, type Pt, type Stroke } from './morph'
import {
  HISTORY,
  MIN_STEP,
  addStrokes,
  canUndo,
  clearPad,
  mirrorPoint,
  mirrorStroke,
  onAxis,
  padLabel,
  padOf,
  penDown,
  penInk,
  penLift,
  penMove,
  penUp,
  roomIn,
  setStrokes,
  swapPads,
  undo,
  withMirror,
  type Pens,
} from './morphPad'

/* strokes that differ in every field, so a mix-up between two of them cannot pass for a match */
const stroke = (k: number): Stroke => ({
  points: [
    [-0.9 + k * 0.013, 0.1 * (k % 7)],
    [0.3 - k * 0.007, -0.45],
  ],
  radius: 0.011 + k * 0.001,
})

describe('a pad’s history', () => {
  it('adds a stroke, and Undo takes it back', () => {
    const pad = addStrokes(addStrokes(padOf(), [stroke(1)]), [stroke(2)])
    expect(pad.strokes).toEqual([stroke(1), stroke(2)])
    expect(undo(pad).strokes).toEqual([stroke(1)])
    expect(undo(undo(pad)).strokes).toEqual([])
    expect(canUndo(undo(undo(pad)))).toBe(false)
  })

  it('takes back a Clear: Undo after Clear brings the drawing back', () => {
    const drawn = addStrokes(addStrokes(padOf(), [stroke(3)]), [stroke(4)])
    const cleared = clearPad(drawn)
    expect(cleared.strokes).toEqual([])
    expect(undo(cleared).strokes).toBe(drawn.strokes)
    /* and the history behind it is the one it had before */
    expect(undo(undo(cleared)).strokes).toEqual([stroke(3)])
  })

  it('makes no change of clearing an empty pad, so Undo is never a press that does nothing', () => {
    const empty = padOf()
    expect(clearPad(empty)).toBe(empty)
    const once = clearPad(addStrokes(padOf(), [stroke(5)]))
    expect(clearPad(once)).toBe(once)
  })

  it('takes back a preset, with the drawing it replaced exactly as it was', () => {
    const mine = addStrokes(addStrokes(padOf(), [stroke(6)]), [stroke(7)])
    const preset = setStrokes(mine, PRESETS.circle)
    expect(preset.strokes).toBe(PRESETS.circle)
    expect(undo(preset).strokes).toBe(mine.strokes)
    expect(undo(preset).strokes).toEqual([stroke(6), stroke(7)])
  })

  it('counts the same preset pressed twice as one change', () => {
    const once = setStrokes(padOf(), PRESETS.star)
    expect(setStrokes(once, PRESETS.star)).toBe(once)
    expect(undo(once).strokes).toEqual([])
  })

  it('opens on a drawing with nothing to undo', () => {
    const pad = padOf(PRESETS.square)
    expect(pad.strokes).toBe(PRESETS.square)
    expect(canUndo(pad)).toBe(false)
  })

  it(`remembers the last ${HISTORY} changes and no more`, () => {
    let pad = padOf()
    for (let k = 0; k < 60; k++) pad = addStrokes(pad, [stroke(k)])
    expect(pad.strokes).toHaveLength(60)
    expect(pad.past).toHaveLength(HISTORY)
    for (let k = 0; k < HISTORY; k++) pad = undo(pad)
    /* fifty taken back; the first ten are older than anything it remembers */
    expect(pad.strokes).toEqual(Array.from({ length: 10 }, (_, k) => stroke(k)))
    expect(canUndo(pad)).toBe(false)
    expect(undo(pad)).toBe(pad)
  })

  it('swaps the two pads as one change on each, which each pad’s Undo takes back', () => {
    const a = addStrokes(padOf(), [stroke(8)])
    const b = setStrokes(padOf(), PRESETS.heart)
    const [a2, b2] = swapPads(a, b)
    expect(a2.strokes).toBe(PRESETS.heart)
    expect(b2.strokes).toBe(a.strokes)
    expect(undo(a2).strokes).toBe(a.strokes)
    expect(undo(b2).strokes).toBe(PRESETS.heart)
  })

  it('refuses a stroke with no points, and a stroke past what the morph can show', () => {
    const none = padOf()
    expect(addStrokes(none, [{ points: [], radius: 0.04 }])).toBe(none)
    let pad = padOf()
    for (let k = 0; k < MAX_STROKES; k++) pad = addStrokes(pad, [stroke(k)])
    expect(roomIn(pad)).toBe(0)
    expect(addStrokes(pad, [stroke(999)])).toBe(pad)
    /* everything it holds is still drawn: as many strokes as the sampled drawing has */
    expect(sample(pad.strokes).strokes).toBe(MAX_STROKES)
  })
})

describe('naming a pad to somebody who cannot see it', () => {
  it('says which shape and how much is drawn on it', () => {
    expect(padLabel('Shape A', 0)).toBe('Shape A, empty')
    expect(padLabel('Shape A', 1)).toBe('Shape A, 1 stroke')
    expect(padLabel('Shape B', 3)).toBe('Shape B, 3 strokes')
    expect(padLabel('Shape B', MAX_STROKES)).toBe(`Shape B, ${MAX_STROKES} strokes, full`)
  })
})

describe('pens', () => {
  it('keeps one pen per pointer: two fingers draw two strokes, never a line between', () => {
    const pens: Pens = new Map()
    penDown(pens, 1, [-0.5, -0.5], 0.04)
    penDown(pens, 7, [0.5, 0.5], 0.02)
    for (let i = 1; i <= 5; i++) {
      penMove(pens, 1, [-0.5 + i * 0.05, -0.5])
      penMove(pens, 7, [0.5, 0.5 - i * 0.05])
    }
    const one = penUp(pens, 1)!
    const two = penUp(pens, 7)!
    expect(one.radius).toBe(0.04)
    expect(two.radius).toBe(0.02)
    /* each stroke stays on its own line: no point of either strays to the other finger */
    expect(one.points.every(([, y]) => y === -0.5)).toBe(true)
    expect(two.points.every(([x]) => x === 0.5)).toBe(true)
    expect(one.points).toHaveLength(6)
    expect(two.points).toHaveLength(6)
    expect(pens.size).toBe(0)
  })

  it('hands back nothing for a pointer that never pressed here', () => {
    const pens: Pens = new Map()
    expect(penMove(pens, 3, [0, 0])).toBe(false)
    expect(penUp(pens, 3)).toBeNull()
  })

  it('makes a tap a one-point stroke — a dot', () => {
    const pens: Pens = new Map()
    penDown(pens, 2, [0.25, 0.75], 0.075)
    expect(penUp(pens, 2)).toEqual({ points: [[0.25, 0.75]], radius: 0.075 })
  })

  it('skips steps too small to add anything, and keeps the ones that do', () => {
    const pens: Pens = new Map()
    penDown(pens, 1, [0, 0], 0.04)
    expect(penMove(pens, 1, [MIN_STEP / 2, 0])).toBe(false)
    expect(penMove(pens, 1, [MIN_STEP * 1.5, 0])).toBe(true)
    expect(penUp(pens, 1)!.points).toEqual([
      [0, 0],
      [MIN_STEP * 1.5, 0],
    ] satisfies Pt[])
  })
})

/* ---------------------------------------------------------------------------- mirror -- */

describe('a stroke drawn with Mirror on', () => {
  /* a pad's own pixels, as the pointer gives them: a 188 px pad, the size of one at 375 */
  const W = 188

  it('lands its reflection where a mirror down the pad’s middle puts it, the pen as wide', () => {
    /* pixels picked off-centre, at the edges and at fractions, none of them symmetric */
    const drawn: [number, number][] = [
      [3, 170],
      [40.5, 12],
      [93, 93],
      [150.25, 61],
      [188, 0],
    ]
    const s: Stroke = { points: drawn.map(([x, y]) => padPoint(x, y, W, W)), radius: 0.075 }
    const was = s.points.map((p) => [...p])
    const m = mirrorStroke(s)
    expect(m.radius).toBe(0.075)
    expect(m.points).toHaveLength(drawn.length)
    /* measured in the pad's pixels, which share no sum with the reflection: a spot x px from the
       left edge lands x px from the right one, at the same height */
    m.points.forEach((p, i) => {
      const [x, y] = padPixel(p, W, W)
      expect(x).toBeCloseTo(W - drawn[i][0], 9)
      expect(y).toBeCloseTo(drawn[i][1], 9)
    })
    /* and the stroke drawn is left as it was */
    expect(s.points).toEqual(was)
  })

  it('comes back to the very stroke when reflected twice', () => {
    for (let k = 1; k < 12; k++) {
      const s = stroke(k)
      expect(mirrorStroke(mirrorStroke(s))).toEqual(s)
    }
    expect(mirrorPoint(mirrorPoint([-0.37, 0.81]))).toEqual([-0.37, 0.81])
  })

  it('leaves the stroke and its reflection as two strokes, which one Undo takes back together', () => {
    const before = addStrokes(padOf(), [stroke(9)])
    const s = stroke(4)
    const both = withMirror(s)
    expect(both).toEqual([s, mirrorStroke(s)])
    const pad = addStrokes(before, both)
    expect(pad.strokes).toEqual([stroke(9), s, mirrorStroke(s)])
    /* one change: one press of Undo, and the pad is as it was before the stroke, history and all */
    expect(undo(pad).strokes).toBe(before.strokes)
    expect(undo(undo(pad)).strokes).toEqual([])
  })

  it('keeps a stroke on the middle line once, since its reflection is the same ink', () => {
    /* a vertical line exactly on the line, and one within half a pen step of it all the way */
    const on: Stroke = { points: [0, 1, 2, 3].map((k): Pt => [0, -0.5 + k * 0.3]), radius: 0.04 }
    const near: Stroke = {
      points: [0, 1, 2, 3].map((k): Pt => [(k % 2 ? 0.49 : -0.49) * MIN_STEP, -0.5 + k * 0.3]),
      radius: 0.02,
    }
    const tap: Stroke = { points: [[0, 0.62]], radius: 0.075 }
    for (const s of [on, near, tap]) {
      expect(onAxis(s)).toBe(true)
      expect(withMirror(s)).toEqual([s])
    }
    /* still reflected, point by point: on the line, a reflection moves nothing */
    for (const [i, p] of mirrorStroke(on).points.entries()) expect(p).toEqual(on.points[i])
    /* a pen step off the line is ink of its own, and is mirrored: so is a stroke that only
       touches the line, or crosses it */
    const off: Stroke = { points: on.points.map(([, y]): Pt => [MIN_STEP, y]), radius: 0.04 }
    const touches: Stroke = {
      points: [
        [0, 0],
        [0.3, 0.2],
      ],
      radius: 0.04,
    }
    const crosses: Stroke = {
      points: [
        [-0.2, 0.1],
        [0.45, 0.1],
      ],
      radius: 0.04,
    }
    for (const s of [off, touches, crosses]) {
      expect(onAxis(s)).toBe(false)
      expect(withMirror(s)).toHaveLength(2)
    }
  })

  it('refuses both halves when there is room for only one, never keeping half', () => {
    let pad = padOf()
    for (let k = 0; k < MAX_STROKES - 1; k++) pad = addStrokes(pad, [stroke(k)])
    expect(roomIn(pad)).toBe(1)
    const both = withMirror(stroke(500))
    expect(addStrokes(pad, both)).toBe(pad)
    /* the stroke alone still fits, and then nothing does */
    const one = addStrokes(pad, [stroke(500)])
    expect(one.strokes).toHaveLength(MAX_STROKES)
    expect(roomIn(one)).toBe(0)
    expect(addStrokes(one, [stroke(501)])).toBe(one)
  })

  it('leaves out a stroke with no points, and makes no change of nothing', () => {
    const pad = addStrokes(padOf(), [stroke(2)])
    expect(addStrokes(pad, [])).toBe(pad)
    expect(addStrokes(pad, [{ points: [], radius: 0.04 }])).toBe(pad)
    const kept = addStrokes(pad, [{ points: [], radius: 0.04 }, stroke(3)])
    expect(kept.strokes).toEqual([stroke(2), stroke(3)])
  })
})

describe('a mirrored pen', () => {
  it('paints its reflection as it goes, and leaves both when it lifts', () => {
    const pens: Pens = new Map()
    penDown(pens, 1, [-0.6, 0.2], 0.02, true)
    penMove(pens, 1, [-0.4, 0.3])
    penMove(pens, 1, [-0.25, -0.1])
    const [drawn, reflected] = penInk(pens.get(1)!)
    expect(drawn.points).toEqual([
      [-0.6, 0.2],
      [-0.4, 0.3],
      [-0.25, -0.1],
    ])
    expect(reflected).toEqual(mirrorStroke(drawn))
    expect(penLift(pens, 1)).toEqual([drawn, mirrorStroke(drawn)])
    expect(pens.size).toBe(0)
  })

  it('gives each finger its own mirror, and a pen without one only its stroke', () => {
    const pens: Pens = new Map()
    penDown(pens, 1, [-0.7, -0.7], 0.04, true)
    penDown(pens, 4, [0.5, 0.6], 0.075, true)
    penDown(pens, 9, [0.1, -0.3], 0.02)
    for (let i = 1; i <= 3; i++) {
      penMove(pens, 1, [-0.7 + i * 0.1, -0.7])
      penMove(pens, 4, [0.5, 0.6 - i * 0.1])
      penMove(pens, 9, [0.1 + i * 0.1, -0.3])
    }
    expect(penInk(pens.get(9)!)).toHaveLength(1)
    const one = penLift(pens, 1)!
    const four = penLift(pens, 4)!
    const nine = penLift(pens, 9)!
    expect(one.map((s) => s.radius)).toEqual([0.04, 0.04])
    expect(four.map((s) => s.radius)).toEqual([0.075, 0.075])
    /* each reflection is its own finger's: no point of one lands on the other's line */
    expect(one[1].points.every(([, y]) => y === -0.7)).toBe(true)
    expect(four[1].points.every(([x]) => x === -0.5)).toBe(true)
    expect(nine).toHaveLength(1)
    expect(nine[0].radius).toBe(0.02)
  })

  it('keeps mirroring to the lift if Mirror goes off with the finger down, as it painted', () => {
    const pens: Pens = new Map()
    penDown(pens, 1, [0.3, 0.3], 0.04, true)
    penMove(pens, 1, [0.5, 0.5])
    /* nothing here knows about the switch: the pen decided at the press */
    expect(penLift(pens, 1)).toHaveLength(2)
    expect(penLift(pens, 1)).toBeNull()
  })
})
