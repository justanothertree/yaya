// @vitest-environment happy-dom
import { lazy } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DidNotLoad, ShellPiece } from './ShellPiece'

/**
 * A shell piece that never arrives costs only itself: the page beside it stays, and a dialog that
 * somebody asked for says so rather than doing nothing.
 */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/* a chunk that is not there any more, as a deploy leaves one for a tab that is still open */
const Gone = lazy(() => Promise.reject(new Error('Failed to fetch dynamically imported module')))

describe('ShellPiece', () => {
  it('shows what arrives', async () => {
    const Dock = lazy(() => Promise.resolve({ default: () => <p>the dock</p> }))
    render(
      <ShellPiece>
        <Dock />
      </ShellPiece>,
    )
    expect(await screen.findByText('the dock')).toBeTruthy()
  })

  it('keeps the rest of the page when a piece fails to arrive', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <main>
        <p>the room</p>
        <ShellPiece>
          <Gone />
        </ShellPiece>
      </main>,
    )
    /* inside act, so React has retried the rejected load and thrown before anything is read */
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(console.error).toHaveBeenCalled()
    expect(screen.getByText('the room')).toBeTruthy()
    expect(document.querySelector('main')?.textContent).toBe('the room')
  })

  it('tells somebody who asked for a dialog that it did not load, with a way out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const close = vi.fn()
    render(
      <ShellPiece failed={<DidNotLoad onClose={close} />}>
        <Gone />
      </ShellPiece>,
    )
    expect((await screen.findByRole('alert')).textContent).toMatch(/didn’t load/)
    screen.getByRole('button', { name: 'Close' }).click()
    expect(close).toHaveBeenCalledTimes(1)
  })
})
