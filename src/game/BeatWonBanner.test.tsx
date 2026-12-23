// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BeatWonBanner } from './BeatWonBanner'

/**
 * Tell them, after a run that beat the score you came for (OPEN-DECISIONS §33, item 4).
 *
 * ⚠️ A SECOND PRESS WHILE THE FIRST WAS OUT SENT A SECOND MESSAGE, and a failure invites exactly
 * that press. The banner was lifted out of manager.tsx so this could be asked.
 */
const WON = { mine: 31, theirs: 24, who: 'Ada' }
afterEach(cleanup)

function deferred() {
  let resolve!: (v: string | null) => void
  const p = new Promise<string | null>((r) => (resolve = r))
  return { p, resolve }
}

describe('BeatWonBanner', () => {
  it('sends once however many times it is pressed while the first is out', async () => {
    const d = deferred()
    const tell = vi.fn(() => d.p)
    render(<BeatWonBanner won={WON} tell={tell} onDismiss={() => {}} />)
    const button = screen.getByRole('button', { name: 'Tell them' })
    /* three presses before any render can disable it */
    act(() => {
      fireEvent.click(button)
      fireEvent.click(button)
      fireEvent.click(button)
    })
    expect(tell).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Sending…' })).toHaveProperty('disabled', true)

    await act(async () => d.resolve(null))
    expect(screen.getByText(/told them ✓/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Tell them|Sending/ })).toBe(null)
  })

  it('a send that did not go says why, and can be pressed again', async () => {
    const tell = vi
      .fn<(w: typeof WON) => Promise<string | null>>()
      .mockResolvedValueOnce('Couldn’t send that.')
      .mockResolvedValueOnce(null)
    render(<BeatWonBanner won={WON} tell={tell} onDismiss={() => {}} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tell them' })))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t send that.')
    expect(screen.queryByText(/told them/)).toBe(null)

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tell them' })))
    expect(tell).toHaveBeenCalledTimes(2)
    expect(tell).toHaveBeenLastCalledWith(WON)
    expect(screen.queryByRole('alert')).toBe(null)
    expect(screen.getByText(/told them ✓/)).toBeTruthy()
  })

  it('a send that throws is said like one that failed, and the button comes back', async () => {
    const tell = vi.fn(() => Promise.reject(new Error('offline')))
    render(<BeatWonBanner won={WON} tell={tell} onDismiss={() => {}} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tell them' })))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t send that.')
    expect(screen.getByRole('button', { name: 'Tell them' })).toHaveProperty('disabled', false)
  })

  it('dismisses', () => {
    const onDismiss = vi.fn()
    render(<BeatWonBanner won={WON} tell={() => Promise.resolve(null)} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
