import { describe, expect, it } from 'vitest'
import { CANOPY, canopy, ringAround, type Limb } from './canopy'
import {
  BOW_MOST,
  CANOPY_LEAVES,
  CLOUD_DEPTH,
  DETAIL_DEPTH,
  DETAIL_UP_TO,
  LEAF_REACH,
  LEAVES_AT_MOST,
  TAPER,
  aimLine,
  along,
  bareLeavesOn,
  bowOf,
  budsOn,
  cloudsOf,
  fallenUnder,
  halfWidth,
  leafKinds,
  leavesOn,
  lineageOf,
  nearestLimb,
  seedOf,
  tipBud,
  spinePath,
  sprigOn,
  sprigs,
  tipTurn,
  trunkArt,
  woodPath,
} from './canopyArt'
import { branchTree, type ChronicleBranch } from './branches'
import { stressTree } from './treeStress.fixture'
import type { Season } from './vitality'

/**
 * How the tree is drawn. Every expectation here is written from the PICTURE (a point is inside the
 * box, a leaf touches its branch, a tired limb hangs lower than a lively one) and measured without
 * the sums canopyArt.ts makes: a wood outline is read back out of its own path string, a distance
 * is found by walking the curve, and "inside the ring" is asked of the ring's corners.
 */

const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter']

const b = (id: string, parent: string | null, filed = 0, sort = 0): ChronicleBranch => ({
  id,
  parent,
  name: id,
  description: '',
  keywords: [],
  synonyms: [],
  rootWords: [],
  private: true,
  hidden: true,
  sort,
  colour: null,
  archived: false,
  filed: { activities: filed, goals: 0, routines: 0, notes: 0 },
})

/** a little generator, seeded, so a failing sweep can be run again */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 2 ** 32
  return seed / 2 ** 32
}
/** a random tree of up to `n` branches, at most four deep, as the server would allow */
const randomRows = (n: number, seed: number): ChronicleBranch[] => {
  const r = rng(seed)
  const rows: ChronicleBranch[] = []
  const depth = new Map<string, number>()
  for (let i = 0; i < n; i++) {
    const open = rows.filter((x) => depth.get(x.id)! < 4)
    const parent = open.length && r() < 0.7 ? open[Math.floor(r() * open.length)].id : null
    const id = `b${i}`
    depth.set(id, parent ? depth.get(parent)! + 1 : 1)
    rows.push(b(id, parent, Math.floor(r() * 120), Math.floor(r() * 5)))
  }
  return rows
}
/** every limb of forty trees of every size, and the tallest and widest a member can grow */
const sweep = (): Limb[] => {
  const out: Limb[] = []
  for (let seed = 1; seed <= 40; seed++)
    out.push(...canopy(branchTree(randomRows(1 + ((seed * 7) % 100), seed))).limbs)
  out.push(
    ...canopy(branchTree([b('a', null, 999), b('b', 'a', 999), b('c', 'b', 999), b('d', 'c', 999)]))
      .limbs,
  )
  out.push(...canopy(branchTree(stressTree().rows)).limbs)
  return out
}
const LIMBS = sweep()

const limb = (over: Partial<Limb> = {}): Limb => ({
  id: 'a',
  parent: null,
  depth: 1,
  x1: 500,
  y1: 440,
  x2: 600,
  y2: 330,
  angle: 42,
  growth: 1,
  width: 10,
  ...over,
})

type P = { x: number; y: number }
/** the limb's bend, walked in 200 steps: where it is, found without asking it how it got there */
const walk = (l: Limb, season: Season): P[] => {
  const bow = bowOf(l, season)
  return Array.from({ length: 201 }, (_, i) => along(l, bow, i / 200))
}
const nearest = (p: P, line: P[]) =>
  line.reduce((best, q) => Math.min(best, Math.hypot(p.x - q.x, p.y - q.y)), Infinity)
/** how far a point is from the straight line between a limb's two ends */
const offChord = (l: Limb, p: P) => {
  const [dx, dy] = [l.x2 - l.x1, l.y2 - l.y1]
  return Math.abs(dx * (p.y - l.y1) - dy * (p.x - l.x1)) / Math.hypot(dx, dy)
}
/** the corners of the wood's outline, read out of its path: the ribbon's, not the round knuckle's */
const outline = (d: string): P[] => {
  const ribbon = d.slice(0, d.indexOf('Z'))
  const pts: P[] = []
  for (const part of ribbon.split(/(?=[MLA])/)) {
    const n = part
      .slice(1)
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    /* an arc ends at its last two numbers; a move or a line is just a point */
    pts.push({ x: n[n.length - 2], y: n[n.length - 1] })
  }
  return pts
}
const inside = (p: P, poly: P[]) => {
  /* a point is inside a convex shape when it is on the same side of every edge */
  let sign = 0
  for (let i = 0; i < poly.length; i++) {
    const [a, c] = [poly[i], poly[(i + 1) % poly.length]]
    const cross = (c.x - a.x) * (p.y - a.y) - (c.y - a.y) * (p.x - a.x)
    if (Math.abs(cross) < 1e-9) continue
    if (sign === 0) sign = Math.sign(cross)
    else if (Math.sign(cross) !== sign) return false
  }
  return true
}
const cornersOf = (d: string): P[] =>
  [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }))

