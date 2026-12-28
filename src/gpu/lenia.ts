/**
 * The arithmetic of the Lab's Lenia — Bert Chan's continuous Game of Life — and a plain
 * JavaScript copy of one step and of the brush, kept so the GPU's answer has something to be
 * checked against that shares none of its code (lenia.test.ts here; the browser for the GPU).
 *
 * A cell holds a number from 0 to 1. Each step it takes a weighted average of the cells around it
 * — the kernel, rings of weight out to a radius R — and asks the growth curve what that average
 * means: near the species' sweet spot `mu` it grows, anywhere else it fades. A blob whose rim and
 * middle sit at different places on that curve grows on one side and fades on the other, which is
 * how a blob of it swims.
 */

/* ── the uniform and the dab, packed by hand to match lenia-types.wgsl ────────────────────────── */

/** Hand-packed to match `struct Lenia` — lenia.test.ts lays the struct out from the shader. */
export const LENIA = {
  cols: 0,
  rows: 4,
  taps: 8,
  dabs: 12,
  mu: 16,
  sigma: 20,
  dt: 24,
  spray: 28,
  view: 32,
  c0: 48,
  c1: 64,
  c2: 80,
  c3: 96,
  bytes: 112,
} as const

/** Hand-packed to match `struct Dab`, one per element of the storage array */
export const DAB = { at: 0, r: 8, kind: 12, seed: 16, bytes: 24 } as const

export type LeniaParams = {
  cols: number
  rows: number
  taps: number
  dabs: number
  mu: number
  sigma: number
  dt: number
  spray: number
  view: readonly [number, number]
  palette: Palette
}

/* the views over a buffer, kept, so packing a frame's uniform makes nothing new */
const views = new WeakMap<ArrayBuffer, { f: Float32Array; u: Uint32Array }>()
function viewsOf(b: ArrayBuffer) {
  let v = views.get(b)
  if (!v) {
    v = { f: new Float32Array(b), u: new Uint32Array(b) }
    views.set(b, v)
  }
  return v
}

export function packLenia(p: LeniaParams, into = new ArrayBuffer(LENIA.bytes)): ArrayBuffer {
  const { f, u } = viewsOf(into)
  u[LENIA.cols / 4] = p.cols
  u[LENIA.rows / 4] = p.rows
  u[LENIA.taps / 4] = p.taps
  u[LENIA.dabs / 4] = p.dabs
  f[LENIA.mu / 4] = p.mu
  f[LENIA.sigma / 4] = p.sigma
  f[LENIA.dt / 4] = p.dt
  f[LENIA.spray / 4] = p.spray
  f[LENIA.view / 4] = p.view[0]
  f[LENIA.view / 4 + 1] = p.view[1]
  const at = [LENIA.c0, LENIA.c1, LENIA.c2, LENIA.c3]
  p.palette.stops.forEach((s, i) => f.set(s, at[i] / 4))
  return into
}

export type BrushKind = 'seed' | 'disc' | 'erase'
/** the number each kind is in the shader's `Dab.kind` */
export const KIND: Record<BrushKind, number> = { seed: 0, disc: 1, erase: 2 }

/** what each brush is called and what a press with it does, for the buttons and the hint */
export const BRUSHES: Record<BrushKind, { name: string; does: string }> = {
  seed: { name: 'Seed', does: 'Drag to spray noise, the stuff creatures hatch from.' },
  disc: { name: 'Blob', does: 'Drag to lay down soft solid blobs of life.' },
  erase: { name: 'Erase', does: 'Drag to wipe the field back to empty.' },
}

/** the brush's radius in cells: about a creature's own seed by default, so a tap can hatch one */
export const BRUSH_SIZE = { min: 6, max: 36, first: 22 }
/** steps a frame while running */
export const SPEED = { min: 1, max: 6, first: 2 }

/** A brush dab, in cells: its centre, its radius, what it does, and the seed of its noise. */
export type Dab = { x: number; y: number; r: number; kind: BrushKind; seed: number }

/**
 * The side of a compute workgroup: `@workgroup_size` on both `grow` and `paint` in lenia-step.wgsl,
 * which leniaEngine.test.ts reads to check the dispatch covers the field. Lenia's own, not Life's:
 * the shaders are separate, and a change to one must not leave the other's field part-dispatched.
 */
export const TILE = 8

/** at most this many dabs a frame; the storage buffer is this size, and the rest wait a frame */
export const MAX_DABS = 32

/** The first `count` of `dabs`, packed one stride apart — all of them unless told otherwise. */
export function packDabs(
  dabs: readonly Dab[],
  into: ArrayBuffer,
  count = dabs.length,
): ArrayBuffer {
  const { f, u } = viewsOf(into)
  for (let i = 0; i < count; i++) {
    const d = dabs[i]
    const at = (i * DAB.bytes) / 4
    f[at + DAB.at / 4] = d.x
    f[at + DAB.at / 4 + 1] = d.y
    f[at + DAB.r / 4] = d.r
    u[at + DAB.kind / 4] = KIND[d.kind]
    u[at + DAB.seed / 4] = d.seed >>> 0
  }
  return into
}

