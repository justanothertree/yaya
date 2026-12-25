// @vitest-environment happy-dom
/**
 * Night crossing's helm on a phone: four pads that hold their words. Four in a row ran "Starboard"
 * out of its pad below 375 px, and at 320 took the whole toy past the room with it.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so no box is measured here: this asks what the layout is made
 * FROM, against the phone's own shape. The room is `.lab`'s content box (24 px a side). The word is
 * the longest on the helm, in the pads' type: a `.btn` keeps the browser's own control font, which
 * Chromium sets in Arial at 13⅓ px, drawn bold. Arial Bold's advances for S t a r b o a r d are 667
 * 333 556 389 611 611 556 389 611 thousandths of an em, 4.723 em in all: 62.97 px, and Chromium
 * measured 62.95. A phone's own system font will differ by a little either way.
 *
 * ⚠️ AND, as fit320.test.tsx found, happy-dom drops a declaration that breaks across lines and
 * keeps an element's computed style across a change of viewport: so the sheet goes in on one line,
 * and every width renders afresh.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import labCss from './lab.css?raw'
import { CrossingDemo } from './CrossingDemo'

/* a stage with no device: it says it is live, so the helm shows, and draws nothing */
vi.mock('./LabStage', async () => {
  const { useEffect } = await import('react')
  return {
    LabStage: ({ onLive }: { onLive?: (live: boolean) => void }) => {
      useEffect(() => onLive?.(true), [onLive])
      return null
    },
  }
})

type HappyWindow = { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }
const viewport = (width: number) =>
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height: 812 })

const STARBOARD = 4.723 * (40 / 3)
/** the root size on a phone: index.css's clamp floor, 16 px from 320 to past 375 */
const REM = 16
const room = (width: number) => width - 2 * 24

/** a computed length in px; happy-dom leaves rem as written */
function px(v: string): number {
  const m = /^(\d*\.?\d+)(px|rem)$/.exec(v.trim())
  if (!m) throw new Error(`not a plain length: ${v}`)
  return parseFloat(m[1]) * (m[2] === 'rem' ? REM : 1)
}

let sheet: HTMLStyleElement
beforeEach(() => {
  sheet = document.head.appendChild(document.createElement('style'))
  sheet.textContent = labCss.replace(/\s+/g, ' ')
})
afterEach(() => {
  cleanup()
  sheet.remove()
  viewport(1024)
})

describe('Night crossing’s helm', () => {
  function helm(width: number) {
    viewport(width)
    render(<CrossingDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    const row = document.querySelector('.crossing-helm')!
    const pads = [...row.querySelectorAll('button')]
    const s = getComputedStyle(row)
    const gap = px(s.columnGap || s.gap.split(' ').pop()!)
    const pad = px(getComputedStyle(pads[3]).paddingLeft)
    /** a pad's width with `n` of them in a row across the room */
    const across = (n: number) => (room(width) - (n - 1) * gap) / n
    return { names: pads.map((b) => b.textContent!.trim()), s, pad, across }
  }

  /* a word wider than its pad starts at the start padding and runs out of the other side, so one
     holds "Starboard" when that padding and the word fit across it */
  for (const width of [320, 340, 360, 374])
    it(`at ${width}, is two a row, as one row cannot hold its words`, () => {
      const { names, s, pad, across } = helm(width)
      expect(pad + STARBOARD).toBeGreaterThan(across(4))
      expect(s.display).toBe('grid')
      expect(s.gridTemplateColumns).toBe('1fr 1fr')
      expect(2 * pad + STARBOARD).toBeLessThanOrEqual(across(2))
      /* in the order they are read: port on the left, starboard on the right, and the focus order
         the same as the order on screen */
      expect(names).toEqual(['◀ Port', '⏫ Full ahead', '⏬ Slow', 'Starboard ▶'])
    })
  it('from 375, where one row first holds them, is the one row it was', () => {
    for (const width of [375, 390, 820]) {
      const { s, pad, across } = helm(width)
      expect(pad + STARBOARD - across(4), `${width}`).toBeLessThan(0.05)
      expect(s.display, `${width}`).toBe('flex')
      expect(s.flexWrap, `${width}`).toBe('nowrap')
      cleanup()
    }
  })
})
