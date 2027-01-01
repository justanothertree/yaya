import { describe, expect, it } from 'vitest'
import { contrast, hexToHsl } from '../theme/customTheme'
import { inkOn, over, personInk } from './personInk'

/**
 * The eight colours production actually stores (11 people, 1 Jan 2027), plus the two the
 * signed-out demo paints. Every one of the eight fails 4.5:1 on white as stored.
 */
const STORED = [
  '#f5c842',
  '#2ecc8a',
  '#fb923c',
  '#e879f9',
  '#f472b6',
  '#5b9cf6',
  '#f46b6b',
  '#7c6af7',
] as const

const DEMO = ['#22cc78', '#7c6af7'] as const

/** Light-theme surfaces from `src/index.css`, including the Feed card (`--b1`). */
const LIGHT_GROUNDS = ['#ffffff', '#f7fafc', '#f3f6fb', '#eef1f6', '#dce1ea'] as const

const BLACK = '#000000'

function washGrounds(fill: string): string[] {
  const out: string[] = [...LIGHT_GROUNDS]
  for (const g of LIGHT_GROUNDS) {
    const washed = over(fill, 0x22 / 255, g)
    if (washed) out.push(washed)
  }
  return out
}

describe('the stored identity colours as they arrive', () => {
  it('every stored colour fails 4.5:1 on white, which is the finding', () => {
    for (const c of STORED) expect(contrast(c, '#ffffff'), c).toBeLessThan(4.5)
  })

  it('and every stored colour already clears 4.5:1 on black', () => {
    for (const c of STORED) expect(contrast(c, BLACK), c).toBeGreaterThanOrEqual(4.5)
  })
})

describe('inkOn, on the light theme', () => {
  it('darkens every stored colour until it clears 4.5:1 on each light surface names sit on', () => {
    for (const c of STORED) {
      const ink = inkOn(c, washGrounds(c))
      for (const g of washGrounds(c))
        expect(contrast(ink, g), `${c} → ${ink} on ${g}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('does the same for the signed-out demo colours', () => {
    for (const c of DEMO) {
      const ink = inkOn(c, washGrounds(c))
      for (const g of washGrounds(c))
        expect(contrast(ink, g), `${c} → ${ink} on ${g}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps the hue, within a degree of rounding', () => {
    for (const c of STORED) {
      const ink = inkOn(c, washGrounds(c))
      const before = hexToHsl(c).h
      const after = hexToHsl(ink).h
      const delta = Math.min(Math.abs(after - before), 360 - Math.abs(after - before))
      expect(delta, `${c} → ${ink}`).toBeLessThan(2)
    }
  })

  it('leaves a colour that already passes, including a darkened ink asked again', () => {
    expect(inkOn('#0f172a', LIGHT_GROUNDS)).toBe('#0f172a')
    const ink = inkOn('#f5c842', washGrounds('#f5c842'))
    expect(inkOn(ink, washGrounds('#f5c842'))).toBe(ink)
  })

  it('goes no further than it has to: one step lighter fails somewhere', () => {
    /* If this stays green after someone weakens the search, the names would be darker than
       the page needs. A control for "and no further", the same bar landing 43h set. */
    for (const c of ['#f5c842', '#2ecc8a', '#7c6af7'] as const) {
      const ink = inkOn(c, washGrounds(c))
      expect(ink).not.toBe(c)
      const rgb = ink
      /* Nudge toward the stored colour by mixing 8% of it back in — a coarser stand-in for
         "one step lighter" that 8-bit hex can actually express. */
      const mixed = over(c, 0.08, rgb)!
      const fails = washGrounds(c).some((g) => contrast(mixed, g) < 4.5)
      expect(fails, `${c} ink ${ink} mixed ${mixed}`).toBe(true)
    }
  })
})

describe('personInk follows the page', () => {
  it('without a document, leaves the stored colour alone — there is no page to fail on', () => {
    expect(personInk('#f5c842')).toBe('#f5c842')
  })
})