/* ── the kernel and the growth curve ─────────────────────────────────────────────────────────── */

/** the widest kernel any species may have, in cells; a field is never narrower than twice it */
export const MAX_R = 13
/** every offset within MAX_R of a cell, at most: the taps buffer's size */
export const MAX_TAPS = (2 * MAX_R + 1) ** 2

/**
 * The kernel as taps: for every offset within `R` of a cell, dx and dy in whole cells and the
 * weight, four floats a tap (the fourth unused, so a tap is one vec4f in the shader).
 *
 * Chan's shape: `beta.length` rings of equal width between the cell and R, the k-th peaking at
 * `beta[k]`, each a smooth bump `exp(4 - 1 / (q (1 - q)))` across its width — 1 in the middle of
 * the ring and falling to nothing at both edges. Normalised to sum to 1, so a field that is the
 * same value everywhere averages to that value, which is what makes `mu` a value a cell can have.
 */
export function kernelTaps(R: number, beta: readonly number[]): Float32Array<ArrayBuffer> {
  const raw: [number, number, number][] = []
  let sum = 0
  for (let dy = -R; dy <= R; dy++)
    for (let dx = -R; dx <= R; dx++) {
      const r = (Math.hypot(dx, dy) / R) * beta.length
      const ring = Math.floor(r)
      const q = r - ring
      if (ring >= beta.length || q <= 0) continue
      const w = beta[ring] * Math.exp(4 - 1 / (q * (1 - q)))
      if (!(w > 0)) continue
      raw.push([dx, dy, w])
      sum += w
    }
  const out = new Float32Array(raw.length * 4)
  raw.forEach(([dx, dy, w], i) => out.set([dx, dy, w / sum, 0], i * 4))
  return out
}

/** +1 where the weighted average `u` is exactly `mu`, falling to -1 either side */
export function growth(u: number, mu: number, sigma: number): number {
  return 2 * Math.exp(-((u - mu) ** 2) / (2 * sigma * sigma)) - 1
}

/* ── species ─────────────────────────────────────────────────────────────────────────────────── */

export type Species = {
  name: string
  /** what it does, for the visitor, in a sentence */
  says: string
  /** the kernel's radius, in cells */
  R: number
  /** the rings' peaks, from the inside out */
  beta: readonly number[]
  /** steps to a unit of time: each step moves a cell 1/T of the way its growth says */
  T: number
  mu: number
  sigma: number
  /**
   * The radius, in cells, of the patch of noise Scatter plants — the size that hatches most often
   * without bursting. Measured, not derived: see section 82 of docs/OPEN-DECISIONS.md.
   */
  seed: number
  /** three patches rim to rim hatch more often than two apart, and seldom burst (§82c) */
  packs?: true
}

/**
 * Four rules, each found by planting a few hundred patches of noise and watching what became of
 * them. None of them is a creature copied from anywhere: every one hatches from the seed brush.
 */
export const SPECIES = {
  drifters: {
    name: 'Drifters',
    says: 'Ragged rings that hatch from a speck of noise and wander off, wrapping round the edges.',
    R: 13,
    beta: [0.5, 1, 0.667],
    T: 10,
    mu: 0.13,
    sigma: 0.0117,
    seed: 23,
    packs: true,
  },
  cogs: {
    name: 'Cogs',
    says: 'Toothed rings that pulse. Most settle where they hatch; now and then one rolls away.',
    R: 13,
    beta: [0.5, 1, 0.667],
    T: 10,
    mu: 0.16,
    sigma: 0.018,
    seed: 24,
  },
  knots: {
    name: 'Knots',
    says: 'Solid three-holed blobs that sit in one place and slowly turn themselves over.',
    R: 13,
    beta: [1, 0.5],
    T: 10,
    mu: 0.3,
    sigma: 0.039,
    seed: 22,
  },
  coral: {
    name: 'Coral',
    says: 'Grows out from every seed until a reef of worms and cells covers the field, then shifts.',
    R: 13,
    beta: [0.5, 1],
    T: 10,
    mu: 0.25,
    sigma: 0.046,
    seed: 28,
  },
} as const satisfies Record<string, Species>
export type SpeciesId = keyof typeof SPECIES
export const SPECIES_IDS = Object.keys(SPECIES) as SpeciesId[]

/** the seed brush's chance of putting noise in a cell: twice mu, so the noise averages mu */
export const sprayOf = (s: Species) => Math.min(1, 2 * s.mu)

