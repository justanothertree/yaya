// @vitest-environment happy-dom
/**
 * The end-of-game line and the record, from the SECOND game of a visit on. CanvasStage calls a
 * toy's `make` once, on mount, so the frame loop Towers hands it lives for the whole visit — and it
 * called the game-over handler of the render that made it. That handler measured "a new best" against
 * the record AS IT WAS AT MOUNT, and kept Today's field under the day the page was opened: the second
 * game of a visit said "— a new best here!" about a tie, with Best here beside it saying otherwise,
 * and a field built after midnight was kept under the day before, so its Best here read 0 after a
 * real result.
 *
 * The toy, its rules and CanvasStage are the real ones. The canvas draws into a stub (happy-dom has
 * no 2D context, and CanvasStage does nothing without one) and the clock — rAF included — is faked.
 * No towers are built, so the field is overrun after the same few waves every time, and the record
 * kept before the visit is NOT the empty one: other fields have bests, the look is Snow at Double
 * speed, and Today's slot holds another day.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { daySeed } from './bricks'
import { TowersDemo } from './TowersDemo'
import { TOWERS_KEY } from './towers'

const realGetContext = HTMLCanvasElement.prototype.getContext
const keep = (saved: object) => localStorage.setItem(TOWERS_KEY, JSON.stringify(saved))
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    const ctx: Record<string | symbol, unknown> = { canvas: this }
    return new Proxy(ctx, {
      get: (o, k) => (k in o ? o[k] : () => undefined),
      set: (o, k, v) => ((o[k] = v), true),
    })
  } as unknown as typeof HTMLCanvasElement.prototype.getContext
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  HTMLCanvasElement.prototype.getContext = realGetContext
})

const line = () => document.querySelector('.mc-line')?.textContent ?? ''
const bestHere = () =>
  Number(
    [...document.querySelectorAll('.dice-score')]
      .find((d) => d.textContent?.startsWith('Best here'))
      ?.querySelector('strong')?.textContent,
  )
const stored = () => JSON.parse(localStorage.getItem(TOWERS_KEY) ?? 'null')
/** ▶ Start with no towers and let the field be overrun; the waves the line says were held */
function play() {
  fireEvent.click(screen.getByRole('button', { name: /▶ Start/ }))
  for (let s = 0; s < 900 && !/overrun/.test(line()); s++)
    act(() => void vi.advanceTimersByTime(500))
  const held = /You held (\d+) wave/.exec(line())
  expect(held).not.toBeNull()
  return Number(held![1])
}

describe('Towers — the record a game is measured against is the one kept now', () => {
  it('a second game in one visit that only ties the best does not call it a new best', () => {
    const yesterday = { day: daySeed(new Date(2026, 11, 21, 12)), waves: 7 }
    keep({
      map: 'zigzag',
      theme: 'snow',
      fast: true,
      best: { meadow: 9, river: 4 },
      today: yesterday,
    })
    render(<TowersDemo />)
    const first = play()
    expect(first).toBeGreaterThan(0)
    expect(line()).toMatch(/ — a new best here!$/)
    expect(bestHere()).toBe(first)

    fireEvent.click(screen.getByRole('button', { name: /Play again/ }))
    const second = play()
    // nothing is built, so the field falls the same way: a tie, which is not a new best
    expect(second).toBe(first)
    expect(line()).toMatch(new RegExp(`; your best here is ${bestHere()}\\.$`))
    expect(stored()).toEqual({
      map: 'zigzag',
      theme: 'snow',
      fast: true,
      best: { meadow: 9, river: 4, zigzag: first },
      today: yesterday,
    })
  })

  it("keeps Today's field under the day of the field that was held", () => {
    vi.setSystemTime(new Date(2026, 11, 22, 23, 58))
    keep({ map: 'today', theme: 'desert', fast: true, best: { meadow: 9 }, today: null })
    render(<TowersDemo />)
    act(() => void vi.setSystemTime(new Date(2026, 11, 23, 0, 5)))
    // any render after midnight builds the new day's field; ↻ New game then plays it
    fireEvent.click(screen.getByRole('button', { name: 'Double speed' }))
    fireEvent.click(screen.getByRole('button', { name: 'Double speed' }))
    fireEvent.click(screen.getByRole('button', { name: /New game/ }))
    const waves = play()
    expect(stored().today).toEqual({ day: daySeed(new Date(2026, 11, 23, 12)), waves })
    expect(bestHere()).toBe(waves)
  })

  it("and a game on the old day's field that ends past midnight is kept under the old day", () => {
    const before = { day: daySeed(new Date(2026, 11, 22, 12)), waves: 1 }
    vi.setSystemTime(new Date(2026, 11, 22, 23, 59, 45))
    keep({ map: 'today', theme: 'desert', fast: true, best: { river: 3 }, today: before })
    render(<TowersDemo />)
    const waves = play()
    expect(new Date().getDate()).toBe(23)
    expect(waves).toBeGreaterThan(before.waves)
    expect(stored().today).toEqual({ day: before.day, waves })
  })
})