describe('a number from an id', () => {
  it('is the same every time, and between 0 and 1', () => {
    const ids = ['a', 'family', '6f1c2c1e-7c1b-4a55-9d0b-0d2f3c8a1b11', '']
    for (let i = 0; i < 500; i++) ids.push(`branch-${i}`)
    for (const id of ids) {
      const first = seedOf(id)
      for (let i = 0; i < 3; i++) expect(seedOf(id)).toBe(first)
      expect(first).toBeGreaterThanOrEqual(0)
      expect(first).toBeLessThan(1)
    }
  })

  it('differs from one branch to the next, so a tree does not lean as one', () => {
    const seen = new Set(Array.from({ length: 200 }, (_, i) => seedOf(`branch-${i}`)))
    expect(seen.size).toBeGreaterThan(150)
    /* and it is spread over the range, not bunched at one end */
    const low = [...seen].filter((s) => s < 0.5).length
    expect(low).toBeGreaterThan(60)
    expect(low).toBeLessThan(140)
  })
})

describe("a limb's bend", () => {
  it('leaves both ends where canopy.ts put them', () => {
    for (const l of LIMBS.slice(0, 400))
      for (const s of SEASONS) {
        const bow = bowOf(l, s)
        const [from, to] = [along(l, bow, 0), along(l, bow, 1)]
        expect(from.x).toBeCloseTo(l.x1, 6)
        expect(from.y).toBeCloseTo(l.y1, 6)
        expect(to.x).toBeCloseTo(l.x2, 6)
        expect(to.y).toBeCloseTo(l.y2, 6)
        expect(spinePath(l, bow).startsWith(`M ${l.x1} ${l.y1} Q `)).toBe(true)
        expect(spinePath(l, bow).endsWith(` ${l.x2} ${l.y2}`)).toBe(true)
      }
  })

  it('lifts in summer, hangs in autumn and hangs further in winter, on either side of the tree', () => {
    /* the middle of the limb, against the middle of the straight line between its ends: lower on
       the screen is a bigger y */
    const sag = (l: Limb, s: Season) => along(l, bowOf(l, s), 0.5).y - (l.y1 + l.y2) / 2
    let asked = 0
    for (const l of LIMBS) {
      /* a limb that is nearly upright has no downhill side to hang toward */
      if (Math.abs(l.x2 - l.x1) < 12) continue
      expect(sag(l, 'summer'), `${l.id} summer`).toBeLessThan(0)
      expect(sag(l, 'autumn'), `${l.id} autumn`).toBeGreaterThan(0)
      expect(sag(l, 'winter'), `${l.id} winter`).toBeGreaterThan(sag(l, 'autumn'))
      /* spring only leans, and by less than autumn hangs */
      expect(Math.abs(sag(l, 'spring'))).toBeLessThan(sag(l, 'autumn'))
      asked++
    }
    expect(asked).toBeGreaterThan(1000)
  })

  it('hangs outward as well as down: a tired limb reaches away from the trunk', () => {
    for (const l of [limb(), limb({ x2: 400 })]) {
      const mid = along(l, bowOf(l, 'winter'), 0.5)
      const away = Math.sign(l.x2 - l.x1)
      expect((mid.x - (l.x1 + l.x2) / 2) * away).toBeGreaterThan(0)
    }
  })

  it('is the mirror image on the other side of the trunk', () => {
    for (const s of SEASONS) {
      const [right, left] = [limb(), limb({ x2: 400 })]
      const [r, l] = [bowOf(right, s), bowOf(left, s)]
      expect(l.cx).toBeCloseTo(1000 - r.cx, 5)
      expect(l.cy).toBeCloseTo(r.cy, 5)
    }
  })

  it('an upright limb still says its season: its id picks the side it bends to', () => {
    const up = limb({ x2: 500, y2: 290 })
    expect(Math.abs(bowOf(up, 'winter').cx - 500)).toBeGreaterThan(10)
    expect(bowOf(up, 'winter')).toEqual(bowOf(up, 'winter'))
  })

  it('never strays further than BOW_MOST of its length, so the picture still fits', () => {
    let most = 0
    for (const l of LIMBS)
      for (const s of SEASONS) {
        const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1)
        const bow = bowOf(l, s)
        const off = offChord(l, { x: bow.cx, y: bow.cy }) / len
        /* a tenth of a unit of rounding, on the shortest twig there is */
        expect(off).toBeLessThanOrEqual(BOW_MOST + 0.2 / len)
        most = Math.max(most, off)
      }
    /* and the limit is used: winter with a lean comes close to it */
    expect(most).toBeGreaterThan(0.11)
  })
})

