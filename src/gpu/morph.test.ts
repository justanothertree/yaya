import { describe, expect, it } from 'vitest'
import shader from './morph.wgsl?raw'
import {
  BRUSHES,
  BULGE_MAX,
  EASINGS,
  FAR,
  LOOK_CODE,
  MAX_STROKES,
  MORPH,
  MORPH_POINT,
  POINTS,
  POINT_FLOATS,
  PRESETS,
  PRESET_RUNS,
  TRANSITION_FLOATS,
  SEGMENT_FLOATS,
  correspond,
  ease,
  fieldAt,
  fitSquare,
  frameAt,
  hump,
  inkField,
  isLoop,
  melt,
  meltFrame,
  packMorph,
  keySource,
  meltLayers,
  packPairs,
  padPixel,
  padPoint,
  pairUp,
  pairsOf,
  sample,
  travel,
  type Drawing,
  type MorphParams,
  type Pt,
  type Sampled,
  type Stroke,
} from './morph'
import { FIELD } from './morphEngine'
import {
  LIQUID_DOT,
  LIQUID_EDGE,
  LIQUID_EXTEND,
  LIQUID_SPREAD,
  LOOKS,
  POOL,
  POOL_SPAN,
} from './morphLook'
import { wgslLayout } from './wgslLayout'

/* the sampled points as objects, so a failure prints something a person can read */
const pointsOf = (pts: Float32Array) =>
  Array.from({ length: pts.length / POINT_FLOATS }, (_, i) => ({
    x: pts[i * POINT_FLOATS],
    y: pts[i * POINT_FLOATS + 1],
    r: pts[i * POINT_FLOATS + 2],
    down: pts[i * POINT_FLOATS + 3],
  }))
const gaps = (pts: Float32Array, from = 0, to = pts.length / POINT_FLOATS - 1) => {
  const p = pointsOf(pts)
  const out: number[] = []
  for (let i = from; i < to; i++) out.push(Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y))
  return out
}
const line = (a: Pt, b: Pt, radius: number = BRUSHES.Medium, steps = 1): Stroke => ({
  points: Array.from({ length: steps + 1 }, (_, i): Pt => {
    const f = i / steps
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
  }),
  radius,
})

describe('the pads’ space: a square from -1 to 1, y pointing down', () => {
  it('puts the corners of the box on the corners of the square, and the top at -1', () => {
    expect(padPoint(0, 0, 200, 200)).toEqual([-1, -1])
    expect(padPoint(200, 200, 200, 200)).toEqual([1, 1])
    expect(padPoint(100, 100, 200, 200)).toEqual([0, 0])
    /* a quarter across and three quarters down: left of the middle, and BELOW it */
    expect(padPoint(50, 150, 200, 200)).toEqual([-0.5, 0.5])
  })

  it('keeps a finger that slides off the pad on its edge', () => {
    expect(padPoint(-40, 260, 200, 200)).toEqual([-1, 1])
  })

  it('goes back to the same pixel it came from', () => {
    const [x, y] = padPixel(padPoint(37, 151, 160, 160), 160, 160)
    expect(x).toBeCloseTo(37, 9)
    expect(y).toBeCloseTo(151, 9)
  })
})

describe('the presets', () => {
  const all = Object.entries(PRESETS)

  it('are one stroke each, with all their ink inside the pad', () => {
    for (const [, d] of all) {
      expect(d).toHaveLength(1)
      const r = d[0].radius
      for (const [x, y] of d[0].points) {
        expect(Math.abs(x) + r).toBeLessThanOrEqual(1)
        expect(Math.abs(y) + r).toBeLessThanOrEqual(1)
      }
    }
  })

  it('close every shape but the spiral, which has two ends', () => {
    for (const [id, d] of all) {
      const p = d[0].points
      if (id === 'spiral') {
        expect(Math.hypot(p[0][0] - p.at(-1)![0], p[0][1] - p.at(-1)![1])).toBeGreaterThan(0.5)
        expect(isLoop(d[0])).toBe(false)
      } else {
        expect(p.at(-1)).toEqual(p[0])
        expect(isLoop(d[0])).toBe(true)
      }
    }
  })

  it('are the shapes they are named after', () => {
    /* a star has five tips: corners further from its middle than halfway out */
    const star = PRESETS.star[0].points.slice(0, -1)
    const cx = star.reduce((s, p) => s + p[0], 0) / star.length
    const cy = star.reduce((s, p) => s + p[1], 0) / star.length
    const r = star.map((p) => Math.hypot(p[0] - cx, p[1] - cy))
    const mid = (Math.min(...r) + Math.max(...r)) / 2
    expect(r.filter((v) => v > mid)).toHaveLength(5)
    /* ...and its first tip points up, which in a y-down space is the smallest y */
    expect(star[0][1]).toBe(Math.min(...star.map((p) => p[1])))

    for (const [x, y] of PRESETS.circle[0].points) expect(Math.hypot(x, y)).toBeCloseTo(0.65, 9)

    /* a heart the right way up: its point at the bottom (the largest y), in the middle */
    const heart = PRESETS.heart[0].points
    const lowest = heart.reduce((a, b) => (b[1] > a[1] ? b : a))
    expect(Math.abs(lowest[0])).toBeLessThan(1e-9)
    /* and mirrored left to right */
    for (const [x, y] of heart)
      expect(Math.min(...heart.map((q) => Math.hypot(q[0] + x, q[1] - y)))).toBeLessThan(0.02)

    const tri = PRESETS.triangle[0].points.slice(0, -1)
    expect(tri).toHaveLength(3)
    const top = tri.reduce((a, b) => (b[1] < a[1] ? b : a))
    expect(Math.abs(top[0])).toBeLessThan(1e-9)

    /* a spiral moves outward the whole way along */
    const sp = PRESETS.spiral[0].points.map(([x, y]) => Math.hypot(x, y))
    for (let i = 1; i < sp.length; i++) expect(sp[i]).toBeGreaterThan(sp[i - 1])
  })

  it('come in runs of shapes that exist, the three pairs first and as they were', () => {
    expect(PRESET_RUNS[0]).toMatchObject({ shapes: ['square', 'star'], name: 'Square → Star' })
    expect(PRESET_RUNS.slice(0, 3).map((p) => [p.name, p.shapes])).toEqual([
      ['Square → Star', ['square', 'star']],
      ['Circle → Heart', ['circle', 'heart']],
      ['Triangle → Spiral', ['triangle', 'spiral']],
    ])
    /* at least one run of three, and every run's name its shapes in order */
    expect(PRESET_RUNS.some((p) => p.shapes.length === 3)).toBe(true)
    for (const p of PRESET_RUNS) {
      for (const id of p.shapes) expect(PRESETS[id]).toBeDefined()
      expect(p.name.toLowerCase()).toBe(p.shapes.join(' → '))
    }
  })
})

