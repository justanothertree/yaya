import { describe, expect, it } from 'vitest'
import { applyLayerOp, type LayerOp, type Stack } from './layerOps'
import { layerMark, layerSelf } from './layerMark'
import type { Stroke } from './strokes'

const line = (l: number, id: string | undefined, x: number): Stroke => ({
  t: 'marker',
  c: '#aa3377',
  a: 0.7,
  w: 0.02,
  l,
  p: [x, 0.2, 0.6, 0.8],
  ...(id ? { id } : {}),
})

/** three layers with names, and strokes on each: some of mine, some out of a file with no id */
const START: Stack = {
  strokes: [
    line(0, 'a1', 0.1),
    line(1, undefined, 0.2),
    line(1, 'b2', 0.3),
    line(1, 'a3', 0.4),
    line(2, 'c4', 0.5),
    line(2, undefined, 0.6),
  ],
  names: ['body', 'wing', 'tail'],
  hidden: [],
  layer: 1,
}
/** the picture after a friend does this to it, as the room applies it */
const after = (op: LayerOp) => applyLayerOp(START, op, 3)
const withOneMoreOn = (l: number): Stack => ({
  ...START,
  strokes: [...START.strokes, line(l, 'z9', 0.7)],
})

const mark = (s: Stack) => layerMark(s.strokes, s.names, 1)
const self = (s: Stack) => layerSelf(s.strokes, s.names, 1)

describe('whether layer 2 is still the layer the question was about', () => {
  it('is, when nothing happened to it', () => {
    expect(mark({ ...START, strokes: [...START.strokes] })).toBe(mark(START))
    /* a friend drawing somewhere else, and one looking at fewer layers */
    expect(mark(withOneMoreOn(2))).toBe(mark(START))
    expect(mark(after({ k: 'hide', i: 1, on: true }))).toBe(mark(START))
  })

  it('is not, when something else has slid into its number', () => {
    const gone = after({ k: 'remove', i: 1 })
    expect(gone.names[1]).toBe('tail')
    expect(mark(gone)).not.toBe(mark(START))
    expect(self(gone)).not.toBe(self(START))
    /* the same with no names to tell them apart, which is most drawings */
    const bare = { ...START, names: [] }
    expect(mark(applyLayerOp(bare, { k: 'remove', i: 1 }, 3))).not.toBe(mark(bare))
    expect(self(applyLayerOp(bare, { k: 'remove', i: 1 }, 3))).not.toBe(self(bare))
  })

  it('is not, when it moved, was poured into, or was called something else', () => {
    for (const op of [
      { k: 'move', i: 1, to: 2 },
      { k: 'merge', i: 0, into: 1 },
      { k: 'name', i: 1, name: 'fin' },
    ] satisfies LayerOp[]) {
      expect(mark(after(op))).not.toBe(mark(START))
    }
  })

  it('is not the layer a count was read out for, once a friend draws on it', () => {
    /* "Delete wing and the 3 strokes on it?" is about three */
    expect(mark(withOneMoreOn(1))).not.toBe(mark(START))
  })

  it('is still the layer being NAMED, though, however much is drawn on it meanwhile', () => {
    expect(self(withOneMoreOn(1))).toBe(self(START))
  })
})