describe('the wood', () => {
  it('is widest where it leaves the wood it grows from and narrows all the way to the tip', () => {
    for (const l of [limb(), limb({ width: 2 }), limb({ width: 14, depth: 3 })]) {
      let last = Infinity
      for (let i = 0; i <= 20; i++) {
        const w = halfWidth(l, i / 20)
        expect(w).toBeLessThanOrEqual(last)
        expect(w).toBeGreaterThan(0)
        last = w
      }
      /* past the swelling at the join, the tip is TAPER of the branch's own width */
      expect(halfWidth(l, 1) / (halfWidth(l, 0.5) / (1 - (1 - TAPER) / 2))).toBeCloseTo(TAPER, 5)
      expect(halfWidth(l, 0)).toBeGreaterThan(halfWidth(l, 0.3))
    }
  })

  it('swells where it joins: the foot is wider than a straight taper from the tip would make it', () => {
    for (const l of [limb(), limb({ width: 2 }), limb({ width: 14, depth: 3 })]) {
      /* the line through the middle and the tip, carried back to the foot */
      const straight = halfWidth(l, 0.5) + (halfWidth(l, 0.5) - halfWidth(l, 1))
      expect(halfWidth(l, 0)).toBeGreaterThan(straight * 1.1)
      /* and the swelling is over by a third of the way along */
      const third = halfWidth(l, 1 / 3)
      expect(third).toBeCloseTo(straight - (straight - halfWidth(l, 1)) / 3, 5)
    }
  })

  it('draws that width: the outline is as wide as the limb at the foot and at the tip', () => {
    for (const s of SEASONS) {
      const l = limb()
      const pts = outline(woodPath(l, bowOf(l, s)))
      /* up one side, round the tip, back down the other: first and last are the foot's two edges */
      const foot = Math.hypot(pts[0].x - pts.at(-1)!.x, pts[0].y - pts.at(-1)!.y)
      expect(foot).toBeCloseTo(2 * halfWidth(l, 0), 0)
      const half = (pts.length - 1) / 2
      const tip = Math.hypot(
        pts[Math.floor(half)].x - pts[Math.ceil(half)].x,
        pts[Math.floor(half)].y - pts[Math.ceil(half)].y,
      )
      expect(tip).toBeLessThan(foot * 0.6)
      expect(tip).toBeGreaterThan(0)
    }
  })

  it('follows the bend: every corner of the outline is the limb’s own width from its middle', () => {
    for (const s of SEASONS)
      for (const l of [limb(), limb({ x2: 380, y2: 300, width: 14 }), limb({ width: 2 })]) {
        const line = walk(l, s)
        for (const p of outline(woodPath(l, bowOf(l, s)))) {
          const d = nearest(p, line)
          expect(d).toBeLessThanOrEqual(halfWidth(l, 0) + 0.2)
          expect(d).toBeGreaterThan(halfWidth(l, 1) - 0.2)
        }
      }
  })

  it('has a round knuckle at its foot, centred where the branch below it ends', () => {
    const tree = canopy(branchTree([b('a', null, 30), b('k', 'a', 12)]))
    const [parent, child] = tree.limbs
    const d = woodPath(child, bowOf(child, 'summer'))
    const knuckle = d.slice(d.indexOf('Z') + 1).trim()
    const m = knuckle.match(/^M (-?[\d.]+) (-?[\d.]+) a ([\d.]+) ([\d.]+) 0 1 0 ([\d.]+) 0/)!
    const [x, y, rx, ry, across] = m.slice(1).map(Number)
    expect(rx).toBe(ry)
    expect(across).toBeCloseTo(rx * 2, 1)
    /* its middle is the parent's tip, and it is as wide as the child's own foot */
    expect(x + rx).toBeCloseTo(parent.x2, 0)
    expect(y).toBeCloseTo(parent.y2, 1)
    expect(rx).toBeCloseTo(halfWidth(child, 0), 1)
  })

  it('a limb of no length at all is still a point, never a NaN', () => {
    const dot = limb({ x2: 500, y2: 440 })
    for (const s of SEASONS) {
      const bow = bowOf(dot, s)
      expect(bow).toEqual({ cx: 500, cy: 440 })
      expect(woodPath(dot, bow).includes('NaN')).toBe(false)
      for (const p of [...leavesOn(dot, 9, s, bow), ...budsOn(dot, bow), ...sprigOn(dot, bow)])
        for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true)
      expect(Number.isFinite(tipTurn(dot, bow))).toBe(true)
    }
  })

  it('stays in the picture in every season, for trees of every shape', () => {
    let checked = 0
    for (const l of LIMBS)
      for (const s of SEASONS) {
        const d = woodPath(l, bowOf(l, s))
        expect(d.includes('NaN')).toBe(false)
        for (const p of outline(d)) {
          expect(p.x).toBeGreaterThan(0)
          expect(p.x).toBeLessThan(CANOPY.width)
          expect(p.y).toBeGreaterThan(0)
          expect(p.y).toBeLessThan(CANOPY.height)
          checked++
        }
      }
    expect(checked).toBeGreaterThan(50000)
  })

  it('stays inside the ring the keyboard draws round a limb, however far it bends', () => {
    for (const l of LIMBS) {
      const ring = cornersOf(ringAround(l))
      expect(ring).toHaveLength(4)
      for (const s of SEASONS)
        for (const p of outline(woodPath(l, bowOf(l, s)))) expect(inside(p, ring), l.id).toBe(true)
    }
  })
})

describe('the trunk', () => {
  const t = trunkArt()
  const pts = cornersOf(t.body)

  it('is one closed shape, the same on both sides', () => {
    expect(t.body.trim().endsWith('Z')).toBe(true)
    const { x } = CANOPY.trunk
    /* every point has its twin across the middle, except the one on the middle itself */
    for (const p of pts.filter((q) => q.x !== x))
      expect(
        pts.some((q) => Math.abs(q.x - (2 * x - p.x)) < 0.01 && Math.abs(q.y - p.y) < 0.01),
        `${p.x},${p.y}`,
      ).toBe(true)
  })

  it('spreads at the foot, and stands exactly between the soil and the first branches', () => {
    const { x, foot, top } = CANOPY.trunk
    const widthAt = (y: number) =>
      Math.max(...pts.filter((p) => Math.abs(p.y - y) < 0.01).map((p) => Math.abs(p.x - x)))
    expect(widthAt(foot)).toBeGreaterThan(widthAt(top) * 2)
    for (const p of pts) {
      expect(p.y).toBeLessThanOrEqual(foot)
      /* its crown is a small dome over the fork, and no higher */
      expect(p.y).toBeGreaterThanOrEqual(top - 12)
      expect(Math.abs(p.x - x)).toBeLessThanOrEqual(widthAt(foot))
    }
    /* the first branches' knuckles sit on wood: the shoulder is wider than the fattest of them */
    expect(widthAt(top)).toBeGreaterThan(halfWidth(limb({ width: CANOPY.thick }), 0))
  })

  it('has its grain inside it', () => {
    const { x } = CANOPY.trunk
    for (const d of [t.lit, t.shade])
      for (const p of cornersOf(d)) expect(Math.abs(p.x - x)).toBeLessThan(20)
    expect(cornersOf(t.lit)[0].x).toBeLessThan(x)
    expect(cornersOf(t.shade)[0].x).toBeGreaterThan(x)
  })
})