/* ── one step on the CPU, by the same rule as `grow` in lenia-step.wgsl ──────────────────────── */

/**
 * One step of the whole field, on a torus. Tap by tap rather than cell by cell — each tap adds a
 * shifted copy of the field into the sum, a row at a time in two straight runs either side of the
 * wrap — because that is the order a test can afford a few hundred steps of; every cell still
 * adds its taps in the same order the shader does.
 */
export function leniaStep(
  field: Float32Array,
  cols: number,
  rows: number,
  taps: Float32Array,
  s: Pick<Species, 'mu' | 'sigma' | 'T'>,
): Float32Array<ArrayBuffer> {
  const sum = new Float64Array(field.length)
  for (let i = 0; i < taps.length; i += 4) {
    const dx = taps[i]
    const dy = taps[i + 1]
    const w = taps[i + 2]
    const split = cols - (((dx % cols) + cols) % cols)
    const shift = cols - split
    for (let y = 0; y < rows; y++) {
      const to = y * cols
      const from = ((((y + dy) % rows) + rows) % rows) * cols
      for (let x = 0; x < split; x++) sum[to + x] += w * field[from + x + shift]
      for (let x = split; x < cols; x++) sum[to + x] += w * field[from + x - split]
    }
  }
  const next = new Float32Array(field.length)
  for (let k = 0; k < field.length; k++)
    next[k] = Math.min(1, Math.max(0, field[k] + growth(sum[k], s.mu, s.sigma) / s.T))
  return next
}

/* ── the brush ───────────────────────────────────────────────────────────────────────────────── */

/** Chris Wellons' lowbias32, bit for bit the `hash32` in lenia-types.wgsl */
export function hash32(v: number): number {
  let x = v >>> 0
  x ^= x >>> 16
  x = Math.imul(x, 0x7feb352d) >>> 0
  x ^= x >>> 15
  x = Math.imul(x, 0x846ca68b) >>> 0
  x ^= x >>> 16
  return x >>> 0
}

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}
/** how much of a dab reaches a point `q` of its radius out: all of it to half way, then easing off */
export const falloff = (q: number) => 1 - smoothstep(0.5, 1, q)

/**
 * Dabs onto a field on the CPU, in place, by the same rule as `paint` in lenia-step.wgsl: a seed
 * dab mixes in fresh noise (a cell is sprayed with chance `spray`, then with any value up to 1),
 * a disc raises the field to a soft dome, and an eraser fades it to nothing in the middle.
 */
export function applyDabs(
  field: Float32Array,
  cols: number,
  rows: number,
  dabs: readonly Dab[],
  spray: number,
) {
  const sprayF = Math.fround(spray)
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const here = y * cols + x
      let a = field[here]
      for (const d of dabs) {
        let ox = x + 0.5 - d.x
        let oy = y + 0.5 - d.y
        ox -= cols * Math.floor(ox / cols + 0.5)
        oy -= rows * Math.floor(oy / rows + 0.5)
        const q = Math.hypot(ox, oy) / d.r
        if (q >= 1) continue
        const s = falloff(q)
        if (d.kind === 'seed') {
          const h = hash32((Math.imul(here, 0x9e3779b9) + hash32(d.seed)) >>> 0)
          const v = (h & 0xffff) / 65536 < sprayF ? (h >>> 16) / 65536 : 0
          a = a * (1 - s) + v * s
        } else if (d.kind === 'disc') a = Math.max(a, s)
        else a = a * (1 - s)
      }
      field[here] = a
    }
}

/**
 * Dabs along a drag from one point to the next, `spacing` apart at most, not repeating the point
 * the drag came from — so a quick swipe leaves a line rather than a dotted trail.
 */
export function strokeDabs(
  from: readonly [number, number],
  to: readonly [number, number],
  spacing: number,
): [number, number][] {
  const d = Math.hypot(to[0] - from[0], to[1] - from[1])
  const n = Math.ceil(d / Math.max(spacing, 1e-6))
  const out: [number, number][] = []
  for (let k = 1; k <= n; k++)
    out.push([from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n])
  return out
}

/** the distance between two points on a torus `cols` × `rows` */
export function torusGap(
  a: readonly [number, number],
  b: readonly [number, number],
  cols: number,
  rows: number,
) {
  const dx = Math.abs(a[0] - b[0]) % cols
  const dy = Math.abs(a[1] - b[1]) % rows
  return Math.hypot(Math.min(dx, cols - dx), Math.min(dy, rows - dy))
}

