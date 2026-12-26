import { asNumeric } from '../chronicle/sets'
import type { DayLog, LogEntry } from './types'

/**
 * Chronicle's sessions, in the Circuit grid — step 2b of recorded-once, under OPEN-DECISIONS §19g.
 *
 * A cell is one person's exercise on one day, and its TOTAL is two parts: what was typed into the
 * grid (the manual part, stored in `circuit_logs` until a person's logs are converted) and every set
 * counted during a Chronicle sitting for that person, exercise and day. The board shows totals —
 * so scoring, charts, the feed and personal bests all go on reading `entries` as they always have —
 * and a save sends a total back for the server to split (`circuit_cell_set`).
 *
 * ⚠️ THE SPLIT IS THE SERVER'S, NOT THIS FILE'S. This only says what the screen SAW, so the server
 * can refuse a save made against figures that have since moved. Evan's rule: "Saving 20 again must
 * still total 20—not 28", and "later sessions add normally".
 *
 * ⚠️ DRAFT-DEPENDENT: until docs/applied/2026-11-09-circuit-grid-sessions.DRAFT.sql is applied the session
 * reader does not exist, every sum is empty, and the board is exactly what it was.
 */
export type SessionSum = { person: string; exercise: string; on: string; value: number }

/**
 * The board's logs with the sessions added in — totals in `entries`, the session part kept beside
 * them in `sessions` so a save can say what it saw.
 *
 * ⚠️ INTO THE FIRST ROW OF THE DAY, by id. Two rows for one day are allowed and the grid has always
 * read the first; adding a day's sessions to both would double them on screen. A day with sessions
 * and no row gets one, with the id the grid itself would give it, so typing into it finds that row.
 */
export function withSessions(logs: readonly DayLog[], sums: readonly SessionSum[]): DayLog[] {
  if (!sums.length) return [...logs]
  const byDay = new Map<string, SessionSum[]>()
  for (const x of sums) {
    if (!(x.value > 0)) continue
    const k = `${x.person}|${x.on}`
    const list = byDay.get(k)
    if (list) list.push(x)
    else byDay.set(k, [x])
  }
  const first = new Map<string, string>()
  for (const l of [...logs].sort((a, b) => a.id.localeCompare(b.id))) {
    const k = `${l.personId}|${l.date}`
    if (!first.has(k)) first.set(k, l.id)
  }
  const out = logs.map((l) => {
    const k = `${l.personId}|${l.date}`
    const here = byDay.get(k)
    if (!here || first.get(k) !== l.id) return l
    const entries = l.entries.map((e) => ({ ...e }))
    for (const x of here) {
      const hit = entries.find((e) => e.eid === x.exercise)
      if (hit) hit.val = asNumeric(hit.val + x.value)
      else entries.push({ eid: x.exercise, val: x.value })
    }
    return { ...l, entries, sessions: here.map((x) => ({ eid: x.exercise, val: x.value })) }
  })
  for (const [k, here] of byDay) {
    if (first.has(k)) continue
    const [person, on] = k.split('|')
    out.push({
      id: `l-${person}-${on}`,
      personId: person,
      date: on,
      entries: here.map((x) => ({ eid: x.exercise, val: x.value })),
      sessions: here.map((x) => ({ eid: x.exercise, val: x.value })),
    })
  }
  return out
}

/** An imported day's one entry: a total with no exercises behind it. It is never a cell. */
export const TOTAL = '__total__'

/** How much of a cell its sessions hold, on a log as the board has it. */
export const sessionsIn = (log: DayLog | undefined, eid: string): number =>
  (log?.sessions ?? []).reduce((n, x) => (x.eid === eid ? n + x.val : n), 0)

/** A cell's total on a day; 0 for one that is not there, which is how the grid writes a blank. */
export const totalIn = (log: DayLog | undefined, eid: string): number =>
  log?.entries.find((e) => e.eid === eid)?.val ?? 0

/**
 * The part of a cell typed into the grid, as the server holds it.
 *
 * ⚠️ EXACTLY, BECAUSE THE SERVER COMPARES IT EXACTLY. Its arithmetic is decimal and a browser's is
 * not: 4.3 less a 1.2-mile sitting is 3.0999999999999996 here and 3.1 there. Sent raw it is "not
 * what was seen", so that cell was refused every time it was typed, reload or no reload.
 */
export function typedIn(log: DayLog | undefined, eid: string): number {
  const total = totalIn(log, eid)
  const sat = sessionsIn(log, eid)
  /* with no sitting in it the cell is the server's own figure, and goes back as it came */
  return sat ? asNumeric(Math.max(0, total - sat)) : total
}

/** A day's cells as its own row holds them: what was typed, without what sittings count. */
export const typedCells = (log: DayLog): LogEntry[] =>
  log.entries.flatMap((e) => {
    if (!sessionsIn(log, e.eid)) return [e]
    const val = typedIn(log, e.eid)
    return val > 0 ? [{ ...e, val }] : []
  })

/** One cell to send: the total typed, and what the screen saw underneath it. */
export type CellChange = { eid: string; total: number; seenSessions: number; seenManual: number }

