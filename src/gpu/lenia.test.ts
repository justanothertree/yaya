import { describe, expect, it } from 'vitest'
import types from './lenia-types.wgsl?raw'
import {
  CELL,
  DAB,
  LENIA,
  MAX_CELLS,
  MAX_DABS,
  MIN_SIDE,
  PALETTES,
  SPECIES,
  applyDabs,
  fieldFor,
  growth,
  hash32,
  kernelTaps,
  leniaStep,
  packDabs,
  packLenia,
  scatterDabs,
  shade,
  sprayOf,
  strokeDabs,
  torusGap,
  type Dab,
  type LeniaParams,
  type SpeciesId,
} from './lenia'
import { wgslLayout } from './wgslLayout'

describe('what the shaders read is what JavaScript writes', () => {
  const lenia = wgslLayout(types, 'Lenia')
  const dab = wgslLayout(types, 'Dab')

  it('agrees with the shader about where every field of the uniform lives', () => {
    const { bytes, ...table } = LENIA
    expect(lenia.offsets).toEqual(table)
    expect(lenia.bytes).toBe(bytes)
  })

  it('agrees with the shader about a dab, and about the stride between two of them', () => {
    const { bytes, ...table } = DAB
    expect(dab.offsets).toEqual(table)
    // an array element is its struct rounded up to the struct's alignment: vec2f makes that 8
    expect(dab.bytes).toBe(bytes)
  })

  it('writes every field of the uniform where the shader will look for it', () => {
    const p: LeniaParams = {
      cols: 321,
      rows: 123,
      taps: 517,
      dabs: 7,
      mu: 0.375,
      sigma: 0.0625,
      dt: 0.125,
      spray: 0.75,
      view: [800, 600],
      palette: {
        name: 'test',
        stops: [
          [0.5, 0.25, 0.125, 0.0625],
          [0.75, 0.875, 0.375, 0.3125],
          [0.625, 0.5625, 0.4375, 0.6875],
          [0.9375, 0.8125, 0.15625, 0.96875],
        ],
      },
    }
    const v = new DataView(packLenia(p))
    const f = (k: string, i = 0) => v.getFloat32(lenia.offsets[k] + 4 * i, true)
    const u = (k: string) => v.getUint32(lenia.offsets[k], true)
    expect(['cols', 'rows', 'taps', 'dabs'].map(u)).toEqual([321, 123, 517, 7])
    expect(['mu', 'sigma', 'dt', 'spray'].map((k) => f(k))).toEqual([0.375, 0.0625, 0.125, 0.75])
    expect([f('view'), f('view', 1)]).toEqual([800, 600])
    const stops = ['c0', 'c1', 'c2', 'c3'].map((k) => [0, 1, 2, 3].map((i) => f(k, i)))
    expect(stops).toEqual(p.palette.stops)
  })

  it('writes every dab where the shader will look for it, one stride apart', () => {
    const dabs: Dab[] = [
      { x: 12.5, y: 34.25, r: 9.5, kind: 'erase', seed: 0xdeadbeef },
      { x: 0.75, y: 99.5, r: 3.25, kind: 'disc', seed: 7 },
      { x: 5.5, y: 6.5, r: 21, kind: 'seed', seed: 123456 },
    ]
    const v = new DataView(packDabs(dabs, new ArrayBuffer(MAX_DABS * DAB.bytes)))
    const read = (i: number) => {
      const at = (k: string) => i * dab.bytes + dab.offsets[k]
      return [
        v.getFloat32(at('at'), true),
        v.getFloat32(at('at') + 4, true),
        v.getFloat32(at('r'), true),
        v.getUint32(at('kind'), true),
        v.getUint32(at('seed'), true),
      ]
    }
    // the shader's numbers for the kinds: 0 seed, 1 disc, 2 erase (lenia-step.wgsl's `paint`)
    expect(read(0)).toEqual([12.5, 34.25, 9.5, 2, 0xdeadbeef])
    expect(read(1)).toEqual([0.75, 99.5, 3.25, 1, 7])
    expect(read(2)).toEqual([5.5, 6.5, 21, 0, 123456])
  })
})

