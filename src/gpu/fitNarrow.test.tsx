// @vitest-environment happy-dom
/**
 * Lab toys that grew wider than a phone, found by the Lab audit's sweeps at 320 and 375.
 *
 * A toy's column takes its width from the widest thing in it that will not wrap, and the canvas
 * follows the column: so one line that cannot wrap makes the whole toy wider than the room, the
 * page scroll sideways (a touch phone zooms out instead) and the canvas clear itself for the new
 * size.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, as fit320.test.tsx says at length, so no box is measured here.
 * Playwright measured them before and after; this asks what the layout is made FROM.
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

const style = (e: Element | null) => {
  if (!e) throw new Error('not rendered')
  return getComputedStyle(e)
}

let sheet: HTMLStyleElement
beforeEach(() => {
  sheet = document.head.appendChild(document.createElement('style'))
  sheet.textContent = labCss.replace(/\s+/g, ' ')
})
afterEach(() => {
  cleanup()
  sheet.remove()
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
