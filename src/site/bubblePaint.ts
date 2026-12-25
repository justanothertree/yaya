import { FILM_N, filmColour, WAVELENGTHS } from '../gpu/bubbles'

/**
 * A soap bubble on a plain 2D canvas, coloured by the Lab's own sum.
 *
 * ⚠️ THE COLOUR IS NOT CHOSEN, IT IS WORKED OUT. `filmColour` in src/gpu/bubbles.ts is the
 * thin-film interference the Lab's bubbles are shaded with: how much red, green and blue a film
 * of soapy water reflects, given how thick it is and the angle it is seen at. The Lab's shader does
 * it per pixel on the graphics card; this does it per pixel once, into a small picture, and then
 * stamps that picture — which needs no WebGPU, so the front door shows the same physics on any
 * browser at all.
 *
 * ⚠️ WHY IT LOOKS LIKE A BUBBLE. Looking at a sphere, the film in the middle faces you and the film
 * at the edge is seen almost side on. The angle changes the colour, so a point at distance ρ from
 * the middle of a bubble of radius r is seen at cos θ = √(1 − (ρ/r)²): nearly clear in the middle,
 * bright bands toward the rim. And soap drains downward, so the film is thicker at the bottom —
 * which is why a real bubble's colours run in bands ACROSS it, not in perfect circles.
 *
 * ⚠️ IT WAS DRAWN IN RINGS FIRST, AND THAT WAS WRONG TWICE. Twenty-two stroked circles looked like
 * a gramophone record; cutting each into arcs so the colour could change on the way round left a
 * seam wherever two arcs met, because two half-clear strokes overlapping are twice as solid. A
 * picture made a pixel at a time has no joins to show.
 */

/**
 * How much thicker the film is at the bottom of a bubble than at its middle, as a fraction of its
 * thickness (and thinner by the same at the top).
 */
export const SAG = 0.22

/** the film's thickness at a height on the bubble: `dy` runs −1 at the top to +1 at the bottom */
export const filmAt = (film: number, dy: number): number => film * (1 + SAG * dy)

/** a channel as a byte, lifted so a thin film is a soft grey rather than mud */
const lift = (v: number) => Math.round(70 + 185 * Math.max(0, Math.min(1, v)))

/**
 * How solid a bubble is at a distance `k` from its middle (0) to its rim (1): almost nothing in
 * the middle, bright at the rim — a film seen nearly edge on throws far more light back, which is
 * the whole reason a bubble has an outline.
 */
const solidAt = (k: number) => 0.03 + 0.64 * k * k * k

/**
 * One point of a bubble of radius 1: red, green and blue as bytes, and how solid (0 to 1).
 * `dx` and `dy` are measured from its middle, +y down as on a canvas. Null outside the bubble.
 *
 * This is the DEFINITION: the Lab's own `filmColour`, asked one point at a time. Nothing on the
 * page calls it. `bakeBubble` below is the same sum unrolled for a whole picture, and
 * bubblePaint.test.ts holds every pixel of one to the other.
 */
export function bubblePoint(
  film: number,
  dx: number,
  dy: number,
): [number, number, number, number] | null {
  const k2 = dx * dx + dy * dy
  if (k2 >= 1) return null
  const [r, g, b] = filmColour(filmAt(film, dy), Math.sqrt(1 - k2))
  return [lift(r), lift(g), lift(b), solidAt(Math.sqrt(k2))]
}

/* ── a whole picture at once ────────────────────────────────────────────────────────────────
   ⚠️ ASKING `bubblePoint` 12,544 TIMES WAS THE COST, NOT THE PHYSICS. Each call builds two arrays
   and takes three sines, and a draining bubble needs a new picture about four times a second.
   Measured both ways on one desktop in the pane, 22 Dec 2026: about 1.5ms a picture asked a point
   at a time, about 0.04ms baked this way — and a phone is several times slower than that desktop
   at either. Two things about the sum make nearly all of the work unnecessary:

     - WHERE a pixel is never changes. How far the light travels through the film there, and how
       solid the bubble is there, depend on the pixel alone — so they are worked out once per
       picture size and kept.
     - WHAT COLOUR it is depends on one number: how many wavelengths that path is. The film
       reflects sin²(π·u) of a colour, which repeats every whole u, so the answer for any u is a
       look-up in a table of one turn.

   What is left for each picture is three multiplications and three look-ups a pixel. The table
   has 4,096 steps to a turn, which puts a channel within one part in 255 of the exact sine. */

/** how many steps the table cuts one turn of sin² into */
const TURN = 4096

/** the lifted byte for sin²(π·u), by how far u is through a turn */
let shadeTable: Uint8Array | null = null
function shades(): Uint8Array {
  if (shadeTable) return shadeTable
  /* one entry more than a turn: a fraction that rounds up to a whole turn lands on the last one,
     which is the first one again */
  const table = new Uint8Array(TURN + 1)
  for (let i = 0; i <= TURN; i++) table[i] = lift(Math.sin((Math.PI * (i + 0.5)) / TURN) ** 2)
  shadeTable = table
  return table
}

/** the part of a picture that is the same for every film: one entry per pixel inside the disc */
type Disc = {
  /** where the pixel's four bytes start */
  at: Uint32Array
  /** the light's path through the film there and back, for each nanometre of film at the middle */
  path: Float32Array
  /** how solid the bubble is there, as a byte */
  solid: Uint8Array
}
const discs = new Map<number, Disc>()

