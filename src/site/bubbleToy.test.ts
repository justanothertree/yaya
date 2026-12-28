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
  TAKEN_BACK,
  unpress,
  whole,
} from './bubbleToy'
import {
  hideLayers,
  MINION_BIG,
  MINION_SMALL,
  minionSize,
  SAMPLE_LAYERS,
  SAMPLE_MINION,
} from './sampleMinion'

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

describe('a press the browser takes back, because it was the start of a scroll', () => {
  const W = 300
  const H = 160
  /* a corner of open sky, and the middle of the first bubble */
  const open = { x: W * 0.97, y: H * 0.92 }
  const onOne = { x: SKY_BUBBLES[0].x * W, y: SKY_BUBBLES[0].y * H }
  /** how long the browser took to decide: well inside the window */
  const SOON = TAKEN_BACK / 2

  it('is given less time than a burst takes, so the bubble it burst is still there to save', () => {
    /* the Lab's own figure, not a copy of it: change POP_TIME and this says so */
    expect(TAKEN_BACK).toBeLessThan(POP_TIME)
    expect(TAKEN_BACK).toBeGreaterThan(0.1)
    const before = seedSky(W, H)
    const burst = wait(press(before, onOne.x, onOne.y, 99).list, TAKEN_BACK, W, H)
    expect(burst.some((b) => b.seed === 1)).toBe(true)
  })

  it('takes away the bubble it started, and nothing else', () => {
    const before = seedSky(W, H)
    const got = press(before, open.x, open.y, 99)
    const now = wait(got.list, SOON, W, H)
    const back = unpress(now, before, got.held)
    expect(back.map((b) => b.seed)).toEqual(before.map((b) => b.seed))
    expect(back.some((b) => b.held)).toBe(false)
  })

  it('makes whole the bubble it burst', () => {
    const before = seedSky(W, H)
    const got = press(before, onOne.x, onOne.y, 99)
    expect(got.held).toBeNull()
    const now = wait(got.list, SOON, W, H)
    expect(whole(now)).toBe(before.length - 1)
    const back = unpress(now, before, got.held)
    expect(whole(back)).toBe(before.length)
    expect(back.find((b) => b.seed === 1)!.popping).toBe(0)
  })

  it('leaves every other bubble where it has drifted to since', () => {
    /* a sky in motion: the six, each given somewhere to go */
    const before = seedSky(W, H).map((b, i) => ({ ...b, vx: 20 + i * 5, vy: -30 }))
    const got = press(before, open.x, open.y, 99)
    const now = wait(got.list, SOON, W, H)
    const back = unpress(now, before, got.held)
    /* the control: they did move, or this would hold for a function that reset the whole sky */
    expect(now.find((b) => b.seed === 2)!.x).not.toBe(before[1].x)
    for (const b of back) expect(b).toEqual(now.find((n) => n.seed === b.seed))
  })

  it('does not undo a burst that was already happening when it landed', () => {
    const before = popOne(seedSky(W, H))
    const got = press(before, open.x, open.y, 99)
    const back = unpress(wait(got.list, SOON, W, H), before, got.held)
    /* the first bubble was bursting before the thumb arrived, and still is */
    expect(back.find((b) => b.seed === 1)!.popping).toBeGreaterThan(0)
    expect(whole(back)).toBe(before.length - 1)
  })

  it('puts back the bubble a full sky gave up to make room', () => {
    let before = seedSky(W, H)
    for (let seed = 20; whole(before) < MOST; seed++) before = breathe(before, W, H, seed)
    expect(whole(before)).toBe(MOST)
    const oldest = before[0].seed
    const got = press(before, open.x, open.y, 99)
    /* the press on open sky pushed the oldest out for the new one */
    expect(got.list.some((b) => b.seed === oldest)).toBe(false)
    const back = unpress(wait(got.list, SOON, W, H), before, got.held)
    expect(whole(back)).toBe(MOST)
    expect(back.some((b) => b.seed === oldest)).toBe(true)
    expect(back.some((b) => b.seed === 99)).toBe(false)
    /* oldest first, as it was: it is still the next one "Pop one" takes */
    expect(back[0].seed).toBe(oldest)
  })
})

describe('the creature beside its switches is sized from the sheet it is on', () => {
  /**
   * ⚠️ EVERY FIGURE HERE WAS READ OFF THE PAGE, in the Browser pane on 22 Dec 2026, and none is
   * worked out from `minionSize` itself — a bound derived from the function would agree with it
   * whatever it said.
   *
   *   - a creature asked for at 124 is a box 139px across once the room its poses need is added,
   *     and the same shape at every size (95 across at 85, 113 at 100);
   *   - the sheet keeps at most 34px of its width for itself: its padding and the gap;
   *   - and the switches, each on one line, are as wide as the longest of them — which depends
   *     on the size of the type, and the type grows with the window. So what they need is given
   *     per sheet, as measured, in SHEETS below.
   */
  const across = (size: number) => (size * 139) / 124
  const KEPT = 34
  /** [the window, its sheet, the switches' one-line width there] */
  const SHEETS = [
    [576, 223, 92],
    [600, 234, 93],
    [660, 240, 93],
    [864, 236, 95],
    [880, 240, 96],
    [900, 247, 96],
  ]

  it('is never smaller than its eye can be seen to blink at, nor bigger than it is drawn', () => {
    for (let paper = 1; paper < 900; paper += 7) {
      const size = minionSize(paper)
      expect(size).toBeGreaterThanOrEqual(MINION_SMALL)
      expect(size).toBeLessThanOrEqual(MINION_BIG)
      expect(Number.isInteger(size)).toBe(true)
    }
    /* before the sheet has been measured there is nothing to take a share of */
    expect(minionSize(0)).toBe(MINION_BIG)
  })

  it('never shrinks as the sheet grows', () => {
    for (let paper = 100; paper < 900; paper++)
      expect(minionSize(paper + 1)).toBeGreaterThanOrEqual(minionSize(paper))
  })

  it.each(SHEETS)(
    'leaves the switches their one line in a %ipx window (a %ipx sheet)',
    (_window, paper, switches) => {
      /* the sheets between a phone and three columns, where the page is at its narrowest. At a
         fixed 124 the creature left the switches 62px here, so every name wrapped onto a second
         line and the four of them were taller than the picture they sit on. */
      expect(paper - KEPT - across(minionSize(paper))).toBeGreaterThanOrEqual(switches)
    },
  )

  it('is its full size wherever there is room to spare', () => {
    /* 409px is the sheet at 1440; anything from about 330px up has the room */
    expect(minionSize(409)).toBe(MINION_BIG)
    expect(minionSize(330)).toBe(MINION_BIG)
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
