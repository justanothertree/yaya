import { describe, expect, it } from 'vitest'
import { applyLayerOp, readLayerOp, reelOps, type LayerOp, type Stack } from './layerOps'
import type { Stroke } from './strokes'

/**
 * Changing the stack of layers and the reel, asked of one page with something in every field.
 *
 * ⚠️ BOTH ENDS OF "DRAW TOGETHER" RUN THIS SAME FUNCTION, so what it does to a page is what happens
 * to two people's pictures. The mistakes to catch are quiet ones: a field that is not mentioned and
 * comes back empty, and a list kept by number that stayed where it was while everything it was
 * about moved along.
 */

const on = (l: number, f: number | undefined, id: string): Stroke => ({
  t: 'brush',
  c: '#336699',
  a: 0.5,
  w: 0.02,
  k: 2,
  e: 1,
  l,
  id,
  p: [0.1, 0.2, 0.3, 0.4],
  ...(f === undefined ? {} : { f }),
})

/** five frames, four layers, layer 1 a guide; frame 4 (index 3) is "down" and held */
const full = (): Stack => ({
  strokes: [
    on(0, undefined, 'me:1'),
    on(1, 0, 'me:2'),
    on(2, 1, 'me:3'),
    on(3, 2, 'me:4'),
    on(2, 3, 'me:5'),
    on(3, 4, 'me:6'),
  ],
  names: ['ground', 'sketch', 'arm', 'sword'],
  hidden: [3],
  layer: 2,
  guides: [1],
  holds: { '1': 2, '3': 5 },
  poses: { '3': 'down', '4': 'tell' },
})
const LAYERS = 4
const press = (op: LayerOp, s = full()) => applyLayerOp(s, op, LAYERS)
const ids = (s: Stack, f: number) => s.strokes.filter((k) => k.f === f).map((k) => k.id)

describe('a change to one thing leaves the rest of the page alone', () => {
  it('no op that is about something else loses the guides, the holds or the poses', () => {
    const others: LayerOp[] = [
      { k: 'add', name: 'cape' },
      { k: 'name', i: 0, name: 'grass' },
      { k: 'hide', i: 0, on: true },
      { k: 'hold', i: 2, f: null },
      { k: 'style', ids: ['me:3'], c: '#000000' },
      { k: 'xform', ids: ['me:3'], m: [1, 0, 0, 1, 0.1, 0] },
    ]
    for (const op of others) {
      const s = press(op)
      expect(s, op.k).not.toEqual(full())
      expect({ guides: s.guides, holds: s.holds, poses: s.poses }, op.k).toEqual({
        guides: [1],
        holds: { '1': 2, '3': 5 },
        poses: { '3': 'down', '4': 'tell' },
      })
    }
  })

  it('and moving, deleting or pouring a layer keeps the holds and the poses', () => {
    for (const op of [
      { k: 'move', i: 2, to: 3 },
      { k: 'remove', i: 3 },
      { k: 'merge', i: 3, into: 2 },
    ] as LayerOp[]) {
      const s = press(op)
      expect(s.holds, op.k).toEqual({ '1': 2, '3': 5 })
      expect(s.poses, op.k).toEqual({ '3': 'down', '4': 'tell' })
    }
  })
})

describe('taking a frame out', () => {
  it('brings the later frames down with their names and their holds', () => {
    /* frame 2 of five goes; what was frame 4 is frame 3 now, still "down" and still held */
    const s = press({ k: 'unframe', f: 1 })
    expect(ids(s, 2)).toEqual(['me:5'])
    expect(s.poses).toEqual({ '2': 'down', '3': 'tell' })
    expect(s.holds).toEqual({ '2': 5 })
    expect(s.strokes.some((k) => k.id === 'me:3')).toBe(false)
  })
})

describe('opening a frame in the middle', () => {
  it('moves the later ones along with their names and their holds, and leaves it empty', () => {
    const s = press({ k: 'gap', f: 2 })
    expect([0, 1, 2, 3, 4, 5].map((f) => ids(s, f).join())).toEqual([
      'me:2',
      'me:3',
      '',
      'me:4',
      'me:5',
      'me:6',
    ])
    expect(s.poses).toEqual({ '4': 'down', '5': 'tell' })
    expect(s.holds).toEqual({ '1': 2, '4': 5 })
    /* the background was never on a frame and is not on one now */
    expect(s.strokes[0].f).toBeUndefined()
  })

  it('and gives the new one the hold it was asked to, not the one it pushed along', () => {
    expect(press({ k: 'gap', f: 3, n: 7 }).holds).toEqual({ '1': 2, '3': 7, '4': 5 })
  })

  /* ⚠️ a sixty-first would be read back as the sixtieth, both painted on top of each other */
  it('and is refused on a full reel, the same page handed back', () => {
    const long = { ...full(), strokes: Array.from({ length: 60 }, (_, f) => on(0, f, `me:${f}`)) }
    expect(applyLayerOp(long, { k: 'gap', f: 3 }, LAYERS)).toBe(long)
    const room = { ...long, strokes: long.strokes.slice(0, 59) }
    const s = applyLayerOp(room, { k: 'gap', f: 3 }, LAYERS)
    expect(Math.max(...s.strokes.map((k) => k.f ?? 0))).toBe(59)
  })
})