/** the taps as [dx, dy, weight] */
const tapList = (t: Float32Array) =>
  Array.from({ length: t.length / 4 }, (_, i) => [t[i * 4], t[i * 4 + 1], t[i * 4 + 2]] as const)

describe('the kernel', () => {
  it('sums to 1, so a field that is the same everywhere averages to itself', () => {
    for (const s of Object.values(SPECIES)) {
      const sum = tapList(kernelTaps(s.R, s.beta)).reduce((a, [, , w]) => a + w, 0)
      expect(sum).toBeCloseTo(1, 6)
    }
  })

  it('reaches out to its radius and no further, and never counts the cell itself', () => {
    const taps = tapList(kernelTaps(13, [0.5, 1, 0.667]))
    const far = Math.max(...taps.map(([x, y]) => Math.hypot(x, y)))
    expect(far).toBeLessThan(13)
    expect(far).toBeGreaterThan(12)
    expect(taps.some(([x, y]) => x === 0 && y === 0)).toBe(false)
  })

  it('looks the same turned a quarter of the way round', () => {
    const taps = tapList(kernelTaps(13, [1, 0.5]))
    const at = new Map(taps.map(([x, y, w]) => [`${x},${y}`, w]))
    for (const [x, y, w] of taps) expect(at.get(`${-y},${x}`)).toBe(w)
  })

  it('peaks in the middle of each ring at that ring’s height, and is nothing between rings', () => {
    // R 12 with three rings: each ring is 4 cells wide, so the middles are 2, 6 and 10 cells out
    // and the boundaries 4 and 8 — straight along an axis, where every distance is whole
    const at = new Map(tapList(kernelTaps(12, [0.5, 1, 0.25])).map(([x, y, w]) => [`${x},${y}`, w]))
    const w = (r: number) => at.get(`${r},0`) ?? 0
    expect(w(6) / w(2)).toBeCloseTo(2, 6)
    expect(w(10) / w(6)).toBeCloseTo(0.25, 6)
    expect([w(4), w(8)]).toEqual([0, 0])
    // and the middle of a ring outweighs anything else in it
    expect(w(5)).toBeLessThan(w(6))
    expect(w(7)).toBeLessThan(w(6))
  })
})

describe('the growth curve', () => {
  it('is +1 at the sweet spot, -1 far from it, and 0 at the bump’s half height', () => {
    const [mu, sigma] = [0.3, 0.04]
    expect(growth(mu, mu, sigma)).toBe(1)
    expect(growth(0.9, mu, sigma)).toBeCloseTo(-1, 9)
    // a Gaussian falls to half its height sqrt(2 ln 2) sigmas out, and 2 × half - 1 is 0
    const half = sigma * Math.sqrt(2 * Math.log(2))
    expect(growth(mu + half, mu, sigma)).toBeCloseTo(0, 12)
    expect(growth(mu - half, mu, sigma)).toBeCloseTo(0, 12)
  })
})

/** Every cell's weighted sum by the plain definition, one cell at a time with a modulo per tap. */
function slowStep(
  f: Float32Array,
  cols: number,
  rows: number,
  taps: Float32Array,
  s: { mu: number; sigma: number; T: number },
) {
  const out = new Float32Array(f.length)
  const list = tapList(taps)
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      let u = 0
      for (const [dx, dy, w] of list)
        u += w * f[((((y + dy) % rows) + rows) % rows) * cols + ((((x + dx) % cols) + cols) % cols)]
      const g = 2 * Math.exp(-((u - s.mu) ** 2) / (2 * s.sigma ** 2)) - 1
      out[y * cols + x] = Math.min(1, Math.max(0, f[y * cols + x] + g / s.T))
    }
  return out
}

/** a field of noise from a small LCG, so a test's field is the same every run */
function noise(n: number, seed: number) {
  let x = seed
  return Float32Array.from({ length: n }, () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x / 2 ** 32
  })
}