describe('resampling', () => {
  it('cuts any drawing into exactly POINTS points, every one of them on the drawing', () => {
    /* how far a spot is from a polyline, by the geometry of a polyline */
    const off = (x: number, y: number, pts: readonly Pt[]) => {
      let best = Infinity
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1]
        const [bx, by] = pts[i]
        const l2 = (bx - ax) ** 2 + (by - ay) ** 2
        const h = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2))
        best = Math.min(best, Math.hypot(x - ax - (bx - ax) * h, y - ay - (by - ay) * h))
      }
      return best
    }
    for (const d of Object.values(PRESETS)) {
      const s = sample(d)
      expect(s.pts).toHaveLength(POINTS * POINT_FLOATS)
      /* a point left unwritten would sit at the middle of the pad, off every one of these */
      for (const q of pointsOf(s.pts)) expect(off(q.x, q.y, d[0].points)).toBeLessThan(1e-6)
    }
  })

  it('spaces the points evenly along a line however unevenly it was drawn', () => {
    /* forty points bunched at the left end, then one long jump to the right */
    const bunched: Stroke = {
      points: [...Array.from({ length: 40 }, (_, i): Pt => [-0.8 + i * 0.001, 0.2]), [0.7, 0.2]],
      radius: 0.03,
    }
    const want = 1.5 / (POINTS - 1)
    for (const g of gaps(sample([bunched]).pts)) expect(g).toBeCloseTo(want, 6)
  })

  it('spaces them evenly round a corner too, measured along the square itself', () => {
    /* where a point is along the square's edge, read from which side it is on — not from the
       resampler's own running total */
    const h = 0.6
    const along = (x: number, y: number) => {
      if (Math.abs(y + h) < 1e-5) return x + h // top, left to right
      if (Math.abs(x - h) < 1e-5) return 2 * h + (y + h) // right side, going down
      if (Math.abs(y - h) < 1e-5) return 4 * h + (h - x) // bottom, right to left
      return 6 * h + (h - y) // left side, going up
    }
    const p = pointsOf(sample(PRESETS.square).pts)
    const step = (8 * h) / (POINTS - 1)
    for (let i = 1; i < p.length - 1; i++)
      expect(along(p[i].x, p[i].y) - along(p[i - 1].x, p[i - 1].y)).toBeCloseTo(step, 5)
  })

  it('shares the points between strokes by length, so the spacing is the same in each', () => {
    const long = line([-0.9, -0.5], [0.6, -0.5]) // 1.5 long
    const short = line([-0.9, 0.5], [-0.4, 0.5]) // 0.5 long
    const s = sample([long, short])
    const p = pointsOf(s.pts)
    const split = p.findIndex((q) => q.down === 0)
    /* three quarters of the ink, so about three quarters of the points */
    expect(split + 1).toBeGreaterThan(POINTS * 0.74)
    expect(split + 1).toBeLessThan(POINTS * 0.76)
    const g1 = gaps(s.pts, 0, split)
    const g2 = gaps(s.pts, split + 1)
    expect(g1[0] / g2[0]).toBeGreaterThan(0.98)
    expect(g1[0] / g2[0]).toBeLessThan(1.02)
  })

  it('lifts the pen at the end of every stroke and nowhere else', () => {
    const s = sample([line([-0.9, -0.5], [0.6, -0.5]), line([-0.9, 0.5], [-0.4, 0.5])])
    const lifts = pointsOf(s.pts).flatMap((q, i) => (q.down === 0 ? [i] : []))
    expect(lifts).toHaveLength(2)
    expect(lifts[1]).toBe(POINTS - 1)
  })

  it('carries each stroke’s own radius on its points', () => {
    const s = pointsOf(
      sample([line([-0.9, -0.5], [0.6, -0.5], 0.0123), line([-0.9, 0.5], [0.4, 0.5], 0.0456)]).pts,
    )
    const split = s.findIndex((q) => q.down === 0)
    expect(s.slice(0, split + 1).every((q) => q.r === Math.fround(0.0123))).toBe(true)
    expect(s.slice(split + 1).every((q) => q.r === Math.fround(0.0456))).toBe(true)
  })

  it('makes a tap a dot: two points on the same spot, one segment of no length', () => {
    const dab: Stroke = { points: [[0.25, -0.5]], radius: 0.05 }
    const p = pointsOf(sample([dab, line([-0.9, 0.5], [0.6, 0.5])]).pts)
    expect(p.slice(0, 2)).toEqual([
      { x: 0.25, y: -0.5, r: Math.fround(0.05), down: 1 },
      { x: 0.25, y: -0.5, r: Math.fround(0.05), down: 0 },
    ])
  })

  it('closes a hand-drawn loop whose ends are within the pen’s width, and only then', () => {
    const almost = (gap: number): Stroke => ({
      points: Array.from({ length: 60 }, (_, i): Pt => {
        const a = (i / 59) * (Math.PI * 2 - gap / 0.5)
        return [0.5 * Math.cos(a), 0.5 * Math.sin(a)]
      }),
      radius: 0.04,
    })
    const closed = sample([almost(0.06)])
    const p = pointsOf(closed.pts)
    expect(closed.loop).toBe(true)
    expect(p.at(-1)!.x).toBe(p[0].x)
    expect(p.at(-1)!.y).toBe(p[0].y)
    expect(sample([almost(0.2)]).loop).toBe(false)
  })

  it('is all zeros for an empty drawing, and keeps no more strokes than fit', () => {
    expect(sample([]).strokes).toBe(0)
    expect(sample([]).pts.every((v) => v === 0)).toBe(true)
    const dots: Drawing = Array.from({ length: 200 }, (_, i) => ({
      points: [[-0.9 + i * 0.009, 0] as Pt],
      radius: 0.02,
    }))
    const s = sample(dots)
    expect(s.strokes).toBe(MAX_STROKES)
    expect(s.pts).toHaveLength(POINTS * POINT_FLOATS)
    expect(s.pts.every(Number.isFinite)).toBe(true)
  })
})