describe('how long a frame stays up', () => {
  it('is set, changed and taken off', () => {
    expect(press({ k: 'ticks', f: 0, n: 4 }).holds).toEqual({ '0': 4, '1': 2, '3': 5 })
    expect(press({ k: 'ticks', f: 1, n: 24 }).holds).toEqual({ '1': 24, '3': 5 })
    expect(press({ k: 'ticks', f: 1, n: 1 }).holds).toEqual({ '3': 5 })
  })

  it('and asking for what it already is changes nothing', () => {
    const s = full()
    expect(applyLayerOp(s, { k: 'ticks', f: 1, n: 2 }, LAYERS)).toBe(s)
    expect(applyLayerOp(s, { k: 'ticks', f: 0, n: 1 }, LAYERS)).toBe(s)
  })
})

describe('guide layers', () => {
  it('switch on and off', () => {
    expect(press({ k: 'guide', i: 2, on: true }).guides).toEqual([1, 2])
    expect(press({ k: 'guide', i: 1, on: false }).guides).toEqual([])
  })

  it('and one that is already so, or could never be there, changes nothing', () => {
    const s = full()
    expect(applyLayerOp(s, { k: 'guide', i: 1, on: true }, LAYERS)).toBe(s)
    expect(applyLayerOp(s, { k: 'guide', i: 9, on: false }, LAYERS)).toBe(s)
    expect(applyLayerOp(s, { k: 'guide', i: 24, on: true }, LAYERS)).toBe(s)
  })

  /* ⚠️ undoing a Clear says "layer 2 is a guide" to a page that has just been left with one layer,
     and the sketch is behind it: a mark that was dropped is a sketch that lands as ink */
  it('and a mark for a layer that is not there yet makes it', () => {
    const bare: Stack = { strokes: [], names: [], hidden: [], layer: 0 }
    const s = applyLayerOp(bare, { k: 'guide', i: 2, on: true }, 1)
    expect([s.names, s.guides]).toEqual([['', '', ''], [2]])
  })

  it('stay with their layer when it moves, and when one below them goes', () => {
    /* the sketch swaps with the arm above it: it is the layer called "sketch" that is the guide */
    const swapped = press({ k: 'move', i: 1, to: 2 })
    expect(swapped.guides!.map((g) => swapped.names[g])).toEqual(['sketch'])
    const lower = press({ k: 'remove', i: 0 })
    expect(lower.guides!.map((g) => lower.names[g])).toEqual(['sketch'])
    const gone = press({ k: 'remove', i: 1 })
    expect(gone.guides).toEqual([])
    const poured = press({ k: 'merge', i: 0, into: 2 })
    expect(poured.guides!.map((g) => poured.names[g])).toEqual(['sketch'])
  })

  /* ⚠️ either way round publishes something: the sketch in the picture, or the picture gone */
  it('cannot be poured into the picture, nor the picture into one', () => {
    const s = full()
    expect(applyLayerOp(s, { k: 'merge', i: 1, into: 2 }, LAYERS)).toBe(s)
    expect(applyLayerOp(s, { k: 'merge', i: 2, into: 1 }, LAYERS)).toBe(s)
    const two = { ...s, guides: [1, 2] }
    expect(applyLayerOp(two, { k: 'merge', i: 1, into: 2 }, LAYERS).guides).toEqual([1])
  })
})