describe('one step on the CPU', () => {
  const s = SPECIES.knots
  const taps = kernelTaps(s.R, s.beta)

  it('is the plain definition, at every cell of a field that is not square and wraps', () => {
    // 37 × 29: neither side a multiple of anything, and the kernel reaches round both edges
    const f = noise(37 * 29, 5)
    const fast = leniaStep(f, 37, 29, taps, s)
    const slow = slowStep(f, 37, 29, taps, s)
    let worst = 0
    for (let i = 0; i < f.length; i++) worst = Math.max(worst, Math.abs(fast[i] - slow[i]))
    expect(worst).toBeLessThan(1e-6)
    // and the step did something, so agreeing was not agreeing about nothing
    expect(fast.some((v, i) => Math.abs(v - f[i]) > 0.05)).toBe(true)
  })

  it('grows a field sitting exactly at the sweet spot by exactly one step’s worth', () => {
    const f = new Float32Array(40 * 30).fill(s.mu)
    const next = leniaStep(f, 40, 30, taps, s)
    for (const v of next) expect(v).toBeCloseTo(s.mu + 1 / s.T, 5)
  })

  it('starves a crowded field by one step’s worth a step, and leaves an empty one empty', () => {
    const d = SPECIES.drifters
    const dTaps = kernelTaps(d.R, d.beta)
    // every cell's weighted sum is the field's own value, and while that is six sigmas above
    // the sweet spot the growth curve is -1 to within 1e-7
    let f = new Float32Array(40 * 30).fill(1)
    for (let i = 1; 1 - i / d.T > d.mu + 6 * d.sigma; i++) {
      f = leniaStep(f, 40, 30, dTaps, d)
      for (const v of f) expect(v).toBeCloseTo(1 - i / d.T, 5)
    }
    const empty = leniaStep(new Float32Array(40 * 30), 40, 30, dTaps, d)
    expect(Math.max(...empty)).toBe(0)
  })

  it('does not care where on the torus a pattern sits: shift the field, and the step shifts', () => {
    const [cols, rows, dx, dy] = [40, 30, 11, -7]
    const f = noise(cols * rows, 9)
    const shift = (g: Float32Array) => {
      const out = new Float32Array(g.length)
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++)
          out[((((y + dy) % rows) + rows) % rows) * cols + ((x + dx) % cols)] = g[y * cols + x]
      return out
    }
    expect(leniaStep(shift(f), cols, rows, taps, s)).toEqual(
      shift(leniaStep(f, cols, rows, taps, s)),
    )
  })
})

describe('the hash the seed brush sprays with', () => {
  it('sends 0 to 0 and changes about half its bits when one input bit changes', () => {
    expect(hash32(0)).toBe(0)
    let flipped = 0
    for (let i = 1; i <= 500; i++) {
      const a = hash32(i * 7919)
      const b = hash32((i * 7919) ^ (1 << i % 32))
      flipped += (a ^ b).toString(2).replace(/0/g, '').length
    }
    expect(flipped / 500).toBeGreaterThan(14)
    expect(flipped / 500).toBeLessThan(18)
  })
})

/** cell (x, y) of a field `cols` wide */
const at = (f: Float32Array, cols: number, x: number, y: number) => f[y * cols + x]

