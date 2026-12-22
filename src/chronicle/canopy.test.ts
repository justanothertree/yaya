import { describe, expect, it } from 'vitest'
import { CANOPY, CANOPY_LEAVES, canopy, growthOf, leavesOn, type Limb } from './canopy'
import { branchTree, type ChronicleBranch } from './branches'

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

const lengthOf = (l: Limb) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1)

describe('growth', () => {
  it('starts at the least, is full at fullAt, and never more', () => {
    expect(growthOf(0)).toBe(CANOPY.least)
    expect(growthOf(CANOPY.fullAt)).toBeCloseTo(1, 10)
    expect(growthOf(CANOPY.fullAt * 10)).toBe(1)
    expect(growthOf(-5)).toBe(CANOPY.least)
  })

  it('only ever grows, and the first few things count most', () => {
    let last = 0
    for (let t = 0; t <= 60; t++) {
      expect(growthOf(t)).toBeGreaterThanOrEqual(last)
      last = growthOf(t)
    }
    expect(growthOf(5) - growthOf(0)).toBeGreaterThan(growthOf(40) - growthOf(35))
  })
})

describe('the layout', () => {
  it('is only a trunk when there are no branches', () => {
    const c = canopy([])
    expect(c.limbs).toEqual([])
    expect(c.trunk).toMatchObject({ x1: CANOPY.trunk.x, y2: CANOPY.trunk.top })
    expect(c.viewBox).toBe(`0 0 ${CANOPY.width} ${CANOPY.height}`)
  })

  it('a lone branch stands straight up from the trunk', () => {
    const [l] = canopy(branchTree([b('a', null)])).limbs
    expect(l).toMatchObject({
      x1: CANOPY.trunk.x,
      y1: CANOPY.trunk.top,
      x2: CANOPY.trunk.x,
      angle: 0,
    })
  })

  it('draws each branch from the tip of the one it is in', () => {
    const c = canopy(branchTree(randomRows(60, 7)))
    const by = new Map(c.limbs.map((l) => [l.id, l]))
    for (const l of c.limbs) {
      const from = l.parent ? by.get(l.parent)! : { x2: CANOPY.trunk.x, y2: CANOPY.trunk.top }
      expect([l.x1, l.y1]).toEqual([from.x2, from.y2])
    }
  })

  it('is as long as its depth allows, times its growth, measured from its own ends', () => {
    const rows = [b('a', null, 40), b('a1', 'a', 0), b('a11', 'a1', 3), b('a111', 'a11', 0)]
    /* what is filed in each branch and everything below it, counted by hand from the rows */
    const under: Record<string, number> = { a: 43, a1: 3, a11: 3, a111: 0 }
    for (const l of canopy(branchTree(rows)).limbs) {
      expect(lengthOf(l)).toBeCloseTo(CANOPY.reach[l.depth] * growthOf(under[l.id]), 1)
    }
  })

  it('keeps the tree order left to right', () => {
    const rows = [b('c', null, 0, 3), b('a', null, 0, 1), b('b', null, 0, 2)]
    const top = canopy(branchTree(rows)).limbs
    expect(top.map((l) => l.id)).toEqual(['a', 'b', 'c'])
    expect(top[0].x2).toBeLessThan(top[1].x2)
    expect(top[1].x2).toBeLessThan(top[2].x2)
  })

  it('shares the fan by twigs: a branch carrying three gets three times a bare one', () => {
    const rows = [
      b('bare', null, 0, 1),
      b('busy', null, 0, 2),
      b('k1', 'busy'),
      b('k2', 'busy'),
      b('k3', 'busy'),
    ]
    const by = new Map(canopy(branchTree(rows)).limbs.map((l) => [l.id, l]))
    const step = CANOPY.spread / 4
    expect(by.get('bare')!.angle).toBeCloseTo(-CANOPY.spread / 2 + step / 2, 2)
    expect(by.get('busy')!.angle).toBeCloseTo(-CANOPY.spread / 2 + step + (3 * step) / 2, 2)
    expect(['k1', 'k2', 'k3'].map((k) => by.get(k)!.angle)).toEqual(
      [1.5, 2.5, 3.5].map((i) => Math.round((-CANOPY.spread / 2 + i * step) * 100) / 100),
    )
  })

  it('a thicker branch carries more twigs, and a deeper one is thinner', () => {
    const rows = [
      b('bare', null, 0, 1),
      b('busy', null, 0, 2),
      b('k1', 'busy'),
      b('k2', 'busy'),
      b('k3', 'busy'),
    ]
    const by = new Map(canopy(branchTree(rows)).limbs.map((l) => [l.id, l]))
    expect(by.get('busy')!.width).toBeGreaterThan(by.get('bare')!.width)
    expect(by.get('k1')!.width).toBeLessThan(by.get('busy')!.width)
  })

  it('fits the box and every branch climbs, for trees of every shape', () => {
    let checked = 0
    for (let seed = 1; seed <= 40; seed++) {
      const c = canopy(branchTree(randomRows(1 + ((seed * 7) % 100), seed)))
      for (const l of c.limbs) {
        for (const v of [l.x1, l.y1, l.x2, l.y2, l.width, l.angle, l.growth])
          expect(Number.isFinite(v)).toBe(true)
        expect(l.x2).toBeGreaterThan(0)
        expect(l.x2).toBeLessThan(CANOPY.width)
        expect(l.y2).toBeGreaterThan(0)
        expect(l.y2).toBeLessThan(l.y1)
        expect(Math.abs(l.angle)).toBeLessThanOrEqual(CANOPY.spread / 2)
        for (const p of leavesOn(l, 50)) {
          expect(p.x).toBeGreaterThan(0)
          expect(p.x).toBeLessThan(CANOPY.width)
          expect(p.y).toBeGreaterThan(0)
        }
        checked++
      }
    }
    expect(checked).toBeGreaterThan(1000)
  })

  it('the tallest tree the server allows, a chain four deep and fully grown, still fits', () => {
    const rows = [b('a', null, 999), b('b', 'a', 999), b('c', 'b', 999), b('d', 'c', 999)]
    const top = Math.min(...canopy(branchTree(rows)).limbs.map((l) => l.y2))
    expect(top).toBeGreaterThan(0)
    expect(top).toBeCloseTo(
      CANOPY.trunk.top - CANOPY.reach.reduce((a: number, n: number) => a + n, 0),
      1,
    )
  })

  it('is the same picture every time', () => {
    const rows = randomRows(80, 3)
    expect(canopy(branchTree(rows))).toEqual(canopy(branchTree(rows)))
  })
})

describe('leaves', () => {
  const limb: Limb = {
    id: 'a',
    parent: null,
    depth: 1,
    x1: 500,
    y1: 440,
    x2: 500,
    y2: 290,
    angle: 0,
    growth: 1,
    width: 10,
  }

  it('no more than CANOPY_LEAVES, and none for nothing', () => {
    expect(leavesOn(limb, 0)).toEqual([])
    expect(leavesOn(limb, 3)).toHaveLength(3)
    expect(leavesOn(limb, 500)).toHaveLength(CANOPY_LEAVES)
  })

  it('sit beside the branch, alternating sides, along its outer two thirds', () => {
    const ps = leavesOn(limb, 6)
    ps.forEach((p, i) => {
      expect(Math.abs(p.x - limb.x1)).toBeCloseTo(limb.width, 5)
      expect(p.side).toBe(i % 2 === 0 ? 1 : -1)
      const t = (limb.y1 - p.y) / (limb.y1 - limb.y2)
      expect(t).toBeGreaterThan(1 / 3)
      expect(t).toBeLessThan(1)
    })
    expect(Math.sign(ps[0].x - limb.x1)).not.toBe(Math.sign(ps[1].x - limb.x1))
  })
})