describe('pairing the points', () => {
  /* a sampled loop started `k` points later and, if `back`, run the other way round */
  const turned = (s: Sampled, k: number, back: boolean): Sampled => {
    const n = s.pts.length / POINT_FLOATS
    const m = n - 1
    const pts = new Float32Array(s.pts.length)
    for (let i = 0; i < n; i++) {
      const from = (((k + (back ? -i : i)) % m) + m) % m
      pts.set(s.pts.subarray(from * POINT_FLOATS, from * POINT_FLOATS + 3), i * POINT_FLOATS)
      pts[i * POINT_FLOATS + 3] = i < n - 1 ? 1 : 0
    }
    return { ...s, pts }
  }

  it('finds a loop against itself started elsewhere and run backwards: nothing moves', () => {
    for (const d of [PRESETS.star, PRESETS.heart]) {
      const a = sample(d)
      for (const [k, back] of [
        [37, true],
        [100, false],
        [254, true],
      ] as const) {
        const b = turned(a, k, back)
        expect(travel(a.pts, b.pts)).toBeGreaterThan(1) // as drawn, the points cross the shape
        const got = correspond(a, b)
        expect(travel(got.a, got.b)).toBe(0)
        expect(got.b).toEqual(a.pts)
      }
    }
  })

  it('finds a line against itself drawn the other way: nothing moves', () => {
    const a = sample(PRESETS.spiral)
    const back = sample([{ ...PRESETS.spiral[0], points: [...PRESETS.spiral[0].points].reverse() }])
    expect(travel(a.pts, back.pts)).toBeGreaterThan(1)
    const got = correspond(a, back)
    expect(travel(got.a, got.b)).toBeLessThan(1e-4)
  })

  it('pairs a square with itself drawn from another corner backwards, within half a step', () => {
    const [sq] = PRESETS.square
    const other: Stroke = {
      ...sq,
      points: [...sq.points.slice(2), ...sq.points.slice(1, 3)].reverse(),
    }
    expect(other.points[0]).not.toEqual(sq.points[0])
    const pair = pairUp(PRESETS.square, [other])
    const halfStep = (8 * 0.6) / (POINTS - 1) / 2
    for (const g of pointsOf(pair.a).map((p, i) => {
      const q = pointsOf(pair.b)[i]
      return Math.hypot(p.x - q.x, p.y - q.y)
    }))
      expect(g).toBeLessThanOrEqual(halfStep + 1e-6)
  })

  it('turns the loop, not the line, when only one side is a loop, keeping it the same loop', () => {
    const loop = sample(PRESETS.triangle)
    const open = sample(PRESETS.spiral)
    const got = correspond(loop, open)
    expect(got.b).toBe(open.pts)
    expect(travel(got.a, got.b)).toBeLessThan(travel(loop.pts, open.pts))
    /* the same points as before, every one of them: a loop started elsewhere is the same loop */
    const key = (p: { x: number; y: number }) => `${p.x},${p.y}`
    const before = pointsOf(loop.pts).slice(0, -1).map(key).sort()
    const after = pointsOf(got.a).slice(0, -1).map(key).sort()
    expect(after).toEqual(before)
    const a = pointsOf(got.a)
    expect([a.at(-1)!.x, a.at(-1)!.y]).toEqual([a[0].x, a[0].y])
  })

  it('pairs drawings of more than one stroke in the order they were drawn', () => {
    const a = sample([line([-0.8, -0.5], [0.8, -0.5]), line([-0.8, 0.5], [0.8, 0.5])])
    const b = sample([line([0.8, 0.5], [-0.8, 0.5]), line([0.8, -0.5], [-0.8, -0.5])])
    const got = correspond(a, b)
    expect(got.a).toBe(a.pts)
    expect(got.b).toBe(b.pts)
  })
})

describe('a glide frame', () => {
  const pair = pairUp(PRESETS.square, PRESETS.star)

  it('is drawing A at t = 0 and drawing B at t = 1, point for point', () => {
    for (const [t, side] of [
      [0, pair.a],
      [1, pair.b],
    ] as const) {
      const f = frameAt(pair, t)
      const p = pointsOf(side)
      expect(f).toHaveLength(POINTS * SEGMENT_FLOATS)
      for (let i = 0; i < POINTS; i++) {
        const next = p[Math.min(i + 1, POINTS - 1)]
        expect(Array.from(f.subarray(i * SEGMENT_FLOATS, (i + 1) * SEGMENT_FLOATS))).toEqual([
          p[i].x,
          p[i].y,
          next.x,
          next.y,
          p[i].r,
          p[i].down,
        ])
      }
    }
  })

  it('fades a segment that is ink in one drawing and a lift in the other, never popping', () => {
    /* one line becomes two: somewhere in the middle, a segment of A is the gap between B's two */
    const p = pairUp(
      [line([-0.8, 0], [0.8, 0])],
      [line([-0.8, -0.4], [0.8, -0.4]), line([-0.8, 0.4], [0.8, 0.4])],
    )
    const i = pointsOf(p.b).findIndex((q) => q.down === 0)
    expect(pointsOf(p.a)[i].down).toBe(1)
    const inkAt = (t: number) => frameAt(p, t)[i * SEGMENT_FLOATS + 5]
    const ts = Array.from({ length: 21 }, (_, k) => k / 20)
    const inks = ts.map(inkAt)
    expect(inks[0]).toBe(1)
    expect(inks[20]).toBe(0)
    expect(inkAt(0.5)).toBeCloseTo(0.5, 9)
    for (let k = 1; k < inks.length; k++) {
      expect(inks[k]).toBeLessThan(inks[k - 1])
      expect(inks[k - 1] - inks[k]).toBeLessThan(0.06)
    }
  })

  it('copes with Overshoot: points carry on past B, ink within 0..1, radii positive', () => {
    const thin = pairUp(
      [{ ...PRESETS.square[0], radius: BRUSHES.Bold }],
      [{ ...PRESETS.star[0], radius: BRUSHES.Fine }],
    )
    for (const t of [-0.1, 1.1]) {
      const f = frameAt(thin, t)
      for (let i = 0; i < POINTS; i++) {
        const s = i * SEGMENT_FLOATS
        expect(f[s + 4]).toBeGreaterThan(0)
        expect(f[s + 5]).toBeGreaterThanOrEqual(0)
        expect(f[s + 5]).toBeLessThanOrEqual(1)
      }
    }
    /* no brush on offer is fat enough against another to carry a radius below zero, but a stroke
       may have any radius: 0.2 to 0.01 would reach -0.009 at t = 1.1, a capsule inside out */
    const wild = pairUp(
      [{ ...PRESETS.square[0], radius: 0.2 }],
      [{ ...PRESETS.star[0], radius: 0.01 }],
    )
    const w = frameAt(wild, 1.1)
    for (let i = 0; i < POINTS; i++) expect(w[i * SEGMENT_FLOATS + 4]).toBeGreaterThanOrEqual(0)
    /* a tenth of the way past B, along the line from A */
    const a = pointsOf(thin.a)
    const b = pointsOf(thin.b)
    const f = frameAt(thin, 1.1)
    for (let i = 0; i < POINTS; i += 17) {
      expect(f[i * SEGMENT_FLOATS]).toBeCloseTo(b[i].x + 0.1 * (b[i].x - a[i].x), 6)
      expect(f[i * SEGMENT_FLOATS + 1]).toBeCloseTo(b[i].y + 0.1 * (b[i].y - a[i].y), 6)
    }
  })

  it('fades a drawing in where it stands when the other pad is empty', () => {
    const p = pairUp([], PRESETS.heart)
    const heart = pointsOf(sample(PRESETS.heart).pts)
    expect([p.inkA, p.inkB]).toEqual([0, 1])
    for (const t of [0, 0.3, 0.5, 1]) {
      const f = frameAt(p, t)
      for (let i = 0; i < POINTS; i++) {
        const s = i * SEGMENT_FLOATS
        /* in place: not one point moves */
        expect([f[s], f[s + 1]]).toEqual([heart[i].x, heart[i].y])
        expect(f[s + 5]).toBeCloseTo(t * heart[i].down, 6)
      }
    }
    /* and out again the other way round */
    const out = pairUp(PRESETS.heart, [])
    expect(frameAt(out, 1).every((v, k) => k % SEGMENT_FLOATS !== 5 || v === 0)).toBe(true)
  })

  it('draws nothing at all when both pads are empty', () => {
    const p = pairUp([], [])
    expect(p.n).toBe(0)
    expect(frameAt(p, 0.5)).toHaveLength(0)
    expect(packPairs([p]).every((v) => v === 0)).toBe(true)
  })
})