describe('the brush', () => {
  const [cols, rows] = [100, 80]
  const centre = { x: 50, y: 40 }

  it('sprays noise that averages the sweet spot, and leaves the field past its rim alone', () => {
    const s = SPECIES.coral
    const f = new Float32Array(cols * rows).fill(0.37)
    applyDabs(f, cols, rows, [{ ...centre, r: 36, kind: 'seed', seed: 11 }], sprayOf(s))
    // the inner half of a dab is all noise: count it there, where the falloff is 1
    const inner: number[] = []
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const d = Math.hypot(x + 0.5 - centre.x, y + 0.5 - centre.y)
        if (d < 18) inner.push(at(f, cols, x, y))
        if (d >= 36) expect(at(f, cols, x, y)).toBe(Math.fround(0.37))
      }
    const mean = inner.reduce((a, b) => a + b, 0) / inner.length
    const sprayed = inner.filter((v) => v > 0).length / inner.length
    expect(mean).toBeCloseTo(s.mu, 1)
    expect(sprayed).toBeCloseTo(sprayOf(s), 1)
  })

  it('sprays the same noise for the same seed and different noise for another', () => {
    const paint = (seed: number) => {
      const f = new Float32Array(cols * rows)
      applyDabs(f, cols, rows, [{ ...centre, r: 20, kind: 'seed', seed }], 0.5)
      return f
    }
    expect(paint(42)).toEqual(paint(42))
    expect(paint(42)).not.toEqual(paint(43))
  })

  it('raises the field to a soft dome and never lowers it', () => {
    const f = new Float32Array(cols * rows).fill(0.2)
    f[40 * cols + 60] = 0.9 // inside the dab, and higher than the dome reaches there
    applyDabs(f, cols, rows, [{ ...centre, r: 16, kind: 'disc', seed: 0 }], 0.5)
    expect(at(f, cols, 50, 40)).toBe(1)
    // 12.5 cells out is most of the way to the rim, part way down the falloff: above the field
    expect(at(f, cols, 37, 39)).toBeGreaterThan(0.2)
    expect(at(f, cols, 60, 40)).toBe(Math.fround(0.9))
    expect(at(f, cols, 50, 60)).toBe(Math.fround(0.2))
  })

  it('erases to nothing in the middle and fades towards the rim', () => {
    const f = new Float32Array(cols * rows).fill(0.8)
    applyDabs(f, cols, rows, [{ ...centre, r: 16, kind: 'erase', seed: 0 }], 0.5)
    expect(at(f, cols, 50, 40)).toBe(0)
    const rim = at(f, cols, 63, 40)
    expect(rim).toBeGreaterThan(0)
    expect(rim).toBeLessThan(0.8)
    expect(at(f, cols, 50, 60)).toBe(Math.fround(0.8))
  })

  it('spills across an edge to the far side, the way the field wraps', () => {
    const f = new Float32Array(cols * rows)
    applyDabs(f, cols, rows, [{ x: 0, y: 0, r: 6, kind: 'disc', seed: 0 }], 0.5)
    // the dab sits on the corner, so the four corner cells are the same distance from it
    const corners = [at(f, cols, 0, 0), at(f, cols, cols - 1, 0), at(f, cols, 0, rows - 1)]
    expect(corners).toEqual([1, 1, 1])
    expect(at(f, cols, cols - 1, rows - 1)).toBe(1)
    expect(at(f, cols, cols / 2, rows / 2)).toBe(0)
  })

  it('lays a drag out as dabs no further apart than asked, ending where the finger is', () => {
    const pts = strokeDabs([10, 10], [16, 18], 3)
    expect(pts.at(-1)).toEqual([16, 18])
    expect(pts[0]).not.toEqual([10, 10])
    let prev: readonly [number, number] = [10, 10]
    for (const p of pts) {
      expect(Math.hypot(p[0] - prev[0], p[1] - prev[1])).toBeLessThanOrEqual(3 + 1e-9)
      prev = p
    }
    expect(pts.length).toBe(4) // 10 cells at 3 apart cannot be done in three
    expect(strokeDabs([4, 4], [4, 4], 3)).toEqual([])
  })
})

/** a seeded random number generator, so Scatter's placement is the same every run */
function lcg(seed: number) {
  let x = seed
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x / 2 ** 32
  }
}

