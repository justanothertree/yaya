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
 * ⚠️ THE YEAR IS ON THE FIRST TICK AND ON EVERY JANUARY. Cut off everywhere, a strip longer than a
 * year read "Jul … Dec" twice with nothing to tell the two apart; this is how a timeline reads, and
 * it stays narrow enough for a phone. A date that is not one is passed over.
 */
export function monthAxis(dates: readonly string[]): { ym: string; label: string }[] {
  let first = ''
  let last = ''
  for (const d of dates) {
    const ym = d.slice(0, 7)
    if (!YM.test(ym)) continue
    if (!first || ym < first) first = ym
    if (!last || ym > last) last = ym
  }
  return monthsBetween(first, last).map((ym, i) => {
    const [y, m] = ym.split('-').map(Number)
    const tick: Intl.DateTimeFormatOptions =
      i === 0 || m === 1 ? { month: 'short', year: 'numeric' } : { month: 'short' }
    return { ym, label: new Date(y, m - 1, 1).toLocaleDateString('en-US', tick) }
  })
}
