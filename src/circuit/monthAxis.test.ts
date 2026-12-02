import { describe, expect, it } from 'vitest'
import { addMonths, monthAxis, monthOf, monthsBetween, monthsHeld } from './dates'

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
  /* read back through the UTC getters rather than an ISO slice: scripts/local-month-keys.test.mjs
     refuses that pattern anywhere in src, and here it would only have been safe by accident */
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month0 + i, 1))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  })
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
    /* the span of the board's logs on 1 Dec 2026: the first is 23 Jul 2025, and a log in March
       2026 keeps every silence under a year (see 'a gap longer than a year' below) */
    const axis = monthAxis(['2025-07-23', '2026-03-15', '2026-12-01'])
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
    const axis = monthAxis(['2024-11-15', '2025-06-30', '2026-05-01', '2027-02-03'])
    const want = calendar(2024, 10, 28)
    expect(want[0]).toBe('2024-11')
    expect(want.at(-1)).toBe('2027-02')
    const read = readAxis(axis.map((m) => m.label))
    expect(read).toEqual(want)
    expect(new Set(read).size).toBe(28)
  })

  it('names the year under every January', () => {
    const axis = monthAxis(['2024-11-15', '2025-06-30', '2026-05-01', '2027-02-03'])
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

/**
 * ⚠️ FOUND IN REVIEW: filling first to last had no bound. Nothing limits a log's date — the Log
 * page's date field has no min or max, and Chrome commits a half-typed year (0202) — so one log in
 * the wrong year drew some twenty thousand empty columns and recomputed every one on each edit.
 * A year of empty months is filled; a longer silence is a gap, and the month after it says its year.
 */
describe('a gap longer than a year', () => {
  it('is filled up to a year of empty months', () => {
    /* 2024-01 and 2025-02 have twelve months between them: all drawn */
    expect(monthAxis(['2024-01-05', '2025-02-05'])).toHaveLength(14)
  })

  it('is not filled past that, and the month after it names its year', () => {
    /* thirteen months between 2024-01 and 2025-03: not filled */
    expect(monthAxis(['2024-01-05', '2025-03-05'])).toEqual([
      { ym: '2024-01', label: 'Jan 2024' },
      { ym: '2025-03', label: 'Mar 2025' },
    ])
  })

  it('keeps a mistyped year to one column, labelled as the year it says', () => {
    const axis = monthAxis(['0202-11-30', '2025-07-23', '2026-03-15', '2026-12-01'])
    /* the stray month, then July 2025 to December 2026: 1 + 18 */
    expect(axis).toHaveLength(19)
    expect(axis[0]).toEqual({ ym: '0202-11', label: 'Nov 0202' })
    expect(axis[1]).toEqual({ ym: '2025-07', label: 'Jul 2025' })
    expect(readAxis(axis.slice(1).map((m) => m.label))).toEqual(calendar(2025, 6, 18))
  })

  /* ⚠️ AND AS THE DATE FIELD SHOWS IT, four digits (found in the second review): "Mar 25" reads as
     March '25, a gap before July 2025 that looks like any other, and hides the mistyped log the
     column is there to give away. "Mar 0025" is what the Log page's own field says. */
  it('writes a two-digit year as the date field does, not as the 1900s or as an ordinary year', () => {
    /* "25" typed for 2025 is the year 25 to a date field */
    expect(monthAxis(['0025-03-01', '2026-01-10'])[0]).toEqual({ ym: '0025-03', label: 'Mar 0025' })
  })

  /* ⚠️ AND A YEAR WITH A DIGIT TOO MANY (found in the third review). The date field takes up to six,
     and Postgres keeps what it is given, so 20266 is a date to both. A year of exactly four digits
     was the only one let in, and the log was in no column at all. */
  it('keeps a five-digit year to one column too, after every real month', () => {
    const axis = monthAxis(['20266-12-01', '2025-07-23', '2026-03-15', '2026-12-01'])
    /* July 2025 to December 2026, then the stray month: 18 + 1 */
    expect(axis).toHaveLength(19)
    expect(axis.at(-1)).toEqual({ ym: '20266-12', label: 'Dec 20266' })
    expect(readAxis(axis.slice(0, -1).map((m) => m.label))).toEqual(calendar(2025, 6, 18))
  })

  it('orders years by number, so a longer year comes after a shorter one', () => {
    /* as text "12026" sorts before "2025", which would lead the strip with the stray month and
       leave July 2025 without the year that says where the run starts */
    expect(monthAxis(['2025-07-23', '12026-03-05', '2025-09-01']).map((m) => m.label)).toEqual([
      'Jul 2025',
      'Aug',
      'Sep',
      'Mar 12026',
    ])
  })

  it('is two columns from 2026 to the last year the date field takes', () => {
    expect(monthAxis(['2026-12-01', '275760-09-13'])).toEqual([
      { ym: '2026-12', label: 'Dec 2026' },
      { ym: '275760-09', label: 'Sep 275760' },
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

/** What both charts take a log's month to be — the race chart's months and the strip's columns. */
describe('the month a date falls in', () => {
  it('is the year as written and the month, however many digits the year has', () => {
    expect(monthOf('2026-03-15')).toBe('2026-03')
    expect(monthOf('0025-03-05')).toBe('0025-03')
    expect(monthOf('20266-12-01')).toBe('20266-12')
    expect(monthOf('2026-03')).toBe('2026-03')
  })

  it('is no month for what is not a date', () => {
    expect(monthOf('')).toBeNull()
    expect(monthOf('2026-13-01')).toBeNull()
    expect(monthOf('2026-1-05')).toBeNull()
    expect(monthOf('202-12-01')).toBeNull()
  })

  it('is each month once, in the calendar’s order', () => {
    expect(monthsHeld(['12026-03-05', '2026-12-31', 'x', '2026-12-01', '2025-07-23'])).toEqual([
      '2025-07',
      '2026-12',
      '12026-03',
    ])
  })
})

/** ◀ and ▶ over the race chart. */
describe('a month a number of months away', () => {
  it('is the calendar’s month, every step across several years', () => {
    const want = calendar(2023, 7, 44)
    expect(want.map((_, i) => addMonths('2023-08', i))).toEqual(want)
    expect(want.map((_, i) => addMonths('2027-03', i - 43))).toEqual(want)
  })

  it('stays in a year written with two digits, or with five', () => {
    expect(addMonths('0025-03', -1)).toBe('0025-02')
    expect(addMonths('0025-02', 1)).toBe('0025-03')
    expect(addMonths('0100-01', -1)).toBe('0099-12')
    expect(addMonths('20266-12', 1)).toBe('20267-01')
  })

  it('stops at January of the year 0', () => {
    expect(addMonths('0000-01', -1)).toBe('0000-01')
  })
})