describe('Scatter', () => {
  it('plants seeds of the species’ own size, apart, all over a big field', () => {
    const s = SPECIES.drifters
    const dabs = scatterDabs(333, 186, s, lcg(3))
    expect(dabs.length).toBeGreaterThanOrEqual(5)
    expect(dabs.length).toBeLessThanOrEqual(MAX_DABS)
    for (const d of dabs) {
      expect(d).toMatchObject({ r: s.seed, kind: 'seed' })
      expect(d.x).toBeGreaterThanOrEqual(0)
      expect(d.x).toBeLessThan(333)
      expect(d.y).toBeGreaterThanOrEqual(0)
      expect(d.y).toBeLessThan(186)
    }
    // rim to rim further than the kernel reaches, so no cell of one patch feels the other
    for (const a of dabs)
      for (const b of dabs)
        if (a !== b)
          expect(torusGap([a.x, a.y], [b.x, b.y], 333, 186) - 2 * s.seed).toBeGreaterThan(s.R)
    expect(new Set(dabs.map((d) => d.seed)).size).toBe(dabs.length)
  })

  it('plants three patches on a phone’s field, closer than on a big one but never overlapping', () => {
    // about half of all patches die (§82c), so two at arm's length left a phone's field empty
    // now and then; three fit if they may come as close as rim to rim
    const s = SPECIES.drifters
    // a 360×800 phone, and the shortest of the 320 px wide ones, where two at arm's length mostly
    // leave no room for a third
    for (const [cols, rows] of [
      [103, 141],
      [90, 108],
    ])
      for (let k = 1; k <= 20; k++) {
        const dabs = scatterDabs(cols, rows, s, lcg(k))
        expect(dabs.length).toBeGreaterThanOrEqual(3)
        for (const a of dabs)
          for (const b of dabs)
            if (a !== b)
              expect(torusGap([a.x, a.y], [b.x, b.y], cols, rows)).toBeGreaterThanOrEqual(
                2 * s.seed,
              )
      }
  })

  it('still plants something on a phone’s field and on the smallest field there is', () => {
    const s = SPECIES.coral
    expect(scatterDabs(90, 137, s, lcg(8)).length).toBeGreaterThanOrEqual(2)
    expect(scatterDabs(MIN_SIDE, MIN_SIDE, s, lcg(8)).length).toBeGreaterThanOrEqual(1)
  })

  it('measures distance the short way round', () => {
    expect(torusGap([1, 1], [99, 79], 100, 80)).toBeCloseTo(Math.SQRT2 * 2, 9)
  })
})

describe('the field for a canvas', () => {
  it('fits a wide room in the cell budget, at about a cell every CELL pixels, its shape kept', () => {
    const { cols, rows } = fieldFor(1100, 560)
    expect(cols * rows).toBeLessThanOrEqual(MAX_CELLS)
    expect(1100 / cols).toBeGreaterThanOrEqual(CELL)
    expect(1100 / cols).toBeLessThan(CELL * 1.2)
    expect(cols / rows).toBeCloseTo(1100 / 560, 1)
  })

  it('gives a phone a cell every CELL pixels exactly', () => {
    expect(fieldFor(272, 400)).toEqual({
      cols: Math.floor(272 / CELL),
      rows: Math.floor(400 / CELL),
    })
  })

  it('never makes a field too narrow for the widest kernel to wrap once', () => {
    expect(fieldFor(10, 900)).toMatchObject({ cols: MIN_SIDE })
    const huge = fieldFor(8000, 300)
    expect(huge.cols * huge.rows).toBeLessThanOrEqual(MAX_CELLS)
    expect(huge.rows).toBeGreaterThanOrEqual(MIN_SIDE)
  })
})

/** mass, and the centre of it on the torus: the mean angle round each axis, so a creature
 * straddling an edge is not averaged into the middle of the field */
function measure(f: Float32Array, cols: number, rows: number) {
  let [m, cx, sx, cy, sy, lit] = [0, 0, 0, 0, 0, 0]
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const a = f[y * cols + x]
      m += a
      if (a > 0.1) lit++
      cx += a * Math.cos((2 * Math.PI * x) / cols)
      sx += a * Math.sin((2 * Math.PI * x) / cols)
      cy += a * Math.cos((2 * Math.PI * y) / rows)
      sy += a * Math.sin((2 * Math.PI * y) / rows)
    }
  const ax = (Math.atan2(sx, cx) / (2 * Math.PI)) * cols
  const ay = (Math.atan2(sy, cy) / (2 * Math.PI)) * rows
  return { m, at: [ax, ay] as [number, number], lit: lit / (cols * rows) }
}

/**
 * Hatch one seed in the middle of an 80 × 64 field and step it 300 times, measuring at 100, 250
 * and 300. The seeds are pinned: about half of all patches hatch (section 82 of
 * docs/OPEN-DECISIONS.md has the yields), so each test plants one known to — the claim under
 * test is what a hatched creature then DOES, which no choice of seed can make up.
 */
