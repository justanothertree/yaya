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

const YM = /^(\d{4})-(0[1-9]|1[0-2])$/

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
 * which reads years 0–99 as 1900–1999.
 */
const MAX_FILL = 12
const SHORT_MONTHS = [
  'Jan',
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
]

export function monthAxis(dates: readonly string[]): { ym: string; label: string }[] {
  const held = [...new Set(dates.map((d) => d.slice(0, 7)).filter((ym) => YM.test(ym)))].sort()
  const out: { ym: string; label: string }[] = []
  held.forEach((ym, i) => {
    const between = i === 0 ? [] : monthsBetween(held[i - 1], ym).slice(1, -1)
    const jumped = between.length > MAX_FILL
    for (const gap of jumped ? [] : between) out.push({ ym: gap, label: '' })
    out.push({ ym, label: jumped ? 'year' : '' })
  })
  return out.map(({ ym, label }, i) => {
    const [y, m] = ym.split('-').map(Number)
    const withYear = i === 0 || m === 1 || label === 'year'
    /* four digits, as the Log page's own date field writes it: "Mar 25" would read as March '25 */
    return { ym, label: SHORT_MONTHS[m - 1] + (withYear ? ` ${String(y).padStart(4, '0')}` : '') }
  })
}
