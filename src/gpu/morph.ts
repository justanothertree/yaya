/**
 * The arithmetic of the Lab's morph: two drawings or more, and every frame between each and the
 * next. Pure, so morph.test.ts can ask it questions without a GPU — and so the filmstrip, which
 * draws on a plain canvas, draws exactly what the stage draws, from the same numbers.
 *
 * ⚠️ ONE SPACE FOR EVERYTHING: a square from -1 to 1 on both axes, (0, 0) its middle, x to the
 * right and **y DOWN**, as on the screen. A pad's pixel goes straight across (`padPoint`), and
 * so does a thumbnail's; only the GPU, whose clip space has y up, flips it — once, in the vertex
 * shader, with the `scale` from `fitSquare`.
 *
 * Two ways to get from one drawing to the other, and they answer different questions:
 * - GLIDE moves the ink. Both drawings are walked at an even pace and cut into the same number of
 *   points, point i of one is paired with point i of the other, and each frame is every point
 *   part of the way along its own straight line. `pairUp` pairs them; `frameAt` is a frame.
 * - MELT moves the shape. Each drawing becomes a field — how far every spot is from its ink — and
 *   a frame is the two fields mixed, inked wherever the mix is below zero. `inkField`, `melt`.
 */

export type Pt = readonly [number, number]

/** A stroke as it was drawn: the pen's path, and how fat the pen was. */
export type Stroke = { readonly points: readonly Pt[]; readonly radius: number }
export type Drawing = readonly Stroke[]

/** brush radii, in drawing units: a pad is 2 units across, so Medium is a line 4% of it wide */
export const BRUSHES = { Fine: 0.02, Medium: 0.04, Bold: 0.075 } as const
export type Brush = keyof typeof BRUSHES

/* ----------------------------------------------------------------------------- the pads -- */

/** A spot on a pad's box, in drawing units — clamped, so a finger that slides off the edge with
 *  the pointer captured draws along the edge rather than outside the drawing. */
export function padPoint(px: number, py: number, width: number, height: number): Pt {
  const c = (v: number) => Math.max(-1, Math.min(1, v))
  return [c((px / width) * 2 - 1), c((py / height) * 2 - 1)]
}

/** and back: where a point in drawing units lands on a box `width` × `height` pixels */
export const padPixel = (p: Pt, width: number, height: number): Pt => [
  ((p[0] + 1) / 2) * width,
  ((p[1] + 1) / 2) * height,
]

/* ---------------------------------------------------------------------------- presets -- */

const ring = (n: number, f: (a: number) => Pt): Pt[] => {
  const pts = Array.from({ length: n }, (_, i) => f((i / n) * Math.PI * 2))
  return [...pts, pts[0]]
}
const polygon = (corners: Pt[]): Pt[] => [...corners, corners[0]]
const one = (points: Pt[]): Drawing => [{ points, radius: BRUSHES.Medium }]

/**
 * The shapes the preset pairs are made of. One stroke each, Medium, and inside the pad with the
 * brush's own width to spare so no edge of the ink is cut off. Every one but the spiral is a
 * closed loop — its last point IS its first — which is what lets `pairUp` turn it to meet the
 * other drawing; a spiral has two ends and is meant to.
 */
export const PRESETS = {
  square: one(
    polygon([
      [-0.6, -0.6],
      [0.6, -0.6],
      [0.6, 0.6],
      [-0.6, 0.6],
    ]),
  ),
  /* five points, the first straight up (y is down, so up is -y), nudged down to sit centred */
  star: one(
    polygon(
      Array.from({ length: 10 }, (_, i): Pt => {
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        const r = i % 2 ? 0.32 : 0.78
        return [r * Math.cos(a), 0.07 + r * Math.sin(a)]
      }),
    ),
  ),
  circle: one(ring(96, (a) => [0.65 * Math.cos(a), 0.65 * Math.sin(a)])),
  /* the classic heart curve (its y runs from -17 to about 12), turned the right way up for a y
     that points down, and centred */
  heart: one(
    ring(120, (a) => [
      (0.72 * 16 * Math.sin(a) ** 3) / 17,
      (-0.72 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))) /
        17 -
        0.11,
    ]),
  ),
  triangle: one(
    polygon(
      [0, 1, 2].map((i): Pt => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3
        return [0.75 * Math.cos(a), 0.19 + 0.75 * Math.sin(a)]
      }),
    ),
  ),
  /* three turns out from the middle, open at both ends */
  spiral: one(
    Array.from({ length: 181 }, (_, i): Pt => {
      const f = i / 180
      const a = f * 3 * Math.PI * 2 - Math.PI / 2
      const r = 0.06 + 0.66 * f
      return [r * Math.cos(a), r * Math.sin(a)]
    }),
  ),
} satisfies Record<string, Drawing>
export type PresetId = keyof typeof PRESETS

