// Shared scoring helpers for The Circuit (used by Board, Log, Charts…).
import type { DayLog, Person } from './types'
import { MONTH_NAMES, dayOfMonth, localISO, monthOf } from './dates'

/** Points for a single entry. Imported "__total__" days store points directly. */
function entryPoints(p: Person, eid: string, val: number): number {
  if (eid === '__total__') return val
  const ex = p.exercises.find((x) => x.id === eid)
  return ex ? val * ex.mult : 0
}

export function logPoints(p: Person, log: DayLog): number {
  return (log.entries || []).reduce((s, e) => s + entryPoints(p, e.eid, e.val), 0)
}

/** Total points a person earned on a given ISO date. */
export function dayTotal(p: Person, logs: DayLog[], date: string): number {
  return logs
    .filter((l) => l.personId === p.id && l.date === date)
    .reduce((s, l) => s + logPoints(p, l), 0)
}

/** Total points a person earned in a YYYY-MM month. */
export function monthTotal(p: Person, logs: DayLog[], ym: string): number {
  return logs
    .filter((l) => l.personId === p.id && l.date.startsWith(ym))
    .reduce((s, l) => s + logPoints(p, l), 0)
}

/**
 * "March 2026" for `2026-03`; anything that is not a month is shown as it is.
 *
 * ⚠️ WRITTEN FROM THE NUMBERS, NEVER THROUGH `Date` (found in the third review). The Date
 * constructor reads a year 0–99 as 1900–1999, so a log mistyped into the year 25 headed the race
 * chart as "March 1925", a real-looking month nobody logged. The year is the one the date says, in
 * at least four digits as the date field writes it, so it cannot pass for March '25 either.
 */
export function monthLabel(ym: string): string {
  const month = monthOf(ym)
  if (!month) return ym
  const [y, m] = month.split('-')
  return `${MONTH_NAMES[Number(m) - 1]} ${y}`
}

/** Does this person's log for the date exist and only carry an imported total? */
export function isImportedTotal(log: DayLog | undefined): boolean {
  return !!log && (log.entries || []).some((e) => e.eid === '__total__')
}

/** Current streak: consecutive days with points, ending today or yesterday.
 * Returns 0 if the most recent log is older than yesterday (the streak is broken),
 * so a streak from a previous month no longer counts as "current". */
export function currentStreak(p: Person, logs: DayLog[]): number {
  // a streak day = the day's TOTAL reached the daily goal — "logged something" isn't a
  // streak, hitting the target is (and two half-goal logs on one day still count once)
  const byDate = new Map<string, number>()
  for (const l of logs) {
    if (l.personId !== p.id) continue
    byDate.set(l.date, (byDate.get(l.date) ?? 0) + logPoints(p, l))
  }
  const goal = p.goal ?? 100
  const dates = new Set([...byDate].filter(([, pts]) => pts >= goal).map(([date]) => date))
  if (!dates.size) return 0
  // local dates (not UTC) so they match the local calendar dates logs are stored under
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  // anchor the streak to today if logged today, else yesterday; otherwise it's broken
  let d: Date
  if (dates.has(localISO(today))) d = today
  else if (dates.has(localISO(yesterday))) d = yesterday
  else return 0
  let streak = 0
  while (dates.has(localISO(d))) {
    streak++
    d.setDate(d.getDate() - 1)
  }
  return streak
}

/** Per-day point totals for a person across a YYYY-MM month (index 0 = day 1). */
export function monthDaily(p: Person, logs: DayLog[], ym: string, days: number): number[] {
  const out: number[] = []
  for (let d = 1; d <= days; d++) {
    out.push(dayTotal(p, logs, dayOfMonth(ym, d)))
  }
  return out
}
