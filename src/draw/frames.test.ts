import { describe, expect, it } from 'vitest'
import { holdOf, onFrame, readHolds, spread, stampReel, ticksOf, type Reel } from './frames'
import { frameCount, loopFrames, loopTicks, reelTicks, type Drawing, type Stroke } from './strokes'
import { WALK } from './__fixtures__/walk'

/**
 * How long a frame stays up, asked as a person watching would: what is on screen at each tick.
 *
 * ⚠️ THE ANSWERS ARE WRITTEN OUT BY HAND. Working them out here from the hold would be the same sum
 * as the code, and the mistake to catch is in the sum — a hold of three counted as three MORE than
 * the tick the frame was already getting.
 */

const s = (f: number | undefined, c = '#112233'): Stroke => ({
  t: 'brush',
  c,
  a: 1,
  w: 0.02,
  p: [0.1, 0.1, 0.2, 0.2],
  ...(f === undefined ? {} : { f }),
})

describe('what is up at each tick', () => {
  it('a frame held for three is up for three ticks, and the reel comes round again', () => {
    const ticks = ticksOf([1, 2, 3], { '1': 3 })
    const seen = Array.from({ length: 10 }, (_, n) => ticks[n % ticks.length])
    expect(seen).toEqual([1, 1, 1, 2, 3, 1, 1, 1, 2, 3])
  })

  it('and with nothing held every frame gets one tick, as it always did', () => {
    expect(ticksOf([0, 1, 2])).toEqual([0, 1, 2])
    expect(ticksOf([0, 1, 2], {})).toEqual([0, 1, 2])
  })

  it('a pose is out of the loop and its hold goes with it', () => {
    /* frames 0 to 3, 0 held for three and 2 for two, and 3 is "down" */
    expect(reelTicks(WALK)).toEqual([0, 0, 0, 1, 2, 2, 3])
    expect(loopTicks(WALK)).toEqual([0, 0, 0, 1, 2, 2])
  })

  /**
   * ⚠️ HELD IS NOT ANIMATED. A creature with one drawn frame and one pose is drawn by its rig, and
   * every player asks loopFrames for that. If a hold could make this answer longer than one frame,
   * holding the only frame of a minion would take it off the rig and it would stop breathing.
   */
  it('holding the only frame does not make a drawing an animation', () => {
    const one: Drawing = {
      ...WALK,
      strokes: [s(0), s(1)],
      poses: { '1': 'down' },
      holds: { '0': 3 },
    }
    expect(loopFrames(one)).toEqual([0])
    expect(frameCount({ ...one, strokes: [s(0)] })).toBe(1)
  })
})

describe('a hold somebody else wrote', () => {
  it('is kept when it is one', () => {
    expect(readHolds({ '0': 3, '2': 24, '59': 2 }, 60)).toEqual({ '0': 3, '2': 24, '59': 2 })
  })

  it('and dropped when it is not, never pulled into range', () => {
    for (const [what, junk] of Object.entries({
      'a frame written the long way': { '03': 4 },
      'a frame and a half': { '1.5': 4 },
      'a frame below none': { '-1': 4 },
      'a frame past sixty': { '60': 4 },
      'no ticks': { '1': 0 },
      'one tick, which is what absent means': { '1': 1 },
      'a tick too many': { '1': 25 },
      'nine thousand': { '1': 9000 },
      'half a tick': { '1': 2.5 },
      'not a number': { '1': NaN },
      text: { '1': '3' },
      'nothing at all': { '1': null },
    }))
      expect(readHolds(junk, 60), what).toBeUndefined()
    for (const junk of [null, undefined, 3, 'x', [4, 4], { '0': 3 }.toString()])
      expect(readHolds(junk, 60)).toBeUndefined()
    /* and the good one beside a bad one is still good */
    expect(readHolds({ '0': 3, '1': 9000 }, 60)).toEqual({ '0': 3 })
  })

  it('and dropped for a frame the drawing does not have', () => {
    expect(readHolds({ '0': 3, '2': 4 }, 2)).toEqual({ '0': 3 })
  })

  it('and a hold in memory that is not one plays as one tick rather than for ever', () => {
    for (const n of [0, -2, 25, 1.5, Infinity, NaN]) expect(holdOf({ '0': n }, 0)).toBe(1)
  })
})

describe('baked frames, one to a tick', () => {
  it('shows the same picture again, not a copy of it', () => {
    const a = { px: 'a' }
    const b = { px: 'b' }
    const strip = spread([a, b], [4, 7], { '4': 3 })
    expect(strip.map((c) => c.px).join('')).toBe('aaab')
    /* the same OBJECT: the park counts canvases against a budget, and a hold must not cost one */
    expect(new Set(strip).size).toBe(2)
    expect(strip[2]).toBe(a)
  })
})

describe('the strokes on one frame', () => {
  const back = s(undefined, '#000001')
  const page = [back, s(0, '#000002'), s(1, '#000003'), s(2, '#000004')]

  it('a blank frame after three drawn ones shows the background and nothing else', () => {
    expect(onFrame(page, 3)).toEqual([back])
  })

  it('a drawn one shows its own and the background', () => {
    expect(onFrame(page, 1).map((k) => k.c)).toEqual(['#000001', '#000003'])
  })

  it('and with the frames closed it is the whole page, the very same list', () => {
    expect(onFrame(page, null)).toBe(page)
  })
})

describe('what an undo step remembers', () => {
  const reel: Reel = { holds: { '1': 4 }, guides: [2], poses: { '0': 'down' }, fps: 11 }
  type Step = { label: string; reel?: Reel }

  it('is put on the newest step and no other, without touching the list it was given', () => {
    const past: Step[] = [{ label: 'stroke' }, { label: '− frame' }]
    const next = stampReel(past, reel)
    expect(next.map((p) => p.reel)).toEqual([undefined, reel])
    expect(next[1].label).toBe('− frame')
    expect(past[1].reel).toBeUndefined()
  })

  it('and an empty history is still empty', () => {
    expect(stampReel<Step>([], reel)).toEqual([])
  })
})
