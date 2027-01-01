import { describe, expect, it } from 'vitest'
import type { Drawing, Stroke } from '../draw/strokes'
import type { Attack } from '../pets/attack'
import { CAST, patchesOf, type Patch } from './cast'
import { placesOf, type MapDoc, type Piece } from './mapDoc'
import {
  inkOf,
  JOLT,
  moteAt,
  moteRadius,
  motesFrom,
  stampMatrix,
  standOf,
  stepJolts,
  stepMotes,
  stirUp,
  struck,
  SWAY,
  swayOf,
  swayShare,
  type Jolt,
  type Mote,
  type StampMatrix,
  type Struck,
} from './stir'
import { ASPECT, PARK_TALL, strikeSwipe, type Aimed, type Swipe } from './strike'
import { MARKS, PARK, type Mark, type Spot } from './walk'
import { setWorld, worldMarks } from './world'

/**
 * Scenery that leans and rocks — asked in pixels.
 *
 * ⚠️ EVERY EXPECTATION HERE IS A NUMBER OF PIXELS ON AN IMAGINED FIELD, and none of them goes
 * through across(), outBy() or toScreen. CLAUDE.md's rule is that a test built from the same
 * sum as the code confirms the mistake, and this module's whole risk is the park's usual one:
 * a stamp's place is a fraction of the WORLD, its size is a fraction of a SCREEN's height, a
 * swing is in screen-heights and every tunable is in creatures. So the field below is 1600 by
 * 1000, the world is three of those each way, a creature stands 88 pixels, and a test says
 * "a stamp 200px wide, 219px to the right of a 120px swing".
 *
 * ⚠️ AND THE STAMPS COME THROUGH THE REAL DOOR. A piece is saved with a width in world units;
 * placesOf turns that into a radius and setWorld turns the place into the Mark the park is
 * handed. Building a Mark by hand would test this file against a `size` this file's author
 * believed in.
 */

/** the imagined field: a thousand pixels tall, and as wide as the park's own shape makes it */
const FIELD = { w: 1000 * ASPECT, h: 1000 }
/** the whole world, in the same pixels */
const WORLD = { w: PARK.across * FIELD.w, h: PARK.down * FIELD.h }
/** a creature standing on that field */
const CREATURE = PARK_TALL * FIELD.h

const HOME: Spot = { x: 0.5, y: 0.5 }
/** somewhere that many pixels across and down from somewhere else */
const pxFrom = (from: Spot, dx: number, dy: number): Spot => ({
  x: from.x + dx / WORLD.w,
  y: from.y + dy / WORLD.h,
})
/** how far apart two places are, in pixels */
const pxApart = (a: Spot, b: Spot) => Math.hypot((a.x - b.x) * WORLD.w, (a.y - b.y) * WORLD.h)

const close = (a: number, b: number, why: string, by = 1e-9) =>
  expect(Math.abs(a - b), `${why}: ${a} vs ${b}`).toBeLessThan(by)

const stroke = (
  c: string,
  points: number,
  w: number,
  a: number,
  t: Stroke['t'] = 'brush',
): Stroke => ({
  t,
  c,
  a,
  w,
  p: Array.from({ length: points * 2 }, (_, i) => ((i * 37) % 100) / 100),
})

/** a small tree: nothing in it is a default, so nothing here is passing by being empty */
const OAK: Drawing = {
  v: 1,
  name: 'oak',
  ratio: 0.8,
  bg: '#102030',
  fps: 12,
  strokes: [stroke('#2e7d32', 24, 0.05, 0.9), stroke('#6d4c41', 9, 0.03, 0.7, 'marker')],
}

/** the same picture on other paper: `ratio` is how many times wider it is than tall */
const shaped = (ratio: number): Drawing => ({ ...OAK, name: 'shaped', ratio })
/** as tall as it is wide, for the tests that measure to an edge and want one number for it */
const CRATE = shaped(1)

type Put = { at: Spot; widePx: number; kind?: Piece['kind']; top?: number }

/** stamps as the park is handed them: a saved width, through placesOf and setWorld */
const stamps = (put: Put[], art: Drawing = OAK) => {
  const doc: MapDoc = {
    v: 1,
    name: 'meadow',
    palette: [art],
    pieces: put.map((p) => ({
      art: 0,
      at: p.at,
      wide: p.widePx / WORLD.w,
      kind: p.kind ?? 'flat',
      top: p.top ?? 0,
    })),
    ground: null,
    spawn: null,
    block: null,
    doors: [],
  }
  const places = placesOf(doc)
  setWorld({ places })
  const marks = worldMarks()
  setWorld(null)
  return { places, marks }
}

/** a swing, in the pixels its wedge covers on the grass */
const swing = (from: Spot, aim: Aimed, reachPx: number, halfPx: number, both = false): Swipe => ({
  from,
  aim,
  reach: reachPx / FIELD.h,
  half: halfPx / FIELD.h,
  both,
})

/** one circle of a cast, by its radius in pixels */
const patch = (at: Spot, rPx: number, live = true): Patch => ({
  at,
  r: rPx / FIELD.h,
  ready: 1,
  live,
})

const NOBODY: ReadonlyMap<Mark, Jolt> = new Map()

const D = Math.SQRT1_2
const WAYS: Array<[string, Aimed]> = [
  ['right', { x: 1, y: 0 }],
  ['down', { x: 0, y: 1 }],
  ['left', { x: -1, y: 0 }],
  ['down and right', { x: D, y: D }],
  ['up and left', { x: -D, y: -D }],
]

describe('the imagined field', () => {
  it('is the one every comment below is written against', () => {
    expect(FIELD.w).toBe(1600)
    expect(WORLD).toEqual({ w: 4800, h: 3000 })
    close(CREATURE, 88, 'a creature, in pixels')
  })
})