/**
 * The runs on offer, the first of them the one the toy opens with. A run sets the drawings from
 * the first keyframe on, one per shape — the three pairs were all there was before a morph could
 * have more than two drawings, and they come first and as they were.
 */
export const PRESET_RUNS: readonly { id: string; name: string; shapes: readonly PresetId[] }[] = [
  { id: 'square-star', name: 'Square → Star', shapes: ['square', 'star'] },
  { id: 'circle-heart', name: 'Circle → Heart', shapes: ['circle', 'heart'] },
  { id: 'triangle-spiral', name: 'Triangle → Spiral', shapes: ['triangle', 'spiral'] },
  {
    id: 'circle-square-star',
    name: 'Circle → Square → Star',
    shapes: ['circle', 'square', 'star'],
  },
]

/* ------------------------------------------------------------------------- resampling -- */

/** how many points every drawing is cut into, whatever was drawn */
export const POINTS = 256
/**
 * ⚠️ AT MOST HALF AS MANY STROKES AS POINTS, because a stroke needs two points to be drawn at all
 * — one segment, which for a tap is a segment of no length, i.e. a dot. The pad refuses the stroke
 * after this rather than `sample` quietly dropping one; `sample` keeps the first MAX_STROKES of
 * anything longer only so that a drawing from somewhere else cannot crash it.
 */
export const MAX_STROKES = POINTS / 2

/** floats per point, and the order they come in — the GPU reads these very arrays */
export const POINT_FLOATS = 4
const X = 0
const Y = 1
const R = 2
const DOWN = 3

/**
 * A drawing cut into `POINTS` points, `POINT_FLOATS` floats each: x, y, the stroke's radius, and
 * `down` — 1 if the segment from this point to the next is ink, 0 if the pen lifts there (the last
 * point of every stroke, and so always the last point of all).
 */
export type Sampled = {
  pts: Float32Array<ArrayBuffer>
  /** how many strokes it was cut from */
  strokes: number
  /** one stroke that ends where it began, so it can be started anywhere and run either way */
  loop: boolean
}

const lengthOf = (pts: readonly Pt[]) => {
  let l = 0
  for (let i = 1; i < pts.length; i++)
    l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return l
}

/**
 * Whether a stroke is a loop: three points or more, some length, and its two ends no further
 * apart than the pen is wide — so the end discs already touch, and joining them adds no ink
 * anybody would miss. A hand-drawn circle seldom closes exactly; this is how it still counts.
 */
export function isLoop(s: Stroke): boolean {
  const p = s.points
  if (p.length < 3) return false
  const gap = Math.hypot(p[p.length - 1][0] - p[0][0], p[p.length - 1][1] - p[0][1])
  return gap <= 2 * s.radius && lengthOf(p) > 2 * gap
}

/**
 * How many points each stroke gets: two at least, and the rest shared out in proportion to length,
 * so the gap between neighbouring points is about the same in every stroke. Largest remainder, so
 * the counts add up to `n` exactly.
 */
function shares(lengths: readonly number[], n: number): number[] {
  const out = lengths.map(() => 2)
  const spare = n - 2 * lengths.length
  const total = lengths.reduce((a, b) => a + b, 0)
  const want = lengths.map((l) => (total > 0 ? (spare * l) / total : spare / lengths.length))
  const floors = want.map(Math.floor)
  floors.forEach((f, i) => (out[i] += f))
  let left = spare - floors.reduce((a, b) => a + b, 0)
  const order = want.map((w, i) => [w - Math.floor(w), i] as const).sort((a, b) => b[0] - a[0])
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k][1]]++
  return out
}

