import { describe, expect, it } from 'vitest'
import { PRESETS, pairsOf, type Stroke } from './morph'
import { MAX_KEYS } from './morphClock'
import {
  addKey,
  applyRun,
  keyName,
  moveKey,
  putBack,
  removeKey,
  reverseKeys,
  reverseRemoved,
  tintAt,
  type Key,
  type Removed,
} from './morphKeys'
import { addStrokes, clearPad, padOf, undo } from './morphPad'
import { PALETTE, mixTint, swatch } from './morphTint'

/* strokes that differ in every field, so a mix-up between two of them cannot pass for a match */
const stroke = (k: number): Stroke => ({
  points: [
    [-0.8 + k * 0.017, 0.05 * (k % 5)],
    [0.4 - k * 0.011, -0.35],
  ],
  radius: 0.013 + k * 0.002,
})

/**
 * ⚠️ NO FIELD ON ITS DEFAULT: every keyframe has a drawing, an Undo history behind it, a tint
 * that is not the first swatch, and an id that is not its place — so an operation that rebuilds a
 * keyframe and forgets any one of those cannot pass for one that moved it whole.
 */
function keysOf(count: number): Key[] {
  return Array.from({ length: count }, (_, i) => {
    let pad = padOf([stroke(i * 3)])
    pad = addStrokes(pad, [stroke(i * 3 + 1)])
    pad = addStrokes(pad, [stroke(i * 3 + 2)])
    return { id: 40 + i * 7, pad, tint: (i * 3 + 2) % PALETTE.length }
  })
}
const ids = (keys: readonly Key[]) => keys.map((k) => k.id)

describe('the keyframes, by place', () => {
  it('are named by where they stand, A first', () => {
    expect([0, 1, 2, 7].map(keyName)).toEqual(['Shape A', 'Shape B', 'Shape C', 'Shape H'])
  })

  it('add an empty pad after the last, in the swatch after the last one’s, up to eight', () => {
    const keys = keysOf(3)
    const more = addKey(keys, 99)
    expect(more).toHaveLength(4)
    expect(more.slice(0, 3)).toEqual(keys)
    const added = more[3]
    expect(added.id).toBe(99)
    expect(added.pad.strokes).toEqual([])
    expect(added.pad.past).toEqual([])
    expect(added.tint).toBe((keys[2].tint + 1) % PALETTE.length)
    /* eight is the most: a ninth is refused, the list as it was */
    const full = keysOf(MAX_KEYS)
    expect(addKey(full, 100)).toBe(full)
  })

  it('move one place, taking the drawing, its whole Undo history and its tint along', () => {
    const keys = keysOf(4)
    const later = moveKey(keys, 1, 1)
    expect(ids(later)).toEqual([40, 54, 47, 61])
    /* the very keyframe, not a copy of some of it */
    expect(later[2]).toBe(keys[1])
    /* and its Undo still takes back its own last stroke, from its new place */
    expect(undo(later[2].pad).strokes).toEqual([stroke(3), stroke(4)])
    expect(ids(moveKey(keys, 2, -1))).toEqual([40, 54, 47, 61])
    /* the ends are walls */
    expect(moveKey(keys, 0, -1)).toBe(keys)
    expect(moveKey(keys, 3, 1)).toBe(keys)
  })

  it('take one out and put it back exactly where it was, drawing, history, tint and all', () => {
    const keys = keysOf(5)
    const out = removeKey(keys, 2)!
    expect(ids(out.keys)).toEqual([40, 47, 61, 68])
    expect(out.removed).toEqual({ key: keys[2], at: 2 })
    const back = putBack(out.keys, out.removed)
    expect(back).toEqual(keys)
    expect(back[2]).toBe(keys[2])
    /* the last one goes back last */
    const last = removeKey(keys, 4)!
    expect(putBack(last.keys, last.removed)).toEqual(keys)
  })

  it('never take out one of the last two', () => {
    const two = keysOf(2)
    expect(removeKey(two, 0)).toBeNull()
    expect(removeKey(two, 1)).toBeNull()
  })
})

describe('a preset run', () => {
  const run = [PRESETS.circle, PRESETS.square, PRESETS.star]
  let next = 500
  const newId = () => next++

  it('sets the drawings from A on, and leaves every keyframe it does not use as it was', () => {
    const keys = keysOf(5)
    const set = applyRun(keys, run, newId)
    expect(set).toHaveLength(5)
    expect(set.map((k) => k.pad.strokes)).toEqual([
      ...run,
      keys[3].pad.strokes,
      keys[4].pad.strokes,
    ])
    expect(set[3]).toBe(keys[3])
    expect(set[4]).toBe(keys[4])
    /* each pad it changed keeps its id and tint, and can take the change back with its own Undo */
    for (let i = 0; i < 3; i++) {
      expect([set[i].id, set[i].tint]).toEqual([keys[i].id, keys[i].tint])
      expect(undo(set[i].pad).strokes).toEqual(keys[i].pad.strokes)
      expect(set[i].pad.past.slice(0, -1)).toEqual(keys[i].pad.past)
    }
  })

  it('adds keyframes it needs after the last, each in the next swatch, its Undo an empty pad', () => {
    const keys = keysOf(2)
    const set = applyRun(keys, run, newId)
    expect(set).toHaveLength(3)
    expect(set[2].pad.strokes).toBe(PRESETS.star)
    expect(set[2].tint).toBe((keys[1].tint + 1) % PALETTE.length)
    expect(undo(set[2].pad).strokes).toEqual([])
    expect(set[2].id).not.toBe(set[1].id)
  })

  it('is no change at all on a pad that already holds that drawing', () => {
    const keys = applyRun(keysOf(3), run, newId)
    const again = applyRun(keys, run, newId)
    for (let i = 0; i < 3; i++) expect(again[i]).toBe(keys[i])
  })
})

