import { filmColour } from '../gpu/bubbles'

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
 * One point of a bubble of radius 1: red, green and blue as bytes, and how solid (0 to 1).
 * `dx` and `dy` are measured from its middle, +y down as on a canvas. Null outside the bubble.
 */
export function bubblePoint(
  film: number,
  dx: number,
  dy: number,
): [number, number, number, number] | null {
  const k2 = dx * dx + dy * dy
  if (k2 >= 1) return null
  const [r, g, b] = filmColour(filmAt(film, dy), Math.sqrt(1 - k2))
  /* almost nothing in the middle, bright at the rim — a film seen nearly edge on throws far more
     light back, which is the whole reason a bubble has an outline */
  const k = Math.sqrt(k2)
  return [lift(r), lift(g), lift(b), 0.03 + 0.64 * k * k * k]
}

/**
 * How many pixels across a baked bubble is: it is stamped smaller or larger than this.
 * ⚠️ SMALL ON PURPOSE. A draining bubble needs a new picture about four times a second, so a sky of
 * eight bakes thirty a second, and each one is this number squared. A bubble is soft all the way
 * across and its crisp edge is the stroked rim, not the picture, so stretching 112px costs nothing
 * anybody can see and is half the work of 160.
 */
const SPRITE = 112
/** films this many nanometres apart share a picture; the eye cannot tell them apart */
export const FILM_STEP = 6
/** how many pictures are remembered: a sky of bubbles draining for a minute stays under this */
const KEEP = 64

/**
 * ⚠️ BAKED, NOT PAINTED EVERY FRAME. A bubble's picture depends only on how thick its film is, so
 * it is worked out once per thickness and stamped from then on — twenty thousand pixels of
 * trigonometry is a few milliseconds once, and far too much sixty times a second for every bubble
 * in the sky. Oldest out, because a draining bubble never goes back to a thickness it has left.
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
  const half = SPRITE / 2
  for (let j = 0; j < SPRITE; j++) {
    const dy = (j + 0.5 - half) / half
    for (let i = 0; i < SPRITE; i++) {
      const dx = (i + 0.5 - half) / half
      const p = bubblePoint(key * FILM_STEP, dx, dy)
      if (!p) continue
      /* the last pixel of the disc fades out, or its edge is a staircase */
      const edge = Math.min(1, (1 - Math.sqrt(dx * dx + dy * dy)) * half)
      const at = (j * SPRITE + i) * 4
      img.data[at] = p[0]
      img.data[at + 1] = p[1]
      img.data[at + 2] = p[2]
      img.data[at + 3] = Math.round(255 * p[3] * edge)
    }
  }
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
