// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, DayLog, Person } from '../types'

/**
 * Charts → Monthly totals, drawn. Its months came from every log on the board while its bars came
 * from the circuit on view, so a circuit's strip carried other circuits' months as bare labels — and
 * whether the strip showed at all was asked of the same unscoped list.
 */
let state: CircuitState
vi.mock('../store', () => ({ useCircuit: () => state }))
const { Charts } = await import('./Charts')

const person = (id: string, group: string): Person => ({
  id,
  name: id,
  color: '#7c6af7',
  goal: 100,
  exercises: [{ id: 'quad', name: 'Quad Curl', unit: 'reps', mult: 1, col: 0, row: 0 }],
  colLabels: [],
  groupIds: [group],
})
const log = (personId: string, date: string): DayLog => ({
  id: `l-${personId}-${date}`,
  personId,
  date,
  entries: [{ eid: 'quad', val: 40 }],
})
const board = (logs: DayLog[]): CircuitState => ({
  people: [person('ana', 'g1'), person('bo', 'g2')],
  logs,
  movies: [],
  watchlist: [],
  groups: [
    { id: 'g1', name: 'Gym' },
    { id: 'g2', name: 'Runs' },
  ],
})

/** each column of the strip: its label, and how many bars stand over it */
function strip() {
  const columns = [...screen.getByText('Monthly totals').nextElementSibling!.children]
  return columns.map((c) => ({
    label: c.lastElementChild!.textContent,
    bars: c.firstElementChild!.children.length,
  }))
}

afterEach(cleanup)

describe('Monthly totals, for the circuit on view', () => {
  it('runs from its own first month to its last, an empty month drawn as an empty column', () => {
    state = board([
      log('ana', '2026-01-10'),
      log('ana', '2026-03-05'),
      log('bo', '2025-07-23'),
      log('bo', '2026-12-01'),
    ])
    render(<Charts viewGroup="g1" />)
    expect(strip()).toEqual([
      { label: 'Jan 2026', bars: 1 },
      { label: 'Feb', bars: 0 },
      { label: 'Mar', bars: 1 },
    ])
  })

  it('is not drawn for a circuit with one month of logs, whatever the others logged', () => {
    state = board([log('ana', '2026-03-05'), log('bo', '2025-07-23'), log('bo', '2026-12-01')])
    render(<Charts viewGroup="g1" />)
    expect(screen.queryByText('Monthly totals')).toBeNull()
  })

  /* found in review: the race chart above took its month from every circuit's logs, so a circuit
     whose only month was March opened on another circuit's December — and the strip below, hidden
     because "the race chart already shows that month", hid the circuit's only data with it */
  it('leaves a one-month circuit its month in the race chart above', () => {
    state = board([log('ana', '2026-03-05'), log('bo', '2025-07-23'), log('bo', '2026-12-01')])
    render(<Charts viewGroup="g1" />)
    expect(screen.getAllByText('March 2026').length).toBeGreaterThan(0)
    expect(screen.queryByText('December 2026')).toBeNull()
  })

  /* found in the second review: a month picked with ◀ outlives a change of circuit, since Charts is
     not remounted, so the race chart could be on a month the new circuit never logged while the
     strip hid itself for "showing the race chart's month" */
  it('keeps a one-month circuit’s month on screen after another month was picked', () => {
    state = board([log('ana', '2026-03-05'), log('bo', '2025-07-23'), log('bo', '2026-12-01')])
    const view = render(<Charts viewGroup="g2" />)
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    view.rerender(<Charts viewGroup="g1" />)
    const onScreen =
      screen.queryAllByText('March 2026').length + screen.queryAllByText(/^Mar/).length
    expect(onScreen).toBeGreaterThan(0)
  })

  it('runs across everybody’s months when no circuit is picked', () => {
    state = board([log('ana', '2026-01-10'), log('bo', '2025-11-23')])
    render(<Charts />)
    expect(strip()).toEqual([
      { label: 'Nov 2025', bars: 1 },
      { label: 'Dec', bars: 0 },
      { label: 'Jan 2026', bars: 1 },
    ])
  })
})
