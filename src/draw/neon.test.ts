import { describe, expect, it } from 'vitest'
import { glowPad, neonGlow, NEON_REACH, type GlowPass } from './neon'

/**
 * Whether the light round a Neon stroke has an edge.
 *
 * ⚠️ IT DID, AND THE NUMBERS THAT MADE IT WERE ALL REASONABLE ON THEIR OWN: one stroke, three
 * brushes wide, at 22 per cent. Nothing in "0.22" says "gray capsule on dark paper", so what is
 * asked here is what an eye sees — lay the strokes on a clear page, walk outward from the middle,
 * and look at how solid each pixel is and how much is left at the last one that shows anything.
 */

/** how solid the glow is at `r` pixels from the middle of the line, 0 clear to 1 solid */
const solidAt = (passes: GlowPass[], r: number) =>
  1 - passes.filter((p) => p.w / 2 > r).reduce((clear, p) => clear * (1 - p.a), 1)

/** every half pixel from the middle of the line out past where the light ends, in 255ths */
const walkOut = (passes: GlowPass[], brush: number) =>
  Array.from({ length: Math.ceil(brush * 4) + 4 }, (_, i) => solidAt(passes, i / 2) * 255)

/** brushes a person draws with, in pixels: a hairline, the default on an 800px page, and fatter */
const BRUSHES = [3, 6.4, 20, 50]

describe('the light round a neon stroke', () => {
  it.each(BRUSHES.flatMap((b) => [1, 0.35].map((a) => [b, a] as const)))(
    'fades away instead of stopping: a %spx brush at opacity %s',
    (brush, alpha) => {
      const light = walkOut(neonGlow(brush, alpha), brush)
      const lastSeen = light.filter((v) => v > 0).at(-1)!
      /* the old halo was 56 of 255 all the way across, and then nothing: 56 in one step */
      expect(lastSeen).toBeLessThanOrEqual(brush >= 20 ? 4 : 13)
      for (let i = 1; i < light.length; i++) expect(light[i]).toBeLessThanOrEqual(light[i - 1])
      expect(light.at(-1)).toBe(0)
    },
  )

  it('is bright beside the line, and thin paint stays thin', () => {
    for (const brush of BRUSHES) {
      /* just outside the white core, which is a bit under half a brush across */
      const beside = brush * 0.24
      expect(solidAt(neonGlow(brush, 1), beside)).toBeGreaterThan(0.4)
      expect(solidAt(neonGlow(brush, 0.35), beside)).toBeLessThan(0.27)
    }
  })

  it('reaches as far as the old halo did and no further', () => {
    for (const brush of BRUSHES) {
      const widest = Math.max(...neonGlow(brush, 1).map((p) => p.w))
      /* a minion is cropped to three brushes round a neon line, so a wider one would be cut off */
      expect(widest).toBeLessThanOrEqual(brush * 3)
      expect(widest).toBeGreaterThan(brush * 2.33)
    }
  })

  it('lays the widest first, so the bright middle is painted over the faint outside', () => {
    const widths = neonGlow(20, 1).map((p) => p.w)
    expect(widths.length).toBeGreaterThan(3)
    expect(widths).toEqual([...widths].sort((a, b) => b - a))
  })

  it('has an answer for paint with no strength at all', () => {
    for (const p of neonGlow(6.4, 0)) expect(p.a).toBe(0)
  })
})

describe('the small picture the light is laid in', () => {
  /* a page twice as wide as it is high, so a length taken off the wrong side shows */
  const W = 1200
  const H = 600
  const holds = (pad: ReturnType<typeof glowPad>, x: number, y: number) =>
    x > pad.x && y > pad.y && x < pad.x + pad.w * pad.q && y < pad.y + pad.h * pad.q

  it.each([
    ['across the page', [0.1, 0.2, 0.5, 0.9, 0.8, 0.3]],
    ['a single tap', [0.4, 0.6]],
    /* off every edge: a mirrored copy can turn these into the middle of the picture */
    ['hanging off the page', [-0.2, -0.3, 1.2, 1.4]],
  ])('holds the whole of the light, with a clear pixel round it: %s', (_, p) => {
    for (const brush of [1, 6.4, 54]) {
      const pad = glowPad(p, brush, W, H)
      const reach = (brush * NEON_REACH) / 2
      for (let i = 0; i < p.length; i += 2)
        for (const dx of [-reach, reach])
          for (const dy of [-reach, reach]) {
            const [x, y] = [p[i] * W + dx, p[i + 1] * H + dy]
            expect(holds(pad, x, y)).toBe(true)
            /* the pixel past the light, on the side it is nearest */
            expect(holds(pad, x + Math.sign(dx) * pad.q * 0.9, y)).toBe(true)
            expect(holds(pad, x, y + Math.sign(dy) * pad.q * 0.9)).toBe(true)
          }
    }
  })

  it('is small for a fat brush and full size for a thin one', () => {
    const line = [0.1, 0.5, 0.9, 0.5]
    /* the widest brush on this page: 54px, whose light laid at full size was the slow part */
    const fat = glowPad(line, 54, W, H)
    expect((fat.w * fat.h) / (W * H)).toBeLessThan(0.03)
    /* and still enough pixels across the fade that it cannot show a step */
    expect((54 * NEON_REACH) / 2 / fat.q).toBeGreaterThan(16)
    /* the default brush's light is a few pixels deep, and shrinking that would blur it */
    expect(glowPad(line, 6.4, W, H).q).toBe(1)
  })

  it('never asks for a picture a browser would refuse, however far a mark was stretched', () => {
    const pad = glowPad([-40, 0, 40, 0.5], 6.4, W, H)
    expect(Math.max(pad.w, pad.h)).toBeLessThanOrEqual(1026)
    expect(holds(pad, -40 * W, 0)).toBe(true)
    expect(holds(pad, 40 * W, 0.5 * H)).toBe(true)
  })
})
