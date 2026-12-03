// Local calendar dates. IMPORTANT: do NOT use new Date().toISOString() for "today" —
// that's UTC, so in the evening (timezones behind UTC) it returns tomorrow's date, which
// then mismatches the local dates the user logs against. These format the *local* date.

/** Local YYYY-MM-DD for a given date. */
export function localISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Day `d` (counting from 1) of a `YYYY-MM` month, as `YYYY-MM-DD`. */
export function dayOfMonth(ym: string, d: number): string {
  return `${ym}-${String(d).padStart(2, '0')}`
}

/** Today as a local YYYY-MM-DD. */
export function todayISO(): string {
  return localISO(new Date())
}

/** This month as a local YYYY-MM. */
export function todayMonth(): string {
  return todayISO().slice(0, 7)
}

/**
 * A month as the year AS WRITTEN — four digits OR MORE — and the month.
 *
 * ⚠️ NOT EXACTLY FOUR (found in the third review). The Log page's date field takes up to six year
 * digits and Postgres keeps what it is given, so 2026 with a digit too many is a real date to both.
 * `\d{4}` passed it over and the log was in no column of Monthly totals, while the race chart's
 * `slice(0, 7)` cut the same date to "20266-1" and opened on that. Every month either chart has is
 * read here, through `monthOf`, so the two cannot disagree about which months exist.
 */
const YM = /^(\d{4,})-(0[1-9]|1[0-2])$/
const MONTH_OF = /^(\d{4,})-(0[1-9]|1[0-2])(?=-|$)/

/** The `YYYY-MM` a date (or a month) falls in, or null for anything that is not one. */
export function monthOf(date: string): string | null {
  const hit = MONTH_OF.exec(date)
  return hit ? `${hit[1]}-${hit[2]}` : null
}

/**
 * A `YYYY-MM` as months counted from January of the year 0: the order the calendar keeps. Compare
 * months by this, never as text, once a year can be longer than four digits.
 */
export function monthNumber(ym: string): number {
  const [y, m] = ym.split('-').map(Number)
  return y * 12 + m - 1
}

/**
 * The months these dates fall in, each once, in the calendar's order — ordered by NUMBER, since as
 * text a longer year sorts by its first digit and "12026" would come before "2025".
 */
export function monthsHeld(dates: readonly string[]): string[] {
  const held = new Set<string>()
  for (const date of dates) {
    const ym = monthOf(date)
    if (ym) held.add(ym)
  }
  return [...held].sort((a, b) => monthNumber(a) - monthNumber(b))
}

/**
 * The month `by` months after `ym`, or before it for a negative `by`.
 *
 * ⚠️ COUNTED, NEVER `new Date(y, m - 1 + by, 1)` (found in the third review). The Date constructor
 * reads a year 0–99 as 1900–1999, so ◀ from a mistyped March 0025 went to February 1925 and no step
 * ever came back; `localISO` then wrote a year under 1000 without its leading zeros. There is no
 * month before January of the year 0 for a date field to hold, so a step stops there.
 */
export function addMonths(ym: string, by: number): string {
  const n = Math.max(0, monthNumber(ym) + by)
  return `${String(Math.floor(n / 12)).padStart(4, '0')}-${String((n % 12) + 1).padStart(2, '0')}`
}

/**
 * Every month from `first` to `last` (`YYYY-MM`, both included), in order; none if either is not a
 * month or `last` comes first.
 *
 * ⚠️ COUNTED AS A YEAR AND A MONTH, NEVER STEPPED THROUGH A Date. `setMonth(m + 1)` on the 31st lands
 * a month too far whenever the next month is shorter, so a walk from a log's own day skips months.
 * There is no day here to overflow.
 */
export function monthsBetween(first: string, last: string): string[] {
  const a = YM.exec(first)
  const b = YM.exec(last)
  if (!a || !b) return []
  const out: string[] = []
  let [y, m] = [Number(a[1]), Number(a[2])]
  const [ly, lm] = [Number(b[1]), Number(b[2])]
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`)
    if (++m > 12) [y, m] = [y + 1, 1]
  }
  return out
}

/**
 * The columns of a strip of months for these log dates: every month from the first to the last, so a
 * month nobody logged is an empty column rather than missing, each with its tick.
 *
 * ⚠️ THE YEAR IS ON THE FIRST TICK, ON EVERY JANUARY, AND AFTER A GAP. Cut off everywhere, a strip
 * longer than a year read "Jul … Dec" twice with nothing to tell the two apart; this is how a
 * timeline reads, and it stays narrow enough for a phone. A date that is not one is passed over.
 *
 * ⚠️ AND A SILENCE LONGER THAN A YEAR IS NOT FILLED, found in review. Nothing limits a log's date —
 * the Log page's date field has no min or max, and Chrome commits a half-typed year — so filling
 * first to last turned one log dated 0202 into 21,890 empty columns, each recomputed on every edit.
 * Up to MAX_FILL empty months are drawn; past that the strip jumps, and the month after the jump
 * names its year so the jump can be read. The year is written as a number, not through `Date`,
 * which reads years 0–99 as 1900–1999. The silence is COUNTED before any month of it is listed:
 * listing it to measure it is the work the cap is for, and from 2026 to the last year the date field
 * takes it is over three million months.
 */
const MAX_FILL = 12

/** The calendar's names for its months, in order, as `monthLabel` and the strip's ticks write them. */
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export function monthAxis(dates: readonly string[]): { ym: string; label: string }[] {
  const held = monthsHeld(dates)
  const out: { ym: string; label: string }[] = []
  held.forEach((ym, i) => {
    const silence = i === 0 ? 0 : monthNumber(ym) - monthNumber(held[i - 1]) - 1
    const jumped = silence > MAX_FILL
    if (silence > 0 && !jumped)
      for (const gap of monthsBetween(held[i - 1], ym).slice(1, -1))
        out.push({ ym: gap, label: '' })
    out.push({ ym, label: jumped ? 'year' : '' })
  })
  return out.map(({ ym, label }, i) => {
    const [y, m] = ym.split('-').map(Number)
    const withYear = i === 0 || m === 1 || label === 'year'
    /* four digits at least, as the Log page's own date field writes it: "Mar 25" reads as March '25 */
    const tick = MONTH_NAMES[m - 1].slice(0, 3)
    return { ym, label: tick + (withYear ? ` ${String(y).padStart(4, '0')}` : '') }
  })
}

/**
 * A calendar date the SERVER turned into an instant, as that date's local midnight here.
 *
 * ⚠️ THIS SLICES A DATE OUT OF A TIMESTAMP, which everything above says never to do — and it is
 * the one exception `scripts/local-month-keys.test.mjs` names: a date the server sent in its own
 * zone, as opposed to an instant read on this device. `circuit_logs.date` is the local day the
 * person logged against (todayISO), and `get_member_activity` hands it over as
 * `l.date::timestamptz`: that date's midnight in the database's zone, which is UTC —
 * `2026-12-01T00:00:00+00:00`. Read as an instant in New York that is 7pm on 30 November, so the
 * Feed filed this morning's workout under "Yesterday" beside an invented "7:00 PM", and a profile
 * dated it a day early. The first ten characters are the date that was logged whatever zone the
 * server spells the stamp in, because the cast and the spelling happen in the same one.
 *
 * Midnight because there is no clock to put it anywhere else; a reader should never show one.
 * Anything it cannot read is handed back untouched rather than given a day it does not have.
 */
export function calendarAt(at: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(at)
  if (!m) return at
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toISOString()
}
