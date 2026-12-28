import { describe, expect, it } from 'vitest'
import { FILM_N, WAVELENGTHS } from '../gpu/bubbles'
import { bakeBubble, bubblePoint, filmAt, SAG } from './bubblePaint'

/**
 * The front door's bubbles, held to what a soap film does rather than to the code that draws them.
 *
 * ⚠️ THE EXPECTATIONS ARE OPTICS, NOT THE SUM. `filmColour` is the Lab's and has its own tests; a
 * test here that called it and compared would agree with any mistake in how it is used. So each
 * case below is something true of a real bubble that can be said without the formula: a film a
 * quarter of a wavelength thick reflects that colour as hard as it can, a film with no thickness
 * reflects nothing, the bottom is thicker than the top, and the left is the mirror of the right.
 */

const [RED, GREEN, BLUE] = WAVELENGTHS
/** the brightest and the darkest a channel is drawn: bubblePaint lifts 0..1 onto 70..255 */
const FULL = 255
const NONE = 70

describe('a point on a bubble', () => {
  it('is outside the bubble past its edge, and inside it up to the edge', () => {
    expect(bubblePoint(400, 1, 0)).toBeNull()
    expect(bubblePoint(400, 0.8, 0.8)).toBeNull()
    expect(bubblePoint(400, 0.7, 0.7)).not.toBeNull()
    expect(bubblePoint(400, 0, 0)).not.toBeNull()
  })

  it('reflects a colour hardest where the film is a quarter of its wavelength thick', () => {
    /* straight on, at the middle of the bubble: the path through the film and back is half a
       wave, and the flip at the first surface makes the two reflections add */
    for (const [channel, wave] of [RED, GREEN, BLUE].entries()) {
      const quarter = wave / (4 * FILM_N)
      expect(bubblePoint(quarter, 0, 0)![channel], `${wave}nm`).toBe(FULL)
      /* and at half a wavelength they cancel: that colour is missing from the reflection */
      expect(bubblePoint(2 * quarter, 0, 0)![channel], `${wave}nm`).toBe(NONE)
    }
  })

  it('changes colour toward the rim, where the film is seen side on', () => {
    /* Snell's law, not this file's sum: light arriving along the surface is bent to
       sin θ = 1/n inside the film, so it crosses at cos θ = √(1 − 1/n²) and its path through is
       that much SHORTER. A film that much thicker than a quarter wave is therefore at its
       brightest at the very edge — and not in the middle, where the same film is too thick. */
    const grazing = Math.sqrt(1 - 1 / (FILM_N * FILM_N))
    const film = GREEN / (4 * FILM_N) / grazing
    expect(bubblePoint(film, 0.9999, 0)![1]).toBe(FULL)
    expect(bubblePoint(film, 0, 0)![1]).toBeLessThan(FULL - 40)
  })

  it('reflects nothing where the film has no thickness: the black spot before a pop', () => {
    expect(bubblePoint(0, 0, 0)!.slice(0, 3)).toEqual([NONE, NONE, NONE])
    expect(bubblePoint(0, 0.6, -0.3)!.slice(0, 3)).toEqual([NONE, NONE, NONE])
  })

  it('is nearly clear in the middle and most solid at the rim', () => {
    const solid = [0, 0.25, 0.5, 0.75, 0.99].map((k) => bubblePoint(400, k, 0)![3])
    expect(solid[0]).toBeLessThan(0.05)
    expect(solid[4]).toBeGreaterThan(0.6)
    /* and never less solid further out */
    solid.forEach((a, i) => {
      if (i > 0) expect(a).toBeGreaterThan(solid[i - 1])
    })
    for (const a of solid) expect(a).toBeLessThanOrEqual(1)
  })

  it('is the same on the left as on the right', () => {
    for (const [dx, dy] of [
      [0.3, 0.2],
      [0.6, -0.5],
      [0.1, 0.9],
    ])
      expect(bubblePoint(520, dx, dy)).toEqual(bubblePoint(520, -dx, dy))
  })

  it('is not the same at the top as at the bottom, because soap drains downward', () => {
    expect(filmAt(500, 1)).toBeGreaterThan(filmAt(500, 0))
    expect(filmAt(500, 0)).toBe(500)
    expect(filmAt(500, -1)).toBeLessThan(500)
    /* by the same amount either way, and never to nothing */
    expect(filmAt(500, 1) - 500).toBeCloseTo(500 - filmAt(500, -1), 9)
    expect(SAG).toBeGreaterThan(0)
    expect(SAG).toBeLessThan(1)
    /* which shows: the same distance above and below the middle are different colours */
    const differ = [300, 380, 450, 520, 690, 840].filter(
      (film) =>
        bubblePoint(film, 0, -0.6)!.slice(0, 3).join() !==
        bubblePoint(film, 0, 0.6)!.slice(0, 3).join(),
    )
    expect(differ.length).toBe(6)
  })

  it('gives bubbles of different thickness different colours', () => {
    /* the six on the front door: no two of them the same at the same place */
    const seen = new Set(
      [300, 380, 450, 520, 690, 840].map((film) => bubblePoint(film, 0.5, 0.1)!.slice(0, 3).join()),
    )
    expect(seen.size).toBe(6)
  })
})

