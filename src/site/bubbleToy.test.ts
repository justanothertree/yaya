import { describe, expect, it } from 'vitest'
import { MIN_R, POP_TIME, stepBubbles, type Bubble } from '../gpu/bubbles'
import { pictureBox, rigOf } from '../pets/rig'
import {
  breathe,
  carry,
  fitSky,
  letGo,
  MOST,
  popOne,
  press,
  seedSky,
  setDown,
  settle,
  SKY_BUBBLES,
  whole,
} from './bubbleToy'
import { hideLayers, SAMPLE_LAYERS, SAMPLE_MINION } from './sampleMinion'

/**
 * The front door's two toys, asked what a visitor would ask of them.
 *
 * ⚠️ TIME IS THE LAB'S. Wherever a second passes below it passes through `stepBubbles`, the Lab's
 * own step, so "a held bubble grows" and "a popped bubble is gone" are claims about the real
 * physics with this file's presses fed into it — not about a second copy of the sum.
 */

/** a phone's sky and a laptop's, in css pixels: the two shapes the page really gives it */
const SKIES = [
  { w: 263, h: 138 },
  { w: 620, h: 326 },
]

/** let `seconds` pass, a sixtieth at a time */
function wait(list: readonly Bubble[], seconds: number, w: number, h: number): Bubble[] {
  let next = [...list]
  for (let t = 0; t < seconds; t += 1 / 60) next = stepBubbles(next, 1 / 60, w, h)
  return next
}

describe.each(SKIES)('the sky at $w by $h', ({ w, h }) => {
  it('starts with every bubble wholly inside it', () => {
    const sky = seedSky(w, h)
    expect(sky.length).toBe(SKY_BUBBLES.length)
    for (const b of sky) {
      expect(b.x - b.r).toBeGreaterThanOrEqual(0)
      expect(b.x + b.r).toBeLessThanOrEqual(w)
      expect(b.y - b.r).toBeGreaterThanOrEqual(0)
      expect(b.y + b.r).toBeLessThanOrEqual(h)
    }
  })

  it('grows a bubble for as long as it is held, where the finger is', () => {
    /* a corner of open sky: nothing the page starts with reaches it */
    const at = { x: w * 0.97, y: h * 0.92 }
    const got = press(seedSky(w, h), at.x, at.y, 99)
    expect(got.held).toBe(99)
    const fresh = got.list.find((b) => b.seed === 99)!
    expect(fresh.r).toBe(MIN_R)
    const later = wait(got.list, 0.5, w, h).find((b) => b.seed === 99)!
    expect(later.r).toBeGreaterThan(MIN_R + 20)
    expect([later.x, later.y]).toEqual([at.x, at.y])
  })

  it('lets it go the way the finger was moving, and it grows no more', () => {
    const start = press([], w / 2, h / 2, 7)
    const held = wait(start.list, 0.2, w, h)
    /* a tenth of a second of finger, moving left */
    const trail = [
      { x: w / 2, y: h / 2, t: 0 },
      { x: w / 2 - 30, y: h / 2, t: 100 },
    ]
    const free = letGo(carry(held, 7, w / 2 - 30, h / 2), 7, trail)
    const b0 = free.find((b) => b.seed === 7)!
    expect(b0.held).toBe(false)
    /* it went where the finger carried it before it was let go */
    expect([b0.x, b0.y]).toEqual([w / 2 - 30, h / 2])
    const b1 = wait(free, 0.2, w, h).find((b) => b.seed === 7)!
    expect(b1.x).toBeLessThan(b0.x - 5)
    expect(b1.r).toBe(b0.r)
  })

  it('bursts the bubble that was pressed, and only that one', () => {
    const sky = seedSky(w, h)
    const target = sky[1]
    const got = press(sky, target.x, target.y, 50)
    /* nothing was started on the finger: the press landed on a bubble */
    expect(got.held).toBeNull()
    expect(got.list.length).toBe(sky.length)
    expect(whole(got.list)).toBe(sky.length - 1)
    /* and once the burst has played, it is gone and the rest are still there */
    const after = wait(got.list, POP_TIME + 0.05, w, h)
    expect(after.map((b) => b.seed).sort()).toEqual(
      sky
        .filter((b) => b !== target)
        .map((b) => b.seed)
        .sort(),
    )
  })

  it('sets a breath down inside the sky, already rising', () => {
    for (let seed = 7; seed < 60; seed++) {
      const b = breathe([], w, h, seed)[0]
      expect(b.held).toBe(false)
      expect(b.x - b.r).toBeGreaterThanOrEqual(-0.001)
      expect(b.x + b.r).toBeLessThanOrEqual(w + 0.001)
      expect(b.y + b.r).toBeLessThanOrEqual(h + 0.001)
      expect(b.r).toBeGreaterThanOrEqual(MIN_R)
      /* up is negative on a canvas */
      expect(b.vy).toBeLessThan(0)
    }
  })

  it('never holds more than it can show, however many are blown', () => {
    let sky = seedSky(w, h)
    for (let seed = 100; seed < 160; seed++) {
      sky = breathe(sky, w, h, seed)
      expect(whole(sky)).toBeLessThanOrEqual(MOST)
    }
    expect(whole(sky)).toBe(MOST)
    /* and the ones kept are the newest: the last one blown is still there */
    expect(sky.some((b) => b.seed === 159)).toBe(true)
  })

  it('keeps a bubble set down by a tap inside the sky, even at its edge', () => {
    for (const [x, y] of [
      [0, 0],
      [w, h],
      [w / 2, -40],
    ]) {
      const b = setDown([], x, y, w, h, 9)[0]
      expect(b.x - b.r).toBeGreaterThanOrEqual(0)
      expect(b.x + b.r).toBeLessThanOrEqual(w)
      expect(b.y - b.r).toBeGreaterThanOrEqual(0)
      expect(b.y + b.r).toBeLessThanOrEqual(h)
      expect(b.held).toBe(false)
    }
  })
})