/** write `count` points evenly spaced along `path`, from its first point to its last exactly */
function walk(path: readonly Pt[], count: number, radius: number, out: Float32Array, at: number) {
  const total = lengthOf(path)
  let j = 1
  let before = 0 // the length of the path up to point j - 1
  for (let k = 0; k < count; k++) {
    let x: number
    let y: number
    if (k === count - 1 || path.length === 1 || total === 0) {
      ;[x, y] = k === count - 1 ? path[path.length - 1] : path[0]
    } else {
      const s = (k / (count - 1)) * total
      let seg = Math.hypot(path[j][0] - path[j - 1][0], path[j][1] - path[j - 1][1])
      while (j < path.length - 1 && before + seg < s) {
        before += seg
        j++
        seg = Math.hypot(path[j][0] - path[j - 1][0], path[j][1] - path[j - 1][1])
      }
      const f = seg > 0 ? Math.min(1, (s - before) / seg) : 0
      x = path[j - 1][0] + (path[j][0] - path[j - 1][0]) * f
      y = path[j - 1][1] + (path[j][1] - path[j - 1][1]) * f
    }
    const o = (at + k) * POINT_FLOATS
    out[o + X] = x
    out[o + Y] = y
    out[o + R] = radius
    out[o + DOWN] = k < count - 1 ? 1 : 0
  }
}

/**
 * A drawing cut into `n` points at an even pace along its ink. A stroke that is a loop is closed
 * first (`isLoop`), so its last point is its first exactly. An empty drawing is all zeros —
 * `pairUp` decides what an empty side looks like, not this.
 */
export function sample(drawing: Drawing, n = POINTS): Sampled {
  const pts = new Float32Array(n * POINT_FLOATS)
  const strokes = drawing.filter((s) => s.points.length > 0).slice(0, Math.floor(n / 2))
  if (strokes.length === 0) return { pts, strokes: 0, loop: false }
  const paths = strokes.map((s) => {
    const p = s.points
    const last = p[p.length - 1]
    return isLoop(s) && (last[0] !== p[0][0] || last[1] !== p[0][1]) ? [...p, p[0]] : p
  })
  const counts = shares(paths.map(lengthOf), n)
  let at = 0
  strokes.forEach((s, i) => {
    walk(paths[i], counts[i], s.radius, pts, at)
    at += counts[i]
  })
  return { pts, strokes: strokes.length, loop: strokes.length === 1 && isLoop(strokes[0]) }
}

/* --------------------------------------------------------------------- correspondence -- */

/** how far the points travel between two sampled drawings, all of them added up */
export function travel(a: Float32Array, b: Float32Array): number {
  let sum = 0
  for (let o = 0; o < a.length; o += POINT_FLOATS)
    sum += Math.hypot(a[o + X] - b[o + X], a[o + Y] - b[o + Y])
  return sum
}

/** `from` re-ordered so point i is old point `index(i)`, the pen lifting only at the end */
function reorder(from: Float32Array, index: (i: number) => number): Float32Array<ArrayBuffer> {
  const n = from.length / POINT_FLOATS
  const out = new Float32Array(from.length)
  for (let i = 0; i < n; i++) {
    const o = i * POINT_FLOATS
    const p = index(i) * POINT_FLOATS
    out[o + X] = from[p + X]
    out[o + Y] = from[p + Y]
    out[o + R] = from[p + R]
    out[o + DOWN] = i < n - 1 ? 1 : 0
  }
  return out
}

/**
 * The order of `moving`'s points that travels least to meet `fixed`'s, among the orders that leave
 * its drawing unchanged: either way round, and — if it is a loop — starting from any of its points.
 *
 * ⚠️ A LOOP OF n POINTS HAS n - 1 OF ITS OWN: the last is the first again. So the turns are taken
 * over n - 1, and the last point always follows the new first — or the loop would open at the
 * old start and close across the middle of the drawing.
 *
 * O(n²) — 256 points is 130,000 distances, once per edit, never per frame.
 */
function bestOrder(fixed: Float32Array, moving: Float32Array, loop: boolean) {
  const n = fixed.length / POINT_FLOATS
  const m = loop ? n - 1 : n
  let best = Infinity
  let pick = (i: number) => i
  for (const dir of [1, -1]) {
    for (let k = 0; k < (loop ? m : 1); k++) {
      const index = loop
        ? (i: number) => (((k + dir * i) % m) + m) % m
        : (i: number) => (dir === 1 ? i : n - 1 - i)
      let cost = 0
      for (let i = 0; i < n && cost < best; i++) {
        const p = index(i) * POINT_FLOATS
        const o = i * POINT_FLOATS
        cost += Math.hypot(fixed[o + X] - moving[p + X], fixed[o + Y] - moving[p + Y])
      }
      /* strictly less: on a tie the order as drawn stays, so nothing turns for no reason */
      if (cost < best) {
        best = cost
        pick = index
      }
    }
  }
  return pick
}