describe('leaves', () => {
  it('nine in summer, six in spring, four in autumn, none in winter, and never more than there are', () => {
    const l = limb()
    expect(LEAVES_AT_MOST).toEqual({ summer: 9, spring: 6, autumn: 4, winter: 0 })
    expect(CANOPY_LEAVES).toBe(9)
    for (const s of SEASONS) {
      expect(leavesOn(l, 0, s)).toEqual([])
      expect(leavesOn(l, 500, s)).toHaveLength(LEAVES_AT_MOST[s])
      expect(leavesOn(l, 3, s)).toHaveLength(Math.min(3, LEAVES_AT_MOST[s]))
      expect(leavesOn(l, 2.9, s).length).toBeLessThanOrEqual(2)
      expect(leavesOn(l, -4, s)).toEqual([])
    }
  })

  it('grow from the wood, alternating sides, along the outer two thirds of the bend', () => {
    for (const s of ['summer', 'spring', 'autumn'] as Season[])
      for (const l of [limb(), limb({ x2: 380, y2: 300, width: 14 }), limb({ x2: 500, y2: 290 })]) {
        const line = walk(l, s)
        const ps = leavesOn(l, 9, s)
        ps.forEach((p, i) => {
          expect(p.side).toBe(i % 2 === 0 ? 1 : -1)
          /* its stem is on the branch, not floating beside it */
          expect(nearest(p, line)).toBeLessThanOrEqual(halfWidth(l, 1 / 3))
          /* how far along: the nearest of the 200 steps */
          const at =
            line.reduce(
              (best, q, k) =>
                Math.hypot(p.x - q.x, p.y - q.y) <
                Math.hypot(p.x - line[best].x, p.y - line[best].y)
                  ? k
                  : best,
              0,
            ) / 200
          expect(at).toBeGreaterThan(0.3)
          expect(at).toBeLessThan(1)
        })
        /* in order from the trunk outward, and on opposite sides of the middle of the wood */
        const far = ps.map((p) => Math.hypot(p.x - l.x1, p.y - l.y1))
        expect([...far].sort((a, c) => a - c)).toEqual(far)
      }
  })

  it('point outward and onward: away from the trunk, and off to their own side', () => {
    for (const s of ['summer', 'spring', 'autumn'] as Season[])
      for (const l of [limb(), limb({ x2: 400 }), limb({ x2: 500, y2: 290 })]) {
        const line = walk(l, s)
        for (const p of leavesOn(l, 9, s)) {
          /* which way the leaf points, from its turn: 0 is straight up, clockwise */
          const rad = (p.turn * Math.PI) / 180
          const [px, py] = [Math.sin(rad), -Math.cos(rad)]
          const k = line.reduce(
            (best, q, i) =>
              Math.hypot(p.x - q.x, p.y - q.y) < Math.hypot(p.x - line[best].x, p.y - line[best].y)
                ? i
                : best,
            0,
          )
          const [a, c] = [line[Math.max(0, k - 1)], line[Math.min(200, k + 1)]]
          const [tx, ty] = [c.x - a.x, c.y - a.y]
          const len = Math.hypot(tx, ty)
          /* onward: it leans the way the branch is growing */
          expect((px * tx + py * ty) / len).toBeGreaterThan(0.3)
          /* outward: and to the side it sits on */
          expect(((px * -ty + py * tx) / len) * p.side).toBeGreaterThan(0.3)
        }
      }
  })

  it('stay in the picture at full reach, in every season, for trees of every shape', () => {
    let checked = 0
    for (const l of LIMBS)
      for (const s of SEASONS) {
        const bow = bowOf(l, s)
        const dots = [
          ...leavesOn(l, 50, s, bow),
          ...bareLeavesOn(l, 50, bow),
          ...fallenUnder(l, 4, bow),
        ]
        for (const p of dots) {
          expect(p.x - LEAF_REACH).toBeGreaterThan(0)
          expect(p.x + LEAF_REACH).toBeLessThan(CANOPY.width)
          expect(p.y - LEAF_REACH).toBeGreaterThan(0)
          expect(p.y + LEAF_REACH).toBeLessThan(CANOPY.height)
          expect(Number.isFinite(p.turn)).toBe(true)
          checked++
        }
      }
    expect(checked).toBeGreaterThan(20000)
  })

  it('the tip of a limb points the way the limb ENDS, not the way it set out', () => {
    /* a limb that sets out up and to the right and curls over: the last step of the walk says
       which way it is heading when it stops */
    for (const l of [limb({ x2: 650, y2: 439 }), limb({ x2: 350, y2: 439 }), limb()]) {
      const bow = { cx: (l.x1 + l.x2) / 2, cy: 370 }
      const line = Array.from({ length: 201 }, (_, i) => along(l, bow, i / 200))
      const [a, c] = [line[199], line[200]]
      const heading = (Math.atan2(c.x - a.x, -(c.y - a.y)) * 180) / Math.PI
      expect(tipTurn(l, bow)).toBeCloseTo(heading, 0)
      /* and that is a different way from the one it left the trunk in */
      const [d, e] = [line[0], line[1]]
      const leaving = (Math.atan2(e.x - d.x, -(e.y - d.y)) * 180) / Math.PI
      expect(Math.abs(heading - leaving)).toBeGreaterThan(10)
    }
    /* straight up is 0, clockwise: a level limb to the right ends at 90, to the left at -90 */
    expect(tipTurn(limb({ x2: 650, y2: 440 }), { cx: 575, cy: 440 })).toBeCloseTo(90, 0)
    expect(tipTurn(limb({ x2: 350, y2: 440 }), { cx: 425, cy: 440 })).toBeCloseTo(-90, 0)
  })
})

