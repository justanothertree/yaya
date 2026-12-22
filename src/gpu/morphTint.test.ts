import { describe, expect, it } from 'vitest'
import {
  PALETTE,
  mixTint,
  nextSwatch,
  oklab,
  oklabToLinear,
  swatch,
  tintCss,
  type Rgb,
} from './morphTint'

/**
 * ⚠️ THE EXPECTATIONS ARE THE WORLD'S, NOT THE MODULE'S: WCAG's contrast formula written out here,
 * OKLab's published values for the sRGB primaries, and a perceptual middle that is a known grey —
 * so a wrong matrix, a wrong space or a wrong clamp disagrees with something outside the code.
 */

/** WCAG 2's relative luminance and contrast ratio, from the definition */
const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const luminance = ([r, g, b]: Rgb) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
/** the stage and the pads: lab.css's #05050d */
const STAGE: Rgb = [5 / 255, 5 / 255, 13 / 255]
const BLACK: Rgb = [0, 0, 0]
const WHITE: Rgb = [1, 1, 1]
const dist = (a: Rgb, b: Rgb) => {
  const [p, q] = [oklab(a), oklab(b)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}
const byName = (name: string) => swatch(PALETTE.findIndex((p) => p.name === name))

describe('the palette', () => {
  it('is eight named swatches, the first the ink the toy has always drawn in', () => {
    expect(PALETTE).toHaveLength(8)
    expect(new Set(PALETTE.map((p) => p.name)).size).toBe(8)
    expect(new Set(PALETTE.map((p) => p.rgb.join())).size).toBe(8)
    /* Part 2's ink was [0.55, 0.85, 1]: Sky is that, to the nearest of a byte's 255 steps */
    expect(PALETTE[0].name).toBe('Sky')
    swatch(0).forEach((v, c) =>
      expect(Math.abs(v - [0.55, 0.85, 1][c])).toBeLessThanOrEqual(0.5 / 255),
    )
    expect(tintCss(swatch(0))).toBe('rgb(140 217 255)')
  })

  it('is clearly visible on the stage: every swatch at least 4.5:1 against its dark', () => {
    for (let i = 0; i < PALETTE.length; i++)
      expect(contrast(swatch(i), STAGE), PALETTE[i].name).toBeGreaterThanOrEqual(4.5)
  })

  it('hands each new keyframe the swatch after the last one, round to the first', () => {
    expect(nextSwatch(0)).toBe(1)
    expect(nextSwatch(PALETTE.length - 1)).toBe(0)
  })
})

describe('OKLab', () => {
  it('agrees with the published values for white, black and the sRGB primaries', () => {
    const near = (got: readonly number[], want: number[]) =>
      want.forEach((w, k) => expect(got[k]).toBeCloseTo(w, 4))
    near(oklab(WHITE), [1, 0, 0])
    near(oklab(BLACK), [0, 0, 0])
    near(oklab([1, 0, 0]), [0.62796, 0.22486, 0.12585])
    near(oklab([0, 1, 0]), [0.86644, -0.23389, 0.1795])
    near(oklab([0, 0, 1]), [0.45201, -0.03246, -0.31153])
  })
})

describe('mixing two tints', () => {
  it('is exactly the first at the start and exactly the second at the end', () => {
    for (let i = 0; i < PALETTE.length; i++) {
      const a = swatch(i)
      const b = swatch(nextSwatch(i))
      const at0 = mixTint(a, b, 0)
      const at1 = mixTint(a, b, 1)
      for (let c = 0; c < 3; c++) {
        expect(at0[c]).toBe(a[c])
        expect(at1[c]).toBe(b[c])
      }
    }
  })

  it('holds the end colour past either end, where Overshoot takes the shape', () => {
    const [a, b] = [byName('Coral'), byName('Mint')]
    expect(mixTint(a, b, -0.1)).toEqual(a)
    expect(mixTint(a, b, 1.1)).toEqual(b)
  })

  it('goes through the perceptual middle: black to white is a grey of lightness 0.5', () => {
    /* OKLab's lightness of a grey is the cube root of its luminance, so L = 0.5 is luminance
       0.125, which sRGB encodes as about 0.3885 (99 of 255) — not 0.5, the middle of the bytes,
       and not 0.735, the middle of the light */
    const mid = mixTint(BLACK, WHITE, 0.5)
    const grey = 1.055 * 0.125 ** (1 / 2.4) - 0.055
    for (const v of mid) expect(v).toBeCloseTo(grey, 6)
  })

  it('goes the straight way in OKLab: halfway is half the distance from each end', () => {
    for (const [x, y] of [
      ['Sky', 'Coral'],
      ['Mint', 'Rose'],
      ['Lime', 'Lilac'],
    ]) {
      const [a, b] = [byName(x), byName(y)]
      const m = mixTint(a, b, 0.5)
      expect(dist(a, m), `${x} → ${y}`).toBeCloseTo(dist(a, b) / 2, 6)
      expect(dist(m, b), `${x} → ${y}`).toBeCloseTo(dist(a, b) / 2, 6)
      const q = mixTint(a, b, 0.25)
      expect(dist(a, q)).toBeCloseTo(dist(a, b) / 4, 6)
    }
  })

  it('comes back from OKLab to the colour it left, well inside a byte', () => {
    /* the published matrices are each other's inverse to about 1e-8 per coefficient; the round
       trip, in linear light (what oklabToLinear answers in), was 2.3e-7 at worst over the palette
       (measured 22 Dec 2026), so "the same" is within twice that. ⚠️ NOT "within a thousandth of
       a byte", which this said first: that is 3.9e-6, and a coefficient typed to five places
       instead of ten stayed green under it */
    const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    for (let i = 0; i < PALETTE.length; i++)
      oklabToLinear(oklab(swatch(i))).forEach((v, c) =>
        expect(Math.abs(v - linear(swatch(i)[c]))).toBeLessThan(5e-7),
      )
  })

  it('is exactly the colour, all the way, when both ends are that colour', () => {
    /* a step between two drawings of one tint — the toy's opening, Sky to Sky — or a drawing
       fading where it stands (morphKeys' tintAt) is that tint on every frame, not a colour 1e-8
       away that a test or a byte boundary can tell apart */
    for (let i = 0; i < PALETTE.length; i++)
      for (const t of [0.001, 0.37, 0.5, 0.999])
        expect(mixTint(swatch(i), swatch(i), t)).toEqual(swatch(i))
  })

  it('never leaves sRGB — Coral to Gold would, through the middle, and is held inside', () => {
    const [a, b] = [byName('Coral'), byName('Gold')]
    /* the straight line itself, unclamped: measured 22 Dec 2026 at about 1.4% past in linear light */
    const [p, q] = [oklab(a), oklab(b)]
    const line = oklabToLinear([0, 1, 2].map((c) => (p[c] + q[c]) / 2) as [number, number, number])
    expect(Math.max(...line)).toBeGreaterThan(1.005)
    /* every step of every pair the palette can make, and the primaries' worst pairs, inside */
    const all: Rgb[] = [...PALETTE.map((_, i) => swatch(i)), [0, 0, 1], [1, 0, 0], [0, 1, 0], WHITE]
    for (const from of all)
      for (const to of all)
        for (let k = 0; k <= 64; k++)
          for (const v of mixTint(from, to, k / 64)) {
            expect(v).toBeGreaterThanOrEqual(0)
            expect(v).toBeLessThanOrEqual(1)
          }
  })
})
