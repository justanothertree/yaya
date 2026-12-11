// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitGroup, CircuitState } from '../circuit/types'

/**
 * Which circuit you are looking at, said under the Circuit's heading (OPEN-DECISIONS §30f).
 *
 * The heading is always "The Circuit", the 👥 picker waited for TWO circuits, and with one the view
 * is "All circuits" — which for a new member includes Evan's public board beside their own. So
 * somebody with one circuit could neither tell which board they were looking at nor narrow it to
 * theirs. The owner's answer (4 Dec): always name it, and offer the picker from one circuit up,
 * leaving the default where it was because Ratings shares it.
 *
 * Every pane is a stand-in that says which circuit it was HANDED, so the line on screen is checked
 * against what is drawn under it rather than against the value the line was made from.
 */
const { board } = vi.hoisted(() => ({
  board: { now: { people: [], logs: [], movies: [], watchlist: [] } as CircuitState },
}))
vi.mock('../circuit/store', () => ({
  useCircuit: () => board.now,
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
/* the dev harness hands out stand-in circuits of its own when the flag is set; not here */
vi.mock('../dev/previewMember', () => ({ previewMember: false, PREVIEW_GROUPS: [] }))
/* the strip's fade asks for layout, which is not this file's subject */
vi.mock('../hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))
type Pane = { viewGroup?: string }
const drawn = (what: string, viewGroup = '') => `${what} of ${viewGroup || 'every circuit'}`
vi.mock('../circuit/ui/Board', () => ({
  Board: ({ viewGroup }: Pane) => <p data-testid="pane">{drawn('board', viewGroup)}</p>,
}))
vi.mock('../circuit/ui/Log', () => ({
  Log: ({ viewGroup }: Pane) => <p data-testid="pane">{drawn('log', viewGroup)}</p>,
}))
vi.mock('../circuit/ui/Feed', () => ({
  Feed: ({ viewGroup }: Pane) => <p data-testid="pane">{drawn('feed', viewGroup)}</p>,
}))
vi.mock('../circuit/ui/Charts', () => ({
  Charts: ({ viewGroup }: Pane) => <p data-testid="pane">{drawn('charts', viewGroup)}</p>,
}))
vi.mock('../circuit/ui/CircuitsPanel', () => ({
  CircuitsPanel: () => <p data-testid="pane">your circuits</p>,
}))
vi.mock('../circuit/ui/BoardLoad', () => ({
  BoardLoad: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('../circuit/ui/Chat', () => ({ Chat: () => null }))
vi.mock('../circuit/ui/Toast', () => ({ Toast: () => null }))

const { Circuit } = await import('./Circuit')

const CREW: CircuitGroup = { id: 'g1', name: 'The Crew' }
const FAMILY: CircuitGroup = { id: 'g2', name: 'Family' }
/** the board once the server has said which circuits you are in */
const inCircuits = (...groups: CircuitGroup[]): CircuitState => ({
  people: [],
  logs: [],
  movies: [],
  watchlist: [],
  groups,
  groupsLoaded: true,
})

/** the line under the heading, as read off the page */
const line = () => screen.queryByText('Showing')?.closest('p')?.textContent ?? null
const picker = () => screen.getByRole('combobox', { name: 'Which circuit to show' })
const choices = () =>
  within(picker())
    .getAllByRole('option')
    .map((o) => o.textContent)
const pane = () => screen.getByTestId('pane').textContent
const pick = (id: string) => fireEvent.change(picker(), { target: { value: id } })
const tab = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.location.hash = ''
  window.scrollTo = () => undefined
  board.now = inCircuits()
})
afterEach(cleanup)

describe('with no circuits nothing new appears, because something already says what this is', () => {
  it('signed in: no picker and no line, and the notice that says it is somebody else’s', () => {
    render(<Circuit authed />)
    expect(screen.getByText(/You’re not in a circuit yet/)).toBeTruthy()
    expect(screen.queryAllByRole('combobox')).toEqual([])
    expect(line()).toBeNull()
  })

  it('signed out: no picker and no line, and the banner that says whose board it is', () => {
    board.now = { people: [], logs: [], movies: [], watchlist: [] }
    render(<Circuit />)
    expect(screen.getByText('You’re exploring Evan’s Circuit.')).toBeTruthy()
    expect(screen.queryAllByRole('combobox')).toEqual([])
    expect(line()).toBeNull()
  })
})

describe('with one circuit', () => {
  it('offers the picker, with that circuit and All circuits to choose from', () => {
    board.now = inCircuits(CREW)
    render(<Circuit authed />)
    expect(choices()).toEqual(['All circuits', 'The Crew'])
  })

  /* the default is the one the owner kept: Ratings reads the same choice */
  it('says All circuits under the heading, which is what is drawn', () => {
    board.now = inCircuits(CREW)
    render(<Circuit authed />)
    expect(line()).toBe('Showing All circuits')
    expect(pane()).toBe('log of every circuit')
    /* under the heading and above the tabs, not somewhere further down the page */
    const heading = screen.getByRole('heading', { name: 'The Circuit' })
    const said = screen.getByText('Showing').closest('p')!
    const firstTab = screen.getByRole('button', { name: '🏆 Board' })
    expect(heading.compareDocumentPosition(said) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(said.compareDocumentPosition(firstTab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('with two circuits', () => {
  it('offers the same choices it always did, and names the view as well', () => {
    board.now = inCircuits(CREW, FAMILY)
    render(<Circuit authed />)
    expect(choices()).toEqual(['All circuits', 'The Crew', 'Family'])
    expect(line()).toBe('Showing All circuits')
  })

  it('names the circuit chosen on an earlier visit', () => {
    localStorage.setItem('circuit_view_group', 'g2')
    board.now = inCircuits(CREW, FAMILY)
    render(<Circuit authed />)
    expect(line()).toBe('Showing Family')
    expect(pane()).toBe('log of g2')
  })
})

describe('switching circuits', () => {
  it('changes the line with the panes, on every tab, and keeps the choice for Ratings', () => {
    board.now = inCircuits(CREW)
    render(<Circuit authed />)
    pick('g1')
    expect(line()).toBe('Showing The Crew')
    expect(pane()).toBe('log of g1')
    expect(localStorage.getItem('circuit_view_group')).toBe('g1')
    for (const [name, what] of [
      ['🏆 Board', 'board of g1'],
      ['📋 Feed', 'feed of g1'],
      ['📊 Charts', 'charts of g1'],
      ['👥 Circuits', 'your circuits'],
    ]) {
      tab(name)
      expect(pane()).toBe(what)
      expect(line()).toBe('Showing The Crew')
    }
    pick('')
    expect(line()).toBe('Showing All circuits')
    tab('🏆 Board')
    expect(pane()).toBe('board of every circuit')
  })
})

/* a circuit's name has no length limit, and a select clips: the line is where all of it is read */
it('says a long name in full, in words rather than only in a tooltip', () => {
  const name = 'The Tuesday and Thursday Evening Run Club'.repeat(3).replace(/ /g, '')
  board.now = inCircuits({ id: 'g1', name })
  localStorage.setItem('circuit_view_group', 'g1')
  render(<Circuit authed />)
  expect(line()).toBe(`Showing ${name}`)
})

/**
 * The canvas has no heading; its toolbar carries the picker instead, and was handed one only when
 * the VIEW changed. A board that had not loaded on mount had no circuits, so it handed over none,
 * and the circuits arriving with "All circuits" still chosen changed no view — so the toolbar never
 * got a picker at all until something else moved.
 */
it('gives the canvas’s toolbar the picker once the circuits arrive', () => {
  const handed = vi.fn<(panes: unknown[], toolbar: ReactNode | null) => void>()
  board.now = { people: [], logs: [], movies: [], watchlist: [] }
  const view = render(<Circuit authed canvasMode onCanvasPanesChange={handed} />)
  expect(handed.mock.lastCall?.[1]).toBeNull()
  board.now = inCircuits(CREW)
  view.rerender(<Circuit authed canvasMode onCanvasPanesChange={handed} />)
  const toolbar = handed.mock.lastCall?.[1]
  expect(toolbar).toBeTruthy()
  cleanup()
  render(<>{toolbar}</>)
  expect(choices()).toEqual(['All circuits', 'The Crew'])
})
