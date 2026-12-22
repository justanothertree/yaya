/**
 * How the stage draws the ink. Four looks, one at a time, chosen under the stage; the drawings,
 * the timing and the tints are the same in every look, and only the stage changes. Soft, Clean and
 * Neon draw the same shape; Liquid runs close strokes together and rounds corners (38l). The
 * filmstrip and the exports keep the one look they have always had (OPEN-DECISIONS 37n), drawn on
 * the CPU.
 *
 *   - Soft: the stage as it was before there was a choice — ink with a faint glow round it. The
 *     default, so the room opens as it always has, and its code in morph.wgsl is the code the
 *     stage always ran (38h).
 *   - Clean: the ink alone, anti-aliased, no glow — the stage drawn the way the filmstrip is.
 *   - Neon: a near-white core with a wide halo in the tint, a tube of light.
 *   - Liquid: ink as a liquid, which runs together where strokes come close, lit from the top left.
 *
 * ⚠️ LIQUID IS A FIELD, NOT A DISTANCE. Every other look asks how far a spot is from the nearest
 * ink, and the nearest is all that counts — so two strokes side by side are two strokes, however
 * close. Liquid ADDS every stroke's share at a spot (a pool, splatted into one texture with an
 * additive blend) and inks wherever the total reaches 1. Two strokes near each other each bring
 * the gap between them part of the way, together over the line, and the gap fills: the strokes
 * merge, as two drops of water do. Melt's fields are distances, so Melt in Liquid is Melt's own
 * shape lit as a liquid and does not merge (38j).
 *
 * ⚠️ AND A DRAWING'S FADE IS ITS COLOUR, NOT ITS SHARE. Inked where the pool reaches 1, a pool
 * scaled by a fade dries up long before the fade ends — a lone line's peaks at about 1.34, so it
 * is gone below 0.75 — and a drawing fading to an empty pad left the stage blank for most of the
 * step. So the whole drawing dims, as in every look; only a stroke whose pen lifts in the other
 * drawing shares less as it fades, so a bridge between two strokes thins and parts (38k).
 *
 * Pure: the numbers the shader is given and a CPU copy of the pool, so morphLook.test.ts can ask
 * how fat a stroke is, where its end is and when two merge without a GPU.
 */
import { POINT_FLOATS, type Look } from './morph'

export const LOOKS: readonly { id: Look; name: string }[] = [
  { id: 'soft', name: 'Soft' },
  { id: 'clean', name: 'Clean' },
  { id: 'neon', name: 'Neon' },
  { id: 'liquid', name: 'Liquid' },
]

/* -------------------------------------------------------------------------- the pool -- */

/**
 * How far a stroke's share of the pool reaches, in pens: a stroke of radius r adds to every spot
 * within 3r of its line. Wider merges strokes from further apart and rounds every corner more; at 3
 * two strokes merge once their ink is about a pen and a half apart or closer (morphLook.test.ts).
 */
export const LIQUID_SPREAD = 3

/**
 * The kernel, at `u` reaches from where it is centred: 1 there, 0 from one reach out, and smooth at
 * both — (1 − u²)². Smooth, so the pool's edge and the light on it have no creases.
 */
const kernel = (u2: number) => (u2 < 1 ? (1 - u2) * (1 - u2) : 0)

/** ∫₀ˣ (c − s²)² ds: the kernel summed along a line, at c = 1 − (the distance from it)² */
const summed = (c: number, x: number) => x * (c * c - ((2 * c) / 3) * x * x + (x * x * x * x) / 5)

/** a pen, in reaches */
const PEN = 1 / LIQUID_SPREAD

/**
 * What the pool reads at a lone stroke's edge, a pen out from its line: the kernel summed along
 * all of a straight line, (16/15)·(1 − u²)^(5/2) at u reaches from it. Everything is divided by
 * this, so the liquid's edge is where the pool reaches 1 whatever the pen, and a lone stroke is
 * exactly as wide as its ink is in every other look.
 */
export const LIQUID_EDGE = (16 / 15) * (1 - PEN * PEN) ** 2.5

/**
 * How far a stroke's line is carried on past each of its ends, in reaches, so it ends a pen past
 * its last point as ink does. A line that just stops has only half its pool at its end, so its
 * edge there falls short — 0.82 pens INSIDE the last point (`tip` below) — and carried on this far
 * it falls exactly a pen beyond it.
 *
 * ⚠️ CARRIED ON, NOT CAPPED WITH A DROP. A drop added at the end — the first way this was built —
 * lands on top of the line's own pool beside the end, and swelled every stroke to 1.42 pens wide
 * just inside each end: a dash drawn as a bone. A line carried on is a line, never wider than its
 * pen anywhere, and its end is a rounded tip (morphLook.test.ts).
 */
export const LIQUID_EXTEND = PEN + tip()