describe('a bare branch', () => {
  it('carries three to five buds on its bark, the same ones every draw', () => {
    const counts = new Set<number>()
    for (const l of LIMBS.slice(0, 600)) {
      const bow = bowOf(l, 'winter')
      const buds = budsOn(l, bow)
      expect(buds).toEqual(budsOn(l, bow))
      expect(buds.length).toBeGreaterThanOrEqual(3)
      expect(buds.length).toBeLessThanOrEqual(5)
      counts.add(buds.length)
      const line = walk(l, 'winter')
      for (const p of buds) {
        /* on the bark: just outside the wood, never floating off it */
        expect(nearest(p, line)).toBeLessThanOrEqual(halfWidth(l, 0.3) + 2.6)
        expect(p.x).toBeGreaterThan(0)
        expect(p.x).toBeLessThan(CANOPY.width)
        expect(p.y).toBeGreaterThan(0)
      }
    }
    expect([...counts].sort()).toEqual([3, 4, 5])
  })

  it('keeps two leaves as outlines at most, and none if nothing is filed there', () => {
    const l = limb()
    const bow = bowOf(l, 'winter')
    expect(bareLeavesOn(l, 0, bow)).toEqual([])
    expect(bareLeavesOn(l, 1, bow)).toHaveLength(1)
    expect(bareLeavesOn(l, 400, bow)).toHaveLength(2)
  })
})

describe('an autumn branch', () => {
  it('has let one or two leaves go: clear of the wood, lower than where they grew, never above it', () => {
    const counts = new Set<number>()
    for (const l of LIMBS) {
      const bow = bowOf(l, 'autumn')
      const down = fallenUnder(l, 4, bow)
      expect(down.length === 1 || down.length === 2).toBe(true)
      counts.add(down.length)
      const line = walk(l, 'autumn')
      for (const p of down) {
        const gap = nearest(p, line)
        /* clear of the bark, and near enough to read as that branch's */
        expect(gap, l.id).toBeGreaterThan(halfWidth(l, 0.55) + 4)
        expect(gap).toBeLessThan(45)
        /* none of its own branch is underneath it: it has fallen, not been thrown */
        for (const q of line) if (Math.abs(q.x - p.x) < 3) expect(q.y, l.id).toBeLessThan(p.y)
        /* and it is lower than the tip it could have grown at */
        expect(p.y).toBeGreaterThan(l.y2)
      }
    }
    expect([...counts].sort()).toEqual([1, 2])
  })

  it('has lost none when it shows fewer than two: one thing filed is not a branch shedding', () => {
    const l = limb()
    const bow = bowOf(l, 'autumn')
    expect(fallenUnder(l, 0, bow)).toEqual([])
    expect(fallenUnder(l, 1, bow)).toEqual([])
    expect(fallenUnder(l, 2, bow).length).toBeGreaterThan(0)
  })
})

describe('the soft shapes behind the boughs', () => {
  it('are three rounds on each of the first two levels, and nothing on a twig', () => {
    expect(CLOUD_DEPTH).toBe(2)
    for (const l of LIMBS.slice(0, 800)) {
      const rounds = cloudsOf(l, bowOf(l, 'summer'))
      expect(rounds).toHaveLength(l.depth <= 2 ? 3 : 0)
    }
  })

  it('sit over the outer half of the bough and stay in the picture', () => {
    let checked = 0
    for (const l of LIMBS)
      for (const s of SEASONS) {
        const line = walk(l, s).slice(100)
        for (const c of cloudsOf(l, bowOf(l, s))) {
          /* the bough passes through it: the round covers some of the outer half */
          expect(nearest(c, line)).toBeLessThan(c.r)
          /* in proportion to its bough: big enough to see, never so big it is the whole tree's */
          const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1)
          expect(c.r).toBeGreaterThan(len / 5)
          expect(c.r).toBeLessThan(Math.max(24, len / 2))
          expect(c.x - c.r).toBeGreaterThan(0)
          expect(c.x + c.r).toBeLessThan(CANOPY.width)
          expect(c.y - c.r).toBeGreaterThan(0)
          expect(c.y + c.r).toBeLessThan(CANOPY.height)
          checked++
        }
      }
    expect(checked).toBeGreaterThan(3000)
  })
})

