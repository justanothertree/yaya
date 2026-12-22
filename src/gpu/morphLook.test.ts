import { describe, expect, it } from 'vitest'
import { BRUSHES, POINT_FLOATS, PRESETS, sample, type Drawing, type Pt } from './morph'
import { LIQUID_SPREAD, LOOKS, liquidAt } from './morphLook'

/**
 * The Liquid look's pool, asked on the CPU (liquidAt is morph.wgsl's splat and pool, the same sum;
 * morph.test.ts holds the shader to morphLook.ts's numbers). Every expectation here is written
 * from what INK does, not from the pool's own numbers: a stroke's edge is its pen out from its
 * line, a stroke's end is a pen past its last point, a tap is a dot its pen wide. Liquid is ink
 * that runs together, so away from other ink it must be exactly as wide as ink — and only where
 * strokes come close does it differ.
 */

const line = (a: Pt, b: Pt, radius: number) => ({ points: [a, b], radius })
const pool = (d: Drawing) => sample(d).pts

/**
 * Where the liquid's edge is, walking from `from` (inside it) in direction `dir`: the distance at
 * which the pool falls through 1, found by halving.
 */
function edge(pts: Float32Array, from: Pt, dir: Pt, far = 0.5): number {
  const f = (s: number) => liquidAt(pts, from[0] + dir[0] * s, from[1] + dir[1] * s)
  expect(f(0), 'the walk starts inside the liquid').toBeGreaterThan(1)
  let lo = 0
  let hi = far
  expect(f(hi), 'and ends outside it').toBeLessThan(1)
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2
    if (f(mid) > 1) lo = mid
    else hi = mid
  }
  return lo
}

describe('the looks', () => {
  it('opens on Soft, the stage as it was, and offers four with a name each', () => {
    expect(LOOKS.map((l) => l.name)).toEqual(['Soft', 'Clean', 'Neon', 'Liquid'])
    expect(LOOKS[0].id).toBe('soft')
  })
})