/** how far inside a half line's end its edge crosses its line: where ∫ from −1 to y reaches 1 */
function tip(): number {
  let lo = 0
  let hi = 1
  for (let k = 0; k < 60; k++) {
    const y = (lo + hi) / 2
    if (summed(1, 1) + summed(1, y) < LIQUID_EDGE) lo = y
    else hi = y
  }
  return lo
}

/**
 * ⚠️ AND A TAP IS A DROP: a stroke of no length sums nothing along itself and has no way to carry
 * it on, so without this a dot would not show at all. This much of the kernel at the spot reaches
 * exactly a pen: a tap is the same round dot it is in ink.
 */
export const LIQUID_DOT = LIQUID_EDGE / kernel(PEN * PEN)

/** texels a side of the pool: fixed, so a stage of any size allocates nothing */
export const POOL = 512
/**
 * Drawing units from the middle to the pool's edge. ⚠️ 1.5, NOT THE PADS' 1: a Bold stroke at a
 * pad's edge reaches 0.225 past it, and Overshoot carries a point 10% past where it is going.
 */
export const POOL_SPAN = 1.5

/**
 * One segment's share of the pool at (x, y): its kernel summed from a to b exactly, carried on
 * `before` reaches past a and `after` past b. A segment of no length runs across, as the shader's
 * does — it only matters to a tap, which is carried on neither way.
 */
function along(
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  reach: number,
  before: number,
  after: number,
) {
  const len = Math.hypot(bx - ax, by - ay) / reach
  const ux = len > 1e-6 ? (bx - ax) / (len * reach) : 1
  const uy = len > 1e-6 ? (by - ay) / (len * reach) : 0
  const wx = (x - ax) / reach
  const wy = (y - ay) / reach
  const s = wx * ux + wy * uy
  const c = 1 - Math.max(0, wx * wx + wy * wy - s * s)
  if (c <= 0) return 0
  const lo = Math.max(-s - before, -Math.sqrt(c))
  const hi = Math.min(len - s + after, Math.sqrt(c))
  return hi > lo ? summed(c, hi) - summed(c, lo) : 0
}

const smoothstep = (lo: number, hi: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - lo) / (hi - lo)))
  return u * u * (3 - 2 * u)
}

/**
 * What the end of a stroke at point `k` gets: how far its line is carried on (a share of
 * LIQUID_EXTEND) and how much of a dot it is (a share of LIQUID_DOT). An end on its own is carried
 * on in full. An end that meets the stroke's other end is not: a loop's line runs on through the
 * join and needs no end, and a tap — both ends one spot, and no length — is a dot instead. Smooth
 * in both, so a stroke that opens, closes or grows from a tap as it morphs changes gradually.
 * morph.wgsl's `loose`, the same walk: along the stroke from k to where the pen lifts.
 */
function loose(pts: Float32Array, n: number, k: number, forwards: boolean, r: number) {
  const down = (j: number) => pts[j * POINT_FLOATS + 3]
  const dist = (i: number, j: number) =>
    Math.hypot(
      pts[i * POINT_FLOATS] - pts[j * POINT_FLOATS],
      pts[i * POINT_FLOATS + 1] - pts[j * POINT_FLOATS + 1],
    )
  let j = k
  let len = 0
  if (forwards) for (; j + 1 < n && down(j) > 0.5; j++) len += dist(j, j + 1)
  else for (; j > 0 && down(j - 1) > 0.5; j--) len += dist(j, j - 1)
  const met = 1 - smoothstep(0, r, dist(k, j))
  return { on: 1 - met, dot: met * (1 - smoothstep(0, r, len)) }
}

/**
 * The pool at (x, y) for one drawing as `sample` cut it — morph.wgsl's `splat` and `pool` for a
 * frame on a keyframe, the same sum. A segment adds its share wherever the pen was down along it,
 * carried on past a stroke's ends, and a tap its dot. 1 is the edge.
 */
export function liquidAt(pts: Float32Array, x: number, y: number): number {
  const n = pts.length / POINT_FLOATS
  let f = 0
  for (let i = 0; i + 1 < n; i++) {
    const o = i * POINT_FLOATS
    if (pts[o + 3] === 0) continue
    const ax = pts[o]
    const ay = pts[o + 1]
    const r = pts[o + 2]
    const reach = r * LIQUID_SPREAD
    if (reach <= 0) continue
    /* a stroke starts here (the first point, or the one after a lift) or ends at the next */
    const start = i === 0 || pts[o - POINT_FLOATS + 3] === 0 ? loose(pts, n, i, true, r) : null
    const end = pts[o + POINT_FLOATS + 3] === 0 ? loose(pts, n, i + 1, false, r) : null
    const before = (start?.on ?? 0) * LIQUID_EXTEND
    const after = (end?.on ?? 0) * LIQUID_EXTEND
    f += along(x, y, ax, ay, pts[o + POINT_FLOATS], pts[o + POINT_FLOATS + 1], reach, before, after)
    if (start) f += start.dot * LIQUID_DOT * kernel(((x - ax) ** 2 + (y - ay) ** 2) / reach ** 2)
  }
  return f / LIQUID_EDGE
}