/**
 * Point i of `a` paired with point i of `b`, chosen so the ink travels least.
 *
 * When each side is one stroke, that stroke can be run backwards, and a loop can be started from
 * any of its points, without changing what it looks like — so the pairing tries every such order
 * and keeps the cheapest. Two loops: `b` is turned to meet `a`. A loop and a line: the loop is
 * turned, since only it can be. Two lines: `b` may run backwards.
 * ⚠️ That last case is a step past the brief, which asked for loops only: a spiral drawn from the
 * outside in against one drawn from the inside out is the same picture, and without it every point
 * crosses the whole drawing to get there.
 *
 * Anything with more strokes is paired in the order it was drawn: stroke one to stroke one.
 */
export function correspond(
  a: Sampled,
  b: Sampled,
): { a: Float32Array<ArrayBuffer>; b: Float32Array<ArrayBuffer> } {
  if (a.strokes !== 1 || b.strokes !== 1) return { a: a.pts, b: b.pts }
  if (a.loop && !b.loop) return { a: reorder(a.pts, bestOrder(b.pts, a.pts, true)), b: b.pts }
  return { a: a.pts, b: reorder(b.pts, bestOrder(a.pts, b.pts, b.loop)) }
}

/* ------------------------------------------------------------------------------- melt -- */

/** a distance further than anything in the square is from anything else in it (2√2 ≈ 2.83) */
export const FAR = 4

/** how far a spot is from `s`'s ink: from its nearest pen-down segment, less that stroke's radius —
 *  negative inside the ink, FAR when there is none */
export function fieldAt(s: Float32Array, x: number, y: number): number {
  let d = FAR
  /* the last point is never ink — a pen always lifts at the end — so it starts no segment */
  for (let o = 0; o < s.length - POINT_FLOATS; o += POINT_FLOATS) {
    if (s[o + DOWN] === 0) continue
    /* ⚠️ SQUARED UNTIL IT MATTERS: a segment can only win if it is nearer than d + its radius,
       and asking that of the squares skips the square root for nearly every segment. Measured
       22 Dec 2026 in node, warm: the square's 64² field from about 27 ms to about 6.5. */
    const reach = d + s[o + R]
    if (reach <= 0) continue
    const ax = x - s[o + X]
    const ay = y - s[o + Y]
    const bx = s[o + POINT_FLOATS + X] - s[o + X]
    const by = s[o + POINT_FLOATS + Y] - s[o + Y]
    const len2 = bx * bx + by * by
    const h = len2 > 0 ? Math.max(0, Math.min(1, (ax * bx + ay * by) / len2)) : 0
    const ex = ax - bx * h
    const ey = ay - by * h
    const e2 = ex * ex + ey * ey
    if (e2 < reach * reach) d = Math.sqrt(e2) - s[o + R]
  }
  return d
}

/** the field across a `size` × `size` grid, row by row from the top; texel (i, j)'s centre is at
 *  -1 + (i + ½)·2/size across and the same down — the GPU's texel centres, so the two agree.
 *  `from` and `to` fill only those rows of `out`, so a big field can be worked out a slice at a
 *  time: at 240² one drawing's field is a single block of 110 to 127 ms (five pairs of 256
 *  segments, headless Chromium, 22 Dec 2026; 130 to 148 at 256²), which the export
 *  (morphExport.ts) hands back to the page in pieces */
export function inkField(
  s: Float32Array,
  size: number,
  out = new Float32Array(size * size),
  from = 0,
  to = size,
) {
  for (let j = from; j < to; j++)
    for (let i = 0; i < size; i++)
      out[j * size + i] = fieldAt(s, -1 + ((i + 0.5) * 2) / size, -1 + ((j + 0.5) * 2) / size)
  return out
}