/* ── the whole picture ──────────────────────────────────────────────────────────────────── */

/**
 * ⚠️ A DIFFERENT KIND OF TEST FROM THE ONES ABOVE, ON PURPOSE. `bakeBubble` is `bubblePoint`
 * unrolled so that a picture costs a look-up a pixel instead of a call: the geometry is kept, and
 * the sine is read from a table. So what it is held to is `bubblePoint` itself, which shares
 * none of that — the Lab's `filmColour`, three real sines, a pixel at a time. The optics are held
 * above; this holds that the fast way is still the same picture.
 */

/** a picture `size` pixels square, baked into a clear sheet */
function baked(film: number, size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4)
  bakeBubble(film, size, out)
  return out
}

/** the middle of pixel `i` of `size`, measured from the picture's middle in bubble radii */
const middleOf = (i: number, size: number) => (i + 0.5 - size / 2) / (size / 2)

/** thin, thick, the six on the front door, and the two ends a film is ever drawn at */
const FILMS = [0, 12, 300, 380, 450, 520, 690, 840, 1260]

describe.each([112, 31, 8])('a picture baked %i pixels square', (size) => {
  it('is the point-by-point sum at the middle of every pixel, to one part in 255', () => {
    let asked = 0
    let exact = 0
    let worst = 0
    let where = ''
    let stray = ''
    for (const film of FILMS) {
      const out = baked(film, size)
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          const at = (j * size + i) * 4
          const p = bubblePoint(film, middleOf(i, size), middleOf(j, size))
          if (!p) {
            /* outside the bubble: nothing was written at all */
            if (out[at] || out[at + 1] || out[at + 2] || out[at + 3]) stray = `${film}nm ${i},${j}`
            continue
          }
          for (let c = 0; c < 3; c++) {
            const d = Math.abs(out[at + c] - p[c])
            asked++
            if (d === 0) exact++
            if (d > worst) {
              worst = d
              where = `${film}nm at ${i},${j} channel ${c}: ${out[at + c]} for ${p[c]}`
            }
          }
        }
    }
    expect(stray, 'a pixel outside the bubble was written').toBe('')
    expect(worst, where).toBeLessThanOrEqual(1)
    /* a sweep that looked at nothing would also report no difference */
    expect(asked).toBeGreaterThan(FILMS.length * 3 * 0.7 * size * size)
    /* and nearly every channel is not merely close but the same number: 98 in 100, measured. One
       that was off everywhere by one would be a different table, not a rounding */
    expect(exact / asked).toBeGreaterThan(0.95)
  })

  it('is as solid as the film says, and fades only in its last pixel', () => {
    const out = baked(450, size)
    const half = size / 2
    let inside = 0
    let faded = 0
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const dx = middleOf(i, size)
        const dy = middleOf(j, size)
        const p = bubblePoint(450, dx, dy)
        if (!p) continue
        const got = out[(j * size + i) * 4 + 3]
        const full = Math.round(255 * p[3])
        /* how many pixels this one's middle is from the rim */
        const fromRim = (1 - Math.hypot(dx, dy)) * half
        if (fromRim >= 1) {
          inside++
          expect(got, `${i},${j}`).toBe(full)
        } else {
          /* the last pixel: less solid than the film there, so the edge is not a staircase */
          expect(got, `${i},${j}`).toBeLessThanOrEqual(full)
          if (got < full) faded++
        }
      }
    expect(inside).toBeGreaterThan(0)
    expect(faded).toBeGreaterThan(0)
    /* and how solid it is has nothing to do with the film */
    const other = baked(840, size)
    for (let at = 3; at < out.length; at += 4) expect(other[at]).toBe(out[at])
  })

  it('writes every pixel inside the bubble, whatever the film', () => {
    /* a channel is never drawn darker than 70, so a written pixel cannot be mistaken for a
       clear one — which is how the first case above knows nothing strayed outside */
    for (const film of FILMS) {
      const out = baked(film, size)
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          if (!bubblePoint(film, middleOf(i, size), middleOf(j, size))) continue
          const at = (j * size + i) * 4
          expect(
            Math.min(out[at], out[at + 1], out[at + 2]),
            `${film}nm ${i},${j}`,
          ).toBeGreaterThanOrEqual(70)
        }
    }
  })

  it('is the same picture whatever was baked before it', () => {
    const first = baked(520, size)
    baked(300, size)
    baked(1260, size)
    expect(baked(520, size)).toEqual(first)
    /* and a different film is a different picture */
    expect(baked(526, size)).not.toEqual(first)
  })

  it('is the same on the left as on the right', () => {
    const out = baked(690, size)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size / 2; i++) {
        const a = (j * size + i) * 4
        const b = (j * size + (size - 1 - i)) * 4
        expect([out[a], out[a + 1], out[a + 2], out[a + 3]], `${i},${j}`).toEqual([
          out[b],
          out[b + 1],
          out[b + 2],
          out[b + 3],
        ])
      }
  })
})