describe('a sky that changes size', () => {
  it('keeps every bubble where it was, as a share of the sky', () => {
    /* a phone's sky dragged out to a laptop's: the same picture, bigger, not a crowded corner */
    const small = { w: 263, h: 138 }
    const big = { w: 620, h: 326 }
    const grown = fitSky(seedSky(small.w, small.h), small, big)
    const fresh = seedSky(big.w, big.h)
    grown.forEach((b, i) => {
      expect(b.x).toBeCloseTo(fresh[i].x, 0)
      expect(b.y).toBeCloseTo(fresh[i].y, 0)
      expect(b.r).toBeCloseTo(fresh[i].r, 0)
      expect(b.film).toBe(fresh[i].film)
    })
    /* and a sky not measured yet changes nothing, rather than dividing by it */
    expect(fitSky(seedSky(small.w, small.h), { w: 0, h: 0 }, big)).toEqual(
      seedSky(small.w, small.h),
    )
  })

  it('breathes a bubble the same size in its own sky, on a phone and on a laptop', () => {
    for (let seed = 7; seed < 40; seed++) {
      const phone = breathe([], 263, 138, seed)[0]
      const laptop = breathe([], 620, 326, seed)[0]
      /* never a speck in a big sky: at least a twelfth of its height */
      expect(laptop.r / 326).toBeGreaterThan(0.08)
      expect(laptop.r / 326).toBeLessThan(0.23)
      if (phone.r > MIN_R) expect(phone.r / 138).toBeCloseTo(laptop.r / 326, 5)
    }
  })
})

describe('the two buttons, and a sky where nothing may move', () => {
  it('pops exactly one, the oldest, and does nothing to an empty sky', () => {
    const sky = seedSky(300, 160)
    const popped = popOne(sky)
    expect(whole(popped)).toBe(sky.length - 1)
    expect(popped[0].popping).toBeGreaterThan(0)
    expect(popOne([])).toEqual([])
    /* pressed again before the burst has finished, it takes the next one, not the same one */
    expect(whole(popOne(popped))).toBe(sky.length - 2)
  })

  it('with motion reduced a popped bubble is simply gone, and nothing is left on a finger', () => {
    const sky = seedSky(300, 160)
    const still = settle(popOne(sky))
    expect(still.length).toBe(sky.length - 1)
    expect(still.every((b) => b.popping === 0)).toBe(true)
    const held = press([], 150, 80, 3).list
    expect(held[0].held).toBe(true)
    expect(settle(held)[0].held).toBe(false)
  })
})

describe('a part that is rubbed out', () => {
  it('draws nothing, and every other layer is untouched', () => {
    const d = hideLayers(SAMPLE_MINION, ['wing'])
    const wing = SAMPLE_LAYERS.indexOf('wing')
    expect(d.strokes.length).toBe(SAMPLE_MINION.strokes.length)
    d.strokes.forEach((s, i) => {
      const was = SAMPLE_MINION.strokes[i]
      if ((was.l ?? 0) === wing) expect(s.a).toBe(0)
      else expect(s).toBe(was)
    })
    /* and there was a wing to hide, or this says nothing */
    expect(SAMPLE_MINION.strokes.some((s) => (s.l ?? 0) === wing && s.a > 0)).toBe(true)
  })

  it('leaves the creature exactly where it was: the same box and the same rig', () => {
    /* the picture is cropped to its ink, so a part REMOVED would make everything else jump */
    for (const off of [['tail'], ['ear'], ['wing', 'eye'], ['tail', 'wing', 'ear', 'eye']]) {
      const d = hideLayers(SAMPLE_MINION, off)
      expect(pictureBox(d), off.join()).toEqual(pictureBox(SAMPLE_MINION))
      expect(rigOf(d).map((p) => p.kind)).toEqual(rigOf(SAMPLE_MINION).map((p) => p.kind))
    }
  })

  it('hands back the same drawing for the same parts, whatever order they were pressed in', () => {
    /* PetView measures every drawing it has not seen: a new object per press is a hitch per press */
    expect(hideLayers(SAMPLE_MINION, ['wing', 'tail'])).toBe(
      hideLayers(SAMPLE_MINION, ['tail', 'wing']),
    )
    expect(hideLayers(SAMPLE_MINION, [])).toBe(SAMPLE_MINION)
    expect(hideLayers(SAMPLE_MINION, ['wing'])).not.toBe(hideLayers(SAMPLE_MINION, ['tail']))
  })
})