/** 0 at both ends, 1 at the middle, and 0 outside them — so Overshoot's extra 10% adds no bulge */
export function hump(t: number): number {
  const u = Math.max(0, Math.min(1, t))
  return 4 * u * (1 - u)
}

/** the most melt's bulge is allowed, in drawing units — past it, the middle frame is a blob */
export const BULGE_MAX = 0.3
const BULGE_SPARE = 0.01

/**
 * One spot of a melt frame: the two fields mixed, less the bulge. Ink where this is below zero.
 *
 * ⚠️ THE BULGE IS WHAT KEEPS THE MIDDLE OF A MELT FROM BEING EMPTY. Mixing two fields is a fine
 * morph for two solid shapes, and nothing at all for two thin lines: halfway between a line and a
 * line a distance D away, both fields read about D/2 less the radius, so the mix is positive
 * everywhere and the frame is blank. Taking `bulge × hump(t)` off thickens every middle frame
 * just enough to bridge that, and not at all at either end, so frame one is still A and the last
 * is still B exactly. `meltBulge` works out how much a pair needs.
 */
export function melt(dA: number, dB: number, t: number, bulge: number): number {
  return dA * (1 - t) + dB * t - bulge * hump(t)
}

/** a whole melt frame from two fields of the same size */
export function meltFrame(
  fa: Float32Array,
  fb: Float32Array,
  t: number,
  bulge: number,
  out = new Float32Array(fa.length),
) {
  for (let k = 0; k < fa.length; k++) out[k] = melt(fa[k], fb[k], t, bulge)
  return out
}

/**
 * How much bulge a pair needs so no part of either drawing vanishes on the way. For a point p on
 * one drawing's line, the spot t of the way from p to the other's nearest line is inked at every t
 * if the bulge is at least (the other's field at p − p's own radius) / 2 — exactly so when the two
 * pens are the same width, and the hair added on top covers the brushes on offer when they are not.
 * So this is the largest of those over both drawings, plus that hair, and never more than
 * BULGE_MAX: drawings far apart melt through a gap rather than swelling into one blob, and Glide is
 * the style for those.
 */
export function meltBulge(a: Float32Array, b: Float32Array): number {
  let need = 0
  for (const [from, to] of [
    [a, b],
    [b, a],
  ])
    for (let o = 0; o < from.length; o += POINT_FLOATS)
      need = Math.max(need, (fieldAt(to, from[o + X], from[o + Y]) - from[o + R]) / 2)
  return Math.min(BULGE_MAX, need + BULGE_SPARE)
}

/* ------------------------------------------------------------------------------ pairs -- */

/**
 * Two drawings ready to morph: the same number of points each, paired up. `inkA` and `inkB` say
 * whether each side is somebody's drawing (1) or a stand-in for an empty pad (0).
 *
 * ⚠️ AN EMPTY SIDE BORROWS THE OTHER'S POINTS, with no ink. Then nothing moves — every point is
 * already where it is going — and the drawing fades in or out in place, in both styles, through
 * the one rule that a frame's ink is mixed from the two sides' ink like everything else. Both
 * empty: `n` is 0 and there is nothing to draw.
 */
export type Pair = {
  a: Float32Array<ArrayBuffer>
  b: Float32Array<ArrayBuffer>
  inkA: number
  inkB: number
  /** points on each side, or 0 when both pads are empty */
  n: number
  /** melt's bulge for this pair (meltBulge) */
  bulge: number
}

export function pairUp(da: Drawing, db: Drawing, n = POINTS): Pair {
  const sa = sample(da, n)
  const sb = sample(db, n)
  if (sa.strokes === 0 && sb.strokes === 0)
    return { a: sa.pts, b: sb.pts, inkA: 0, inkB: 0, n: 0, bulge: 0 }
  if (sa.strokes === 0) return stand(sb.pts, 0, 1)
  if (sb.strokes === 0) return stand(sa.pts, 1, 0)
  const { a, b } = correspond(sa, sb)
  return { a, b, inkA: 1, inkB: 1, n, bulge: meltBulge(a, b) }
}

const stand = (pts: Float32Array<ArrayBuffer>, inkA: number, inkB: number): Pair => ({
  a: pts,
  b: pts.slice(),
  inkA,
  inkB,
  n: pts.length / POINT_FLOATS,
  bulge: meltBulge(pts, pts),
})

/* --------------------------------------------------------------------------- keyframes -- */