describe('a morph through several drawings', () => {
  /** every order of `s`'s points that leaves its drawing as it is: each start, either way round
   *  for a loop, and both ways for a line — written out here, not borrowed from `bestOrder` */
  const orders = (s: Sampled): Float32Array[] => {
    const n = s.pts.length / POINT_FLOATS
    const out: Float32Array[] = []
    const take = (index: (i: number) => number) => {
      const pts = new Float32Array(s.pts.length)
      for (let i = 0; i < n; i++) {
        pts.set(
          s.pts.subarray(index(i) * POINT_FLOATS, index(i) * POINT_FLOATS + 3),
          i * POINT_FLOATS,
        )
        pts[i * POINT_FLOATS + 3] = i < n - 1 ? 1 : 0
      }
      out.push(pts)
    }
    if (!s.loop) {
      take((i) => i)
      take((i) => n - 1 - i)
      return out
    }
    const m = n - 1
    for (const dir of [1, -1])
      for (let k = 0; k < m; k++) take((i) => (((k + dir * i) % m) + m) % m)
    return out
  }
  const least = (fixed: Float32Array, moving: Sampled) =>
    Math.min(...orders(moving).map((o) => travel(fixed, o)))

  it('pairs each drawing with the next, one pair per step, each the least travel there is', () => {
    /* a square, a circle and an open spiral: the circle is a loop between a loop and a line, so
       the order it is turned to meet the square is not the order it is turned to meet the spiral */
    const ds = [PRESETS.square, PRESETS.circle, PRESETS.spiral]
    const pairs = pairsOf(ds)
    expect(pairs).toHaveLength(2)
    for (const [s, p] of pairs.entries()) {
      expect([p.inkA, p.inkB, p.n]).toEqual([1, 1, POINTS])
      /* no order of the side that can be turned travels less than the one each step has: B to
         meet A, unless only A is a loop (a line has two ends and cannot start anywhere else).
         ⚠️ ONE SIDE, NOT BOTH: a closed loop's last point is its first again, so turning both
         only chooses which pair sits on the seam and is counted twice — measured, it "beat" the
         step by 0.16 of 20.5 with exactly the same morph */
      const [a, b] = [sample(ds[s]), sample(ds[s + 1])]
      const best = a.loop && !b.loop ? least(b.pts, a) : least(a.pts, b)
      expect(travel(p.a, p.b), `step ${s}`).toBeLessThanOrEqual(best + 1e-6)
    }
    /* ⚠️ ONE CORRESPONDENCE PER STEP, NOT ONE FOR THE MORPH: the circle as it was turned to meet
       the square, kept for the step to the spiral, travels further than the circle turned again */
    const spiral = sample(PRESETS.spiral)
    const kept = Math.min(...orders(spiral).map((o) => travel(pairs[0].b, o)))
    expect(travel(pairs[1].a, pairs[1].b)).toBeLessThan(kept - 1)
  })

  it('works each pair out once per edit: an unchanged step is the same pair as before', () => {
    const a = PRESETS.square
    const b = PRESETS.star
    const before = pairsOf([a, b, PRESETS.circle])
    const edited: Drawing = [line([-0.5, 0], [0.5, 0])]
    const after = pairsOf([a, b, edited])
    expect(after[0]).toBe(before[0])
    expect(after[1]).not.toBe(before[1])
    expect(pairsOf([a])).toEqual([])
  })

  it('fades out into an empty pad and fades in out of it, each where it stands', () => {
    const [into, out] = pairsOf([PRESETS.square, [], PRESETS.heart])
    /* into the empty pad: the square, ink going; out of it: the heart, ink coming */
    expect([into.inkA, into.inkB, out.inkA, out.inkB]).toEqual([1, 0, 0, 1])
    expect(travel(into.a, into.b)).toBe(0)
    expect(travel(out.a, out.b)).toBe(0)
    expect(into.a).toEqual(sample(PRESETS.square).pts)
    expect(out.b).toEqual(sample(PRESETS.heart).pts)
  })

  it('melts each step between its own two fields, an empty end borrowing the other’s', () => {
    const [into, out, both] = pairsOf([PRESETS.square, [], PRESETS.heart, PRESETS.heart])
    /* step 0 is the square fading in place: its field at both ends */
    expect(meltLayers(into, 0)).toEqual([0, 0])
    /* step 1 is the heart fading in where it stands: the heart's field (keyframe 2) at both ends */
    expect(meltLayers(out, 1)).toEqual([2, 2])
    expect(meltLayers(both, 2)).toEqual([2, 3])
  })

  it('finds each drawing’s own points in the packed buffer, and none for an empty pad', () => {
    const ds = [PRESETS.square, [], PRESETS.heart]
    const pairs = pairsOf(ds)
    const packed = packPairs(pairs)
    const own = (j: number) => {
      const at = keySource(pairs, j)
      return at < 0 ? null : packed.subarray(at * POINT_FLOATS, (at + POINTS) * POINT_FLOATS)
    }
    expect(own(0)).toEqual(sample(PRESETS.square).pts)
    expect(own(1)).toBeNull()
    expect(own(2)).toEqual(sample(PRESETS.heart).pts)
  })
})