describe('what a blow reaches', () => {
  /**
   * How far a 200 by 200 picture comes towards you from its middle: 100 to the middle of a side,
   * and 141.42 to a corner, which is the part that meets a blow coming at it slantwise.
   */
  const NEAR: Record<string, number> = {
    right: 100,
    down: 100,
    left: 100,
    'down and right': 141.42,
    'up and left': 141.42,
  }

  /**
   * ⚠️ THE SAME PIXEL ACROSS AND DOWN, which is the test for the axis mistake. The world is
   * 4800 pixels across and 3000 down, so a step in world-x and the same step in world-y are
   * different distances; code that forgot that would find the across and down cut-offs 60%
   * apart. The slanted ones are further out by exactly how far a square's corner is.
   */
  it('a stamp is hit when the wedge on the grass touches its picture', () => {
    const REACH = 120
    const HALF = 50
    for (const [name, aim] of WAYS) {
      const reached = (n: number) => {
        const { marks } = stamps([{ at: pxFrom(HOME, aim.x * n, aim.y * n), widePx: 200 }], CRATE)
        return struck(marks, swing(HOME, aim, REACH, HALF), [], NOBODY).length === 1
      }
      expect(reached(REACH + NEAR[name] - 1), `${name}: a pixel inside`).toBe(true)
      expect(reached(REACH + NEAR[name] + 1), `${name}: a pixel outside`).toBe(false)
    }
  })

  it('and beside the wedge, by how wide the wedge is', () => {
    const REACH = 120
    const HALF = 50
    for (const [name, aim] of WAYS) {
      /* halfway along the swing, then out to the side of it */
      const beside = (n: number) => {
        const at = pxFrom(HOME, aim.x * 60 - aim.y * n, aim.y * 60 + aim.x * n)
        const { marks } = stamps([{ at, widePx: 200 }], CRATE)
        return struck(marks, swing(HOME, aim, REACH, HALF), [], NOBODY).length === 1
      }
      expect(beside(HALF + NEAR[name] - 1), `${name}: a pixel inside`).toBe(true)
      expect(beside(HALF + NEAR[name] + 1), `${name}: a pixel outside`).toBe(false)
    }
  })

  /**
   * ⚠️ AND FOR A PICTURE THAT IS NOT SQUARE, BY ITS OWN SIDES. A fence 300 wide and 100 tall is 150
   * from its middle to an end and 50 to its top; a tree 200 wide and 500 tall is 100 and 250. The
   * old circle was as wide as the picture both ways: it rocked the fence from a hundred pixels over
   * it, and gave no answer along most of the tree.
   */
  it('and by its own shape: a long low one from its ends, a tall thin one from its foot', () => {
    for (const [ratio, widePx, toSide, toTop] of [
      [3, 300, 150, 50],
      [0.4, 200, 100, 250],
    ]) {
      for (const [name, aim, far] of [
        ['right', { x: 1, y: 0 }, toSide],
        ['left', { x: -1, y: 0 }, toSide],
        ['down', { x: 0, y: 1 }, toTop],
        ['up', { x: 0, y: -1 }, toTop],
      ] as Array<[string, Aimed, number]>) {
        const say = `${ratio}, ${name}`
        const at = (n: number) =>
          stamps([{ at: pxFrom(HOME, aim.x * n, aim.y * n), widePx }], shaped(ratio)).marks
        const swung = (n: number) =>
          struck(at(n), swing(HOME, aim, 120, 50), [], NOBODY).length === 1
        expect(swung(120 + far - 1), `${say}: a swing, inside`).toBe(true)
        expect(swung(120 + far + 1), `${say}: a swing, outside`).toBe(false)
        const cast = (n: number) => struck(at(n), null, [patch(HOME, 60)], NOBODY).length === 1
        expect(cast(60 + far - 1), `${say}: a cast, inside`).toBe(true)
        expect(cast(60 + far + 1), `${say}: a cast, outside`).toBe(false)
      }
    }
  })

  /**
   * ⚠️ A SWING ON A SLANT, PAST A CORNER. Level with the middle of a side is one number; off the end
   * of one is the case where "how far out along x" and "how far out along y" are both small and the
   * wedge is still nowhere near the picture, so it is asked with nothing but pixels: the nearest of
   * the wedge's own points to the picture, a pixel apart.
   */
  it('a wedge at any angle touches exactly the pictures it is drawn over', () => {
    let hits = 0
    let misses = 0
    for (let turn = 0; turn < 24; turn++) {
      const a = (turn * Math.PI) / 12 + 0.07
      const aim = { x: Math.cos(a), y: Math.sin(a) }
      for (const [ratio, widePx, w, h] of [
        [3, 300, 150, 50],
        [0.4, 120, 60, 150],
      ])
        for (const [dx, dy] of [
          [170, 130],
          [-190, 90],
          [120, -210],
          [-60, -170],
          [230, 20],
        ]) {
          const both = turn % 2 === 1
          /* every pixel of the wedge: is any of them on the picture, and by how much at the best? */
          let best = Infinity
          for (let i = both ? -120 : 0; i <= 120; i += 2)
            for (let j = -50; j <= 50; j += 2) {
              const x = Math.abs(aim.x * i - aim.y * j - dx) - w
              const y = Math.abs(aim.y * i + aim.x * j - dy) - h
              best = Math.min(best, Math.max(x, y))
            }
          /* too near the line to be settled by counting every other pixel */
          if (Math.abs(best) < 3) continue
          const { marks } = stamps([{ at: pxFrom(HOME, dx, dy), widePx }], shaped(ratio))
          const hit = struck(marks, swing(HOME, aim, 120, 50, both), [], NOBODY).length === 1
          expect(hit, `${ratio} at ${dx},${dy}, turned ${turn}: ${best}px`).toBe(best < 0)
          if (hit) hits++
          else misses++
        }
    }
    /* the control: it was asked both ways, many times */
    expect(hits).toBeGreaterThan(40)
    expect(misses).toBeGreaterThan(40)
  })

  it('behind a one-way swing is not hit, behind a both-ways one is', () => {
    /* 150px behind you and 100px to its side: 50px of clear grass from where the swing begins, and
       9 when it is the picture's corner that is towards you */
    for (const [name, aim] of WAYS) {
      const { marks } = stamps(
        [{ at: pxFrom(HOME, -aim.x * 150, -aim.y * 150), widePx: 200 }],
        CRATE,
      )
      expect(struck(marks, swing(HOME, aim, 120, 50), [], NOBODY), `${name}, one way`).toEqual([])
      expect(
        struck(marks, swing(HOME, aim, 120, 50, true), [], NOBODY).map((h) => h.mark),
        `${name}, both ways`,
      ).toEqual([marks[0]])
    }
  })

  it("a cast's circle against the stamp's picture", () => {
    for (const [name, way] of WAYS) {
      const reached = (d: number, live = true) => {
        const { marks } = stamps([{ at: pxFrom(HOME, way.x * d, way.y * d), widePx: 200 }], CRATE)
        return struck(marks, null, [patch(HOME, 60, live)], NOBODY).length === 1
      }
      expect(reached(60 + NEAR[name] - 1), `${name}: a pixel inside`).toBe(true)
      expect(reached(60 + NEAR[name] + 1), `${name}: a pixel outside`).toBe(false)
      /* still winding up: the circle is on the grass and nothing is happening in it yet */
      expect(reached(0, false), `${name}: not landed yet`).toBe(false)
    }
  })

  /**
   * ⚠️ THE GAP IS MEASURED AGAINST THE SWING THAT HAS TO CROSS IT. A solid stamp stops a
   * creature at the edge of its box; whether the thing can then be hit is a question about the
   * shortest swing a creature can have, standing there — not about the radius looking generous.
   * The three widths are the map maker's smallest, its starting one and its largest (FAT in
   * MapMaker.tsx), and half a creature is the least a move may reach (attack.ts clamps it).
   * It never calls slideAround, so it means the same whatever the walls do next.
   *
   * ⚠️ FROM ALL ALONG ITS EDGE, NOT ONLY LEVEL WITH ITS MIDDLE. A wall is as tall as its picture, so
   * the way to lean on most of a tall tree is from well above or below the middle of it, and that is
   * where a circle had curved away: you leaned, swung, and nothing answered.
   */
  it('from anywhere against a solid stamp, the shortest swing there is reaches it', () => {
    for (const ratio of [0.4, 1, 3])
      for (const across of [0.5, 6, 24]) {
        const wide = across * CREATURE
        const tall = wide / ratio
        const { marks } = stamps([{ at: HOME, widePx: wide, kind: 'wall' }], shaped(ratio))
        /* a few pixels off each side, at its middle and a twentieth of it in from both ends */
        for (const along of [-0.45, 0, 0.45])
          for (const [side, dx, dy, aim] of [
            ['its left', -wide / 2 - 8, along * tall, { x: 1, y: 0 }],
            ['its right', wide / 2 + 8, along * tall, { x: -1, y: 0 }],
            ['its top', along * wide, -tall / 2 - 8, { x: 0, y: 1 }],
            ['its foot', along * wide, tall / 2 + 8, { x: 0, y: -1 }],
          ] as Array<[string, number, number, Aimed]>) {
            const say = `${ratio}, ${across} across, ${side} at ${along}`
            const short = (to: Aimed) =>
              swing(pxFrom(HOME, dx, dy), to, 0.5 * CREATURE, 0.3 * CREATURE)
            expect(
              struck(marks, short(aim), [], NOBODY).map((h) => h.mark),
              `${say}: swung at`,
            ).toEqual([marks[0]])
            expect(
              struck(marks, short({ x: -aim.x, y: -aim.y }), [], NOBODY),
              `${say}: swung away from`,
            ).toEqual([])
          }
      }
  })

  /** forty small stamps in a row through you, 20px apart: 10px, 30px, 50px… either side */
  const row = () =>
    stamps(
      Array.from({ length: 40 }, (_, i) => ({ at: pxFrom(HOME, -390 + i * 20, 0), widePx: 16 })),
    ).marks
  const sweep = swing(HOME, { x: 1, y: 0 }, 400, 30, true)

  it('twelve at once, and the twelve nearest', () => {
    const marks = row()
    const hit = struck(marks, sweep, [], NOBODY)
    expect(hit).toHaveLength(12)
    const far = hit.map((h) => Math.round(pxApart(h.mark.at, HOME)))
    /* nearest first, and nothing from further out than the sixth pair */
    expect(far).toEqual([10, 10, 30, 30, 50, 50, 70, 70, 90, 90, 110, 110])
  })

  it('and one already rocking is neither asked again nor given a second place', () => {
    const marks = row()
    const byFar = [...marks].sort((a, b) => pxApart(a.at, HOME) - pxApart(b.at, HOME))
    const rocking = new Map<Mark, Jolt>(byFar.slice(0, 5).map((m) => [m, { age: 0.1, push: 1 }]))
    const hit = struck(marks, sweep, [], rocking)
    expect(hit).toHaveLength(7)
    for (const h of hit) expect(rocking.has(h.mark)).toBe(false)
    /* the five nearest are busy, so these are the next seven out */
    expect(hit.map((h) => Math.round(pxApart(h.mark.at, HOME)))).toEqual([
      50, 70, 70, 90, 90, 110, 110,
    ])
    /* and with twelve rocking there is no room for anybody */
    const full = new Map<Mark, Jolt>(byFar.slice(0, 12).map((m) => [m, { age: 0.1, push: 1 }]))
    expect(struck(marks, sweep, [], full)).toEqual([])
  })

  it('a mound with no picture is never struck', () => {
    const { marks } = stamps([{ at: pxFrom(HOME, 40, 0), widePx: 200 }])
    const bare: Mark[] = marks.map((m) => ({ at: m.at, size: m.size, kind: m.kind, name: m.name }))
    expect(struck(bare, swing(HOME, { x: 1, y: 0 }, 120, 50), [patch(HOME, 60)], NOBODY)).toEqual(
      [],
    )
    /* the park everybody shares: a swing and a swell on top of every one of its five places */
    for (const m of MARKS) {
      const on = struck(
        MARKS,
        swing(m.at, { x: 1, y: 0 }, 400, 140, true),
        [patch(m.at, 300)],
        NOBODY,
      )
      expect(on, m.name).toEqual([])
    }
  })

  /**
   * ⚠️ A DIAGONAL IN PIXELS, NOT IN WORLD UNITS. 90px left and 90px down is 45 degrees on
   * screen and is not (-1, 1) in world units, because the two axes are different lengths.
   */
  it('says which way the blow came from, and from how far', () => {
    const from = { x: 0.3127, y: 0.6044 }
    const says = (dx: number, dy: number): Struck => {
      const { marks } = stamps([{ at: pxFrom(from, dx, dy), widePx: 200 }])
      return struck(marks, null, [patch(from, 60)], NOBODY)[0]
    }
    const right = says(150, 0)
    close(right.away.x, 1, 'hit from the left, thrown right', 1e-6)
    close(right.away.y, 0, 'and not up or down', 1e-6)
    close(right.near * FIELD.h, 150, 'from 150px away', 1e-6)

    const slant = says(-90, 90)
    close(slant.away.x, -D, 'down-left, across', 1e-6)
    close(slant.away.y, D, 'down-left, down', 1e-6)
    close(slant.near * FIELD.h, Math.hypot(90, 90), 'from 127px away', 1e-6)
    /* a cast has no aim left by the time it lands, so it sends things out from its own middle */
    expect(slant.way).toEqual(slant.away)

    /* landing on the very middle of it: no side to have come from, so straight up */
    expect(says(0, 0).away).toEqual({ x: 0, y: -1 })
    expect(says(0, 0).way).toEqual({ x: 0, y: -1 })
  })

  it('and the nearer of two blows is the one it answers to', () => {
    const { marks } = stamps([{ at: HOME, widePx: 200 }])
    const [hit] = struck(
      marks,
      swing(pxFrom(HOME, -150, 0), { x: 1, y: 0 }, 120, 50),
      [patch(pxFrom(HOME, 0, 80), 60)],
      NOBODY,
    )
    /* the cast is 80px below it and the swing came from 150px to its left */
    close(hit.near * FIELD.h, 80, 'the cast is nearer', 1e-6)
    close(hit.away.y, -1, 'so it was hit from below', 1e-6)
    close(hit.way.y, -1, 'and goes up the screen, not the way the swing was going', 1e-6)
  })

  /**
   * ⚠️ PAST THE MIDDLE OF IT, SWINGING OUTWARD, WHICH IS WHERE A PERSON USUALLY IS. The map maker
   * starts a stamp at six creatures across and you can walk over it, so most swings are thrown
   * from on top of one. Every other test here swings AT the middle of what it hits, where "the way
   * you swung" and "away from you" are the same arrow — and stayed green while a stamp leaned
   * back over your shoulder with all six bits flying out behind you.
   */
  it('goes the way you swung, wherever on it you are standing', () => {
    const { marks } = stamps([{ at: HOME, widePx: 6 * CREATURE }])
    for (const [name, aim] of WAYS)
      for (const [dx, dy] of [
        [0, 0],
        [CREATURE, 0],
        [-CREATURE, 0],
        [0, CREATURE],
        [0, -CREATURE],
        [180, -180],
      ]) {
        const said = `${name}, from ${dx},${dy} of its middle`
        const me = pxFrom(HOME, dx, dy)
        const jolts = new Map<Mark, Jolt>()
        const motes: Mote[] = []
        stirUp(marks, swing(me, aim, 0.9 * CREATURE, 0.3 * CREATURE), [], jolts, motes)
        close(jolts.get(marks[0])?.push ?? Number.NaN, aim.x, `${said}: thrown`)
        expect(motes, said).toHaveLength(6)
        for (const m of motes) {
          if (Math.abs(aim.x) > 0.7) expect(Math.sign(m.vx), said).toBe(Math.sign(aim.x))
          /* still knocked loose at your feet, whichever way you face, and still off the picture,
             which is 528 wide and, at this shape, 660 tall */
          const start = pxFrom(HOME, m.ox * CREATURE, m.oy * CREATURE)
          expect(pxApart(start, me), said).toBeLessThan(0.75 * CREATURE)
          expect(Math.abs(m.ox * CREATURE), said).toBeLessThan(264)
          expect(Math.abs(m.oy * CREATURE), said).toBeLessThan(330)
        }
      }
  })

  it('and a swing that comes round both sides sends what is behind you backwards', () => {
    for (const [name, aim] of WAYS) {
      const { marks } = stamps([
        { at: pxFrom(HOME, aim.x * 150, aim.y * 150), widePx: 200 },
        { at: pxFrom(HOME, -aim.x * 150, -aim.y * 150), widePx: 200 },
      ])
      const hit = struck(marks, swing(HOME, aim, 120, 50, true), [], NOBODY)
      expect(hit, name).toHaveLength(2)
      for (const h of hit) {
        const side = h.mark === marks[0] ? 1 : -1
        close(h.way.x, side * aim.x, `${name}: across`)
        close(h.way.y, side * aim.y, `${name}: down`)
      }
    }
  })
})