/** pairs already worked out, by the two drawings they are of — a drawing is never changed once
 *  made (morphPad.ts), so the same two drawings are the same pair */
const paired = new WeakMap<Drawing, WeakMap<Drawing, Pair>>()

/**
 * A morph through several drawings, as one pair per step: drawing s with drawing s + 1.
 *
 * ⚠️ ONE CORRESPONDENCE PER STEP, NOT ONE FOR THE WHOLE MORPH. `correspond` turns a loop to meet
 * the drawing on the other side, so the order a circle's points take to meet a square before it is
 * not the order they take to meet a spiral after it — kept from the first step, the second would
 * send every point further than it needs to go. Each step is its own `pairUp`.
 *
 * ⚠️ AND ONCE PER EDIT: a step whose two drawings have not changed is the pair it was (pairing is
 * O(n²), milliseconds), so drawing in one pad works out the two steps either side of it and no
 * more.
 */
export function pairsOf(drawings: readonly Drawing[]): Pair[] {
  const out: Pair[] = []
  for (let s = 0; s + 1 < drawings.length; s++) {
    const a = drawings[s]
    const b = drawings[s + 1]
    let row = paired.get(a)
    if (!row) paired.set(a, (row = new WeakMap()))
    let pair = row.get(b)
    if (!pair) row.set(b, (pair = pairUp(a, b)))
    out.push(pair)
  }
  return out
}

/**
 * Which drawing's field each end of step s melts from: its own — or, for an empty pad, the other
 * end's, the same way `pairUp`'s stand-in borrows the other end's points. So a melt into an empty
 * pad fades the drawing out where it stands, as a glide does, rather than eroding it towards an
 * empty field. Both ends empty draw nothing (n is 0), so what this says then does not matter.
 */
export const meltLayers = (pair: Pair, s: number): [number, number] => [
  pair.inkA ? s : s + 1,
  pair.inkB ? s + 1 : s,
]

/**
 * Where keyframe j's own points start in `packPairs`' buffer, counted in points — the A side of
 * the step it starts, or the B side of the last step for the last drawing — or -1 for an empty pad,
 * whose side of a step is the other drawing's stand-in and is never melted from (`meltLayers`).
 */
export function keySource(pairs: readonly Pair[], j: number): number {
  const last = pairs.length
  if (j < last) return pairs[j].inkA ? j * 2 * POINTS : -1
  return pairs[last - 1]?.inkB ? (last - 1) * 2 * POINTS + POINTS : -1
}

/* ------------------------------------------------------------------------------ glide -- */

/** floats per segment `frameAt` writes: x0, y0, x1, y1, radius, ink (0..1) */
export const SEGMENT_FLOATS = 6

const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/**
 * One glide frame on the CPU, as `pair.n` segments: segment i runs from point i to point i + 1,
 * each mixed `t` of the way from A to B. The last point's segment ends where it starts, and its
 * ink is 0 — a pen always lifts at the end.
 *
 * `a·(1 − t) + b·t` rather than `a + (b − a)·t`, because only the first lands on b exactly at
 * t = 1 — the last frame IS drawing B, to the last bit — and it is how WGSL defines `mix`, so the
 * stage and the filmstrip do the same sum.
 *
 * A segment that is ink in one drawing and a lift in the other fades with t rather than popping;
 * ink and radius are clamped, so Overshoot's t of -0.1 or 1.1 moves the points past the ends —
 * which is the point of it — without ink above 1 or a radius below 0.
 *
 * The GPU's vertex shader does this same sum; this is for the filmstrip, and for asking.
 */
export function frameAt(
  pair: Pair,
  t: number,
  out = new Float32Array(pair.n * SEGMENT_FLOATS),
): Float32Array {
  const { a, b, n } = pair
  const ink = clamp01(mix(pair.inkA, pair.inkB, t))
  for (let i = 0; i < n; i++) {
    const o = i * POINT_FLOATS
    const next = i < n - 1 ? o + POINT_FLOATS : o
    const s = i * SEGMENT_FLOATS
    out[s] = mix(a[o + X], b[o + X], t)
    out[s + 1] = mix(a[o + Y], b[o + Y], t)
    out[s + 2] = mix(a[next + X], b[next + X], t)
    out[s + 3] = mix(a[next + Y], b[next + Y], t)
    out[s + 4] = Math.max(0, mix(a[o + R], b[o + R], t))
    out[s + 5] = clamp01(mix(a[o + DOWN], b[o + DOWN], t)) * ink
  }
  return out.subarray(0, n * SEGMENT_FLOATS)
}