describe('melt', () => {
  it('reads how far each spot is from the ink, less the pen’s radius', () => {
    const s = sample([line([-0.5, 0], [0.5, 0], 0.05)])
    const size = 32
    const f = inkField(s.pts, size)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = -1 + ((i + 0.5) * 2) / size
        const y = -1 + ((j + 0.5) * 2) / size
        /* a straight line's distance, by the geometry of a straight line */
        const want =
          Math.abs(x) <= 0.5 ? Math.abs(y) - 0.05 : Math.hypot(Math.abs(x) - 0.5, y) - 0.05
        expect(f[j * size + i]).toBeCloseTo(want, 5)
      }
    expect(inkField(sample([]).pts, 4).every((v) => v === FAR)).toBe(true)
  })

  it('is exactly A at the start and exactly B at the end, bulge or no bulge', () => {
    for (const [dA, dB] of [
      [-0.03, 0.4],
      [0.25, -0.01],
    ]) {
      expect(melt(dA, dB, 0, 0.2)).toBe(dA)
      expect(melt(dA, dB, 1, 0.2)).toBe(dB)
    }
    expect(hump(0)).toBe(0)
    expect(hump(1)).toBe(0)
    expect(hump(0.5)).toBe(1)
  })

  it('adds no bulge past the ends, where Overshoot goes', () => {
    expect(hump(-0.1)).toBe(0)
    expect(hump(1.1)).toBe(0)
  })

  it('does not vanish in the middle between two thin lines — the bulge is what keeps it', () => {
    const pair = pairUp(
      [line([-0.6, -0.3], [0.6, -0.3], BRUSHES.Fine, 8)],
      [line([-0.6, 0.3], [0.6, 0.3], BRUSHES.Fine, 8)],
    )
    const size = 48
    const fa = inkField(pair.a, size)
    const fb = inkField(pair.b, size)
    const inked = (t: number, bulge: number) =>
      meltFrame(fa, fb, t, bulge).filter((d) => d < 0).length / (size * size)
    /* without it, the middle frame is blank: this is the failure the bulge is for */
    expect(inked(0.5, 0)).toBe(0)
    for (let t = 0.05; t < 1; t += 0.05) {
      expect(inked(t, pair.bulge)).toBeGreaterThan(0)
      /* and it bridges the gap without swelling into a blob over the whole square */
      expect(inked(t, pair.bulge)).toBeLessThan(0.3)
    }
  })

  it('keeps every spot on the way inked, for every pair of brushes, up to the cap', () => {
    /* two parallel lines D apart: the spot t of the way from a point on one to the point opposite
       on the other must be ink at every t — swept to the separations the cap still allows, which
       is where a too-small bulge would show first */
    const widths = Object.values(BRUSHES)
    for (const ra of widths)
      for (const rb of widths)
        for (const D of [0.1, 0.25, 0.4, 0.5, 0.55]) {
          const pair = pairUp(
            [line([-0.6, -D / 2], [0.6, -D / 2], ra, 8)],
            [line([-0.6, D / 2], [0.6, D / 2], rb, 8)],
          )
          expect(pair.bulge).toBeLessThan(BULGE_MAX)
          for (let t = 0.02; t < 1; t += 0.02)
            for (const x of [-0.5, 0, 0.35]) {
              const y = -D / 2 + t * D
              const d = melt(fieldAt(pair.a, x, y), fieldAt(pair.b, x, y), t, pair.bulge)
              expect(d, `brushes ${ra}→${rb}, D ${D}, t ${t.toFixed(2)}`).toBeLessThan(0)
            }
        }
  })

  it('needs almost no bulge between a drawing and itself, and never more than the cap', () => {
    expect(pairUp(PRESETS.star, PRESETS.star).bulge).toBeLessThan(0.02)
    expect(pairUp([], PRESETS.star).bulge).toBeLessThan(0.02)
    const corner = (x: number, y: number): Drawing => [{ points: [[x, y]], radius: 0.04 }]
    expect(pairUp(corner(-0.9, -0.9), corner(0.9, 0.9)).bulge).toBe(BULGE_MAX)
  })

  it('reads the field the same way at a single spot as across the grid', () => {
    const s = sample(PRESETS.heart).pts
    const f = inkField(s, 16)
    expect(f[5 * 16 + 9]).toBe(Math.fround(fieldAt(s, -1 + (9.5 * 2) / 16, -1 + (5.5 * 2) / 16)))
  })

  it('fills only the rows it is asked for, so a field worked out in slices is the whole field', () => {
    const s = sample(PRESETS.spiral).pts
    const size = 20
    const whole = inkField(s, size)
    /* one slice: rows 8 to 15, and nothing either side of them touched */
    const NOT = 99
    const part = inkField(s, size, new Float32Array(size * size).fill(NOT), 8, 16)
    for (let j = 0; j < size; j++) {
      const row = Array.from(part.subarray(j * size, (j + 1) * size))
      if (j >= 8 && j < 16)
        expect(row, `row ${j}`).toEqual(Array.from(whole.subarray(j * size, (j + 1) * size)))
      else
        expect(
          row.every((v) => v === NOT),
          `row ${j}`,
        ).toBe(true)
    }
    /* slices of 3 rows, the last one short, add up to the whole field exactly */
    const sliced = new Float32Array(size * size)
    for (let row = 0; row < size; row += 3) inkField(s, size, sliced, row, Math.min(size, row + 3))
    expect(sliced).toEqual(whole)
  })
})