function hatch(id: SpeciesId, seed: number) {
  const s = SPECIES[id]
  const [cols, rows] = [80, 64]
  const taps = kernelTaps(s.R, s.beta)
  let f = new Float32Array(cols * rows)
  applyDabs(f, cols, rows, [{ x: 40, y: 32, r: s.seed, kind: 'seed', seed }], sprayOf(s))
  const seen: Record<number, ReturnType<typeof measure>> = {}
  for (let i = 1; i <= 300; i++) {
    f = leniaStep(f, cols, rows, taps, s)
    if (i === 100 || i === 250 || i === 300) seen[i] = measure(f, cols, rows)
  }
  return { seen, cols, rows, field: cols * rows }
}

describe('every species hatches into something alive that keeps to its size', () => {
  it('Drifters: one creature, the same size throughout, that travels', () => {
    const { seen, cols, rows, field } = hatch('drifters', 16)
    for (const k of [100, 250, 300]) {
      expect(seen[k].m).toBeGreaterThan(40)
      expect(seen[k].m).toBeLessThan(field * 0.04)
    }
    expect(torusGap(seen[100].at, seen[300].at, cols, rows)).toBeGreaterThan(10)
  })

  it('Cogs: one creature, the same size throughout, that stays where it hatched', () => {
    const { seen, cols, rows, field } = hatch('cogs', 2)
    for (const k of [100, 250, 300]) {
      expect(seen[k].m).toBeGreaterThan(40)
      expect(seen[k].m).toBeLessThan(field * 0.04)
    }
    expect(torusGap(seen[100].at, seen[300].at, cols, rows)).toBeLessThan(3)
  })

  it('Knots: one creature, the same size throughout, that stays where it hatched', () => {
    const { seen, cols, rows, field } = hatch('knots', 1)
    for (const k of [100, 250, 300]) {
      expect(seen[k].m).toBeGreaterThan(40)
      expect(seen[k].m).toBeLessThan(field * 0.04)
    }
    expect(torusGap(seen[100].at, seen[300].at, cols, rows)).toBeLessThan(3)
  })

  it('Coral: spreads from one seed over much of the field, then holds without flooding it', () => {
    const { seen } = hatch('coral', 1)
    expect(seen[300].lit).toBeGreaterThan(0.2)
    expect(seen[300].lit).toBeLessThan(0.6)
    expect(Math.abs(seen[300].m - seen[250].m) / seen[250].m).toBeLessThan(0.1)
  })
})

/** WCAG's relative luminance and contrast, from sRGB */
const lum = ([r, g, b]: [number, number, number]) => {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
const contrast = (a: [number, number, number], b: [number, number, number]) =>
  (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)

describe('the palettes', () => {
  it('are three or four, each with its stops in order from 0 to 1', () => {
    expect(PALETTES.length).toBeGreaterThanOrEqual(3)
    expect(PALETTES.length).toBeLessThanOrEqual(4)
    for (const p of PALETTES) {
      const w = p.stops.map((s) => s[3])
      expect(w[0]).toBe(0)
      expect(w[3]).toBe(1)
      expect([...w].sort((a, b) => a - b)).toEqual(w)
    }
  })

  it('show each stop’s own colour at that stop', () => {
    for (const p of PALETTES)
      for (const s of p.stops) shade(p, s[3]).forEach((c, k) => expect(c).toBeCloseTo(s[k], 9))
  })

  it('tell a half-grown cell from an empty one at 3:1 or better', () => {
    for (const p of PALETTES) expect(contrast(shade(p, 0.5), shade(p, 0))).toBeGreaterThan(3)
  })

  it('only ever get lighter, or only ever darker, as a cell grows', () => {
    for (const p of PALETTES) {
      const ls = Array.from({ length: 41 }, (_, i) => lum(shade(p, i / 40)))
      const up = ls[40] > ls[0]
      for (let i = 1; i < ls.length; i++)
        if (up) expect(ls[i]).toBeGreaterThanOrEqual(ls[i - 1])
        else expect(ls[i]).toBeLessThanOrEqual(ls[i - 1])
    }
  })
})
