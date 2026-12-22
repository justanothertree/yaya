// @vitest-environment happy-dom
/**
 * 💡 Hint filling the LAST cell is a solve. Only a written digit used to ask whether the grid was
 * finished, so when a hint filled the last empty cell the grid sat full and right with the clock
 * still running, nothing recorded (no solved count, no best, no Today's time, no link to share),
 * Hint still pressable and the line still a hint's — and the only way out was to erase a digit and
 * write it again.
 *
 * The toy and its rules are the real ones; only the clock is faked. The record kept before the
 * game is NOT the empty one, so "recorded" means added to what was there: three solved already, a
 * best at this level that this solve does not beat, and yesterday's Today time.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { daySeed } from './bricks'
import { SudokuDemo } from './SudokuDemo'
import { PENALTY, SUDOKU_KEY, make } from './sudoku'

const NOW = new Date(2026, 11, 22, 15, 0, 0)
const before = {
  level: 'gentle',
  theme: 'mint',
  clashes: false,
  best: { steady: 25 * 60, gentle: 9 * 60 },
  today: { day: daySeed(new Date(2026, 11, 21, 15)), seconds: 11 * 60 },
  solved: 3,
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  localStorage.clear()
  localStorage.setItem(SUDOKU_KEY, JSON.stringify(before))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const cells = () => [...document.querySelectorAll('.su-cell')]
const empty = () => cells().filter((c) => /: empty/.test(c.getAttribute('aria-label') ?? ''))
const hintButton = () => screen.getByRole('button', { name: /Hint/ }) as HTMLButtonElement
const line = () => document.querySelector('.mc-line')?.textContent ?? ''
const clock = () => document.querySelector('.su-hud .dice-score strong')?.textContent ?? ''
const stored = () => JSON.parse(localStorage.getItem(SUDOKU_KEY) ?? 'null')
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

describe("Sudoku — a hint that fills the last cell finishes today's puzzle", () => {
  it('stops the clock, records the solve and says so, counting every hint', () => {
    render(<SudokuDemo />)
    const { answer } = make('steady', daySeed(NOW))
    // one digit by hand starts the clock; then 100 s of thinking
    const first = cells().indexOf(empty()[0])
    fireEvent.click(cells()[first])
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Write ${answer[first]},`) }))
    act(() => void vi.advanceTimersByTime(100_000))
    // and the rest by hints, the last one included
    let hints = 0
    while (empty().length && hints < 81) {
      fireEvent.click(hintButton())
      hints++
    }
    expect(empty()).toHaveLength(0)
    expect(hints).toBeGreaterThan(1)

    const secs = 100 + hints * PENALTY
    expect(line()).toBe(`🏆 Solved in ${fmt(secs)}. Your best is 25:00.`)
    expect(hintButton().disabled).toBe(true)
    expect(stored()).toEqual({
      ...before,
      solved: 4,
      today: { day: daySeed(NOW), seconds: secs },
    })
    expect(screen.getByRole('button', { name: /Copy my time/ })).toBeTruthy()
    // the clock has stopped where the record says
    expect(clock()).toBe(fmt(secs))
    act(() => void vi.advanceTimersByTime(10_000))
    expect(clock()).toBe(fmt(secs))
  })

  it('and the last digit written by hand still finishes it, as it always did', () => {
    render(<SudokuDemo />)
    const { answer } = make('steady', daySeed(NOW))
    let hints = 0
    while (empty().length > 1 && hints < 81) {
      fireEvent.click(hintButton())
      hints++
    }
    const last = cells().indexOf(empty()[0])
    fireEvent.click(cells()[last])
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Write ${answer[last]},`) }))
    const secs = hints * PENALTY
    expect(line()).toBe(`🏆 Solved in ${fmt(secs)}. Your best is 25:00.`)
    expect(stored()).toEqual({ ...before, solved: 4, today: { day: daySeed(NOW), seconds: secs } })
    expect(hintButton().disabled).toBe(true)
  })

  it('records the same when the hint ends a game nobody wrote a digit in', () => {
    render(<SudokuDemo />)
    let hints = 0
    while (empty().length && hints < 81) {
      fireEvent.click(hintButton())
      hints++
    }
    const secs = hints * PENALTY
    expect(stored().solved).toBe(4)
    expect(stored().today).toEqual({ day: daySeed(NOW), seconds: secs })
    expect(line()).toMatch(/^🏆 Solved in /)
    expect(clock()).toBe(fmt(secs))
  })
})
