// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Ctrl+Z in the Circuit, and only in the Circuit.
 *
 * With the canvas open on a desktop App keeps this component mounted on every page, and its
 * Ctrl+Z listener was on `window` for as long as it was mounted. So the same keypress that undid a
 * stroke in Paint also took back the last workout logged here — a write to the database, behind a
 * toast that said only "Undone".
 *
 * The store is a stand-in with something to undo and something to redo, so "nothing happened" is
 * the listener holding back and never the store having nothing to give.
 */
const { undo, redo, said } = vi.hoisted(() => ({
  undo: vi.fn(async () => undefined),
  redo: vi.fn(async () => undefined),
  said: vi.fn(),
}))
vi.mock('../circuit/store', () => ({
  useCircuit: () => ({ people: [], logs: [], movies: [], watchlist: [] }),
  useCircuitHistory: () => ({ canUndo: true, canRedo: true }),
  circuitStore: {
    getHistoryState: () => ({ canUndo: true, canRedo: true }),
    undo,
    redo,
    refresh: async () => undefined,
  },
}))
vi.mock('../circuit/connect', () => ({ connectCircuit: async () => undefined }))
vi.mock('../circuit/toast', () => ({ showToast: said }))
vi.mock('../dev/previewMember', () => ({ previewMember: false, PREVIEW_GROUPS: [] }))
vi.mock('../hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))
vi.mock('../circuit/ui/Board', () => ({ Board: () => null }))
vi.mock('../circuit/ui/Log', () => ({ Log: () => null }))
vi.mock('../circuit/ui/Feed', () => ({ Feed: () => null }))
vi.mock('../circuit/ui/Charts', () => ({ Charts: () => null }))
vi.mock('../circuit/ui/CircuitsPanel', () => ({ CircuitsPanel: () => null }))
vi.mock('../circuit/ui/BoardLoad', () => ({
  BoardLoad: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('../circuit/ui/Chat', () => ({ Chat: () => null }))
vi.mock('../circuit/ui/Toast', () => ({ Toast: () => null }))

const { Circuit } = await import('./Circuit')

/** Ctrl+Z pressed with nothing in particular focused, the way it arrives from a page */
const ctrlZ = (more: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, ...more })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.location.hash = ''
  window.scrollTo = () => undefined
  undo.mockClear()
  redo.mockClear()
  said.mockClear()
})
afterEach(cleanup)

describe('Ctrl+Z while the Circuit is the page you are on', () => {
  it('undoes the last thing done here and says so', () => {
    render(<Circuit isActiveTab />)
    ctrlZ()
    expect(undo).toHaveBeenCalledTimes(1)
    expect(redo).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith('Undone')
  })

  it('redoes with Shift held', () => {
    render(<Circuit isActiveTab />)
    ctrlZ({ shiftKey: true, key: 'Z' })
    expect(redo).toHaveBeenCalledTimes(1)
    expect(undo).not.toHaveBeenCalled()
  })

  /* a day somebody has typed in since is not undone, and the room shows one message at a time */
  it('leaves the last word to the store, which may say it was not', () => {
    render(<Circuit isActiveTab />)
    undo.mockImplementationOnce(async () => said('Not undone'))
    ctrlZ()
    expect(said.mock.lastCall).toEqual(['Not undone'])
    redo.mockImplementationOnce(async () => said('Not redone'))
    ctrlZ({ shiftKey: true, key: 'Z' })
    expect(said.mock.lastCall).toEqual(['Not redone'])
  })

  it('works on the canvas too, where the Circuit draws no buttons of its own', () => {
    render(<Circuit isActiveTab canvasMode />)
    ctrlZ()
    expect(undo).toHaveBeenCalledTimes(1)
  })

  it('leaves a Ctrl+Z that something else already answered', () => {
    render(<Circuit isActiveTab />)
    /* a room nearer the key than `window` took it, which is what preventDefault says */
    const taken = (e: Event) => e.preventDefault()
    document.body.addEventListener('keydown', taken)
    ctrlZ()
    document.body.removeEventListener('keydown', taken)
    expect(undo).not.toHaveBeenCalled()
    expect(said).not.toHaveBeenCalled()
  })
})

describe('Ctrl+Z with another room’s window on the Circuit’s own canvas', () => {
  /** a canvas window as CircuitCanvas draws one, with something inside it to press */
  const windowOf = (id: string) => {
    const win = document.createElement('div')
    win.setAttribute('data-czid', id)
    const inside = win.appendChild(document.createElement('span'))
    document.body.appendChild(win)
    return inside
  }
  /**
   * another room that takes every Ctrl+Z it hears, as the Instrument and Paint both did, until
   * InstrumentRoom.undo.test.tsx and PaintRoom.undo.test.tsx asked whose hands were on the keyboard
   */
  const taken = (e: Event) => e.preventDefault()
  afterEach(() => {
    document.querySelectorAll('[data-czid]').forEach((n) => n.remove())
    document.body.removeEventListener('keydown', taken)
  })

  it('leaves the key to that room after a press inside its window', () => {
    render(<Circuit isActiveTab canvasMode />)
    fireEvent.pointerDown(windowOf('paint'))
    /* true = nobody prevented it: the key reaches Paint exactly as it was pressed */
    expect(ctrlZ()).toBe(true)
    expect(undo).not.toHaveBeenCalled()
    expect(said).not.toHaveBeenCalled()
  })

  it('and when the key itself comes from inside that window', () => {
    render(<Circuit isActiveTab canvasMode />)
    const inPaint = windowOf('paint')
    expect(fireEvent.keyDown(inPaint, { key: 'z', ctrlKey: true })).toBe(true)
    expect(undo).not.toHaveBeenCalled()
  })

  it('undoes after a press in a window of its own, whatever another room did with the key', () => {
    render(<Circuit isActiveTab canvasMode />)
    /* the canvas draws no undo buttons, so a room that takes every Ctrl+Z must not take this */
    document.body.addEventListener('keydown', taken)
    fireEvent.pointerDown(windowOf('log'))
    ctrlZ()
    expect(undo).toHaveBeenCalledTimes(1)
  })

  it('follows the hands from one window to the other', () => {
    render(<Circuit isActiveTab canvasMode />)
    fireEvent.pointerDown(windowOf('paint'))
    ctrlZ()
    expect(undo).not.toHaveBeenCalled()
    fireEvent.pointerDown(windowOf('board'))
    ctrlZ()
    expect(undo).toHaveBeenCalledTimes(1)
  })
})

describe('Ctrl+Z on another page, with the Circuit only kept mounted for the canvas', () => {
  it('undoes nothing in the Circuit, and says nothing', () => {
    render(<Circuit isActiveTab={false} canvasMode />)
    ctrlZ()
    ctrlZ({ shiftKey: true })
    expect(undo).not.toHaveBeenCalled()
    expect(redo).not.toHaveBeenCalled()
    expect(said).not.toHaveBeenCalled()
  })

  it('stops when you leave the Circuit and starts again when you come back', () => {
    const view = render(<Circuit isActiveTab canvasMode />)
    view.rerender(<Circuit isActiveTab={false} canvasMode />)
    ctrlZ()
    expect(undo).not.toHaveBeenCalled()
    view.rerender(<Circuit isActiveTab canvasMode />)
    ctrlZ()
    expect(undo).toHaveBeenCalledTimes(1)
  })
})