/* ----------------------------------------------------------------------------- easing -- */

export type Easing = 'linear' | 'smooth' | 'in' | 'out' | 'overshoot'
export const EASINGS: readonly { id: Easing; name: string }[] = [
  { id: 'linear', name: 'Linear' },
  { id: 'smooth', name: 'Smooth' },
  { id: 'in', name: 'Ease in' },
  { id: 'out', name: 'Ease out' },
  { id: 'overshoot', name: 'Overshoot' },
]

/**
 * Overshoot's spring: the in-out "back" curve, with the constant solved so it goes exactly 10%
 * past each end. Each half is u²((c + 1)u − c) / 2, whose dip is −2c³ / (27(c + 1)²); setting that
 * to −0.1 gives this c. (The usual 1.70158 × 1.525 is the same idea, rounded: 10.03%.)
 */
const BACK = 2.5923889015163

/** how far `x` (0..1) of the way through, the drawing is — from 0 at 0 to 1 at 1, exactly: the
 *  ends are returned rather than worked out, since Overshoot's sum makes -0 of the first */
export function ease(kind: Easing, x: number): number {
  if (!(x > 0)) return 0
  if (x >= 1) return 1
  switch (kind) {
    case 'linear':
      return x
    case 'smooth':
      return x < 0.5 ? 4 * x * x * x : 1 - (2 - 2 * x) ** 3 / 2
    case 'in':
      return x * x * x
    case 'out':
      return 1 - (1 - x) ** 3
    case 'overshoot': {
      const u = 2 * x
      return x < 0.5
        ? (u * u * ((BACK + 1) * u - BACK)) / 2
        : ((u - 2) ** 2 * ((BACK + 1) * (u - 2) + BACK) + 2) / 2
    }
  }
}

/* -------------------------------------------------------------------------- to the GPU -- */

export type Style = 'glide' | 'melt'
export const STYLE_CODE: Record<Style, number> = { glide: 0, melt: 1 }

/**
 * How the stage draws the ink — morphLook.ts says what each one is and why. ⚠️ SOFT IS 0, AND IS
 * THE STAGE AS IT WAS BEFORE THERE WAS A CHOICE: the shader's own code for it is the code it always
 * ran, and a uniform that has never been told a look reads 0.
 */
export type Look = 'soft' | 'clean' | 'neon' | 'liquid'
export const LOOK_CODE: Record<Look, number> = { soft: 0, clean: 1, neon: 2, liquid: 3 }

/**
 * Where a point's fields live in the storage buffer, in bytes. The buffer is every step's A side
 * then its B side, `POINTS` points each and `MORPH_POINT.bytes` a point — so point i of step s's A
 * is at (2s·POINTS + i) × 16, and of its B at ((2s + 1)·POINTS + i) × 16:
 *
 *   struct Point { p: vec2f, radius: f32, down: f32 }   // 16 bytes, no padding
 *   @group(0) @binding(1) var<storage, read> points: array<Point>;
 *
 * It is written once per edit and never per frame.
 */
export const MORPH_POINT = { p: 0, radius: 8, down: 12, bytes: POINT_FLOATS * 4 } as const

/** floats one step takes in the buffer: both its sides, POINTS points each */
export const TRANSITION_FLOATS = 2 * POINTS * POINT_FLOATS

/**
 * Every step of a morph in one array, ready for one `writeBuffer`: step 0's A and B, then step 1's,
 * each side a whole `POINTS` long whatever was drawn — so the shader finds step s by multiplying,
 * and a step of two empty pads (n = 0) keeps its place with zeros.
 */
export function packPairs(
  pairs: readonly Pair[],
  into: Float32Array<ArrayBuffer> = new Float32Array(pairs.length * TRANSITION_FLOATS),
): Float32Array<ArrayBuffer> {
  pairs.forEach((p, s) => {
    into.set(p.a, s * TRANSITION_FLOATS)
    into.set(p.b, s * TRANSITION_FLOATS + POINTS * POINT_FLOATS)
  })
  return into
}

