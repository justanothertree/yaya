/**
 * Starter morphs: a few keys drawn by code, so the morph can be tried before anything is drawn.
 *
 * ⚠️ THEY NEVER ENTER YOUR DRAWING. A preset is shown in the morph studio and exported from there,
 * and that is all — choosing one does not replace a picture somebody is halfway through, so it
 * needs no confirm and no undo. Making your own is drawing frames, which the room already does.
 *
 * ⚠️ EACH ONE SHOWS ONE THING THE TWEEN DOES, which is what makes them worth having rather than
 * three nice pictures: one line bending through three shapes, a background that holds still while
 * a face changes, and strokes that have no partner drawing themselves in.
 */
import type { Stroke } from './strokes'

export type MorphPreset = {
  id: string
  label: string
  /** width over height, as Drawing.ratio */
  ratio: number
  bg: string | null
  /** strokes on every picture */
  still: Stroke[]
  /** one list per key, in order */
  keys: Stroke[][]
}

const R3 = (v: number) => Math.round(v * 1000) / 1000
/** Paper is 3:2, so a round thing is wider in 0–1 x than in y by the same 1.5. */
const RATIO = 1.5

/** A closed path through `n` points of a shape given as a function of 0–1 round its outline. */
const loop = (n: number, at: (u: number) => [number, number]): number[] => {
  const p: number[] = []
  for (let i = 0; i <= n; i++) {
    const [x, y] = at(i / n)
    p.push(R3(x), R3(y))
  }
  return p
}

/**
 * A closed path along straight sides, with every corner ON a point and the sides walked evenly.
 *
 * ⚠️ IT STARTS WHERE THE CIRCLE DOES, at the top, and goes round the same way. The tween pairs a
 * path's first point with its partner's first point; a square starting at its top-left corner
 * against a circle starting at the top turns the whole shape an eighth of the way round as it
 * morphs, which reads as a twist rather than a change of shape.
 */
const outline = (corners: Array<[number, number]>): number[] => {
  const p: number[] = []
  for (let c = 0; c < corners.length; c++) {
    const [ax, ay] = corners[c]
    const [bx, by] = corners[(c + 1) % corners.length]
    const steps = Math.max(2, Math.round(Math.hypot((bx - ax) * RATIO, by - ay) / 0.03))
    for (let i = 0; i < steps; i++)
      p.push(R3(ax + ((bx - ax) * i) / steps), R3(ay + ((by - ay) * i) / steps))
  }
  p.push(p[0], p[1])
  return p
}

const circle =
  (cx: number, cy: number, r: number) =>
  (u: number): [number, number] => [
    cx + (r / RATIO) * Math.cos(u * Math.PI * 2 - Math.PI / 2),
    cy + r * Math.sin(u * Math.PI * 2 - Math.PI / 2),
  ]

const brush = (c: string, w: number, p: number[]): Stroke => ({ t: 'brush', c, a: 1, w, p })

/** A curve from left to right that sags by `dip` in the middle (negative bows upward). */
const arc = (x0: number, x1: number, y: number, dip: number, n = 16): number[] => {
  const p: number[] = []
  for (let i = 0; i <= n; i++) {
    const u = i / n
    p.push(R3(x0 + (x1 - x0) * u), R3(y + dip * 4 * u * (1 - u)))
  }
  return p
}

const W = 0.42 // a shape's half-height on the paper
const shapes: MorphPreset = {
  id: 'shapes',
  label: 'Circle, square, triangle',
  ratio: RATIO,
  bg: '#fff8ec',
  still: [],
  keys: [
    [brush('#2f6fd6', 0.03, loop(48, circle(0.5, 0.5, W)))],
    [
      brush(
        '#e0702f',
        0.03,
        outline([
          [0.5, 0.5 - W],
          [0.5 + W / RATIO, 0.5 - W],
          [0.5 + W / RATIO, 0.5 + W],
          [0.5 - W / RATIO, 0.5 + W],
          [0.5 - W / RATIO, 0.5 - W],
        ]),
      ),
    ],
    [
      brush(
        '#2f9e5a',
        0.03,
        outline([
          [0.5, 0.5 - W],
          [0.5 + W / RATIO, 0.5 + W],
          [0.5 - W / RATIO, 0.5 + W],
        ]),
      ),
    ],
  ],
}

const face: MorphPreset = {
  id: 'face',
  label: 'Smile to frown',
  ratio: RATIO,
  bg: '#fdf3c8',
  /* the head holds still while the face changes — a stroke on every picture */
  still: [brush('#3b3024', 0.02, loop(48, circle(0.5, 0.5, 0.4)))],
  keys: [
    [
      brush('#3b3024', 0.03, [0.41, 0.38]),
      brush('#3b3024', 0.03, [0.59, 0.38]),
      brush('#c0392b', 0.025, arc(0.38, 0.62, 0.6, 0.14)),
    ],
    [
      brush('#3b3024', 0.02, arc(0.38, 0.44, 0.39, 0)),
      brush('#3b3024', 0.02, arc(0.56, 0.62, 0.39, 0)),
      brush('#7f5aa2', 0.025, arc(0.38, 0.62, 0.7, -0.12)),
    ],
  ],
}

/** A stem from the ground up to `top`, leaning a little, as a path the next key can grow. */
const stem = (top: number): number[] => {
  const p: number[] = []
  for (let i = 0; i <= 12; i++) {
    const u = i / 12
    p.push(R3(0.5 + 0.02 * Math.sin(u * Math.PI)), R3(0.92 + (top - 0.92) * u))
  }
  return p
}
/** One petal round the flower's middle, at angle `a`. */
const petal = (a: number): Stroke =>
  brush(
    '#e26d9c',
    0.03,
    loop(16, circle(0.5 + (Math.cos(a) * 0.08) / RATIO, 0.3 + Math.sin(a) * 0.08, 0.05)),
  )
const sprout: MorphPreset = {
  id: 'sprout',
  label: 'Seed to flower',
  ratio: RATIO,
  bg: '#eef7ff',
  still: [brush('#7a5230', 0.05, [0.12, 0.93, 0.88, 0.93])],
  keys: [
    [brush('#3f8f3a', 0.03, stem(0.86)), brush('#3f8f3a', 0.02, arc(0.5, 0.56, 0.86, -0.02, 6))],
    [brush('#3f8f3a', 0.03, stem(0.55)), brush('#3f8f3a', 0.025, arc(0.5, 0.62, 0.7, -0.08, 10))],
    [
      brush('#3f8f3a', 0.03, stem(0.3)),
      brush('#3f8f3a', 0.03, arc(0.5, 0.64, 0.66, -0.1, 10)),
      /* no partner in the key before, so these draw themselves in */
      ...[0, 1, 2, 3, 4].map((i) => petal((i / 5) * Math.PI * 2 - Math.PI / 2)),
      brush('#f2c230', 0.05, [0.5, 0.3]),
    ],
  ],
}

export const MORPH_PRESETS: MorphPreset[] = [shapes, face, sprout]