describe('putting a layer in the middle', () => {
  it('moves the ones above it up with everything said about them, and is a guide from the start', () => {
    const s = press({ k: 'open', i: 1, name: 'trace', guide: true })
    expect(s.names).toEqual(['ground', 'trace', 'sketch', 'arm', 'sword'])
    expect([...s.guides!].sort()).toEqual([1, 2])
    expect([s.hidden, s.layer]).toEqual([[4], 3])
    expect(s.strokes.map((k) => [k.id, k.l])).toEqual([
      ['me:1', 0],
      ['me:2', 2],
      ['me:3', 3],
      ['me:4', 4],
      ['me:5', 3],
      ['me:6', 4],
    ])
    expect([s.holds, s.poses]).toEqual([full().holds, full().poses])
  })

  it('is what takes back removing one, in one message', () => {
    const gone = press({ k: 'remove', i: 1 })
    const back = applyLayerOp(gone, { k: 'open', i: 1, name: 'sketch', guide: true }, 3)
    expect([back.names, back.guides, back.hidden]).toEqual([full().names, [1], [3]])
    expect(back.strokes).toEqual(full().strokes.filter((k) => k.l !== 1))
  })

  it('and is refused on a full stack, the same page handed back', () => {
    const s = { ...full(), names: Array.from({ length: 24 }, (_, i) => `${i}`) }
    expect(applyLayerOp(s, { k: 'open', i: 3 }, 24)).toBe(s)
  })
})

describe('the same presses on two screens', () => {
  it('end in the same page', () => {
    const presses: LayerOp[] = [
      { k: 'guide', i: 2, on: true },
      { k: 'gap', f: 1, n: 3 },
      { k: 'move', i: 1, to: 3 },
      { k: 'ticks', f: 4, n: 6 },
      { k: 'unframe', f: 0 },
      { k: 'guide', i: 3, on: false },
    ]
    /* mine is pressed; theirs arrives as text and is read back, the way it travels */
    const mine = presses.reduce((s, op) => applyLayerOp(s, op, LAYERS), full())
    const theirs = presses.reduce(
      (s, op) => applyLayerOp(s, readLayerOp(JSON.parse(JSON.stringify(op)))!, LAYERS),
      full(),
    )
    expect(theirs).toEqual(mine)
    expect(mine).not.toEqual(full())
  })
})

describe('telling the room about a step back', () => {
  const reel = (guides: number[], holds: Record<string, number>) => ({ guides, holds, poses: {} })

  it('puts a friend’s page where the undo put yours, whichever way it went', () => {
    const before = reel([1], { '0': 2, '1': 4, '2': 3 })
    const after = reel([0, 3], { '1': 4, '2': 24, '4': 5 })
    for (const [from, to] of [
      [before, after],
      [after, before],
    ]) {
      const page: Stack = { ...full(), ...from }
      const theirs = reelOps(from, to).reduce((s, op) => applyLayerOp(s, op, LAYERS), page)
      expect([[...theirs.guides!].sort(), theirs.holds]).toEqual([to.guides, to.holds])
    }
  })

  it('and says nothing about what did not change', () => {
    const same = reel([1, 2], { '1': 4 })
    expect(reelOps(same, reel([2, 1], { '1': 4 }))).toEqual([])
    expect(reelOps(same, reel([1, 2], { '1': 5 }))).toEqual([{ k: 'ticks', f: 1, n: 5 }])
    expect(reelOps(same, reel([1], { '1': 4 }))).toEqual([{ k: 'guide', i: 2, on: false }])
    /* back to one beat is something to say, and it is said as one */
    expect(reelOps(same, reel([1, 2], {}))).toEqual([{ k: 'ticks', f: 1, n: 1 }])
  })
})

describe('an op off the wire', () => {
  it('that is not one is nothing, not a guess', () => {
    for (const junk of [
      { k: 'guide', i: 24, on: true },
      { k: 'guide', i: 1 },
      { k: 'guide', i: 1, on: 1 },
      { k: 'ticks', f: 60, n: 2 },
      { k: 'ticks', f: 1, n: 0 },
      { k: 'ticks', f: 1, n: 25 },
      { k: 'ticks', f: 1.5, n: 2 },
      { k: 'gap', f: 60 },
      { k: 'gap', f: -1 },
      { k: 'gap' },
      { k: 'gap', f: 2, n: 25 },
      { k: 'gap', f: 2, n: '3' },
      { k: 'unframe', f: 60 },
      { k: 'hold', i: 1, f: 60 },
      { k: 'open', i: 24 },
      { k: 'open' },
      { k: 'open', i: 1, name: 'sketch', guide: 1 },
    ])
      expect(readLayerOp(junk), JSON.stringify(junk)).toBeNull()
    /* and the last frame there can be is a real one */
    expect(readLayerOp({ k: 'gap', f: 59 })).toEqual({ k: 'gap', f: 59 })
    expect(readLayerOp({ k: 'ticks', f: 59, n: 24 })).toEqual({ k: 'ticks', f: 59, n: 24 })
    expect(readLayerOp({ k: 'guide', i: 23, on: false })).toEqual({ k: 'guide', i: 23, on: false })
    const opened = { k: 'open', i: 23, name: 'sketch', guide: true }
    expect(readLayerOp(opened)).toEqual(opened)
  })
})
