// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitGroup, CircuitState } from '../circuit/types'

/**
 * Ratings shares the Circuit's circuit choice, so it follows the Circuit's rule for showing it
 * (OPEN-DECISIONS §30f): the 👥 picker from ONE circuit up, and a line saying which circuit Reviews
 * is showing.
 *
 * It waited for two after the Circuit stopped doing so. A member with one circuit could pick it in
 * the Circuit and then find Reviews here narrowed to it, with no picker to undo it and nothing on
 * screen saying it was on.
 *
 * Every pane is a stand-in that says which circuit it was HANDED, so the line is checked against
 * what is drawn under it rather than against the value the line was made from.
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
vi.mock('../circuit/ui/Movies', () => ({
  Movies: ({ viewGroup }: Pane) => <p data-testid="pane">{drawn('reviews', viewGroup)}</p>,
}))
/* the pool takes no circuit at all: it is scoped by its own audience */
vi.mock('../circuit/ui/Watchlist', () => ({
  Watchlist: () => <p data-testid="pane">the pool</p>,
}))
/* the Circuit's own panes, for the one test that has both rooms open */
vi.mock('../circuit/ui/Board', () => ({
  Board: ({ viewGroup }: Pane) => <p data-testid="pane">{drawn('board', viewGroup)}</p>,
}))
vi.mock('../circuit/ui/Log', () => ({
  Log: ({ viewGroup }: Pane) => <p data-testid="pane">{drawn('log', viewGroup)}</p>,
}))
vi.mock('../circuit/ui/Feed', () => ({ Feed: () => null }))
vi.mock('../circuit/ui/Charts', () => ({ Charts: () => null }))
vi.mock('../circuit/ui/CircuitsPanel', () => ({ CircuitsPanel: () => null }))
vi.mock('../circuit/ui/BoardLoad', () => ({
  BoardLoad: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('../circuit/ui/Chat', () => ({ Chat: () => null }))
vi.mock('../circuit/ui/Toast', () => ({ Toast: () => null }))

const { Ratings } = await import('./Ratings')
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
const line = (room: HTMLElement = document.body) =>
  within(room).queryByText('Showing')?.closest('p')?.textContent ?? null
const picker = (room: HTMLElement = document.body) =>
  within(room).getByRole('combobox', { name: 'Which circuit to show' })
const choices = () =>
  within(picker())
    .getAllByRole('option')
    .map((o) => o.textContent)
const pane = (room: HTMLElement = document.body) => within(room).getByTestId('pane').textContent
const pick = (id: string, room?: HTMLElement) =>
  fireEvent.change(picker(room), { target: { value: id } })
const tab = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.location.hash = ''
  window.scrollTo = () => undefined
  board.now = inCircuits()
})
afterEach(cleanup)

it('with no circuits shows neither, as the Circuit does', () => {
  render(<Ratings authed />)
  expect(screen.queryAllByRole('combobox')).toEqual([])
  expect(line()).toBeNull()
  expect(pane()).toBe('reviews of every circuit')
})

describe('with one circuit, on Reviews', () => {
  it('offers the picker and says All circuits, which is what is drawn', () => {
    board.now = inCircuits(CREW)
    render(<Ratings authed />)
    expect(choices()).toEqual(['All circuits', 'The Crew'])
    expect(line()).toBe('Showing All circuits')
    expect(pane()).toBe('reviews of every circuit')
    /* under the heading and above the tabs */
    const heading = screen.getByRole('heading', { name: 'Ratings' })
    const said = screen.getByText('Showing').closest('p')!
    const firstTab = screen.getByRole('button', { name: '📝 Reviews' })
    expect(heading.compareDocumentPosition(said) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(said.compareDocumentPosition(firstTab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('changes the line with the reviews when a circuit is chosen, and back', () => {
    board.now = inCircuits(CREW)
    render(<Ratings authed />)
    pick('g1')
    expect(line()).toBe('Showing The Crew')
    expect(pane()).toBe('reviews of g1')
    pick('')
    expect(line()).toBe('Showing All circuits')
    expect(pane()).toBe('reviews of every circuit')
  })

  /* the finding itself: a choice made in the Circuit is said here, and can be undone here */
  it('says a circuit chosen in the Circuit, and offers the way back', () => {
    localStorage.setItem('circuit_view_group', 'g1')
    board.now = inCircuits(CREW)
    render(<Ratings authed />)
    expect(line()).toBe('Showing The Crew')
    expect(pane()).toBe('reviews of g1')
    pick('')
    expect(pane()).toBe('reviews of every circuit')
    expect(localStorage.getItem('circuit_view_group')).toBe('')
  })
})

it('with two circuits offers both, as it always did, and names the view', () => {
  localStorage.setItem('circuit_view_group', 'g2')
  board.now = inCircuits(CREW, FAMILY)
  render(<Ratings authed />)
  expect(choices()).toEqual(['All circuits', 'The Crew', 'Family'])
  expect(line()).toBe('Showing Family')
  expect(pane()).toBe('reviews of g2')
})

/* the pool has its own audience, so a circuit control there would visibly do nothing — it stays
   on the title line (Gemini read it vanishing as a fault) and is switched off, saying why */
it('keeps the picker on the Pool, switched off, and says why where a phone can read it', () => {
  localStorage.setItem('circuit_view_group', 'g1')
  board.now = inCircuits(CREW)
  render(<Ratings authed />)
  tab('🎲 Pool')
  expect(pane()).toBe('the pool')
  const off = picker() as HTMLSelectElement
  expect(off.disabled).toBe(true)
  expect(off.value).toBe('g1')
  /* no "Showing The Crew" over a pool that is not The Crew's */
  expect(line()).toBeNull()
  const why = document.getElementById(off.getAttribute('aria-describedby') ?? '')
  expect(why?.textContent).toBe('Pools aren’t sorted by circuit — each one has its own people.')
  /* and coming back to Reviews finds the choice where it was left, and the picker live */
  tab('📝 Reviews')
  expect(line()).toBe('Showing The Crew')
  expect((picker() as HTMLSelectElement).disabled).toBe(false)
})

/**
 * With the canvas on, the Circuit stays mounted on every page and Ratings can be a window beside
 * its Board. Each room used to read the choice once, on mount, so a circuit picked in one was not
 * the circuit the other was showing.
 */
it('keeps the Circuit and Ratings on the same circuit while both are open', () => {
  board.now = inCircuits(CREW, FAMILY)
  render(
    <>
      <div data-testid="circuit-room">
        <Circuit authed />
      </div>
      <div data-testid="ratings-room">
        <Ratings authed />
      </div>
    </>,
  )
  const circuit = screen.getByTestId('circuit-room')
  const ratings = screen.getByTestId('ratings-room')
  pick('g2', ratings)
  expect(line(circuit)).toBe('Showing Family')
  expect(pane(circuit)).toBe('log of g2')
  pick('g1', circuit)
  expect(line(ratings)).toBe('Showing The Crew')
  expect(pane(ratings)).toBe('reviews of g1')
  pick('', circuit)
  expect(line(ratings)).toBe('Showing All circuits')
  expect(pane(ratings)).toBe('reviews of every circuit')
})
