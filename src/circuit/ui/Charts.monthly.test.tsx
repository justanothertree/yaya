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

  /* a one-month strip is drawn whenever its month is not the race chart's — see the test after next */
  it('is not drawn when its one month is the month the race chart is on, whatever others logged', () => {
    state = board([log('ana', '2026-03-05'), log('bo', '2025-07-23'), log('bo', '2026-12-01')])
    render(<Charts viewGroup="g1" />)
    /* the race chart opens on the circuit's only month, so a strip of it would say nothing new */
    expect(screen.getAllByText('March 2026').length).toBeGreaterThan(0)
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

/**
 * A year the date field took wrongly (found in the third review). Neither chart may lose the log, and
 * both have to mean the same month by it: the race chart opened on a month cut out of the date by
 * `slice(0, 7)` that the strip below never drew, and named a two-digit year as the 1900s.
 */
describe('a mistyped year, in both charts', () => {
  /** the number in the middle of the first donut: the month's points, added up day by day */
  const donut = (container: HTMLElement) =>
    container.querySelector('svg[viewBox="0 0 72 72"] text')?.textContent

  it('is one month to the race chart and the strip when it has five digits', () => {
    state = board([log('ana', '2026-03-05'), log('ana', '20266-12-01')])
    const { container } = render(<Charts viewGroup="g1" />)
    /* the latest month the circuit logged, as it opens on when nothing was logged this month */
    expect(screen.getAllByText('December 20266').length).toBeGreaterThan(0)
    /* added up from the days, so it is 0 unless the chart is on the log's own month */
    expect(donut(container)).toBe('40')
    expect(strip()).toEqual([
      { label: 'Mar 2026', bars: 1 },
      { label: 'Dec 20266', bars: 1 },
    ])
  })

  /* as text "12026-03" comes before this month, so ▶ stayed open ten thousand years ahead */
  it('is later than this month when its year is longer, so ▶ stops there', () => {
    state = board([log('ana', '12026-03-05')])
    render(<Charts viewGroup="g1" />)
    expect(screen.getAllByText('March 12026').length).toBeGreaterThan(0)
    const next = screen.getByRole('button', { name: 'Next month' }) as HTMLButtonElement
    expect(next.disabled).toBe(true)
  })

  it('names a two-digit year as the date field does, and steps through its months', () => {
    state = board([log('ana', '0025-03-05')])
    render(<Charts viewGroup="g1" />)
    expect(screen.getAllByText('March 0025').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(screen.getAllByText('February 0025').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getAllByText('March 0025').length).toBeGreaterThan(0)
    expect(screen.queryAllByText(/19\d\d/)).toEqual([])
  })
})
