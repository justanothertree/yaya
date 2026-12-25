import { describe, expect, it } from 'vitest'
import { FILM_N, WAVELENGTHS } from '../gpu/bubbles'
import { bubblePoint, filmAt, SAG } from './bubblePaint'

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
