import { describe, expect, it } from 'vitest'
import { monthLabel } from './scoring'

/**
 * The name a month goes by over the race chart, on the board and on a profile. It was made by
 * `new Date(y, m - 1, 1)`, and the Date constructor reads a year 0–99 as 1900–1999 — so a log
 * mistyped into the year 25 headed the race chart as "March 1925", a real-looking month nobody
 * logged, while the strip below it said "Mar 0025" (found in the third review).
 */
describe('the name of a month', () => {
  it('is the month and its year', () => {
    expect(monthLabel('2026-03')).toBe('March 2026')
    expect(monthLabel('2025-12')).toBe('December 2025')
  })

  it('is the calendar’s name for every month of a year', () => {
    /* asked of Intl in UTC, which shares nothing with the code under test */
    const calendar = new Intl.DateTimeFormat('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    })
    for (let m = 1; m <= 12; m++) {
      const ym = `2026-${String(m).padStart(2, '0')}`
      expect(monthLabel(ym)).toBe(calendar.format(Date.UTC(2026, m - 1, 15)))
    }
  })

  it('writes a two-digit year as the date field does, never as the 1900s', () => {
    expect(monthLabel('0025-03')).toBe('March 0025')
    expect(monthLabel('0099-12')).toBe('December 0099')
    expect(monthLabel('0000-01')).toBe('January 0000')
  })

  it('writes a year of five digits as it is', () => {
    expect(monthLabel('20266-12')).toBe('December 20266')
  })
})
