// @vitest-environment happy-dom
/**
 * What the front door shows somebody who turned motion off IN THE SITE'S OWN SETTINGS, as far as a
 * stylesheet can be asked.
 *
 * ⚠️ WHY THE SITE'S SWITCH IS ITS OWN QUESTION. There are two ways to ask for less motion here:
 * the system's setting, and the switch in the cog for people who do not know the system has one.
 * A stylesheet hears the first as a media query and the second as `data-motion="reduce"` on the
 * page — and a rule written inside `@media (prefers-reduced-motion: no-preference)` goes on
 * applying to the second kind of visitor, because their SYSTEM still has no preference.
 *
 * That is harmless for a rule that only starts an animation: the blanket rule at the top of
 * index.css cuts every animation to a millisecond. It is not harmless for a rule that HIDES
 * something until its animation shows it. Measured in the Browser pane on 22 Dec 2026 with the
 * switch on: the profile preview's four looks all at opacity 0, an empty grey box 799 by 236, and
 * the visualiser's five resting rings gone.
 *
 * ⚠️ happy-dom answers `prefers-reduced-motion: no-preference` with yes, so the cascade here is
 * the one such a visitor's browser runs. It plays no animation, which is what makes it the right
 * witness: what it computes is what is left once a one-millisecond animation has finished.
 *
 * ⚠️ THE CONTROL ASKS THE CASCADE, NOT THE BROWSER. It used to call `matchMedia` for that query
 * as well, and scripts/motion-sweep.test.mjs stopped the push: nothing under src/ but motion.ts
 * may ask the browser that question, and a test file is under src/. It was the weaker half
 * anyway. That the hiding rules really do hide here, with the switch off, is the same fact
 * measured through the thing under test, and it is what the control below still holds.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EvanCook } from '../sections/EvanCook'
import siteCss from '../index.css?raw'
import { picturesFetched } from './__fixtures__/pictures'
import landingCss from './landing.css?raw'

/** happy-dom drops a declaration that breaks across lines (landing.320.test.tsx found it) */
const oneLine = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ')
const SHEETS = [oneLine(siteCss), oneLine(landingCss)]

/* the page as a visitor has it a second after it is up: its pictures fetched (the second before
   is landing.pictures.test.tsx's) */
beforeAll(picturesFetched)
let added: HTMLStyleElement[] = []
beforeEach(() => {
  added = SHEETS.map((css) => {
    const el = document.head.appendChild(document.createElement('style'))
    el.textContent = css
    return el
  })
})
afterEach(() => {
  cleanup()
  for (const el of added) el.remove()
  document.documentElement.removeAttribute('data-motion')
})

/** the page, with the site's switch on or off */
function page(switchOn: boolean) {
  if (switchOn) document.documentElement.setAttribute('data-motion', 'reduce')
  const { container } = render(<EvanCook />)
  const opacities = (selector: string) =>
    [...container.querySelectorAll(selector)].map((el) => Number(getComputedStyle(el).opacity))
  return { container, opacities }
}

/**
 * Every selector a sheet hides (opacity 0) inside a block for browsers with no motion preference.
 * A walk over the braces rather than one pattern: the blocks hold rules, and one pattern for
 * "a block of rules" quietly stops matching the day a block holds something it did not expect.
 */
function hiddenUntilAnimated(css: string): string[] {
  const out: string[] = []
  const walk = (from: number, to: number, inside: boolean) => {
    let i = from
    while (i < to) {
      const open = css.indexOf('{', i)
      if (open < 0 || open >= to) return
      let depth = 1
      let j = open + 1
      while (j < to && depth > 0) {
        if (css[j] === '{') depth++
        else if (css[j] === '}') depth--
        j++
      }
      const head = css.slice(i, open).trim()
      const body = css.slice(open + 1, j - 1)
      if (head.startsWith('@media'))
        walk(open + 1, j - 1, inside || /prefers-reduced-motion:\s*no-preference/.test(head))
      else if (inside && !head.startsWith('@') && /(^|;)\s*opacity\s*:\s*0\s*(;|$)/.test(body))
        out.push(...head.split(',').map((s) => s.trim()))
      i = j
    }
  }
  walk(0, css.length, false)
  return out
}

describe('the control: this is the cascade of a browser whose system has no motion preference', () => {
  it('with the switch off, the rules written for it do hide what their animations then show', () => {
    const { opacities } = page(false)
    /* four looks and five rings, all waiting on an animation happy-dom never plays */
    expect(opacities('.hag-mini')).toEqual([0, 0, 0, 0])
    expect(opacities('.hag-art-ring')).toEqual([0, 0, 0, 0, 0])
  })
})

describe('with the site’s own switch on', () => {
  it('the profile preview is a page and not an empty box: its first look is there', () => {
    const { opacities } = page(true)
    /* one of the four, whole; the other three stay away, or four pages are drawn on one another */
    expect(opacities('.hag-mini')).toEqual([1, 0, 0, 0])
  })

  it('the visualiser at rest still has its rings', () => {
    const { opacities } = page(true)
    const rings = opacities('.hag-art-ring')
    expect(rings.length).toBe(5)
    for (const o of rings) expect(o).toBeGreaterThan(0.3)
  })

  it('nothing on the page is left waiting for an animation that will never be seen', () => {
    /* ⚠️ ASKED OF THE SHEETS, NOT OF A LIST. Whatever a no-preference block hides, now or in a
       rule nobody has written yet: if it is on this page, the switch has to show at least one of
       it. (At least one, because some are four of a kind taking turns.) */
    const hidden = [...new Set(SHEETS.flatMap(hiddenUntilAnimated))]
    /* the sweep read the sheets: these three are known to be there */
    expect(hidden).toEqual(
      expect.arrayContaining(['.hag-art-ring', '.hag-art-ping', '.hag-mini:first-child']),
    )
    const { container, opacities } = page(true)
    const here = hidden.filter((selector) => container.querySelector(selector))
    /* and two of them are on a stranger's page (the third is a members' tile) */
    expect(here).toEqual(expect.arrayContaining(['.hag-art-ring', '.hag-mini:first-child']))
    for (const selector of here)
      expect(Math.max(...opacities(selector)), selector).toBeGreaterThan(0.3)
  })

  it('and nothing is kept moving: those same things have no animation left to run', () => {
    /** the `animation` each is left with (happy-dom keeps the shorthand as it was written) */
    const animations = (switchOn: boolean) => {
      const { container } = page(switchOn)
      const all = [...container.querySelectorAll('.hag-mini, .hag-art-ring')].map(
        (el) => getComputedStyle(el).animation,
      )
      cleanup()
      document.documentElement.removeAttribute('data-motion')
      return all
    }
    /* the control: with the switch off each of the nine is given one */
    const moving = animations(false)
    expect(moving.length).toBe(9)
    for (const a of moving) expect(a).toMatch(/^hag-(look|ring) /)
    expect([...new Set(animations(true))]).toEqual(['none'])
  })
})