describe('the liquid look’s pool', () => {
  it('draws a lone stroke exactly as wide as its ink, at every brush', () => {
    for (const [name, r] of Object.entries(BRUSHES)) {
      const pts = pool([line([-0.5, 0.1], [0.5, 0.1], r)])
      /* either side of the middle of the line, and a quarter of the way along */
      for (const x of [0, -0.25])
        for (const dir of [
          [0, 1],
          [0, -1],
        ] as Pt[])
          expect(edge(pts, [x, 0.1], dir), `${name} at ${x}`).toBeCloseTo(r, 4)
    }
  })

  it('ends a stroke a pen past its last point, as ink does, at both ends', () => {
    for (const [name, r] of Object.entries(BRUSHES)) {
      const pts = pool([line([-0.5, -0.2], [0.5, -0.2], r)])
      expect(edge(pts, [0.5, -0.2], [1, 0]), `${name}'s end`).toBeCloseTo(r, 4)
      expect(edge(pts, [-0.5, -0.2], [-1, 0]), `${name}'s start`).toBeCloseTo(r, 4)
    }
  })

  it('makes a tap the same round dot it is in ink, whatever the pen', () => {
    for (const [name, r] of Object.entries(BRUSHES)) {
      const pts = pool([{ points: [[0.2, -0.3]], radius: r }])
      /* round: the same reach in eight directions */
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4
        expect(edge(pts, [0.2, -0.3], [Math.cos(a), Math.sin(a)]), `${name} at ${k}/8`).toBeCloseTo(
          r,
          4,
        )
      }
    }
  })

  /**
   * ⚠️ AND NOWHERE WIDER THAN ITS INK, ends included. The first way this was built ended a stroke
   * with a drop on top of its line, and measured here it swelled to 1.42 pens just inside each end:
   * a dash read as a bone. Swept along a stroke from a pen past one end to a pen past the other,
   * at a length of several pens and at one only a pen long.
   */
  it('never swells past its ink, along a stroke or at its ends, however short it is', () => {
    const r = BRUSHES.Bold
    for (const pens of [8, 1]) {
      const half = (pens * r) / 2
      const pts = pool([line([-half, 0.3], [half, 0.3], r)])
      let widest = 0
      for (let k = 0; k <= 60; k++) {
        const x = -half - r + ((2 * half + 2 * r) * k) / 60
        if (liquidAt(pts, x, 0.3) > 1) widest = Math.max(widest, edge(pts, [x, 0.3], [0, 1]))
      }
      expect(widest, `${pens} pens long`).toBeLessThanOrEqual(r * 1.0001)
      /* and it is a stroke, not a vanishing one: as wide as its ink somewhere along it */
      expect(widest, `${pens} pens long`).toBeGreaterThan(r * 0.95)
    }
  })

  /**
   * ⚠️ THE FIXTURE MUST MOVE WHAT IS UNDER TEST. A drawing is always cut into 256 points, shared
   * by length — so a short stroke alone gets all 256, and beside a long one a handful. A pool that
   * took a share per POINT would be fatter for the stroke alone; summed along the line it is the
   * same stroke. The count is checked first, so the two drawings really do cut it differently.
   */
  it('keeps a stroke as wide beside a long one, which leaves it a handful of points, as alone', () => {
    const r = BRUSHES.Medium
    const short = line([-0.2, 0.6], [0.2, 0.6], r)
    const long = {
      points: Array.from({ length: 41 }, (_, i): Pt => [-0.9 + (i % 2) * 1.8, -0.9 + i * 0.03]),
      radius: r,
    }
    const alone = pool([short])
    const beside = pool([short, long])
    /* how many of each drawing's points the short stroke has: up to its first pen lift */
    const own = (pts: Float32Array) => {
      let k = 0
      while (pts[k * POINT_FLOATS + 3] === 1) k++
      return k + 1
    }
    expect(own(alone)).toBe(256)
    expect(own(beside)).toBeLessThan(10)
    for (const x of [0, 0.15, -0.1]) {
      expect(edge(beside, [x, 0.6], [0, 1])).toBeCloseTo(r, 4)
      expect(edge(beside, [x, 0.6], [0, 1])).toBeCloseTo(edge(alone, [x, 0.6], [0, 1]), 5)
    }
    expect(edge(beside, [0.2, 0.6], [1, 0])).toBeCloseTo(edge(alone, [0.2, 0.6], [1, 0]), 5)
  })

  /**
   * A closed stroke has no ends: its last point is its first, and its line runs on through the
   * join. Measured in the browser before this was handled, the opening square carried a lump at
   * its join more than twice its width — a drop for each of two ends it does not have.
   */
  it('leaves a loop no lump where it closes: as wide at its join as anywhere else round it', () => {
    const pts = pool(PRESETS.circle)
    const r = PRESETS.circle[0].radius
    const n = pts.length / POINT_FLOATS
    const p = (i: number): Pt => [pts[i * POINT_FLOATS], pts[i * POINT_FLOATS + 1]]
    /* the join is point 0 (and the last point, the same spot); outward is away from the middle */
    expect(p(0)).toEqual(p(n - 1))
    const out = (i: number) => {
      const [x, y] = p(i)
      return edge(pts, [x, y], [x / Math.hypot(x, y), y / Math.hypot(x, y)])
    }
    /* a circle is the same all the way round, so its join is measured against its far side — the
       outer edge of a curve sits a little inside a pen, as the line bends away from it, and the
       preset is a 96-sided ring, so a point at a corner and one between differ by half a percent */
    const far = out(128)
    expect(far).toBeGreaterThan(0.9 * r)
    expect(far).toBeLessThan(r)
    for (const i of [0, 1, n - 2, 64, 192]) expect(out(i), `point ${i}`).toBeCloseTo(far, 3)
  })

  /**
   * ⚠️ WHAT MAKES IT LIQUID: two strokes near each other run together. Two parallel lines whose ink
   * is a pen apart — a clear gap in every other look — are one pool across the gap; twice that
   * apart, they stay two. The space between them is the world's own measure: the middle of the
   * gap, half way between their edges.
   */
  it('runs two strokes together across a gap of a pen, and leaves them apart across two', () => {
    for (const [name, r] of Object.entries(BRUSHES)) {
      const across = (gap: number) => {
        const y = r + gap / 2
        const pts = pool([line([-0.5, -y], [0.5, -y], r), line([-0.5, y], [0.5, y], r)])
        return liquidAt(pts, 0, 0)
      }
      expect(across(r), `${name}, a pen apart`).toBeGreaterThan(1)
      expect(across(2 * r), `${name}, two pens apart`).toBeLessThan(1)
    }
    /* and the reach that decides it is a few pens, so a stroke never reaches across the pad */
    expect(LIQUID_SPREAD).toBeGreaterThan(1)
    expect(LIQUID_SPREAD * BRUSHES.Bold).toBeLessThan(0.5)
  })
})
