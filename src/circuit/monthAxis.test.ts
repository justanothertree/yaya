import { describe, expect, it } from 'vitest'
import { monthAxis, monthsBetween } from './dates'

/**
 * The months along Charts → Monthly totals. It listed only the months that held a log, and named each
 * one with its year cut off. The data runs from July 2025, so the strip read "July … December" twice
 * with nothing to tell the two apart, and a month nobody logged (March 2026, on Evan's own board)
 * vanished: February sat against April as if they were neighbours.
 *
 * ⚠️ EVERY EXPECTATION HERE IS THE CALENDAR'S, typed out or built through `Date.UTC`, which shares
 * no arithmetic with the counting under test. The dates are the 31st and the 28th on purpose: a
 * version that walks months with `setMonth` from a log's own day skips the month after a 31st.
 */

/** the calendar's short month names, typed out rather than asked of the code under test */
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `count` months from a UTC year and month (0-based), as YYYY-MM — Date.UTC carries the year */
function calendar(year: number, month0: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(year, month0 + i, 1)).toISOString().slice(0, 7),
  )
}

/**
 * Read a strip of labels the way a person reads an axis: a label naming a year sets it, and the ones
 * after it are in that year until another one says otherwise.
 */
function readAxis(labels: string[]): string[] {
  let year = ''
  return labels.map((label) => {
    const [mon, y] = label.split(' ')
    if (y) year = y
    const m = SHORT.indexOf(mon) + 1
    return m && year ? `${year}-${String(m).padStart(2, '0')}` : `unreadable: ${label}`
  })
}

describe('the months along the Monthly totals strip', () => {
  it('has every calendar month from the first log to the last, the empty ones too', () => {
    const axis = monthAxis(['2026-04-30', '2025-07-31', '2026-02-28', '2026-01-31', '2026-01-02'])
    /* July to December 2025 is six months, January to April 2026 four */
    expect(axis.map((m) => m.ym)).toEqual([
      '2025-07',
      '2025-08',
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
    ])
  })

  it('reads July 2025 to December 2026 the way the calendar does, with the year where it changes', () => {
    /* the span of the board's logs on 1 Dec 2026: the first is 23 Jul 2025 */
    const axis = monthAxis(['2025-07-23', '2026-12-01'])
    expect(axis.map((m) => m.label)).toEqual([
      'Jul 2025',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
      'Jan 2026',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ])
  })

  /**
   * ⚠️ NOT "EVERY LABEL IS A DIFFERENT STRING". With the year on the first column and on each
   * January only, August 2025 and August 2026 both read "Aug", as on any timeline. What has to hold
   * is that no two columns can be READ as the same month.
   */
  it('reads as a different month in every column, over more than two years', () => {
    const axis = monthAxis(['2024-11-15', '2025-06-30', '2027-02-03'])
    const want = calendar(2024, 10, 28)
    expect(want[0]).toBe('2024-11')
    expect(want.at(-1)).toBe('2027-02')
    const read = readAxis(axis.map((m) => m.label))
    expect(read).toEqual(want)
    expect(new Set(read).size).toBe(28)
  })

  it('names the year under every January', () => {
    const axis = monthAxis(['2024-11-15', '2027-02-03'])
    const januaries = axis.filter((m) => m.ym.endsWith('-01'))
    expect(januaries.map((m) => m.label)).toEqual(['Jan 2025', 'Jan 2026', 'Jan 2027'])
  })

  it('is one labelled month for logs that all fall in one', () => {
    expect(monthAxis(['2026-03-01', '2026-03-31'])).toEqual([{ ym: '2026-03', label: 'Mar 2026' }])
  })

  it('is nothing at all for no logs, and passes over a date that is not one', () => {
    expect(monthAxis([])).toEqual([])
    expect(monthAxis(['', '2026-01-05', '2026-02-01']).map((m) => m.label)).toEqual([
      'Jan 2026',
      'Feb',
    ])
  })
})

describe('the months between two months', () => {
  it('runs across the end of a year', () => {
    expect(monthsBetween('2025-11', '2026-02')).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ])
  })

  it('is as many months as the calendar holds, across several years', () => {
    expect(monthsBetween('2023-08', '2027-03')).toEqual(calendar(2023, 7, 44))
  })

  it('is the month itself from a month to the same one', () => {
    expect(monthsBetween('2026-03', '2026-03')).toEqual(['2026-03'])
  })

  it('is none when the last comes first, or either is not a month', () => {
    expect(monthsBetween('2026-03', '2026-01')).toEqual([])
    expect(monthsBetween('', '2026-01')).toEqual([])
    expect(monthsBetween('2026-01', '2026-13')).toEqual([])
  })
})
