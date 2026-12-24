import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { calendarAt, localISO, todayMonth } from './dates'

/**
 * `localISO` is the one spelling of a local calendar day, and Chronicle's own copies of it were
 * folded into it, so what it promises is written down here. Pinned to New York, where a late
 * evening is already tomorrow in UTC, because that is the mistake it exists to avoid.
 */
describe('a local calendar day, spelled YYYY-MM-DD', () => {
  beforeAll(() => {
    vi.stubEnv('TZ', 'America/New_York')
  })
  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('pads the month and the day to two digits', () => {
    expect(localISO(new Date(2026, 0, 5, 12))).toBe('2026-01-05')
    expect(localISO(new Date(2026, 10, 30, 12))).toBe('2026-11-30')
  })

  it('is the local day late in the evening, when UTC has already moved on', () => {
    const lateEvening = new Date(2026, 10, 10, 23, 30)
    expect(lateEvening.toISOString().slice(0, 10)).toBe('2026-11-11')
    expect(localISO(lateEvening)).toBe('2026-11-10')
  })

  /**
   * ⚠️ AND THE SAME TRAP ONE UNIT UP, WHICH IS WHERE IT ACTUALLY BIT. The call-usage figure was
   * filed under `toISOString().slice(0, 7)` and read back the same way, so on the last evening of
   * a month it was written to the NEXT month and the panel agreed with it. The month somebody
   * means is the one on their own calendar.
   */
  it('is the local month on the last evening of one, when UTC has already turned over', () => {
    const lastEvening = new Date(2026, 10, 30, 20, 0)
    expect(lastEvening.toISOString().slice(0, 7)).toBe('2026-12')
    expect(localISO(lastEvening).slice(0, 7)).toBe('2026-11')
  })

  /**
   * A calendar date the server cast to a timestamp — `l.date::timestamptz`, which is midnight UTC —
   * read back as that date here. New York is five hours behind, so the instant itself is 7pm the
   * evening before: the mistake this exists to undo.
   */
  it('calendarAt reads a date the server stamped at its own midnight as that date, here', () => {
    const at = calendarAt('2026-12-01T00:00:00+00:00')
    expect(new Date('2026-12-01T00:00:00+00:00').toLocaleDateString('en-CA')).toBe('2026-11-30')
    expect(new Date(at).toLocaleDateString('en-CA')).toBe('2026-12-01')
    // at the very start of that day, because a workout has no clock to put it anywhere else
    expect(new Date(at).toLocaleTimeString('en-GB')).toBe('00:00:00')
    // whatever zone the server spelled it in, the date in the string is the date
    expect(new Date(calendarAt('2026-12-01T00:00:00-08:00')).toLocaleDateString('en-CA')).toBe(
      '2026-12-01',
    )
    expect(new Date(calendarAt('2026-12-01')).toLocaleDateString('en-CA')).toBe('2026-12-01')
  })

  it('calendarAt hands back what it cannot read rather than inventing a day', () => {
    expect(calendarAt('')).toBe('')
    expect(calendarAt('yesterday')).toBe('yesterday')
  })

  it('todayMonth is this month on the local calendar', () => {
    const now = new Date()
    const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    expect(todayMonth()).toBe(local)
  })
})