/**
 * The per-frame uniform, hand-packed to match
 *
 *   struct Morph {
 *     colour: vec4f,  // the ink's colour, alpha 1
 *     scale: vec2f,   // clip units per drawing unit, across and down (fitSquare)
 *     t: f32,         // eased: Overshoot takes it 0.1 past both ends
 *     bulge: f32,     // melt's bulge for this pair (meltBulge), before hump(t)
 *     inkA: f32,
 *     inkB: f32,
 *     px: f32,        // one backing pixel, in drawing units, for anti-aliasing
 *     style: u32,     // STYLE_CODE
 *     n: u32,         // points per side this step: POINTS, or 0 when both its pads are empty
 *     step: u32,      // which step is showing: its points start at step · 2 · POINTS
 *     layerA: u32,    // melt: the field layer this step starts from (meltLayers)
 *     layerB: u32,    // and the one it ends on
 *     look: u32,      // LOOK_CODE
 *   }
 *
 * — morph.test.ts reads that struct out of morph.wgsl and lays it out by WGSL's own rules, as
 * kaleido.test.ts does, so the shader and this table cannot drift apart unnoticed.
 */
export const MORPH = {
  colour: 0,
  scale: 16,
  t: 24,
  bulge: 28,
  inkA: 32,
  inkB: 36,
  px: 40,
  style: 44,
  n: 48,
  step: 52,
  layerA: 56,
  layerB: 60,
  look: 64,
  /* ⚠️ 80, NOT 68: a struct with a vec4f in it is a multiple of 16 bytes long (WGSL's own rule) */
  bytes: 80,
} as const

export type MorphParams = {
  colour: readonly [number, number, number]
  scale: readonly [number, number]
  t: number
  bulge: number
  inkA: number
  inkB: number
  px: number
  style: Style
  n: number
  step: number
  layerA: number
  layerB: number
  look: Look
}

/**
 * The two views `packMorph` writes through, made once per buffer. ⚠️ IT RUNS ON EVERY FRAME THE
 * STAGE CHANGES, and a fresh Float32Array and Uint32Array each time were garbage of the engine's
 * own making (a frame's command encoder and the screen's texture view are WebGPU's, and cannot be
 * kept). Keyed weakly, so a buffer nobody holds takes its views with it.
 */
const views = new WeakMap<ArrayBuffer, { f: Float32Array; u: Uint32Array }>()
function viewsOf(b: ArrayBuffer) {
  let v = views.get(b)
  if (!v) views.set(b, (v = { f: new Float32Array(b), u: new Uint32Array(b) }))
  return v
}

export function packMorph(p: MorphParams, into = new ArrayBuffer(MORPH.bytes)): ArrayBuffer {
  const { f, u } = viewsOf(into)
  f[MORPH.colour / 4] = p.colour[0]
  f[MORPH.colour / 4 + 1] = p.colour[1]
  f[MORPH.colour / 4 + 2] = p.colour[2]
  f[MORPH.colour / 4 + 3] = 1
  f[MORPH.scale / 4] = p.scale[0]
  f[MORPH.scale / 4 + 1] = p.scale[1]
  f[MORPH.t / 4] = p.t
  f[MORPH.bulge / 4] = p.bulge
  f[MORPH.inkA / 4] = p.inkA
  f[MORPH.inkB / 4] = p.inkB
  f[MORPH.px / 4] = p.px
  u[MORPH.style / 4] = STYLE_CODE[p.style]
  u[MORPH.n / 4] = p.n
  u[MORPH.step / 4] = p.step
  u[MORPH.layerA / 4] = p.layerA
  u[MORPH.layerB / 4] = p.layerB
  u[MORPH.look / 4] = LOOK_CODE[p.look]
  return into
}

/**
 * The drawing's square on a stage `width` × `height` backing pixels: centred, as big as fits with
 * `margin` of the shorter side, and a unit across the same number of pixels as a unit down — so a
 * circle stays round on any stage. `scale` is clip units per drawing unit (y still pointing down:
 * the shader negates it); `px` is one backing pixel in drawing units.
 */
export function fitSquare(width: number, height: number, margin = 0.9) {
  const side = margin * Math.max(1, Math.min(width, height))
  return {
    scale: [side / Math.max(1, width), side / Math.max(1, height)] as const,
    px: 2 / side,
  }
}