describe('what kind each leaf is', () => {
  const F = (activities: number, goals: number, routines: number, notes: number) => ({
    activities,
    goals,
    routines,
    notes,
  })

  it('takes the kinds in turn, so one goal among forty activities is still drawn', () => {
    expect(leafKinds(F(40, 1, 0, 0), null)).toBe('agaaaaaaa')
    expect(leafKinds(F(40, 1, 0, 0), null)).toContain('g')
    expect(leafKinds(F(3, 3, 3, 3), null)).toBe('agrnagrna')
  })

  it('never draws more of a kind than there are, nor more leaves than a limb holds', () => {
    const r = rng(7)
    for (let i = 0; i < 300; i++) {
      const f = F(
        ...([0, 0, 0, 0].map(() => Math.floor(r() * 6)) as [number, number, number, number]),
      )
      const out = leafKinds(f, null)
      const total = f.activities + f.goals + f.routines + f.notes
      expect(out).toHaveLength(Math.min(CANOPY_LEAVES, total))
      const n = (ch: string) => [...out].filter((c) => c === ch).length
      expect(n('a')).toBeLessThanOrEqual(f.activities)
      expect(n('g')).toBeLessThanOrEqual(f.goals)
      expect(n('r')).toBeLessThanOrEqual(f.routines)
      expect(n('n')).toBeLessThanOrEqual(f.notes)
      /* and nothing is left out while there is room: every kind that exists shows up */
      if (total <= CANOPY_LEAVES) {
        expect(n('a')).toBe(f.activities)
        expect(n('n')).toBe(f.notes)
      } else
        for (const [ch, have] of [
          ['a', f.activities],
          ['g', f.goals],
          ['r', f.routines],
          ['n', f.notes],
        ] as const)
          if (have > 0) expect(n(ch), ch).toBeGreaterThan(0)
    }
  })

  it('shows only the kind the filter strip is on, and as many as asked for', () => {
    expect(leafKinds(F(4, 2, 1, 5), 'goals')).toBe('gg')
    expect(leafKinds(F(4, 2, 1, 5), 'notes')).toBe('nnnnn')
    expect(leafKinds(F(40, 0, 0, 0), 'activities')).toBe('a'.repeat(CANOPY_LEAVES))
    expect(leafKinds(F(4, 2, 1, 5), 'routines', 6)).toBe('r')
    expect(leafKinds(F(4, 2, 1, 5), null, 6)).toBe('agrnag')
    expect(leafKinds(F(0, 0, 0, 0), null)).toBe('')
    expect(leafKinds(F(2.9, -3, 0, 0), null)).toBe('aa')
  })
})

describe('a big tree', () => {
  const big = canopy(branchTree(stressTree().rows)).limbs
  const small = canopy(branchTree(randomRows(DETAIL_UP_TO, 5))).limbs

  /** the branches above one and inside it, found the slow way: by asking each branch its parent */
  const lineSlowly = (limbs: Limb[], id: string): Set<string> => {
    const up = new Map(limbs.map((l) => [l.id, l.parent]))
    const out = new Set<string>([id])
    for (let at = up.get(id); at; at = up.get(at)) out.add(at)
    for (const l of limbs)
      for (let at: string | null | undefined = l.id; at; at = up.get(at))
        if (at === id) out.add(l.id)
    return out
  }

  it('a picked branch keeps itself, the ones above it and everything inside it', () => {
    for (const limbs of [big, small])
      for (const l of limbs) expect(lineageOf(limbs, l.id), l.id).toEqual(lineSlowly(limbs, l.id))
    /* and that is some of the tree, never all of it: a sibling steps back */
    const kept = lineageOf(big, big.find((l) => l.depth === 2)!.id)!
    expect(kept.size).toBeGreaterThan(1)
    expect(kept.size).toBeLessThan(big.length / 2)
  })

  it('nothing is picked out for the Root Bed, for nothing, or for a branch that is not there', () => {
    expect(lineageOf(big, null)).toBeNull()
    expect(lineageOf(big, '')).toBeNull()
    expect(lineageOf(big, 'no-such-branch')).toBeNull()
  })

  it('up to 24 branches every limb keeps its leaves; one more and the small twigs become sprigs', () => {
    expect(DETAIL_UP_TO).toBe(24)
    expect(small).toHaveLength(24)
    expect(sprigs(small, null).size).toBe(0)
    const over = canopy(branchTree(randomRows(25, 5))).limbs
    const twigs = over.filter((l) => l.depth > DETAIL_DEPTH)
    expect(twigs.length).toBeGreaterThan(0)
    expect(sprigs(over, null)).toEqual(new Set(twigs.map((l) => l.id)))
  })

  it('the first two levels always keep their leaves, and so does a picked branch’s whole line', () => {
    const none = sprigs(big, null)
    for (const l of big) expect(none.has(l.id)).toBe(l.depth > 2)
    const deep = big.find((l) => l.depth === 4)!
    const kept = lineageOf(big, deep.id)!
    const picked = sprigs(big, kept)
    for (const id of kept) expect(picked.has(id)).toBe(false)
    expect(picked.size).toBe(none.size - [...kept].filter((id) => none.has(id)).length)
  })

  it('a hundred branches draw fewer than 450 leaves and buds, against 900 leaf by leaf', () => {
    const drawn = (season: Season, small: ReadonlySet<string>) =>
      big.reduce((n, l) => {
        const bow = bowOf(l, season)
        if (small.has(l.id)) return n + sprigOn(l, bow).length
        const leaves = season === 'winter' ? bareLeavesOn(l, 9, bow) : leavesOn(l, 9, season, bow)
        return (
          n +
          leaves.length +
          (season === 'summer' ? 1 : 0) +
          (season === 'autumn' ? fallenUnder(l, leaves.length, bow).length : 0) +
          (season === 'winter' ? budsOn(l, bow).length : 0)
        )
      }, 0)
    expect(big).toHaveLength(100)
    for (const s of SEASONS) expect(drawn(s, sprigs(big, null)), s).toBeLessThan(450)
    /* and leaf by leaf, which is what the sprigs are for, is more than twice that */
    expect(drawn('summer', new Set())).toBeGreaterThan(900)
  })

  it('a sprig is one bud at the tip, sometimes with a second a little way back', () => {
    const counts = new Set<number>()
    for (const l of big.filter((x) => x.depth > 2)) {
      const bow = bowOf(l, 'spring')
      const dots = sprigOn(l, bow)
      counts.add(dots.length)
      /* the first is at the tip, just past the wood */
      expect(Math.hypot(dots[0].x - l.x2, dots[0].y - l.y2)).toBeLessThan(4)
      for (const p of dots) expect(nearest(p, walk(l, 'spring'))).toBeLessThan(halfWidth(l, 0) + 4)
    }
    expect([...counts].sort()).toEqual([1, 2])
  })
})

