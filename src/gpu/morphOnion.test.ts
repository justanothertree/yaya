import { describe, expect, it } from 'vitest'
import { BRUSHES } from './morph'
import { MAX_KEYS } from './morphClock'
import { GHOST, ghostDash, ghostsOf } from './morphOnion'
import { PALETTE } from './morphTint'

/* every pad of every morph there can be: two keyframes to eight */
const morphs = Array.from({ length: MAX_KEYS - 1 }, (_, k) => k + 2)

describe('which keyframes a pad ghosts', () => {
  it('shows each pad its neighbours in the order and nothing further: one each side, or one at an end', () => {
    for (const count of morphs)
      for (let i = 0; i < count; i++) {
        const { before, after } = ghostsOf(i, count)
        const shown = [before, after].filter((g) => g !== null)
        /* a pad in the middle has two neighbours, a pad at either end has one — the row has ends,
           it is not a ring, so the last pad never ghosts the first */
        const inside = i !== 0 && i !== count - 1
        expect(shown, `pad ${i} of ${count}`).toHaveLength(inside ? 2 : 1)
        for (const g of shown) {
          /* a pad that exists, which is not this one, and stands next to it */
          expect(g).toBeGreaterThanOrEqual(0)
          expect(g).toBeLessThan(count)
          expect(Math.abs(g - i)).toBe(1)
        }
        /* the drawing before comes before it, the drawing after comes after it */
        if (before !== null) expect(before).toBeLessThan(i)
        if (after !== null) expect(after).toBeGreaterThan(i)
      }
  })

  it('pairs every two neighbours both ways: what a pad has after it has that pad before it', () => {
    for (const count of morphs) {
      let links = 0
      for (let i = 0; i < count; i++) {
        const { after } = ghostsOf(i, count)
        if (after === null) continue
        expect(ghostsOf(after, count).before, `pad ${i} of ${count}`).toBe(i)
        links++
      }
      /* every gap between two pads in the row, once */
      expect(links).toBe(count - 1)
    }
  })

  it('gives the first pad no drawing before it and the last none after it, at every count', () => {
    for (const count of morphs) {
      expect(ghostsOf(0, count).before).toBeNull()
      expect(ghostsOf(count - 1, count).after).toBeNull()
    }
  })
})

/** WCAG 2's relative luminance and contrast ratio, from the definition, of 0–255 sRGB colours */
const luminance = (rgb: readonly number[]) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: readonly number[], b: readonly number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('how a ghost is drawn', () => {
  /**
   * ⚠️ FAINT, BUT NOT SO FAINT IT CANNOT BE LINED UP WITH ON A PHONE. Asked as a person sees it:
   * each tint laid at its ghost's alpha over the pad's dark (lab.css's #05050d, under the clear
   * canvas), against that dark. At 0.3 the drawing before was under 2:1 for Coral (1.65), Rose and
   * Lilac — the dimmest thing on a pad — so every tint's ghost must clear 2:1, and stay under half
   * its own ink's ratio, so the pad's own drawing stands well clear of either ghost.
   */
  it('keeps every tint’s ghost visible against the pad, and well clear of its own ink', () => {
    const pad = [5, 5, 13]
    for (const { name, rgb } of PALETTE)
      for (const [kind, alpha] of [
        ['before', GHOST.before.alpha],
        ['after', GHOST.after.alpha],
      ] as const) {
        const laid = rgb.map((c, i) => Math.round(pad[i] + (c - pad[i]) * alpha))
        expect(contrast(laid, pad), `${name}, ${kind}`).toBeGreaterThanOrEqual(2)
        expect(contrast(laid, pad), `${name}, ${kind}`).toBeLessThanOrEqual(contrast(rgb, pad) / 2)
      }
    /* a dash is mostly gap, so the drawing after is given more to read as equal */
    expect(GHOST.after.alpha).toBeGreaterThan(GHOST.before.alpha)
  })

  it('dashes the drawing after with gaps that show at every brush, on the smallest pad and the largest', () => {
    /* a pad is 124 css px at the narrowest and 260 at the widest, at one to two backing pixels each
       (MorphDemo's pads); a line is twice its brush's radius in drawing units, a pad 2 units across */
    for (const side of [124, 260 * 2])
      for (const radius of Object.values(BRUSHES)) {
        const width = 2 * radius * (side / 2)
        const [dash, gap] = ghostDash(width)
        /* a dash at least as long as the line is wide reads as a dash, not a dot; a gap of 4 px
           shows between two; and the pattern repeats well inside a pad */
        expect(dash, `${radius} on ${side}`).toBeGreaterThanOrEqual(width)
        expect(gap).toBeGreaterThanOrEqual(4)
        expect(dash + gap).toBeLessThan(side / 4)
      }
  })
})