describe('reversing the order', () => {
  it('turns the drawings and their tints round, each pad able to take back its own part', () => {
    const keys = keysOf(3)
    const back = reverseKeys(keys)
    expect(back.map((k) => k.pad.strokes)).toEqual([...keys].reverse().map((k) => k.pad.strokes))
    expect(back.map((k) => k.tint)).toEqual([...keys].reverse().map((k) => k.tint))
    /* the pads stay where they are — ids and histories — with one change each to undo */
    expect(ids(back)).toEqual(ids(keys))
    expect(undo(back[0].pad).strokes).toEqual(keys[0].pad.strokes)
    expect(undo(back[2].pad).strokes).toEqual(keys[2].pad.strokes)
    /* the middle of an odd number swaps with itself: no change, nothing to undo for it */
    expect(back[1]).toBe(keys[1])
  })

  it('turns the places of keyframes waiting to be put back round with them', () => {
    /* what stands where: the drawing and its tint, which is what reverseKeys moves */
    const look = (keys: readonly Key[]) => keys.map((k) => [k.pad.strokes, k.tint])
    const allBack = (keys: readonly Key[], waiting: readonly Removed[]) =>
      waiting.reduceRight((ks, r) => putBack(ks, r), keys)
    let tried = 0
    /* every way of taking one, two or three keyframes out of three to eight — with a new
       keyframe drawn in between, or not — then Reverse, then putting them all back: the order
       must be the turned round order of putting them back without Reverse */
    for (let count = 3; count <= MAX_KEYS; count++) {
      const walk = (keys: readonly Key[], waiting: readonly Removed[], added: boolean) => {
        if (waiting.length > 0) {
          const turned = allBack(reverseKeys(keys), reverseRemoved(waiting, keys.length))
          expect(look(turned)).toEqual(look(allBack(keys, waiting)).reverse())
          tried++
        }
        if (waiting.length === 3) return
        for (let i = 0; i < keys.length; i++) {
          const out = removeKey(keys, i)
          if (out) walk(out.keys, [...waiting, out.removed], added)
        }
        /* a drawing added after the first removal, its own ink and tint, so it cannot pass for
           anything else */
        if (!added && waiting.length === 1 && keys.length < MAX_KEYS) {
          const fresh: Key = { id: 900 + tried, pad: padOf([stroke(60 + tried)]), tint: 5 }
          walk([...keys, fresh], waiting, true)
        }
      }
      walk(keysOf(count), [], false)
    }
    expect(tried).toBeGreaterThan(1000)
  })

  it('is a swap of two', () => {
    const keys = keysOf(2)
    const [a, b] = reverseKeys(keys)
    expect([a.pad.strokes, b.pad.strokes]).toEqual([keys[1].pad.strokes, keys[0].pad.strokes])
    expect([a.tint, b.tint]).toEqual([keys[1].tint, keys[0].tint])
  })
})

describe('the tint on show', () => {
  const at = (keys: readonly Key[], step: number, t: number) =>
    tintAt(keys, pairsOf(keys.map((k) => k.pad.strokes)), step, t)

  it('is each keyframe’s own tint on its own frame, and a blend between', () => {
    const keys = keysOf(3)
    const [a, b, c] = keys.map((k) => swatch(k.tint))
    /* the three tints differ, or "exact at each end" says nothing */
    expect(new Set([a, b, c].map(String)).size).toBe(3)
    expect(at(keys, 0, 0)).toEqual(a)
    expect(at(keys, 0, 1)).toEqual(b)
    expect(at(keys, 1, 0)).toEqual(b)
    expect(at(keys, 1, 1)).toEqual(c)
    expect(at(keys, 1, 0.5)).toEqual(mixTint(b, c, 0.5))
    expect(at(keys, 0, 0.25)).toEqual(mixTint(a, b, 0.25))
  })

  it('stays the drawing’s own where the pad beside it is empty, as its ink does', () => {
    const keys = keysOf(3).map((k, i) => (i === 1 ? { ...k, pad: clearPad(k.pad) } : k))
    const [a, , c] = keys.map((k) => swatch(k.tint))
    /* A fades out in place in A's colour, and C fades in in C's: an empty pad has no colour on
       the stage, because it has no ink there */
    for (const t of [0, 0.3, 0.7, 1]) {
      expect(at(keys, 0, t), `A at ${t}`).toEqual(a)
      expect(at(keys, 1, t), `C at ${t}`).toEqual(c)
    }
  })
})
