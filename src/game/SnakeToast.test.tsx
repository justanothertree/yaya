// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import siteCss from '../index.css?raw'
import { SnakeToast } from './SnakeToast'

/**
 * Where the game's toast sits.
 *
 * ⚠️ IT USED TO COVER THE NAV'S BUTTONS ("the 'Debug refreshed' toast overlaps the top-right nav
 * buttons", Gemini, 22 Dec 2026, on a build from before the fix). b2071894 moved it under the
 * nav; measured 24 Dec 2026 at 1280, the card is at y 67 under a 59px nav and over no button.
 * Nothing held it there: no test renders manager.tsx. This does.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so what is asked is what a browser lays out FROM: the region's
 * own `top` with the nav's height put in, and its z-index against the one the site's stylesheet
 * gives the nav.
 */

/* on one line: happy-dom drops a declaration whose value breaks across lines (see
   pets/cornerLayout.test.ts) */
document.head.appendChild(
  Object.assign(document.createElement('style'), { textContent: siteCss.replace(/\s+/g, ' ') }),
)

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  document.documentElement.style.removeProperty('--nav-h')
})

/** `calc(59px + 8px)`, as happy-dom hands a computed length back */
function px(v: string): number {
  const m = /^calc\(\s*(-?[\d.]+)px\s*\+\s*(-?[\d.]+)px\s*\)$/.exec(v.trim())
  if (m) return Number(m[1]) + Number(m[2])
  const one = /^(-?[\d.]+)px$/.exec(v.trim())
  if (!one) throw new Error(`not a length this test can read: "${v}"`)
  return Number(one[1])
}

/** the toast's region, rendered the way the game renders it: inside something else */
function toast(text: string | null) {
  const view = render(
    <div data-testid="games-card">
      <SnakeToast toast={text} />
    </div>,
  )
  return { ...view, region: screen.getByRole('status') }
}

describe('SnakeToast', () => {
  it('is a polite status region on the body, not inside the card that rendered it', () => {
    const { region } = toast('Debug refreshed')
    expect(region.getAttribute('aria-live')).toBe('polite')
    expect(region.parentElement).toBe(document.body)
    expect(screen.getByTestId('games-card').contains(region)).toBe(false)
    expect(region.textContent).toBe('Debug refreshed')
  })

  it('stays mounted while its card comes and goes', () => {
    const { region, rerender } = toast(null)
    expect(region.textContent).toBe('')
    expect(region.children.length).toBe(0)

    rerender(
      <div data-testid="games-card">
        <SnakeToast toast="Score saved!" />
      </div>,
    )
    expect(screen.getByRole('status')).toBe(region)
    expect(region.textContent).toBe('Score saved!')

    rerender(
      <div data-testid="games-card">
        <SnakeToast toast={null} />
      </div>,
    )
    expect(screen.getByRole('status')).toBe(region)
    expect(region.textContent).toBe('')
  })

  it('is pinned to the window', () => {
    expect(getComputedStyle(toast('x').region).position).toBe('fixed')
  })

  for (const navH of [54, 59, 96])
    it(`starts below a ${navH}px nav`, () => {
      document.documentElement.style.setProperty('--nav-h', `${navH}px`)
      const top = px(getComputedStyle(toast('Debug refreshed').region).top)
      expect(top).toBeGreaterThanOrEqual(navH)
      /* and close under it, not somewhere down the page */
      expect(top - navH).toBeLessThanOrEqual(16)
    })

  it('is where it was measured: 67 under a 59px nav', () => {
    document.documentElement.style.setProperty('--nav-h', '59px')
    expect(px(getComputedStyle(toast('Debug refreshed').region).top)).toBe(67)
  })

  it('is below the nav before anything has measured the nav', () => {
    /* the stylesheet's own --nav-h, the figure the page starts with */
    const start = px(getComputedStyle(document.documentElement).getPropertyValue('--nav-h'))
    expect(start).toBeGreaterThan(0)
    expect(px(getComputedStyle(toast('x').region).top)).toBeGreaterThanOrEqual(start)
  })

  it('is stacked under the nav, so what the nav opens covers it', () => {
    const nav = document.createElement('nav')
    nav.className = 'nav'
    document.body.appendChild(nav)
    /* the site's own rule, not a number typed in here */
    expect(getComputedStyle(nav).position).toBe('fixed')
    const navZ = Number(getComputedStyle(nav).zIndex)
    expect(navZ).toBeGreaterThan(0)

    const z = Number(getComputedStyle(toast('x').region).zIndex)
    expect(z).toBeGreaterThan(0)
    expect(z).toBeLessThan(navZ)
  })

  it('takes no clicks, so it cannot be in the way of what is under it', () => {
    expect(getComputedStyle(toast('x').region).pointerEvents).toBe('none')
  })
})
