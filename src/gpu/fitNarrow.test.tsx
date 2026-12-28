// @vitest-environment happy-dom
/**
 * Lab toys that grew wider than a phone, found by the Lab audit's sweeps at 320 and 375.
 *
 * A toy's column takes its width from the widest thing in it that will not wrap, and the canvas
 * follows the column: so one line that cannot wrap, or one row that cannot shrink below its words,
 * makes the whole toy wider than the room, the page scroll sideways (a touch phone zooms out
 * instead) and the canvas clear itself for the new size.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, as fit320.test.tsx says at length, so no box is measured here.
 * Playwright measured them before and after; this asks what the layout is made FROM, against the
 * phone's own shape:
 *   - the room: `.lab`'s content box, measured: 24 px a side, so 272 at 320 and 327 at 375.
 *   - the helm's longest word, "Starboard", in the pads' type: a `.btn` keeps the browser's own
 *     control font, which Chromium here sets in Arial at 13⅓ px, at weight 600, drawn bold. Arial
 *     Bold's advances for S t a r b o a r d are 667 333 556 389 611 611 556 389 611 thousandths of
 *     an em, 4.723 em in all: 62.97 px, and Chromium measured 62.95. A phone's own system font
 *     will differ by a little either way.
 *
 * ⚠️ AND, as fit320 found, it drops a declaration that breaks across lines and keeps an element's
 * computed style across a change of viewport: so the sheet goes in on one line, and every width
 * renders its toy afresh.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import labCss from './lab.css?raw'
import { CrittersDemo } from './CrittersDemo'
import { CrossingDemo } from './CrossingDemo'
import { GustDemo } from './GustDemo'
import { JigsawDemo } from './JigsawDemo'
import { MobiusDemo } from './MobiusDemo'
import { OrbitDemo } from './OrbitDemo'
import { PinballDemo } from './PinballDemo'
import { PrintshopDemo } from './PrintshopDemo'
import { StrutDemo } from './StrutDemo'

/* the GPU stage, which has no device here: it says it is live, so the toy shows its controls, and
   draws nothing */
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
const at = (width: number) =>
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height: 812 })

/** `.lab`'s content box: the page keeps 24 px a side at every phone width */
const room = (width: number) => width - 2 * 24
/** "Starboard" in Arial Bold at 13⅓ px: 4.723 em */
const STARBOARD = 4.723 * (40 / 3)
/** the root size on a phone: index.css's clamp floor, 16 px from 320 to past 375 */
const REM = 16

/** a computed length in px; happy-dom leaves rem as written */
function px(v: string): number {
  const m = /^(-?\d*\.?\d+)(px|rem)$/.exec(v.trim())
  if (!m) throw new Error(`not a plain length: ${v}`)
  return parseFloat(m[1]) * (m[2] === 'rem' ? REM : 1)
}
const style = (e: Element | null) => {
  if (!e) throw new Error('not rendered')
  return getComputedStyle(e)
}

let sheet: HTMLStyleElement
beforeEach(() => {
  sheet = document.head.appendChild(document.createElement('style'))
  sheet.textContent = labCss.replace(/\s+/g, ' ')
  document.documentElement.style.fontSize = `${REM}px`
})
afterEach(() => {
  cleanup()
  sheet.remove()
  document.documentElement.removeAttribute('style')
  at(1024)
})

type Toy = ComponentType<{
  running: boolean
  setRunning: (v: boolean | ((r: boolean) => boolean)) => void
  onAdapter: () => void
}>
const mount = (Toy: Toy) =>
  render(<Toy running={false} setRunning={() => {}} onAdapter={() => {}} />)

