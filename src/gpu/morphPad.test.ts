import { describe, expect, it } from 'vitest'
import { MAX_STROKES, PRESETS, sample, type Pt, type Stroke } from './morph'
import {
  HISTORY,
  MIN_STEP,
  addStroke,
  canUndo,
  clearPad,
  isFull,
  padLabel,
  padOf,
  penDown,
  penMove,
  penUp,
  setStrokes,
  swapPads,
  undo,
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
    const pad = addStroke(addStroke(padOf(), stroke(1)), stroke(2))
    expect(pad.strokes).toEqual([stroke(1), stroke(2)])
    expect(undo(pad).strokes).toEqual([stroke(1)])
    expect(undo(undo(pad)).strokes).toEqual([])
    expect(canUndo(undo(undo(pad)))).toBe(false)
  })

  it('takes back a Clear: Undo after Clear brings the drawing back', () => {
    const drawn = addStroke(addStroke(padOf(), stroke(3)), stroke(4))
    const cleared = clearPad(drawn)
    expect(cleared.strokes).toEqual([])
    expect(undo(cleared).strokes).toBe(drawn.strokes)
    /* and the history behind it is the one it had before */
    expect(undo(undo(cleared)).strokes).toEqual([stroke(3)])
  })

  it('makes no change of clearing an empty pad, so Undo is never a press that does nothing', () => {
    const empty = padOf()
    expect(clearPad(empty)).toBe(empty)
    const once = clearPad(addStroke(padOf(), stroke(5)))
    expect(clearPad(once)).toBe(once)
  })

  it('takes back a preset, with the drawing it replaced exactly as it was', () => {
    const mine = addStroke(addStroke(padOf(), stroke(6)), stroke(7))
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
    for (let k = 0; k < 60; k++) pad = addStroke(pad, stroke(k))
    expect(pad.strokes).toHaveLength(60)
    expect(pad.past).toHaveLength(HISTORY)
    for (let k = 0; k < HISTORY; k++) pad = undo(pad)
    /* fifty taken back; the first ten are older than anything it remembers */
    expect(pad.strokes).toEqual(Array.from({ length: 10 }, (_, k) => stroke(k)))
    expect(canUndo(pad)).toBe(false)
    expect(undo(pad)).toBe(pad)
  })

  it('swaps the two pads as one change on each, which each pad’s Undo takes back', () => {
    const a = addStroke(padOf(), stroke(8))
    const b = setStrokes(padOf(), PRESETS.heart)
    const [a2, b2] = swapPads(a, b)
    expect(a2.strokes).toBe(PRESETS.heart)
    expect(b2.strokes).toBe(a.strokes)
    expect(undo(a2).strokes).toBe(a.strokes)
    expect(undo(b2).strokes).toBe(PRESETS.heart)
  })

  it('refuses a stroke with no points, and a stroke past what the morph can show', () => {
    const none = padOf()
    expect(addStroke(none, { points: [], radius: 0.04 })).toBe(none)
    let pad = padOf()
    for (let k = 0; k < MAX_STROKES; k++) pad = addStroke(pad, stroke(k))
    expect(isFull(pad)).toBe(true)
    expect(addStroke(pad, stroke(999))).toBe(pad)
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