describe('easing', () => {
  const xs = Array.from({ length: 1001 }, (_, i) => i / 1000)

  it('starts at A and ends at B, every one of them', () => {
    expect(EASINGS.map((e) => e.id)).toEqual(['linear', 'smooth', 'in', 'out', 'overshoot'])
    for (const { id } of EASINGS) {
      expect(ease(id, 0)).toBe(0)
      expect(ease(id, 1)).toBe(1)
    }
  })

  it('never goes backwards, except Overshoot', () => {
    for (const id of ['linear', 'smooth', 'in', 'out'] as const)
      for (let i = 1; i < xs.length; i++)
        expect(ease(id, xs[i])).toBeGreaterThanOrEqual(ease(id, xs[i - 1]))
  })

  it('has the shapes the names promise', () => {
    /* in starts slow, out starts fast, and each is the other turned round */
    expect(ease('in', 0.25)).toBeLessThan(0.25)
    expect(ease('out', 0.25)).toBeGreaterThan(0.25)
    for (const x of xs) {
      expect(ease('in', x)).toBeCloseTo(1 - ease('out', 1 - x), 12)
      /* smooth is slow at both ends and the same either way round */
      expect(ease('smooth', x) + ease('smooth', 1 - x)).toBeCloseTo(1, 12)
    }
    expect(ease('smooth', 0.1)).toBeLessThan(0.1)
    expect(ease('smooth', 0.9)).toBeGreaterThan(0.9)
  })

  it('takes Overshoot 10% past both ends, as its comment promises', () => {
    const v = xs.map((x) => ease('overshoot', x))
    const low = Math.min(...v)
    const high = Math.max(...v)
    expect(low).toBeGreaterThan(-0.1005)
    expect(low).toBeLessThan(-0.0995)
    expect(high).toBeGreaterThan(1.0995)
    expect(high).toBeLessThan(1.1005)
    /* the dip comes before the middle and the leap after it */
    expect(xs[v.indexOf(low)]).toBeLessThan(0.5)
    expect(xs[v.indexOf(high)]).toBeGreaterThan(0.5)
  })
})