describe('which limb a touch means', () => {
  const summer = () => 'summer' as Season

  it('a touch on a limb’s own bend is that limb, for every limb of every tree in every season', () => {
    let asked = 0
    for (let seed = 1; seed <= 12; seed++) {
      const limbs = canopy(branchTree(randomRows(1 + ((seed * 9) % 100), seed))).limbs
      for (const s of SEASONS)
        for (const l of limbs) {
          /* three fifths of the way along, where no other limb starts or ends */
          const p = walk(l, s)[120]
          expect(
            nearestLimb(limbs, () => s, p, 19),
            `${seed} ${s} ${l.id}`,
          ).toBe(l.id)
          asked++
        }
    }
    expect(asked).toBeGreaterThan(1500)
  })

  it('is the nearer of two limbs whichever was drawn last: the fault a band on each limb had', () => {
    const [a, c] = [limb({ id: 'a', x2: 560, y2: 330 }), limb({ id: 'c', x2: 590, y2: 345 })]
    /* a point 4 units off the first limb's bend, on the side the second one is */
    const on = walk(a, 'summer')[120]
    const p = { x: on.x + 4, y: on.y }
    const [toA, toC] = [nearest(p, walk(a, 'summer')), nearest(p, walk(c, 'summer'))]
    expect(toA).toBeLessThan(toC)
    /* and the second is within reach too, so a band on each would both have claimed it */
    expect(toC).toBeLessThan(19)
    expect(nearestLimb([a, c], summer, p, 19)).toBe('a')
    expect(nearestLimb([c, a], summer, p, 19)).toBe('a')
  })

  it('is nothing when no limb is within reach, and reach is a distance from the bend', () => {
    const l = limb({ x2: 500, y2: 290 })
    const mid = walk(l, 'spring')[100]
    expect(nearestLimb([l], () => 'spring', { x: 40, y: 40 }, 19)).toBeNull()
    expect(nearestLimb([], summer, mid, 19)).toBeNull()
    for (const reach of [8, 19, 55]) {
      expect(nearestLimb([l], () => 'spring', { x: mid.x + reach - 1.5, y: mid.y }, reach)).toBe(
        'a',
      )
      expect(
        nearestLimb([l], () => 'spring', { x: mid.x + reach + 1.5, y: mid.y }, reach),
      ).toBeNull()
      /* past the tip counts from the tip, not from the line carried on */
      expect(nearestLimb([l], () => 'spring', { x: l.x2, y: l.y2 - reach - 1.5 }, reach)).toBeNull()
      expect(nearestLimb([l], () => 'spring', { x: l.x2, y: l.y2 - reach + 1.5 }, reach)).toBe('a')
    }
  })

  it('follows the season’s bend: where a winter limb hangs is where it is touched', () => {
    const l = limb({ x2: 640, y2: 400, id: 'w' })
    const [inWinter, inSummer] = [walk(l, 'winter')[100], walk(l, 'summer')[100]]
    const gap = Math.hypot(inWinter.x - inSummer.x, inWinter.y - inSummer.y)
    expect(gap).toBeGreaterThan(10)
    expect(nearestLimb([l], () => 'winter', inWinter, 4)).toBe('w')
    expect(nearestLimb([l], () => 'summer', inWinter, 4)).toBeNull()
  })
})

describe('a branch with nothing in it yet', () => {
  it('has a bud just past its tip, carrying on the way the limb was going', () => {
    for (const s of SEASONS)
      for (const l of LIMBS) {
        const w = walk(l, s)
        const [before, tip] = [w[w.length - 2], w[w.length - 1]]
        const b = tipBud(l, bowOf(l, s))
        const off = Math.hypot(b.x - tip.x, b.y - tip.y)
        /* three units out, give or take the tenth it is rounded to */
        expect(off, l.id).toBeGreaterThan(2.8)
        expect(off, l.id).toBeLessThan(3.2)
        /* and outward: further along the curve's own heading, not back down the limb */
        const heading = Math.hypot(tip.x - before.x, tip.y - before.y) || 1
        const out =
          ((b.x - tip.x) * (tip.x - before.x) + (b.y - tip.y) * (tip.y - before.y)) / heading
        expect(out, l.id).toBeGreaterThan(2.5)
        expect(b.x).toBeGreaterThanOrEqual(0)
        expect(b.x).toBeLessThanOrEqual(CANOPY.width)
        expect(b.y).toBeGreaterThanOrEqual(0)
      }
  })

  it('is the same bud a sprig starts with, so a twig does not jump when it is picked', () => {
    for (const l of LIMBS.slice(0, 200)) {
      const b = bowOf(l, 'spring')
      expect(sprigOn(l, b)[0]).toEqual(tipBud(l, b))
    }
  })
})

