// @vitest-environment happy-dom
/**
 * 🤖 Computer guesses, pressed twice. The computer cracks a code a guess at a time on a chain of
 * timeouts, and the press stays on screen until its first guess lands 600 ms later — so a
 * double-click, or Enter pressed twice, starts two chains. Only one handle was kept, so New code,
 * Practice, Today's code and leaving the page each stopped ONE of them, and the other went on
 * writing the robot's guesses into whatever game came next: a practice board with four guesses
 * nobody made, its code shown, and "The computer cracked your code in 4."
 *
 * The cases ask what a person would see — the next game's own board and line — and, for leaving,
 * whether anything is left to fire at all. The toy and its rules are the real ones; only the clock
 * is faked.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CodebreakerDemo } from './CodebreakerDemo'

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const board = () =>
  [...document.querySelectorAll('.cb-board > li')].map((li) => li.getAttribute('aria-label') ?? '')
/** the guesses on the board — a draft row reads "Guess N: …" too, but carries no " — " mark */
const guesses = () => board().filter((r) => /^Guess \d+: .* — /.test(r))
const shown = () => board().some((r) => r.startsWith('The code:'))
const line = () => document.querySelector('.mc-line')?.textContent ?? ''

/** hide a code that repeats a colour (orange twice), then press Let it guess `presses` times */
function letItGuess(presses: number) {
  const view = render(<CodebreakerDemo />)
  fireEvent.click(screen.getByRole('button', { name: /Computer guesses/ }))
  for (const c of ['orange', 'violet', 'orange', 'blue'])
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${c} \\(key`) }))
  for (let k = 0; k < presses; k++) {
    fireEvent.click(screen.getByRole('button', { name: /Let it guess/ }))
    act(() => void vi.advanceTimersByTime(120))
  }
  // still inside the first guess's 600 ms: nothing has landed yet
  act(() => void vi.advanceTimersByTime(180))
  expect(guesses()).toHaveLength(0)
  return view
}

describe('Codebreaker — the computer guessing, pressed twice', () => {
  for (const [press, then, says] of [
    ['↻ New code', /New code/, 'Make a code for the computer to crack, then let it guess.'],
    ['Practice', /^Practice$/, 'A new code. Find it.'],
    ['Today’s code', /Today’s code/, "Today's code — the same for everyone. Ten guesses."],
  ] as const)
    it(`leaves ${press}'s new game alone`, () => {
      letItGuess(2)
      fireEvent.click(screen.getByRole('button', { name: then }))
      act(() => void vi.advanceTimersByTime(20_000))
      expect(guesses()).toEqual([])
      expect(shown()).toBe(false)
      expect(line()).toBe(says)
    })

  it('leaves nothing behind when the page goes', () => {
    const view = letItGuess(2)
    view.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('still cracks the code once, and says so in the number of guesses on the board', () => {
    letItGuess(2)
    act(() => void vi.advanceTimersByTime(20_000))
    const n = guesses().length
    expect(n).toBeGreaterThan(0)
    expect(line()).toBe(`The computer cracked your code in ${n}.`)
    // the last guess on the board is the code hidden
    expect(guesses()[n - 1]).toMatch(/^Guess \d+: orange, violet, orange, blue — 4 in the right/)
  })
})