describe('a score line that can become a sentence', () => {
  /*
   * Each toy's longest line seen, and how far it took the toy past the room at 320 while the score
   * was kept on one line (Playwright, with the real span holding the text):
   *   Crossing    💥 Wrecked on the rocks. Try again — the keeper has to look where the pilot is
   *               going.                                                     371 (the canvas 641)
   *   Critters    Generation 12 · leader 1.23 m · record 2.34 m                76
   *   Print shop  14 cuts · 2 colours printed · last: Ultramarine              64
   *   Gust        Blue 4 – 5 Computer · The computer wins!                     45
   *   Orbit       Δv left 0.450 · orbit 3.49–3.51 · on target                  39
   *   Pinball     Game over: 2,450 — a best for this table!                    38
   *   Jigsaw      150/150 in place · ⏱ 12:34 · best 10:05                     31
   *   Strut       🏁 the flag in 12.3 bars · best 10.2 bars                    28
   *   Möbius golf ⛳ An ace! In one, in the möbius band.                       17
   * Each is a row of words, so wrapping has somewhere to break: none needs to break inside a word.
   */
  const TOYS: { name: string; Toy: Toy; open?: () => void }[] = [
    { name: 'Crossing', Toy: CrossingDemo },
    {
      name: 'Critters',
      Toy: CrittersDemo,
      // the line is the race's, so race, as a person would
      open: () => fireEvent.click(screen.getByRole('button', { name: /Race/ })),
    },
    { name: 'Print shop', Toy: PrintshopDemo },
    { name: 'Gust', Toy: GustDemo },
    { name: 'Orbit', Toy: OrbitDemo },
    { name: 'Pinball', Toy: PinballDemo },
    { name: 'Jigsaw', Toy: JigsawDemo },
    { name: 'Strut', Toy: StrutDemo },
    { name: 'Möbius golf', Toy: MobiusDemo },
  ]
  for (const { name, Toy, open } of TOYS)
    it(`in ${name}, wraps rather than widen the toy past the room`, () => {
      at(320)
      mount(Toy)
      if (open) act(open)
      const lines = document.querySelectorAll('.lab-score')
      expect(lines).toHaveLength(1)
      expect(style(lines[0]).whiteSpace).toBe('normal')
    })
})

describe("Crossing's helm", () => {
  /** the helm at a width: how its four pads are laid out, and the lengths they are made from */
  function helm(width: number) {
    at(width)
    mount(CrossingDemo)
    const row = document.querySelector('.crossing-helm')
    const pads = [...row!.querySelectorAll('button')]
    const s = style(row)
    const gap = px(s.columnGap || s.gap.split(' ').pop()!)
    return {
      pads: pads.map((b) => b.textContent!.trim()),
      display: s.display,
      columns: s.gridTemplateColumns,
      wrap: s.flexWrap,
      gap,
      pad: px(style(pads[3]).paddingLeft),
      /** a pad's width with four to a row: a quarter of the room, less the gaps between them */
      quarter: (room(width) - 3 * gap) / 4,
    }
  }

  /**
   * ⚠️ A WORD WIDER THAN ITS PAD STARTS AT THE PAD'S START PADDING AND RUNS OUT OF THE OTHER SIDE,
   * so a pad holds "Starboard" when its start padding and the word fit across it.
   */
  const holds = (padWidth: number, pad: number) => pad + STARBOARD <= padWidth

  for (const width of [320, 360])
    it(`at ${width}, puts its four pads two a row, as one row cannot hold its words`, () => {
      const h = helm(width)
      expect(holds(h.quarter, h.pad)).toBe(false)
      // so two a row, in the order they are read, each on its own side: port on the left and
      // starboard on the right, full ahead in the top row and slow in the bottom one
      expect(h.display).toBe('grid')
      expect(h.columns).toBe('1fr 1fr')
      expect(h.pads).toEqual(['◀ Port', '⏫ Full ahead', '⏬ Slow', 'Starboard ▶'])
      // and two a row holds the word with its padding on both sides
      expect(2 * h.pad + STARBOARD).toBeLessThanOrEqual((room(width) - h.gap) / 2)
    })

  /*
   * 375 is where four in a row first hold the word, and only just: its end meets the pad's far edge
   * (Arial's own figures put it 0.02 px over; Chromium measured the pad's scrollWidth and
   * clientWidth both 76). That row is kept, as it was, from there up.
   */
  it("at 375, is the one row it was, the word meeting its pad's far edge", () => {
    const h = helm(375)
    expect(h.pad + STARBOARD - h.quarter).toBeCloseTo(0, 1)
    expect(h.display).toBe('flex')
    expect(h.wrap).toBe('nowrap')
  })

  it('at 390, is the one row it was, with room to spare', () => {
    const h = helm(390)
    expect(holds(h.quarter, h.pad)).toBe(true)
    expect(h.display).toBe('flex')
    expect(h.wrap).toBe('nowrap')
  })
})