function discFor(size: number): Disc {
  const had = discs.get(size)
  if (had) return had
  const half = size / 2
  const at: number[] = []
  const path: number[] = []
  const solid: number[] = []
  for (let j = 0; j < size; j++) {
    const dy = (j + 0.5 - half) / half
    for (let i = 0; i < size; i++) {
      const dx = (i + 0.5 - half) / half
      const k2 = dx * dx + dy * dy
      if (k2 >= 1) continue
      const k = Math.sqrt(k2)
      at.push((j * size + i) * 4)
      /* Snell's law: seen at a distance k from the middle the light meets the film at
         sin θ = k, and is bent to sin θ = k/n inside it — so it crosses at cos θ = √(1 − k²/n²).
         Twice through, in water, and the film is thicker lower down. */
      path.push(2 * FILM_N * Math.sqrt(1 - k2 / (FILM_N * FILM_N)) * filmAt(1, dy))
      /* the last pixel of the disc fades out, or its edge is a staircase */
      solid.push(Math.round(255 * solidAt(k) * Math.min(1, (1 - k) * half)))
    }
  }
  const disc = {
    at: Uint32Array.from(at),
    path: Float32Array.from(path),
    solid: Uint8Array.from(solid),
  }
  discs.set(size, disc)
  return disc
}

/**
 * One bubble's picture, `size` pixels square, as red, green, blue and solidity bytes in `out`.
 * Only the pixels inside the bubble are written, so `out` must start clear.
 */
export function bakeBubble(film: number, size: number, out: Uint8ClampedArray | Uint8Array) {
  const { at, path, solid } = discFor(size)
  const table = shades()
  /* how many wavelengths of each colour one unit of path is, in a film this thick */
  const red = film / WAVELENGTHS[0]
  const green = film / WAVELENGTHS[1]
  const blue = film / WAVELENGTHS[2]
  for (let p = 0; p < at.length; p++) {
    const o = at[p]
    const reach = path[p]
    let u = reach * red
    out[o] = table[((u - Math.floor(u)) * TURN) | 0]
    u = reach * green
    out[o + 1] = table[((u - Math.floor(u)) * TURN) | 0]
    u = reach * blue
    out[o + 2] = table[((u - Math.floor(u)) * TURN) | 0]
    out[o + 3] = solid[p]
  }
}

/**
 * How many pixels across a baked bubble is: it is stamped smaller or larger than this.
 * ⚠️ SMALL ON PURPOSE. A bubble is soft all the way across and its crisp edge is the stroked rim,
 * not the picture, so stretching 112px costs nothing anybody can see. What a bigger one would cost
 * is the square of this number, twice over: in the pixels of every new picture, and in the memory
 * of every remembered one — `KEEP` of these is about 3MB of canvas, and of 160px ones about 6.5MB.
 */
const SPRITE = 112
/** films this many nanometres apart share a picture; the eye cannot tell them apart */
export const FILM_STEP = 6
/** how many pictures are remembered: a sky of bubbles draining for a minute stays under this */
const KEEP = 64

/**
 * ⚠️ BAKED, NOT PAINTED EVERY FRAME. A bubble's picture depends only on how thick its film is, so
 * it is made once per thickness and stamped from then on. Even the fast bake is ten thousand
 * pixels and a new canvas; a stamp is one `drawImage`, and that is the difference between a sky of
 * fourteen costing a frame nothing and costing it something sixty times a second. Oldest out,
 * because a draining bubble never goes back to a thickness it has left.
 */
const baked = new Map<number, HTMLCanvasElement>()

function spriteFor(film: number): HTMLCanvasElement | null {
  const key = Math.round(film / FILM_STEP)
  const had = baked.get(key)
  if (had) return had
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = SPRITE
  c.height = SPRITE
  const g = c.getContext('2d')
  if (!g) return null
  const img = g.createImageData(SPRITE, SPRITE)
  bakeBubble(key * FILM_STEP, SPRITE, img.data)
  g.putImageData(img, 0, 0)
  baked.set(key, c)
  if (baked.size > KEEP) {
    const oldest = baked.keys().next()
    if (!oldest.done) baked.delete(oldest.value)
  }
  return c
}

/**
 * Paint one bubble. `popping` runs 0 → 1 as it bursts: the film opens outward and fades, which is
 * what the eye catches of a real pop.
 */
export function paintBubble(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  film: number,
  popping = 0,
) {
  const fade = 1 - popping
  if (!(fade > 0) || !(r > 0)) return
  const R = r * (1 + popping * 0.35)
  g.save()
  const sprite = spriteFor(film)
  if (sprite) {
    g.globalAlpha = fade
    g.drawImage(sprite, x - R, y - R, R * 2, R * 2)
    g.globalAlpha = 1
  }
  /* the rim itself, and the window's reflection every bubble carries on its shoulder */
  g.lineWidth = Math.max(1, R * 0.025)
  g.strokeStyle = `rgba(255, 255, 255, ${(0.5 * fade).toFixed(3)})`
  g.beginPath()
  g.arc(x, y, R, 0, Math.PI * 2)
  g.stroke()
  g.lineCap = 'round'
  g.lineWidth = Math.max(1, R * 0.07)
  g.strokeStyle = `rgba(255, 255, 255, ${(0.7 * fade).toFixed(3)})`
  g.beginPath()
  g.arc(x, y, R * 0.72, Math.PI * 1.12, Math.PI * 1.34)
  g.stroke()
  g.restore()
}