/**
 * What Scatter plants: patches of seed noise at the species' own seed size, at random places,
 * one for every (4 × seed)² cells — kept far enough apart that no cell of one patch feels
 * another, so two patches hatch as two creatures rather than one tangle.
 *
 * ⚠️ THREE WHERE THREE FIT. About half of all patches die (docs/OPEN-DECISIONS.md §82c), and a
 * phone's field holds only two at arm's length: a review saw 1 in 6 of them hatch nothing, with the
 * hint promising creatures. So a field that took fewer than three takes the rest closer, as near as
 * rim to rim, which still never lays one patch over another.
 * On the smallest phones, 90 × 108 cells since a phone's stage was shortened (§83), the first two at
 * arm's length mostly stand where no third fits, though three would: then a species that `packs`
 * has all three placed again, rim to rim from the first. Not Cogs, whose three burst far more often
 * than its two come to nothing. A field too small for even that takes what fits.
 */
export function scatterDabs(
  cols: number,
  rows: number,
  s: Species,
  rand: () => number = Math.random,
): Dab[] {
  const out: Dab[] = []
  const place = (want: number, apart: number) => {
    for (let tries = 0; out.length < want && tries < want * 40; tries++) {
      const at: [number, number] = [rand() * cols, rand() * rows]
      if (out.some((d) => torusGap(at, [d.x, d.y], cols, rows) < apart)) continue
      out.push({ x: at[0], y: at[1], r: s.seed, kind: 'seed', seed: Math.floor(rand() * 2 ** 32) })
    }
  }
  place(
    Math.min(MAX_DABS, Math.max(2, Math.round((cols * rows) / (4 * s.seed) ** 2))),
    2 * s.seed + s.R,
  )
  if (out.length < 3) place(3, 2 * s.seed)
  for (let go = 0; s.packs && out.length < 3 && go < 20; go++) {
    out.length = 0
    place(3, 2 * s.seed)
  }
  return out
}

/* ── the field ───────────────────────────────────────────────────────────────────────────────── */

/** CSS px a cell: a creature is about 25 cells across, so 75 px — a creature, not a speck */
export const CELL = 3
/**
 * Cells at most: 65,536, which a 1440-wide room just fits at CELL. Every cell reads every tap
 * — about 530 for these kernels — each step, so this is the number that sets the GPU's bill.
 */
export const MAX_CELLS = 1 << 16
/** cells a side at least: the widest kernel must fit across the field twice without meeting itself */
export const MIN_SIDE = 2 * MAX_R + 2

/**
 * The field for a canvas `cssW` × `cssH` CSS pixels: one cell per CELL px, at least MIN_SIDE a
 * side, and shrunk evenly — keeping its shape — if it would pass MAX_CELLS.
 */
export function fieldFor(cssW: number, cssH: number) {
  let cols = Math.max(MIN_SIDE, Math.floor(cssW / CELL))
  let rows = Math.max(MIN_SIDE, Math.floor(cssH / CELL))
  if (cols * rows > MAX_CELLS) {
    const k = Math.sqrt(MAX_CELLS / (cols * rows))
    cols = Math.max(MIN_SIDE, Math.floor(cols * k))
    rows = Math.max(MIN_SIDE, Math.floor(rows * k))
  }
  return { cols, rows }
}

/* ── the palette ─────────────────────────────────────────────────────────────────────────────── */

/** four stops: sRGB colour and where along 0 to 1 it sits, which is one vec4f each in the shader */
export type Palette = {
  name: string
  stops: readonly (readonly [number, number, number, number])[]
}

export const PALETTES: readonly Palette[] = [
  {
    name: 'Ember',
    stops: [
      [0.03, 0.02, 0.06, 0],
      [0.6, 0.08, 0.12, 0.3],
      [1, 0.55, 0.1, 0.65],
      [1, 0.97, 0.8, 1],
    ],
  },
  {
    name: 'Deep sea',
    stops: [
      [0, 0.04, 0.1, 0],
      [0, 0.3, 0.45, 0.3],
      [0.1, 0.75, 0.75, 0.65],
      [0.85, 1, 0.95, 1],
    ],
  },
  {
    name: 'Aurora',
    stops: [
      [0.02, 0, 0.06, 0],
      [0.3, 0, 0.6, 0.25],
      [0, 0.8, 0.6, 0.6],
      [0.9, 1, 0.5, 1],
    ],
  },
  {
    name: 'Ink',
    stops: [
      [0.96, 0.94, 0.89, 0],
      [0.55, 0.6, 0.7, 0.25],
      [0.2, 0.25, 0.4, 0.6],
      [0.05, 0.05, 0.1, 1],
    ],
  },
]

/** the colour of a value, by the same rule as `ramp` in lenia-draw.wgsl: straight lines between stops */
export function shade(p: Palette, v: number): [number, number, number] {
  const s = p.stops
  const seg = v <= s[1][3] ? 0 : v <= s[2][3] ? 1 : 2
  const [a, b] = [s[seg], s[seg + 1]]
  const t = Math.min(1, Math.max(0, (v - a[3]) / Math.max(b[3] - a[3], 1e-6)))
  return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as [number, number, number]
}
