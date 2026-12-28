// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Opening a log from the Feed or the Board, and where the focus is afterwards.
 *
 * The pane is keyed on the tab, so the button that asked for the log is unmounted by the answer.
 * Focus on a removed button falls to <body>, and the next Tab starts from the top of the page —
 * which mattered the moment the Feed's names became real buttons a keyboard can reach.
 *
 * The Feed here is a stand-in with the two things a person can press: a name, which is a button
 * and holds the focus, and a card's body, which is not and does not.
 */
vi.mock('../circuit/store', () => ({
  useCircuit: () => ({ people: [], logs: [], movies: [], watchlist: [] }),
  useCircuitHistory: () => ({ canUndo: false, canRedo: false }),
  circuitStore: {
    getHistoryState: () => ({ canUndo: false, canRedo: false }),
    undo: async () => undefined,
    redo: async () => undefined,
    refresh: async () => undefined,
  },
}))
vi.mock('../circuit/connect', () => ({ connectCircuit: async () => undefined }))
vi.mock('../circuit/toast', () => ({ showToast: () => undefined }))
vi.mock('../dev/previewMember', () => ({ previewMember: false, PREVIEW_GROUPS: [] }))
vi.mock('../hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))
vi.mock('../circuit/ui/Board', () => ({ Board: () => null }))
vi.mock('../circuit/ui/Log', () => ({ Log: () => <p>the log</p> }))
vi.mock('../circuit/ui/Feed', () => ({
  Feed: ({ onOpenLog }: { onOpenLog: (personId: string, date: string) => void }) => (
    <div data-testid="card" onClick={() => onOpenLog('p1', '2026-12-01')}>
      <button
        onClick={(e) => {
          e.stopPropagation()
          onOpenLog('p1', '2026-12-01')
        }}
      >
        Ada
      </button>
    </div>
  ),
}))
vi.mock('../circuit/ui/Charts', () => ({ Charts: () => null }))
vi.mock('../circuit/ui/CircuitsPanel', () => ({ CircuitsPanel: () => null }))
vi.mock('../circuit/ui/BoardLoad', () => ({
  BoardLoad: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('../circuit/ui/Chat', () => ({ Chat: () => null }))
vi.mock('../circuit/ui/Toast', () => ({ Toast: () => null }))

const { Circuit } = await import('./Circuit')

const tab = (name: RegExp) => screen.getByRole('button', { name })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.location.hash = ''
  window.scrollTo = () => undefined
})
afterEach(cleanup)

describe('opening a log from the Feed', () => {
  it('a name pressed from the keyboard leaves you on the Log tab, not on the page', () => {
    render(<Circuit isActiveTab />)
    fireEvent.click(tab(/Feed$/))
    const name = screen.getByRole('button', { name: 'Ada' })
    name.focus()
    expect(document.activeElement).toBe(name)
    fireEvent.click(name)

    expect(screen.getByText('the log')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ada' })).toBeNull()
    expect(tab(/Log$/).getAttribute('aria-pressed')).toBe('true')
    expect(document.activeElement).toBe(tab(/Log$/))
  })

  it('a press on a card’s body opens the log and moves nobody’s focus', () => {
    render(<Circuit isActiveTab />)
    fireEvent.click(tab(/Feed$/))
    fireEvent.click(screen.getByTestId('card'))

    expect(screen.getByText('the log')).toBeTruthy()
    expect(document.activeElement).toBe(document.body)
  })
})
