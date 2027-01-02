import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/* ⚠️ IN scripts/ AND .mjs FOR THE SAME REASON AS motion-sweep.test.mjs: it reads files with
   node:fs, and src's tsconfig has no node types. */

/**
 * The rating dialog, asked of its stylesheet: the sizes a finger needs, a handle with no score that
 * does not look like one, and a sheet that ends above a phone browser's own bar.
 *
 * Vitest has no layout, so this cannot see a pixel. What it looks like at 375 is a browser question.
 */
const CSS = readFileSync(join('src', 'circuit', 'ui', 'MovieRate.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
)

/** every innermost rule with the conditions it sits inside, as starter-strip-css.test.mjs reads them */
function rulesOf(css) {
  const out = []
  const open = []
  let from = 0
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      open.push({ head: css.slice(from, i).split(/[;}]/).pop().trim().replace(/\s+/g, ' '), at: i })
      from = i + 1
    } else if (css[i] === '}') {
      const { head, at } = open.pop()
      if (!head.startsWith('@'))
        out.push({
          when: open.map((o) => o.head).join(' '),
          selectors: head.split(',').map((s) => s.trim()),
          body: css.slice(at + 1, i),
        })
      from = i + 1
    }
  }
  return out
}
const RULES = rulesOf(CSS)
/** the last value a selector is given for a property, under one condition */
const value = (selector, property, when = '') =>
  RULES.filter((r) => r.selectors.includes(selector) && r.when === when)
    .map((r) => new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`).exec(r.body)?.[1].trim())
    .filter(Boolean)
    .pop()
const TOUCH = '@media (max-width: 640px), (pointer: coarse)'

describe('the rating dialog, under a thumb', () => {
  it('gives each of the ten taps 24 by 44, in pixels', () => {
    expect(value('.rate-tap', 'min-width')).toBe('24px')
    expect(value('.rate-tap', 'min-height')).toBe('44px')
    expect(value('.rate-row', 'grid-template-columns')).toBe('repeat(10, minmax(0, 1fr))')
  })

  it('makes two rows of five where ten would not fit', () => {
    const gap = parseFloat(value('.rate-row', 'gap'))
    const need = 10 * 24 + 9 * gap
    const narrow = RULES.find((r) => r.selectors.includes('.rate-row') && r.when)
    expect(narrow.body).toContain('repeat(5, minmax(0, 1fr))')
    /* every width that is too narrow for ten gets the five, and none that has the room does */
    expect(Number(/max-width: (\d+)px/.exec(narrow.when)[1])).toBe(need - 1)
  })

  it('makes the slider, the box, the fold and Save a thumb tall', () => {
    expect(value('.rate-slide', 'height')).toBe('44px')
    expect(value('.rate-box', 'height')).toMatch(/^max\(44px, /)
    for (const box of ['.rate-more', '.rate-do .btn'])
      expect(value(box, 'min-height'), box).toBe('44px')
  })

  /* ⚠️ WHAT IS CLIPPED TO A PIXEL STILL HAS A PLACE ON THE PAGE: the file inputs in there, and the words for
     what is in the picture. With nothing around them positioned, that place was hundreds of pixels under
     the sheet, in the dark backdrop, which could then be scrolled: one more swipe at the end took the
     whole dialog off the top (review, 2 Jan 2027). So it is asked of the box that holds all of them. */
  it('keeps the photo control inside the part that scrolls', () => {
    const site = rulesOf(
      readFileSync(join('src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''),
    )
    const box = site.filter((r) => r.selectors.includes('.pics-add') && !r.when)
    expect(box.map((r) => r.body).join()).toMatch(/position:\s*relative/)
    /* and the focus is on a pixel nobody can see, so the button round it shows it */
    const ring = site.find((r) => r.selectors.includes('.pics-pick:has(input:focus-visible)'))
    expect(ring?.body).toMatch(/outline:\s*2px solid/)
    const control = readFileSync(join('src', 'pictures', 'AddPicture.tsx'), 'utf8')
    const drawn = control.slice(control.lastIndexOf('\n  return ('))
    expect(drawn).toMatch(/^\n {2}return \(\n {4}<div className="pics-add">/)
    expect(drawn.match(/sr-only/g)).toHaveLength(control.match(/"sr-only"/g).length)
  })

  /* ⚠️ THE SITE HAS A RULE FOR EVERY FIELD UNDER A THUMB, AND IT WINS: 40px, with more weight than a
     class. The box asked for a min-height of 44, this file said it had one, and a phone drew 40. */
  it('asks nothing of a field that the rule for every field would take back', () => {
    const site = rulesOf(
      readFileSync(join('src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''),
    ).filter((r) => r.when === TOUCH && r.selectors.some((s) => s.startsWith('input:not(')))
    const taken = site.flatMap((r) => [...r.body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]))
    expect(taken).toContain('min-height')
    for (const field of ['.rate-box', '.rate-own input', '.rate-note'])
      for (const property of taken) expect(value(field, property), field).toBeUndefined()
  })

  it('makes the chips bigger for a finger, tablets included', () => {
    for (const chip of ['.rate-chip', '.rate-clear'])
      expect(parseFloat(value(chip, 'min-height', TOUCH)), chip).toBeGreaterThanOrEqual(40)
    expect(parseFloat(value('.rate-another', 'min-width', TOUCH))).toBeGreaterThanOrEqual(40)
  })
})

describe('no score does not look like one', () => {
  it('draws the waiting handle hollow and its line plain', () => {
    for (const [thumb, line] of [
      ['::-webkit-slider-thumb', '::-webkit-slider-runnable-track'],
      ['::-moz-range-thumb', '::-moz-range-track'],
    ]) {
      expect(value(`.rate-slide${thumb}`, 'background')).toBe('var(--rate-fill)')
      expect(value(`.rate-slide.is-unset${thumb}`, 'background')).toBe('var(--panel)')
      expect(value(`.rate-slide.is-unset${thumb}`, 'border')).toContain('dashed')
      expect(value(`.rate-slide.is-unset${line}`, 'background')).toBe('var(--border-strong)')
    }
  })

  it('never puts two browsers in one rule, which both would drop', () => {
    for (const { selectors } of RULES)
      expect(
        selectors.some((s) => s.includes('-webkit-')) && selectors.some((s) => s.includes('-moz-')),
        selectors.join(', '),
      ).toBe(false)
  })
})

describe('Save can be reached', () => {
  it('ends the sheet above the bar a phone browser draws over the page', () => {
    expect(
      value("[role='dialog']:has(.rate-score)", 'max-height', '@supports (height: 1dvh)'),
    ).toBe('92dvh !important')
  })

  /* a screen reader hears a status change only in an element that was there before the words were */
  it('never takes the status line out of the page', () => {
    for (const r of RULES.filter((x) => x.selectors.some((s) => s.startsWith('.rate-says'))))
      expect(r.body).not.toMatch(/display\s*:\s*none|visibility\s*:\s*hidden/)
  })
})