describe('where a waiting thing would go', () => {
  /* the pot's rim as the picture draws it: under the trunk, 170 either side */
  const RIM = { x: CANOPY.trunk.x, y: CANOPY.trunk.foot - 6, half: 170 }
  /** the line's three points, read back out of its own path */
  const read = (d: string) => {
    const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number)
    expect(d).toMatch(/^M [\d.-]+ [\d.-]+ Q [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+$/)
    return { from: { x: n[0], y: n[1] }, bend: { x: n[2], y: n[3] }, to: { x: n[4], y: n[5] } }
  }
  /** the line, walked: every point of a curve with one bend, from its three points alone */
  const trace = (d: string): P[] => {
    const { from, bend, to } = read(d)
    return Array.from({ length: 101 }, (_, i) => {
      const [t, u] = [i / 100, 1 - i / 100]
      return {
        x: u * u * from.x + 2 * u * t * bend.x + t * t * to.x,
        y: u * u * from.y + 2 * u * t * bend.y + t * t * to.y,
      }
    })
  }
  const each = (see: (l: Limb, season: Season, a: ReturnType<typeof aimLine>) => void) => {
    let n = 0
    for (const l of LIMBS)
      for (const season of SEASONS) {
        see(l, season, aimLine(l, bowOf(l, season), RIM))
        n++
      }
    expect(n).toBeGreaterThan(4000)
  }

  it('leaves the pot’s rim on the limb’s own side of the trunk', () => {
    each((l, season, a) => {
      const { from, to } = read(a.d)
      expect(from.y, l.id).toBe(RIM.y)
      expect(Math.abs(from.x - RIM.x), l.id).toBeLessThan(RIM.half)
      expect(Math.abs(from.x - RIM.x), l.id).toBeGreaterThan(RIM.half / 3)
      /* a landing place dead above the trunk has no side, and either will do */
      if (Math.abs(to.x - RIM.x) > 0.1)
        expect(Math.sign(from.x - RIM.x), `${l.id} ${season}`).toBe(Math.sign(to.x - RIM.x))
    })
  })

  it('lands on the limb’s bend, about two thirds of the way out, for every limb in every season', () => {
    each((l, season, a) => {
      const { to } = read(a.d)
      expect({ x: a.x, y: a.y }).toEqual(to)
      const line = walk(l, season)
      const gap = nearest(to, line)
      /* on the bend, to the tenth of a unit the path is written in */
      expect(gap, `${l.id} ${season}`).toBeLessThan(0.6)
      /* and how far out: past the middle, where the leaves are, and short of the tip, where a
         crown or a bud already is. The walked point nearest it says which */
      const i = line.findIndex((q) => Math.hypot(q.x - to.x, q.y - to.y) === gap)
      expect(i / 200, `${l.id} ${season}`).toBeGreaterThan(0.6)
      expect(i / 200, `${l.id} ${season}`).toBeLessThan(0.8)
    })
  })

  it('never leaves the picture, and never dips below the pot’s rim', () => {
    each((l, season, a) => {
      /* the box the walked line fits in, asked once a line: a hundred points of four thousand
         lines is too many questions to put one at a time */
      const line = trace(a.d)
      const [xs, ys] = [line.map((p) => p.x), line.map((p) => p.y)]
      const box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      if (box[0] < 0 || box[1] > CANOPY.width || box[2] < 0 || box[3] > RIM.y)
        expect.fail(`${l.id} ${season}: the line spans ${box.join(', ')}`)
    })
  })

  it('swings out round the tree, never straight up the trunk', () => {
    each((l, season, a) => {
      const { from, to } = read(a.d)
      const mid = trace(a.d)[50]
      const straight = (from.x + to.x) / 2
      const side = Math.sign(from.x - RIM.x)
      /* the middle of the line is further from the trunk than a ruler between its ends would be,
         by 30 of the picture's units or more: 8 pixels on a phone, enough to see as a curve. And
         that is every line, for there is no edge near enough to any of them to hold one in */
      expect((mid.x - straight) * side, `${l.id} ${season}`).toBeGreaterThan(30)
      /* and a curve, not a loop: its outermost point is no more than 40 past the further of its
         two ends, so it goes round its own limb and does not set off across the next one */
      const out = Math.max(...trace(a.d).map((p) => (p.x - RIM.x) * side))
      const ends = Math.max((from.x - RIM.x) * side, (to.x - RIM.x) * side)
      expect(out - ends, `${l.id} ${season}`).toBeLessThan(40)
    })
  })

  it('the leaf it lands as points onward, and leans to the side the line came in from', () => {
    each((l, season, a) => {
      const turn = (a.turn * Math.PI) / 180
      const points = { x: Math.sin(turn), y: -Math.cos(turn) }
      /* onward: with the way the limb runs, foot to tip */
      const [dx, dy] = [l.x2 - l.x1, l.y2 - l.y1]
      expect(points.x * dx + points.y * dy, `${l.id} ${season}`).toBeGreaterThan(0)
      /* and turned off the limb's own line toward the line's side: clockwise on the right of the
         trunk, the other way on the left (the picture's y runs down the page) */
      const side = Math.sign(read(a.d).from.x - RIM.x)
      expect((dx * points.y - dy * points.x) * side, `${l.id} ${season}`).toBeGreaterThan(0)
    })
  })

  it('two limbs get two lines, and the same limb the same line twice', () => {
    const [one, two] = [LIMBS[0], LIMBS[1]]
    expect(aimLine(one, bowOf(one, 'summer'), RIM)).toEqual(aimLine(one, bowOf(one, 'summer'), RIM))
    expect(aimLine(one, bowOf(one, 'summer'), RIM).d).not.toBe(
      aimLine(two, bowOf(two, 'summer'), RIM).d,
    )
  })
})