describe('what the GPU is handed', () => {
  /* the structs as the shader declares them, laid out by WGSL's own rules — a second opinion is
     only worth having if it is the shader's */
  const STRUCTS = shader
  /** a constant's value as the shader declares it */
  const num = (name: string) => Number(new RegExp(`const ${name} = ([\\d.]+);`).exec(shader)?.[1])
  /** a function's own text: from its name to the brace that closes it at the line's start */
  const body = (name: string) => {
    const from = shader.indexOf(`fn ${name}(`)
    expect(from, name).toBeGreaterThan(0)
    return shader.slice(from, shader.indexOf('\n}', from)).replace(/\s+/g, ' ')
  }
  /** one look's branch of a function, `if (M.look == …) { … }` as written */
  const branch = (fn: string, look: string) => {
    const all = body(fn)
    const from = all.indexOf(`if (M.look == ${look}) {`)
    expect(from, `${fn} in ${look}`).toBeGreaterThan(0)
    return all.slice(from, all.indexOf('}', from) + 1)
  }

  it('lays a point out where WGSL will look for it', () => {
    const w = wgslLayout(STRUCTS, 'Point')
    const { bytes, ...table } = MORPH_POINT
    expect(w.offsets).toEqual(table)
    expect(w.bytes).toBe(bytes)
  })

  it('puts each step’s A then its B, step after step, every field where the shader reads it', () => {
    const pairs = pairsOf([
      [line([-0.5, -0.25], [0.75, 0.5], 0.0625)],
      [line([0.125, 0.375], [-0.875, -0.625], 0.03125)],
      [line([0.25, -0.75], [0.5, 0.625], 0.046875)],
    ])
    const v = new DataView(packPairs(pairs).buffer)
    /* the shader's index: step s's A at s · 2 · POINTS, its B POINTS further on */
    const at = (s: number, side: 0 | 1, i: number, field: 'p' | 'radius' | 'down', k = 0) =>
      v.getFloat32(
        ((s * 2 + side) * POINTS + i) * MORPH_POINT.bytes + MORPH_POINT[field] + 4 * k,
        true,
      )
    expect(TRANSITION_FLOATS * 4).toBe(2 * POINTS * MORPH_POINT.bytes)
    for (const [s, pair] of pairs.entries())
      for (const [side, pts] of [
        [0, pointsOf(pair.a)],
        [1, pointsOf(pair.b)],
      ] as const)
        for (const i of [0, 1, 128, POINTS - 1])
          expect([
            at(s, side, i, 'p'),
            at(s, side, i, 'p', 1),
            at(s, side, i, 'radius'),
            at(s, side, i, 'down'),
          ]).toEqual([pts[i].x, pts[i].y, pts[i].r, pts[i].down])
    expect(at(0, 0, POINTS - 1, 'down')).toBe(0)
    expect(at(0, 1, 0, 'radius')).toBe(Math.fround(0.03125))
    expect(at(1, 1, 0, 'radius')).toBe(Math.fround(0.046875))
  })

  it('agrees with the shader about where every field of the uniform lives', () => {
    const w = wgslLayout(STRUCTS, 'Morph')
    const { bytes, ...table } = MORPH
    expect(w.offsets).toEqual(table)
    expect(w.bytes).toBe(bytes)
  })

  it('writes every field of the uniform where the shader will look for it', () => {
    /* every field something other than its default, so a field written nowhere cannot pass */
    const p: MorphParams = {
      colour: [0.75, 0.5, 0.25],
      scale: [0.625, 0.875],
      t: -0.0625,
      bulge: 0.1875,
      inkA: 0.5,
      inkB: 0.25,
      px: 0.0078125,
      style: 'melt',
      n: 256,
      step: 5,
      layerA: 3,
      layerB: 7,
      look: 'liquid',
    }
    const v = new DataView(packMorph(p))
    const f = (name: keyof typeof MORPH, k = 0) => v.getFloat32(MORPH[name] + 4 * k, true)
    const u = (name: keyof typeof MORPH) => v.getUint32(MORPH[name], true)
    expect([0, 1, 2, 3].map((k) => f('colour', k))).toEqual([0.75, 0.5, 0.25, 1])
    expect([f('scale'), f('scale', 1)]).toEqual([0.625, 0.875])
    expect([f('t'), f('bulge'), f('inkA'), f('inkB'), f('px')]).toEqual([
      -0.0625, 0.1875, 0.5, 0.25, 0.0078125,
    ])
    expect([u('style'), u('n'), u('step'), u('layerA'), u('layerB')]).toEqual([1, 256, 5, 3, 7])
    expect(u('look')).toBe(3)
    expect(new DataView(packMorph({ ...p, style: 'glide' })).getUint32(MORPH.style, true)).toBe(0)
    /* every look its own number, each the one the shader names it by */
    for (const { id } of LOOKS) {
      const code = new DataView(packMorph({ ...p, look: id })).getUint32(MORPH.look, true)
      expect(code, id).toBe(
        Number(new RegExp(`const ${id.toUpperCase()} = (\\d+)u;`).exec(shader)?.[1]),
      )
    }
  })

  it("packs into the same buffer frame after frame, each time with that frame's values", () => {
    const p: MorphParams = {
      colour: [0.75, 0.5, 0.25],
      scale: [0.625, 0.875],
      t: 0.25,
      bulge: 0.125,
      inkA: 1,
      inkB: 0,
      px: 0.0078125,
      style: 'glide',
      n: 256,
      step: 0,
      layerA: 0,
      layerB: 1,
      look: 'soft',
    }
    const into = new ArrayBuffer(MORPH.bytes)
    packMorph(p, into)
    const again = packMorph({ ...p, t: 0.75, n: 0, style: 'melt' }, into)
    const v = new DataView(into)
    expect(again).toBe(into)
    expect([v.getFloat32(MORPH.t, true), v.getUint32(MORPH.n, true)]).toEqual([0.75, 0])
    expect(v.getUint32(MORPH.style, true)).toBe(1)
    /* and a second buffer is its own, not the first one's views */
    const other = packMorph({ ...p, t: 0.5 }, new ArrayBuffer(MORPH.bytes))
    expect(new DataView(other).getFloat32(MORPH.t, true)).toBe(0.5)
    expect(v.getFloat32(MORPH.t, true)).toBe(0.75)
  })

  it('bakes with the same FAR as the field on the CPU, so an empty drawing reads the same', () => {
    expect(Number(/const FAR = ([\d.]+);/.exec(shader)?.[1])).toBe(FAR)
  })

  it('steps through the buffer by the same POINTS a side as the CPU packs', () => {
    expect(Number(/const POINTS = (\d+)u;/.exec(shader)?.[1])).toBe(POINTS)
  })

  /**
   * ⚠️ SOFT IS 0, so a uniform nobody has told a look reads as the stage always was; and the
   * liquid's numbers are morphLook.ts's, where morphLook.test.ts asks what they draw — a stroke as
   * wide as its ink, an end a pen past its last point, a tap the pen's own dot.
   */
  it('names the looks as the CPU numbers them, Soft first, and pools by morphLook.ts’s numbers', () => {
    expect(LOOK_CODE.soft).toBe(0)
    expect(new Set(Object.values(LOOK_CODE)).size).toBe(LOOKS.length)
    expect(num('LIQUID_SPREAD')).toBe(LIQUID_SPREAD)
    for (const [name, v] of [
      ['LIQUID_EDGE', LIQUID_EDGE],
      ['LIQUID_EXTEND', LIQUID_EXTEND],
      ['LIQUID_DOT', LIQUID_DOT],
    ] as const)
      expect(num(name), name).toBeCloseTo(v, 7)
    expect(num('POOL_SPAN')).toBe(POOL_SPAN)
    /* a texel of each texture, in drawing units: the pool's square over its texels, a field's */
    expect(num('POOL_TEXEL')).toBe((2 * POOL_SPAN) / POOL)
    expect(num('FIELD_TEXEL')).toBe(2 / FIELD)
  })

  /**
   * The pool is a square of its own, and anything outside it is no liquid at all. A pad stops a
   * point at its edge (padPoint clamps to ±1), Overshoot carries a point up to a tenth of its
   * journey past where it is going — at most 0.2, from one edge to the other — and a Bold stroke's
   * share reaches LIQUID_SPREAD pens beyond its line.
   */
  it('holds the widest stroke at a pad’s edge, carried past it by Overshoot, inside the pool', () => {
    const past = Math.max(...Array.from({ length: 1001 }, (_, i) => ease('overshoot', i / 1000)))
    expect(padPoint(500, 0, 100, 100)[0]).toBe(1)
    expect(1 + 2 * (past - 1) + BRUSHES.Bold * LIQUID_SPREAD).toBeLessThanOrEqual(POOL_SPAN)
  })

  /** the splat reads each step where packPairs put it, as the glide's segments do */
  it('splats the step it is told, from the same points a glide frame mixes', () => {
    const src = shader.replace(/\s+/g, ' ')
    const splat = src.slice(src.indexOf('fn splat('), src.indexOf('fn summed('))
    for (const line of [
      'let a0 = 2u * M.step * POINTS;',
      'let b0 = a0 + POINTS;',
      'let pa = points[a0 + i];',
      'let pb = points[b0 + i];',
      'mix(points[a0 + j].p, points[b0 + j].p, M.t)',
    ])
      expect(splat, line).toContain(line)
  })

  /**
   * ⚠️ A DRAWING FADING TO AN EMPTY PAD DIMS IN LIQUID, AS IN EVERY OTHER LOOK. The pool is inked
   * where it reaches 1, and a lone line's pool peaks at 1/(1 − (1/3)²)^2.5 ≈ 1.34 — so a pool
   * scaled by the fade sinks below 1 everywhere from a fade of 0.75, and Glide in Liquid read back
   * blank at the middle of a step to an empty pad while Soft, Clean, Neon and Melt in Liquid all
   * showed the drawing at half ink (22 Dec 2026). The splat takes only the pen's own fade, and the
   * liquid pass dims by the drawing's, as Melt in Liquid does.
   */
  it('fades a whole drawing by its colour in Liquid, never by drying its pool up', () => {
    const fade = 'clamp(mix(M.inkA, M.inkB, M.t), 0.0, 1.0)'
    expect(body('splat')).not.toContain('M.inkA')
    expect(body('splat')).toContain('let ink = clamp(mix(pa.down, pb.down, M.t), 0.0, 1.0);')
    expect(body('liquid')).toContain(`bead(d, -slope) * ${fade}`)
    expect(body('melt')).toContain(`let ink = ${fade};`)
  })

  /**
   * ⚠️ WHAT MAKES EACH LOOK ITSELF IS ONLY IN THE SHADER, AND NOTHING HERE RUNS THE SHADER.
   * morphLook.test.ts asks a CPU copy of the pool what Liquid draws, and the engine's tests what it
   * is asked to draw — and a shader that gave Clean Soft's glow, took Neon's white away, put a lump
   * back at a loop's join or stopped carrying a stroke on past its start kept every one of them
   * green, while Chromium read each back as exactly that change (22 Dec 2026): a lone Clean line
   * 14 px thick to 16, Neon's near-white pixels 6,227 to 0, 384 px of lump on the opening square,
   * and a line's left end 13 px short. So the lines that make each look what it is are held here as
   * text, and the claims made of Neon's numbers as numbers. What they DRAW is
   * scripts/morph-looks-readback.mjs's to measure, and it is the check to run before changing any
   * of them (38h, 38l).
   */
  it('keeps Clean to the ink’s own edge, and Neon a white core in a halo well past Soft’s', () => {
    const clean = branch('paint', 'CLEAN')
    expect(clean).toContain('return M.colour.rgb * (clamp(0.5 - d / M.px, 0.0, 1.0) * ink);')
    for (const glow of ['shade(', 'GLOW', 'REACH']) expect(clean, glow).not.toContain(glow)
    /* and a segment's box stops a pixel past its ink, where Clean has nothing left to light */
    expect(branch('glowReach', 'CLEAN')).toContain('return 0.0;')
    expect(body('segment')).toContain('let e = r + glowReach() + M.px;')

    const neon = branch('paint', 'NEON')
    expect(neon).toContain(
      'mix(M.colour.rgb, vec3f(1.0), NEON_WHITE * smoothstep(0.0, NEON_CORE, -d))',
    )
    expect(neon).toContain('let g = 1.0 - clamp(d / NEON_REACH, 0.0, 1.0);')
    expect(neon).toContain('M.colour.rgb * (NEON_GLOW * g * g)')
    expect(branch('glowReach', 'NEON')).toContain('return NEON_REACH;')
    /* what the shader's note and 38h say of them: twice as bright as Soft's glow at the ink's
       edge, nearly three times as far, and a core most of the way to white */
    expect(num('NEON_GLOW')).toBeGreaterThanOrEqual(2 * num('GLOW'))
    expect(num('NEON_REACH')).toBeGreaterThanOrEqual(2.5 * num('REACH'))
    expect(num('NEON_REACH')).toBeLessThan(3 * num('REACH'))
    expect(num('NEON_WHITE')).toBeGreaterThanOrEqual(0.8)
    expect(num('NEON_WHITE')).toBeLessThan(1)
  })

  it('carries a Liquid stroke on past both its ends, and never through a loop’s own join', () => {
    /* each end's reach is the splat's to work out and the pool's to sum along */
    const splat = body('splat')
    expect(splat).toContain('let spread = r * LIQUID_SPREAD;')
    expect(splat).toContain('let before = first.x * LIQUID_EXTEND;')
    expect(splat).toContain('let after = last.x * LIQUID_EXTEND;')
    expect(splat).toContain('o.ends = vec3f(before, after, first.y);')
    const pool = body('pool')
    expect(pool).toContain('let lo = max(-s0 - s.ends.x, -sqrt(c));')
    expect(pool).toContain('let hi = min(len - s0 + s.ends.y, sqrt(c));')
    /* an end that meets the stroke's other end is carried on by none of its reach: the join */
    const loose = body('loose').trim()
    expect(loose).toContain(
      'let met = 1.0 - smoothstep(0.0, r, distance(at(a0, b0, k), at(a0, b0, j)));',
    )
    expect(loose.endsWith('return vec2f(1.0 - met, met * (1.0 - smoothstep(0.0, r, len)));')).toBe(
      true,
    )
    /* and Melt in Liquid's light takes the field's slope three texels either side (38j) */
    expect(body('melt')).toContain('let e = vec2f(3.0 * FIELD_TEXEL, 0.0);')
  })

  /**
   * ⚠️ AND READS THE STEP IT IS TOLD, IN THE PLACES packPairs AND keySource PUT IT. The engine's
   * tests read the uniform and the draws it asks for; nothing there runs this file, so a shader
   * that took step 1's A from step 0's B, melted from its two layers the wrong way round, or baked
   * every drawing from the uniform's step would pass all of them and draw the wrong drawing on the
   * stage. Each line here is one of those reads, as the CPU side lays the buffer out: step s's A
   * at 2·s·POINTS and its B the POINTS after (packPairs), layerA the end the step starts from
   * (meltLayers), and a bake's drawing where its first instance says (keySource). What the stage
   * then looks like is a browser's question, read back from an unpresented texture.
   */
  it('reads each step at 2·step·POINTS, melts layerA into layerB, and bakes from the instance', () => {
    const src = shader.replace(/\s+/g, ' ')
    for (const line of [
      'let a0 = 2u * M.step * POINTS;',
      'let b0 = a0 + POINTS;',
      'let pa = points[a0 + i];',
      'let pb = points[b0 + i];',
      'mix(points[a0 + j].p, points[b0 + j].p, M.t)',
      'mix(fieldAt(M.layerA, p), fieldAt(M.layerB, p), M.t)',
      'let base = v.firstPoint;',
      'let a = points[base + k];',
    ])
      expect(src, line).toContain(line)
  })

  it('fits the square on any stage, centred, a unit across as many pixels as a unit down', () => {
    for (const [w, h] of [
      [800, 400],
      [300, 600],
      [512, 512],
    ]) {
      const { scale, px } = fitSquare(w, h)
      /* clip space is 2 units across the canvas, so a clip unit is w/2 pixels */
      const across = (scale[0] * w) / 2
      const down = (scale[1] * h) / 2
      expect(across).toBeCloseTo(down, 9)
      /* the whole square, 2 units, inside the stage */
      expect(2 * across).toBeLessThanOrEqual(Math.min(w, h))
      expect(2 * across).toBeGreaterThan(0.8 * Math.min(w, h))
      /* px is one pixel: a unit's worth of pixels times it is one unit */
      expect(px * across).toBeCloseTo(1, 9)
    }
  })
})