/**
 * The cells a save changes, from the log the board had to the log the grid wants.
 *
 * ⚠️ ONLY THE CELLS THAT MOVED, and a cell cleared from the grid is a total of 0 — which the server
 * refuses with the session amount if sessions hold part of it, rather than this guessing what a
 * blank meant.
 *
 * An imported total is told like the rest. What can be done about one depends on whose day it is,
 * which is the adapter's to know.
 */
export function cellChanges(prev: DayLog | undefined, next: DayLog): CellChange[] {
  const was = new Map((prev?.entries ?? []).map((e) => [e.eid, e.val]))
  const now = new Map(next.entries.map((e) => [e.eid, e.val]))
  const out: CellChange[] = []
  for (const eid of new Set([...was.keys(), ...now.keys()])) {
    const before = was.get(eid) ?? 0
    const after = now.get(eid) ?? 0
    if (before === after) continue
    out.push({
      eid,
      total: after,
      seenSessions: sessionsIn(prev, eid),
      seenManual: typedIn(prev, eid),
    })
  }
  return out
}

/**
 * A day with one cell at a new total: what the board holds once the server has taken that cell.
 *
 * ⚠️ ONE CELL, IN PLACE. The day's other cells, its sessions and its photograph are not this
 * write's to say anything about, so they stay as they were. A total of 0 is no entry, which is how
 * the grid itself writes a blank.
 */
export function withCell(day: DayLog, eid: string, total: number): DayLog {
  const at = day.entries.findIndex((e) => e.eid === eid)
  const entries = day.entries.filter((e) => e.eid !== eid)
  if (total > 0) entries.splice(at < 0 ? entries.length : at, 0, { eid, val: total })
  return { ...day, entries }
}

/**
 * A day with one cell as it was on another copy of it, its sessions with it: what somebody typing
 * was looking at, when a board has landed under their hands since.
 */
export function withCellAsSeen(day: DayLog, eid: string, seen: DayLog | undefined): DayLog {
  const others = (day.sessions ?? []).filter((x) => x.eid !== eid)
  const its = (seen?.sessions ?? []).filter((x) => x.eid === eid)
  return { ...withCell(day, eid, totalIn(seen, eid)), sessions: [...others, ...its] }
}

/** Whether there is nothing on a day to keep it for: no number, and no photograph. */
export const isBare = (day: DayLog): boolean => !day.picture && !day.entries.some((e) => e.val > 0)

/**
 * One edit of a day taken back, or put again, on the day as it is NOW. `was` is the day as that
 * edit has it and `to` is the day to go to; undefined is no such day.
 *
 * ⚠️ ONLY THE CELLS THE EDIT MOVED. By the time it is undone a sitting has counted into another
 * cell, another device has typed in one, a photograph has been put on. Put back whole, the old day
 * said each of those was typed away, and the server took it.
 *
 * ⚠️ AND BY THE PART THAT WAS TYPED. The rest of a cell is what sittings count, which is not this
 * edit's: 8 made 10, with five counted under it since, goes back to 8 typed and reads 13.
 *
 * ⚠️ NULL WHEN ONE OF THEM HAS BEEN TYPED IN SINCE, by another device. That number is on no undo
 * list here, so written over it is gone.
 */
export function stepDay(
  now: DayLog | undefined,
  was: DayLog | undefined,
  to: DayLog | undefined,
): DayLog | null {
  const { id, personId, date } = (now ?? to ?? was)!
  /* a day that is not there comes back with its numbers. Its photograph is not put back by a save */
  let day: DayLog = now ?? { id, personId, date, entries: [] }
  for (const eid of new Set([...(was?.entries ?? []), ...(to?.entries ?? [])].map((e) => e.eid))) {
    const left = typedIn(was, eid)
    const back = typedIn(to, eid)
    const here = typedIn(now, eid)
    if (left === back || here === back) continue
    if (here !== left) return null
    day = withCell(day, eid, asNumeric(back + sessionsIn(now, eid)))
  }
  return day
}

/**
 * A converted person's typed cells, read from sets instead of the logs that still hold the originals
 * — the client half of the conversion draft's switch.
 *
 * ⚠️ THE SAME MARKER AS THE SERVER'S READERS. Before a person is converted the logs ARE the manual
 * part and this changes nothing; after, their exercise cells come from `manual` and their logs are
 * read only for `__total__` days, which were never cells and were never converted. One person is
 * never read both ways, so a cell is neither shown twice nor dropped.
 */
export function withConverted(
  logs: readonly DayLog[],
  converted: ReadonlySet<string>,
  manual: readonly SessionSum[],
): DayLog[] {
  if (!converted.size) return [...logs]
  const out = logs.map((l) =>
    converted.has(l.personId) ? { ...l, entries: l.entries.filter((e) => e.eid === TOTAL) } : l,
  )
  const mine = manual.filter((x) => converted.has(x.person) && x.value > 0)
  return withSessions(out, mine).map((l) => {
    if (!converted.has(l.personId)) return l
    /* `withSessions` marks what it adds as sessions; these are the typed part, so they are not */
    const { sessions: _typed, ...rest } = l
    void _typed
    return rest
  })
}
