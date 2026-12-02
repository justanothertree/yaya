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