/** where the canvas would put a point, by setTransform's own rule: a, b, c, d, e, f */
const land = (m: StampMatrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

const SIZES = Array.from({ length: 95 }, (_, i) => 0.5 + i * 0.25)
const AGES = Array.from({ length: 77 }, (_, i) => (i * JOLT.time) / 76)

describe('how a stamp stands', () => {
  it('at rest is null, so the park keeps the plain blit it has always used', () => {
    for (const tall of SIZES) expect(standOf(tall, undefined, 0), `${tall} tall`).toBeNull()
    /* nothing to scale a lean against is nothing to lean */
    expect(standOf(0, { age: 0, push: 1 }, 1)).toBeNull()
    expect(standOf(Number.NaN, { age: 0, push: 1 }, 1)).toBeNull()
  })

  it('the foot stays planted and the top goes where the numbers say', () => {
    const H = CREATURE
    const W = 60
    const DPR = 2
    /* the middle of its bottom edge, in CSS pixels — so 600, 800 on a canvas at two to one */

    /* at the far end of an idle lean: 3.5% of its height to the side, and no shorter */
    const idle = standOf(1, undefined, 1)
    if (!idle) throw new Error('a swaying stamp must stand somehow')
    const im = stampMatrix(idle, 300, 400, DPR)
    close(land(im, 0, 0)[0], 600, 'foot x')
    close(land(im, 0, 0)[1], 800, 'foot y')
    close(land(im, 0, -H)[0], 600 + DPR * 0.035 * H, 'the top, 3.08 CSS px to the right')
    close(land(im, 0, -H)[1], 800 - DPR * H, 'and as tall as it was')

    /* hit from the left this instant: thrown 18% to the right, 14% shorter */
    const hit = standOf(1, { age: 0, push: 1 }, 0)
    if (!hit) throw new Error('a struck stamp must stand somehow')
    const hm = stampMatrix(hit, 300, 400, DPR)
    close(land(hm, 0, -H)[0], 600 + DPR * 0.18 * H, 'the top, thrown right')
    close(land(hm, 0, -H)[1], 800 - DPR * (1 - 0.14) * H, 'and squashed')

    /* whatever it is doing, the whole bottom edge stays on the line it was drawn on */
    let seen = 0
    for (const tall of [0.5, 1, 6, 24])
      for (const sway of [-1, 0, 0.4, 1])
        for (const age of AGES) {
          const st = standOf(tall, { age, push: -0.7 }, sway)
          if (!st) continue
          seen++
          const m = stampMatrix(st, 300, 400, DPR)
          close(land(m, 0, 0)[0], 600, 'foot x')
          close(land(m, 0, 0)[1], 800, 'foot y')
          close(land(m, -W / 2, 0)[1], 800, 'left corner on the ground')
          close(land(m, W / 2, 0)[1], 800, 'right corner on the ground')
          /* and it is the same picture, not a mirror of it */
          expect(land(m, W / 2, 0)[0]).toBeGreaterThan(land(m, -W / 2, 0)[0])
        }
    expect(seen).toBeGreaterThan(1000)
  })

  it('a scratch handed in is the one written to, so a frame of these makes nothing', () => {
    const pose = { lean: 9, sx: 9, sy: 9 }
    const matrix: StampMatrix = [9, 9, 9, 9, 9, 9]
    const st = standOf(1, undefined, 1, false, pose)
    expect(st).toBe(pose)
    expect(stampMatrix(pose, 300, 400, 2, matrix)).toBe(matrix)
    expect(matrix).toEqual(stampMatrix(pose, 300, 400, 2))
    /* and rest is still null, with the scratch left alone */
    expect(standOf(1, undefined, 0, false, pose)).toBeNull()
  })

  it('the top never travels more than 0.07 of a creature while idle', () => {
    for (const tall of SIZES)
      for (const sway of [-1, 1]) {
        const st = standOf(tall, undefined, sway)
        if (!st) throw new Error('a swaying stamp must stand somehow')
        const px = Math.abs(st.lean) * tall * CREATURE
        expect(px, `${tall} tall`).toBeLessThanOrEqual(0.07 * CREATURE + 1e-9)
        expect(st.sx, 'and it is not squashed').toBe(1)
        expect(st.sy).toBe(1)
      }
    const one = standOf(1, undefined, 1)
    close((one?.lean ?? 0) * CREATURE, 3.08, 'a one-creature stamp: 3.5% of 88px')
    const big = standOf(24, undefined, 1)
    close((big?.lean ?? 0) * 24 * CREATURE, 6.16, 'the biggest: held to 0.07 of a creature')
  })

  it('a jolt squashes at once, leans away, and is over in 0.38s', () => {
    const fresh = (push: number) => standOf(1, { age: 0, push }, 0)
    close(fresh(1)?.sy ?? 0, 1 - 0.14, 'squashed by 14% on contact')
    expect(fresh(1)?.lean).toBeGreaterThan(0)
    expect(fresh(-1)?.lean).toBeLessThan(0)
    /* hit from straight below or above: it squashes and does not lean */
    expect(fresh(0)?.lean).toBe(0)
    close(fresh(0)?.sy ?? 0, 1 - 0.14, 'and still squashes')

    for (const tall of SIZES) {
      expect(standOf(tall, { age: 0.38, push: 1 }, 0), 'over at 0.38s').toBeNull()
      expect(standOf(tall, { age: 5, push: 1 }, 0), 'and long after').toBeNull()
      expect(standOf(tall, { age: -1, push: 1 }, 0), 'not before it began').toBeNull()
      expect(standOf(tall, { age: Number.NaN, push: 1 }, 0), 'not at no time at all').toBeNull()
    }
    /* a hair before the end it is still a rock, and nearly upright */
    const last = standOf(1, { age: 0.379, push: 1 }, 0)
    expect(Math.abs(last?.lean ?? 1) * CREATURE).toBeLessThan(0.01)

    for (const tall of SIZES) {
      let early = 0
      let late = 0
      for (const age of AGES) {
        const st = standOf(tall, { age, push: 1 }, 0)
        if (!st) continue
        expect(st.sx).toBeGreaterThan(0.5)
        expect(st.sx).toBeLessThan(1.5)
        expect(st.sy).toBeGreaterThan(0.5)
        expect(st.sy).toBeLessThan(1.5)
        expect((1 - st.sy) * tall, `${tall} tall: height lost`).toBeLessThanOrEqual(0.3 + 1e-9)
        const thrown = Math.abs(st.lean) * tall
        expect(thrown, `${tall} tall: top thrown`).toBeLessThanOrEqual(0.4 + 1e-9)
        if (age < 0.19) early = Math.max(early, thrown)
        else late = Math.max(late, thrown)
      }
      /* it rings DOWN: nothing in the second half is as far out as the first half got */
      expect(late, `${tall} tall`).toBeLessThan(early * 0.5)
    }
    /* a flower bounces and the biggest stamp ripples: both are at their own limit */
    close((fresh(1)?.lean ?? 0) * CREATURE, 0.18 * CREATURE, 'one creature: 18% of itself')
    const rug = standOf(24, { age: 0, push: 1 }, 0)
    close((rug?.lean ?? 0) * 24, 0.4, 'twenty-four: 0.4 of a creature, not 4.3')
    close((1 - (rug?.sy ?? 0)) * 24, 0.3, 'and 0.3 of a creature shorter, not 3.4')
  })

  it('a push that is not a direction cannot throw it further than one that is', () => {
    const st = standOf(1, { age: 0, push: 40 }, 0)
    close(st?.lean ?? 0, 0.18, 'held to a whole push')
    expect(standOf(1, { age: 0, push: Number.NaN }, 0)?.lean).toBe(0)
  })

  it('asked to hold still, nothing moves', () => {
    for (const tall of SIZES) expect(standOf(tall, { age: 0, push: 1 }, 1, true)).toBeNull()
  })

  it('a rock is forgotten 0.38s after the blow, whatever the frame rate', () => {
    const { marks } = stamps([{ at: HOME, widePx: 200 }])
    for (const [fps, still, gone] of [
      [30, 11, 12],
      [144, 54, 55],
    ]) {
      const jolts = new Map<Mark, Jolt>([[marks[0], { age: 0, push: 0.6 }]])
      for (let i = 0; i < still; i++) stepJolts(jolts, 1 / fps)
      expect(jolts.size, `${fps}fps: still rocking after ${still} frames`).toBe(1)
      for (let i = still; i < gone; i++) stepJolts(jolts, 1 / fps)
      expect(jolts.size, `${fps}fps: over after ${gone}`).toBe(0)
    }
    /* a frame that took no time, or a time that is not one, cannot strand it */
    const odd = new Map<Mark, Jolt>([[marks[0], { age: 0.2, push: 1 }]])
    stepJolts(odd, Number.NaN)
    expect(odd.size).toBe(0)
    const none = new Map<Mark, Jolt>()
    stepJolts(none, 0.016)
    expect(none.size).toBe(0)
  })
})

/** fixed pseudo-random places — a small LCG, so it is the same two thousand on every run */
const scatter = (n: number): Spot[] => {
  let s = 20261224
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
  /* to one part in ten thousand, which is how a saved piece stores where it is */
  return Array.from({ length: n }, () => ({
    x: Math.round(next() * 1e4) / 1e4,
    y: Math.round(next() * 1e4) / 1e4,
  }))
}

/**
 * How hard a stamp is swaying, whatever point of its lean it happens to be at.
 *
 * Two readings a quarter of a cycle apart are the sine and the cosine of one angle, so their
 * hypotenuse is the size of the swing — worked out from the period alone, without knowing
 * anything about how the phase or the share is chosen.
 */
const swings = (at: Spot, share: number) =>
  Math.hypot(swayOf(at, 7.3, share), swayOf(at, 7.3 + SWAY.every / 4, share))

describe('who sways', () => {
  const FIELD_FULL = scatter(2000)

  it('there and back in three and a half seconds', () => {
    let reached = 0
    for (const at of FIELD_FULL.slice(0, 50)) {
      let sum = 0
      for (let i = 0; i < 70; i++) {
        const v = swayOf(at, 2 + i * 0.05)
        sum += v
        reached = Math.max(reached, Math.abs(v))
        close(swayOf(at, 2 + i * 0.05 + 3.5), v, 'the same lean 3.5s later', 1e-9)
        close(swayOf(at, 2 + i * 0.05 + 1.75), -v, 'and the opposite one halfway', 1e-9)
      }
      /* as much left as right: seventy readings across exactly one cycle */
      close(sum / 70, 0, 'no lean on average', 1e-9)
    }
    expect(reached).toBeGreaterThan(0.99)
    expect(reached).toBeLessThanOrEqual(1)
  })

  it('a hundred and twenty on screen all sway, fully', () => {
    expect(swayShare(0)).toBe(1)
    expect(swayShare(1)).toBe(1)
    expect(swayShare(120)).toBe(1)
    for (const at of FIELD_FULL.slice(0, 120)) close(swings(at, swayShare(120)), 1, 'a full lean')
  })

  it('two thousand on screen: about a hundred and twenty do, and the rest are still', () => {
    const share = swayShare(2000)
    close(share, 120 / 2000, 'the share of them')
    let moving = 0
    let full = 0
    for (const at of FIELD_FULL) {
      const size = swings(at, share)
      if (size > 0) moving++
      if (size > 1 - 1e-9) full++
      /* and one that is not swaying is EXACTLY still, at every moment — it must take the
         plain blit, which is the whole of what the budget is for */
      if (size === 0) for (const t of [0, 1.1, 2.9, 41.7]) expect(swayOf(at, t, share)).toBe(0)
    }
    expect(moving).toBeGreaterThanOrEqual(90)
    expect(moving).toBeLessThanOrEqual(150)
    /* most of the ones that move are at full lean rather than a field of half-measures */
    expect(full).toBeGreaterThanOrEqual(90)
  })

  /**
   * ⚠️ COUNTED AT EVERY SIZE OF CROWD, NOT ONLY A PACKED ONE. A fade lets some past the line,
   * and how many depends on how far over budget the screen is — so the worst case is a middling
   * crowd that a test at two thousand never sees.
   */
  it('and at no size of crowd do many more than that move', () => {
    const counts: number[] = []
    for (let n = 10; n <= 2000; n += 10) {
      const share = swayShare(n)
      counts.push(FIELD_FULL.slice(0, n).filter((at) => swings(at, share) > 0).length)
    }
    /* ten on screen, ten moving: the budget costs a small map nothing */
    expect(counts[0]).toBe(10)
    const most = Math.max(...counts)
    expect(most).toBeGreaterThan(120)
    expect(most).toBeLessThanOrEqual(175)
  })

  /**
   * ⚠️ THE FAILURE THIS IS FOR LOOKS FINE IN EVERY OTHER TEST. Choose who sways and where
   * each is in its lean from one hash, and the right number still move, each still takes 3.5
   * seconds, nothing pops — and the whole field leans left together and right together.
   */
  it('and the ones that do are not in step with each other', () => {
    const share = swayShare(2000)
    for (const t of [0.4, 1.9, 3.1]) {
      const now = FIELD_FULL.map((at) => swayOf(at, t, share)).filter((v) => v !== 0)
      expect(Math.max(...now) - Math.min(...now), `at ${t}s`).toBeGreaterThan(1.5)
      /* some each side of upright, in comparable numbers */
      const left = now.filter((v) => v < 0).length
      expect(left).toBeGreaterThan(now.length * 0.3)
      expect(left).toBeLessThan(now.length * 0.7)
    }
  })

  it('nobody pops when one more walks into view', () => {
    let worst = 0
    for (let n = 100; n < 420; n++) {
      const before = swayShare(n)
      const after = swayShare(n + 1)
      if (before === 1 && after === 1) continue
      for (const at of FIELD_FULL) {
        worst = Math.max(worst, Math.abs(swings(at, before) - swings(at, after)))
      }
    }
    /* a thirtieth of a lean is the most any stamp changes by: four over the budget */
    expect(worst).toBeGreaterThan(0)
    expect(worst).toBeLessThanOrEqual(1 / 30)
  })
})

describe('the bits that come off', () => {
  const AT = { x: 0.4217, y: 0.6381 }
  /** a stamp 200px by 250, and a cast landing 150px from its middle on the side `away` points from */
  const hitFrom = (away: Aimed, apart = 150): Struck => {
    const { marks } = stamps([{ at: AT, widePx: 200 }])
    const [hit] = struck(
      marks,
      null,
      [patch(pxFrom(AT, -away.x * apart, -away.y * apart), 60)],
      NOBODY,
    )
    return hit
  }
  const ROUND: Aimed[] = Array.from({ length: 16 }, (_, i) => ({
    x: Math.cos((i * Math.PI) / 8),
    y: Math.sin((i * Math.PI) / 8),
  }))

  it('six, off the side that was hit, up and away', () => {
    for (const away of ROUND) {
      const hit = hitFrom(away)
      const motes = motesFrom(hit, '#2e7d32')
      expect(motes).toHaveLength(6)
      for (const m of motes) {
        expect(m.ink).toBe('#2e7d32')
        expect(m.age).toBe(0)
        expect(m.from).toEqual(AT)
        /* it starts inside the picture: 100px from its middle to a side, 125 to its top… */
        expect(Math.abs(m.ox) * CREATURE).toBeLessThan(100)
        expect(Math.abs(m.oy) * CREATURE).toBeLessThan(125)
        /* …on the side the blow came from, not the far one */
        expect(m.ox * away.x + m.oy * away.y).toBeLessThan(0)
        /* always upward: up the screen is negative */
        expect(m.vy).toBeLessThan(0)
        /* a blow that came mostly from one side sends every one of them to the other */
        if (Math.abs(away.x) > 0.7) expect(Math.sign(m.vx)).toBe(Math.sign(away.x))
      }
      /* six different bits, not one drawn six times */
      expect(new Set(motes.map((m) => `${m.ox},${m.oy},${m.vx},${m.vy}`)).size).toBe(6)
      /* and from straight above or below they open out to both sides */
      if (Math.abs(away.x) < 1e-9) {
        expect(motes.some((m) => m.vx < 0)).toBe(true)
        expect(motes.some((m) => m.vx > 0)).toBe(true)
      }
    }
  })

  it('from on top of a big stamp they start under you, not at its far rim', () => {
    /* a rug 24 creatures across, and you swinging 3 creatures from its middle */
    const { marks } = stamps([{ at: AT, widePx: 24 * CREATURE }])
    const me = pxFrom(AT, -3 * CREATURE, 0)
    const [hit] = struck(
      marks,
      swing(me, { x: 1, y: 0 }, 0.9 * CREATURE, 0.3 * CREATURE),
      [],
      NOBODY,
    )
    for (const m of motesFrom(hit, '#6d4c41')) {
      const start = pxFrom(AT, m.ox * CREATURE, m.oy * CREATURE)
      expect(pxApart(start, me)).toBeLessThan(0.5 * CREATURE)
    }
  })

  /**
   * ⚠️ OFF THE PICTURE, AT THE PLACE YOU HIT IT. Leaning on a tall tree near its top, the bits come
   * off beside you and not half way down it; and over a long low fence they start on the fence and
   * not in the air above it, where a circle as wide as the fence would have put them.
   */
  it('they start inside the picture, by you, whatever shape the picture is', () => {
    for (const [ratio, widePx, w, h] of [
      [0.4, 528, 264, 660],
      [1, 528, 264, 264],
      [3, 528, 264, 88],
      [3, 60, 30, 10],
    ]) {
      const { marks } = stamps([{ at: AT, widePx }], shaped(ratio))
      for (const along of [-0.9, 0, 0.9])
        for (const [dx, dy, aim] of [
          [-w - 8, along * h, { x: 1, y: 0 }],
          [w + 8, along * h, { x: -1, y: 0 }],
          [along * w, -h - 8, { x: 0, y: 1 }],
          [along * w, h + 8, { x: 0, y: -1 }],
        ] as Array<[number, number, Aimed]>) {
          const say = `${ratio}, ${widePx} wide, from ${Math.round(dx)},${Math.round(dy)}`
          const [hit] = struck(marks, swing(pxFrom(AT, dx, dy), aim, 44, 26), [], NOBODY)
          expect(hit, say).toBeTruthy()
          for (const m of motesFrom(hit, '#2e7d32')) {
            /* on the picture, its very edge included */
            expect(Math.abs(m.ox) * CREATURE, `${say}: across`).toBeLessThan(w + 1e-6)
            expect(Math.abs(m.oy) * CREATURE, `${say}: down`).toBeLessThan(h + 1e-6)
            /* and by you: 15% of the way in from a side, and a third of a creature either way */
            expect(Math.abs(m.ox * CREATURE - dx), `${say}: beside you`).toBeLessThan(0.15 * w + 35)
            expect(Math.abs(m.oy * CREATURE - dy), `${say}: level with you`).toBeLessThan(
              0.15 * h + 35,
            )
          }
        }
    }
  })

  it('the same blow sheds the same bits', () => {
    const hit = hitFrom({ x: D, y: -D })
    expect(motesFrom(hit, '#2e7d32')).toEqual(motesFrom(hit, '#2e7d32'))
  })

  it('never more than two creatures from where it started, and pulled back down', () => {
    for (const away of ROUND) {
      for (const m of motesFrom(hitFrom(away), '#2e7d32')) {
        for (let i = 0; i <= 55; i++) {
          const { dx, dy } = moteAt({ ...m, age: i * 0.01 })
          expect(Math.hypot(dx - m.ox, dy - m.oy) * CREATURE).toBeLessThanOrEqual(2 * CREATURE)
        }
        /* three readings a tenth of a second apart: the bend in the path is how hard it is
           pulled, and it is pulled DOWN the screen at 6 creatures a second, each second */
        const y = (age: number) => moteAt({ ...m, age }).dy
        close((y(0.1) - 2 * y(0.2) + y(0.3)) / 0.01, 6, 'pulled down', 1e-6)
        const x = (age: number) => moteAt({ ...m, age }).dx
        close((x(0.1) - 2 * x(0.2) + x(0.3)) / 0.01, 0, 'and not sideways', 1e-6)
      }
    }
  })

  it('gone after 0.55s, and in the same place on a slow screen as on a fast one', () => {
    const slow = motesFrom(hitFrom({ x: 1, y: 0 }), '#2e7d32')
    const fast = motesFrom(hitFrom({ x: 1, y: 0 }), '#2e7d32')
    /* a third of a second is ten frames at 30 and forty-eight at 144 */
    for (let i = 0; i < 10; i++) stepMotes(slow, 1 / 30)
    for (let i = 0; i < 48; i++) stepMotes(fast, 1 / 144)
    expect(slow).toHaveLength(6)
    expect(fast).toHaveLength(6)
    for (let i = 0; i < 6; i++) {
      close(moteAt(slow[i]).dx, moteAt(fast[i]).dx, 'across')
      close(moteAt(slow[i]).dy, moteAt(fast[i]).dy, 'down')
    }
    /* 16 frames at 30 is 0.533s and 79 at 144 is 0.549s: still there. One more: gone. */
    for (let i = 10; i < 16; i++) stepMotes(slow, 1 / 30)
    for (let i = 48; i < 79; i++) stepMotes(fast, 1 / 144)
    expect(slow).toHaveLength(6)
    expect(fast).toHaveLength(6)
    expect(stepMotes(slow, 1 / 30)).toHaveLength(0)
    expect(stepMotes(fast, 1 / 144)).toHaveLength(0)
  })

  it('ages the ones it is given, and an empty sky is handed straight back', () => {
    const none: ReturnType<typeof motesFrom> = []
    expect(stepMotes(none, 0.016)).toBe(none)
    const some = motesFrom(hitFrom({ x: 0, y: 1 }), '#2e7d32')
    expect(stepMotes(some, 0.1)).toBe(some)
    /* a frame whose length is not a number takes them all rather than keeping them for ever */
    expect(stepMotes(some, Number.NaN)).toHaveLength(0)
  })

  it('a scratch handed to moteAt is the one written to', () => {
    const [m] = motesFrom(hitFrom({ x: 1, y: 0 }), '#2e7d32')
    const at = { dx: 9, dy: 9 }
    expect(moteAt({ ...m, age: 0.2 }, at)).toBe(at)
    expect(at).toEqual(moteAt({ ...m, age: 0.2 }))
  })

  it('ninety-six in the air at most: a stamp that would pass it sheds none', () => {
    const hit = hitFrom({ x: 1, y: 0 })
    const air: ReturnType<typeof motesFrom> = []
    for (let blows = 0; blows < 40; blows++) air.push(...motesFrom(hit, '#2e7d32', air.length))
    expect(air).toHaveLength(96)
    /* sixteen puffs is the air full; one mote short of full is still no room for six */
    expect(motesFrom(hit, '#2e7d32', 96)).toEqual([])
    expect(motesFrom(hit, '#2e7d32', 91)).toEqual([])
    expect(motesFrom(hit, '#2e7d32', 90)).toHaveLength(6)
  })
})

describe('how big a bit is drawn', () => {
  /** its radius on the glass, on a canvas that is always 1280 by 800 whatever shows it */
  const onGlass = (shown: number) => moteRadius(1280, 800, shown) * (shown / 1280)

  it('a twentieth of a creature on a desktop, and never too small to see on a phone', () => {
    /* the imagined field: a creature is 88px, so a twentieth of one is 4.4 */
    close(onGlass(1600), 4.4, 'on the big field')
    /* a phone's field, where a twentieth of a creature would be under a pixel */
    for (const shown of [300, 328, 360]) {
      expect(onGlass(shown) * 2, `${shown}px wide: across`).toBeGreaterThanOrEqual(3 - 1e-9)
      expect(onGlass(shown) * 2, `${shown}px wide: and still a speck`).toBeLessThan(4)
    }
    /* before the field has been measured it is nothing wide, and a size is still a size */
    expect(Number.isFinite(moteRadius(1280, 800, 0))).toBe(true)
  })
})

/**
 * ⚠️ FRAME BY FRAME, THE WAY THE LOOP CALLS IT. Everything above asks one function one
 * question; what a person sees is what they add up to over the dozen frames a swing is live.
 * The swing and the swell here are the fight's own — strikeSwipe and patchesOf — so "how long is
 * it live" is not a number this file made up.
 */
describe('one blow, over all the frames it lasts', () => {
  const KICK: Attack = {
    name: 'kick',
    from: 'leg',
    span: 0.36,
    live: [0.3, 0.7],
    reach: 1.1,
    rise: 0.5,
    bite: 7,
    shove: 1.2,
    lift: 0.4,
    rest: 0.3,
  }
  const ME: Spot = { x: 0.4127, y: 0.5838 }

  /** run a blow at a frame rate: when each rock started, and every bit that was ever shed */
  const play = (
    marks: Mark[],
    seconds: number,
    fps: number,
    blow: (t: number) => { swipe: Swipe | null; patches: Patch[] },
  ) => {
    const jolts = new Map<Mark, Jolt>()
    const motes: Mote[] = []
    const shed = new Set<Mote>()
    const began: Array<{ t: number; mark: Mark; push: number }> = []
    for (let i = 0; i <= Math.ceil(seconds * fps); i++) {
      const t = i / fps
      const { swipe, patches } = blow(t)
      stirUp(marks, swipe, patches, jolts, motes)
      for (const [mark, j] of jolts) if (j.age === 0) began.push({ t, mark, push: j.push })
      for (const m of motes) shed.add(m)
      stepJolts(jolts, 1 / fps)
      stepMotes(motes, 1 / fps)
    }
    return { began, shed: [...shed], jolts, motes }
  }

  it('a kick rocks what it reaches once, and sheds one puff, at any frame rate', () => {
    /* one a creature and a half in front, one as far behind */
    const { marks } = stamps([
      { at: pxFrom(ME, 1.5 * CREATURE, 0), widePx: 120 },
      { at: pxFrom(ME, -1.5 * CREATURE, 0), widePx: 120 },
    ])
    for (const fps of [30, 60, 144]) {
      let live = 0
      const { began, shed, jolts, motes } = play(marks, 1.2, fps, (t) => {
        const swipe = strikeSwipe(ME, { x: 1, y: 0 }, KICK, t)
        if (swipe) live++
        return { swipe, patches: [] }
      })
      /* the control: it really was live for several frames, or "once" would be no claim */
      expect(live, `${fps}fps`).toBeGreaterThan(3)
      expect(
        began.map((b) => b.mark),
        `${fps}fps`,
      ).toEqual([marks[0]])
      /* it was hit from its left, so it goes right */
      close(began[0].push, 1, 'thrown away from you')
      expect(shed).toHaveLength(6)
      /* the picture's own colour — green is what an OAK is mostly made of */
      expect(new Set(shed.map((m) => m.ink))).toEqual(new Set(['#2e7d32']))
      /* and it is all over: nothing left rocking and nothing left in the air */
      expect(jolts.size).toBe(0)
      expect(motes).toHaveLength(0)
    }
  })

  /**
   * ⚠️ NOT "ONCE PER BLOW", AND A SWELL IS WHERE THE DIFFERENCE SHOWS. It is live from 0.55s to
   * 1.5s and a rock lasts 0.38, so what it is standing on is shaken, comes to rest, and is shaken
   * again. The heaviest spins outlast a rock by a little and can do it too; a kick does not.
   */
  it('a swell shakes what it is standing on for as long as it lasts, and no sooner', () => {
    const { marks } = stamps([{ at: pxFrom(ME, 40, 30), widePx: 200 }])
    const { began, shed } = play(marks, 2.4, 60, (t) => ({
      swipe: null,
      patches: t < CAST.bloom.time ? patchesOf('bloom', ME, { x: 1, y: 0 }, t) : [],
    }))
    expect(began).toHaveLength(3)
    /* nothing while it is only a circle on the grass — a tree that shook then would be the
       scenery giving the answer early */
    expect(began[0].t).toBeGreaterThan(0.54)
    expect(began[0].t).toBeLessThan(0.6)
    for (let i = 1; i < 3; i++) {
      const gap = began[i].t - began[i - 1].t
      expect(gap).toBeGreaterThanOrEqual(0.38 - 1e-9)
      expect(gap).toBeLessThan(0.42)
    }
    expect(shed).toHaveLength(18)
  })

  it('a swell over a meadow: twelve rocking at most, and never more in the air than there is room for', () => {
    /* four hundred tufts, each a third of a creature, and nearly all inside where it ends up */
    const { marks } = stamps(
      scatter(400).map((p) => ({
        at: pxFrom(ME, (p.x - 0.5) * 200, (p.y - 0.5) * 200),
        widePx: CREATURE / 3,
      })),
    )
    const jolts = new Map<Mark, Jolt>()
    const motes: Mote[] = []
    let rocking = 0
    let flying = 0
    for (let i = 0; i < 90; i++) {
      stirUp(marks, null, patchesOf('bloom', ME, { x: 1, y: 0 }, i / 60), jolts, motes)
      rocking = Math.max(rocking, jolts.size)
      flying = Math.max(flying, motes.length)
      stepJolts(jolts, 1 / 60)
      stepMotes(motes, 1 / 60)
    }
    expect(rocking).toBe(12)
    expect(flying).toBeGreaterThan(12 * 6 - 1)
    expect(flying).toBeLessThanOrEqual(96)
  })
})

describe('what colour the bits are', () => {
  /**
   * ⚠️ EVERY FACTOR HAS A STROKE THAT WINS IF IT IS DROPPED. Green is the answer. Count
   * points alone and brown wins; forget opacity and blue does; forget how many points and
   * yellow does; count the eraser and it is pink by a mile. A fixture where green simply had
   * the most of everything would pass with any two of the three thrown away.
   */
  const tree: Drawing = {
    v: 1,
    name: 'tree',
    ratio: 0.7,
    bg: '#0a0a0a',
    fps: 6,
    strokes: [
      stroke('#2E7D32', 12, 0.06, 1),
      stroke('#6d4c41', 60, 0.01, 1, 'pencil'),
      stroke('#1565c0', 20, 0.08, 0.5, 'marker'),
      stroke('#2e7d32', 8, 0.06, 1, 'crayon'),
      stroke('#fdd835', 2, 0.2, 1, 'line'),
      stroke('#ff00ff', 400, 0.09, 1, 'eraser'),
      stroke('none', 300, 0.09, 1),
      stroke('rainbow', 300, 0.09, 1),
    ],
  }

  it('a tree drawn mostly in green sheds green', () => {
    /* two green strokes typed in two cases are one ink, and the answer is the plain one */
    expect(inkOf(tree)).toBe('#2e7d32')
    /* asked again, the same — it is remembered, not recounted into something else */
    expect(inkOf(tree)).toBe('#2e7d32')
  })

  it('nothing but rubbing out is white', () => {
    const rubbed: Drawing = { ...tree, strokes: [stroke('#ff00ff', 400, 0.09, 1, 'eraser')] }
    expect(inkOf(rubbed)).toBe('#ffffff')
    expect(inkOf({ ...tree, strokes: [] })).toBe('#ffffff')
    expect(
      inkOf({ ...tree, strokes: [stroke('none', 30, 0.05, 1), stroke('rainbow', 30, 0.05, 1)] }),
    ).toBe('#ffffff')
  })

  it('and only a plain colour ever comes back, whatever a drawing claims to hold', () => {
    const odd: Drawing = {
      ...tree,
      strokes: [
        stroke('url(#x)', 900, 0.09, 1),
        stroke('red', 900, 0.09, 1),
        stroke('#abc', 900, 0.09, 1),
        stroke('#0b6e4f', 3, 0.01, 0.4),
      ],
    }
    expect(inkOf(odd)).toBe('#0b6e4f')
  })
})
