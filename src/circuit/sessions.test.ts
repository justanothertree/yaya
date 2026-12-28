import { describe, expect, it } from 'vitest'
import {
  cellChanges,
  isBare,
  sessionsIn,
  stepDay,
  typedCells,
  withCell,
  withCellAsSeen,
  withConverted,
  withSessions,
} from './sessions'
import type { DayLog } from './types'

/** every field away from its default — a picture on the row, two exercises, a value with a fraction */
const log = (over: Partial<DayLog> = {}): DayLog => ({
  id: 'l-p1-2026-11-07',
  personId: 'p1',
  date: '2026-11-07',
  entries: [
    { eid: 'quad', val: 8 },
    { eid: 'bench', val: 2.5 },
  ],
  picture: 'pic-1',
  ...over,
})

describe('the board with sessions in it', () => {
  it('adds a day sessions to the cells it shares, and keeps the session part beside them', () => {
    const [l] = withSessions(
      [log()],
      [
        { person: 'p1', exercise: 'quad', on: '2026-11-07', value: 12 },
        { person: 'p1', exercise: 'plank', on: '2026-11-07', value: 30 },
      ],
    )
    expect(l.entries).toEqual([
      { eid: 'quad', val: 20 },
      { eid: 'bench', val: 2.5 },
      { eid: 'plank', val: 30 },
    ])
    expect([sessionsIn(l, 'quad'), sessionsIn(l, 'bench'), sessionsIn(l, 'plank')]).toEqual([
      12, 0, 30,
    ])
    expect(l.picture).toBe('pic-1')
  })

  it('makes the row a day with only sessions needs, with the id the grid would give it', () => {
    const out = withSessions(
      [log()],
      [{ person: 'p2', exercise: 'quad', on: '2026-11-06', value: 5 }],
    )
    expect(out.find((l) => l.personId === 'p2')).toEqual({
      id: 'l-p2-2026-11-06',
      personId: 'p2',
      date: '2026-11-06',
      entries: [{ eid: 'quad', val: 5 }],
      sessions: [{ eid: 'quad', val: 5 }],
    })
  })

  /* ⚠️ two rows for a day are allowed; the sessions go into ONE, or the board would show them twice */
  it('adds a day sessions to its first row only', () => {
    const out = withSessions(
      [log({ id: 'b-row' }), log({ id: 'a-row', entries: [{ eid: 'quad', val: 1 }] })],
      [{ person: 'p1', exercise: 'quad', on: '2026-11-07', value: 12 }],
    )
    expect(out.map((l) => [l.id, l.entries.find((e) => e.eid === 'quad')?.val])).toEqual([
      ['b-row', 8],
      ['a-row', 13],
    ])
  })

  it('leaves the board as it was when there are no sessions', () => {
    const logs = [log()]
    expect(withSessions(logs, [])).toEqual(logs)
  })
})

describe('what a save sends', () => {
  const seen = withSessions(
    [log()],
    [{ person: 'p1', exercise: 'quad', on: '2026-11-07', value: 12 }],
  )[0]

  it('sends a total, with the sessions and the manual part the screen saw under it', () => {
    /* 20 on screen (8 typed + 12 from sessions), typed as 25 */
    const next = {
      ...seen,
      entries: [
        { eid: 'quad', val: 25 },
        { eid: 'bench', val: 2.5 },
      ],
    }
    expect(cellChanges(seen, next)).toEqual([
      { eid: 'quad', total: 25, seenSessions: 12, seenManual: 8 },
    ])
  })

  it('sends nothing for a cell that did not move — saving 20 again is not 28', () => {
    expect(cellChanges(seen, { ...seen })).toEqual([])
  })

  it('sends a cleared cell as a total of 0, for the server to refuse if sessions hold it', () => {
    const next = { ...seen, entries: [{ eid: 'bench', val: 2.5 }] }
    expect(cellChanges(seen, next)).toEqual([
      { eid: 'quad', total: 0, seenSessions: 12, seenManual: 8 },
    ])
  })

  it('sends a new cell as having had nothing under it', () => {
    const next = { ...seen, entries: [...seen.entries, { eid: 'row', val: 3 }] }
    expect(cellChanges(seen, next)).toEqual([
      { eid: 'row', total: 3, seenSessions: 0, seenManual: 0 },
    ])
  })
})

describe('a day once the server has taken one cell of it', () => {
  /* 8 typed and 12 from sessions in quad, 2.5 in bench, and a photograph on the row */
  const seen = withSessions(
    [log()],
    [{ person: 'p1', exercise: 'quad', on: '2026-11-07', value: 12 }],
  )[0]

  it('holds the new total where the old one was, and everything else as it was', () => {
    const out = withCell(seen, 'quad', 25)
    expect(out.entries).toEqual([
      { eid: 'quad', val: 25 },
      { eid: 'bench', val: 2.5 },
    ])
    expect(out.sessions).toEqual([{ eid: 'quad', val: 12 }])
    expect(out.picture).toBe('pic-1')
    /* so against what the grid is showing by then neither cell is a change any more, and the next
       one typed goes with the 13 the server has made of it: 25, less the 12 from sessions */
    const grid = (quad: number): DayLog => ({
      ...log(),
      entries: [
        { eid: 'quad', val: quad },
        { eid: 'bench', val: 2.5 },
      ],
    })
    expect(cellChanges(out, grid(25))).toEqual([])
    expect(cellChanges(out, grid(30))).toEqual([
      { eid: 'quad', total: 30, seenSessions: 12, seenManual: 13 },
    ])
  })

  it('adds a cell the day did not have', () => {
    expect(withCell(seen, 'row', 3).entries).toEqual([
      { eid: 'quad', val: 20 },
      { eid: 'bench', val: 2.5 },
      { eid: 'row', val: 3 },
    ])
  })

  it('has no entry for a cell set to 0, which is how the grid writes a blank', () => {
    expect(withCell(seen, 'bench', 0).entries).toEqual([{ eid: 'quad', val: 20 }])
    expect(withCell(seen, 'row', 0).entries).toEqual(seen.entries)
  })

  /* the day is the same object the board on screen holds */
  it('leaves the day it was given alone', () => {
    const day = structuredClone(seen)
    withCell(day, 'quad', 31)
    withCell(day, 'row', 3)
    withCell(day, 'bench', 0)
    expect(day).toEqual(seen)
  })
})

/**
 * ⚠️ MILES ARE NOT WHOLE NUMBERS. The server's sums are decimal: under a cell of 4.3 with a 1.2-mile
 * sitting in it there is 3.1 typed, and a figure a hair off that is not what it holds.
 */
describe('decimals', () => {
  const sums = [{ person: 'p1', exercise: 'run', on: '2026-11-07', value: 0.1 }]
  const run = (val: number) => log({ entries: [{ eid: 'run', val }] })

  it('says the typed part of a cell exactly', () => {
    const was = { ...run(4.3), sessions: [{ eid: 'run', val: 1.2 }] }
    expect(cellChanges(was, run(5))).toEqual([
      { eid: 'run', total: 5, seenSessions: 1.2, seenManual: 3.1 },
    ])
    expect(typedCells(was)).toEqual([{ eid: 'run', val: 3.1 }])
    /* and a cell that is all sittings is not in the row at all */
    expect(typedCells({ ...run(1.2), sessions: [{ eid: 'run', val: 1.2 }] })).toEqual([])
  })

  /* a longer figure than a sum is rounded to is still what the server holds, to its last digit */
  it('says a cell with no sitting in it as it came', () => {
    const odd = 3.0999999999999996
    expect(cellChanges(run(odd), run(5))[0].seenManual).toBe(odd)
    expect(typedCells(run(odd))).toEqual([{ eid: 'run', val: odd }])
  })

  it('adds a sitting to a cell exactly', () => {
    expect(withSessions([run(0.2)], sums)[0].entries).toEqual([{ eid: 'run', val: 0.3 }])
  })
})

/** what a grid somebody was typing into had on it, when a board has landed since */
describe('a day with one cell as it was seen', () => {
  const now = log({
    entries: [
      { eid: 'quad', val: 13 },
      { eid: 'bench', val: 9 },
    ],
    sessions: [
      { eid: 'quad', val: 5 },
      { eid: 'bench', val: 2 },
    ],
  })

  it('has that cell and its sessions from then, and the rest from now', () => {
    const then = log({
      entries: [{ eid: 'quad', val: 11 }],
      sessions: [{ eid: 'quad', val: 3 }],
      picture: null,
    })
    expect(withCellAsSeen(now, 'quad', then)).toEqual({
      ...now,
      entries: [
        { eid: 'quad', val: 11 },
        { eid: 'bench', val: 9 },
      ],
      sessions: [
        { eid: 'bench', val: 2 },
        { eid: 'quad', val: 3 },
      ],
    })
  })

  it('has no such cell when there was no day', () => {
    expect(withCellAsSeen(now, 'quad', undefined)).toEqual({
      ...now,
      entries: [{ eid: 'bench', val: 9 }],
      sessions: [{ eid: 'bench', val: 2 }],
    })
  })
})

/** Undo and redo: the cells one edit moved, on the day as it is by then. */
describe('a day stepped back over one edit', () => {
  const cells = (c: Record<string, number>, over: Partial<DayLog> = {}) =>
    log({ entries: Object.entries(c).map(([eid, val]) => ({ eid, val })), ...over })
  const was = cells({ quad: 10, bench: 2.5 })
  const to = cells({ quad: 8, bench: 2.5 })

  it('moves that cell and leaves what has reached the day since', () => {
    const now = cells(
      { quad: 15, bench: 4, row: 9 },
      { picture: 'pic-2', sessions: [{ eid: 'quad', val: 5 }] },
    )
    expect(stepDay(now, was, to)).toEqual({
      ...now,
      entries: cells({ quad: 13, bench: 4, row: 9 }).entries,
    })
  })

  it('is refused when that cell has been typed in since, and not when it is there already', () => {
    expect(stepDay(cells({ quad: 30, bench: 2.5 }), was, to)).toBeNull()
    expect(stepDay(to, was, to)).toEqual(to)
  })

  it('brings back a cleared day with its numbers, and says no photograph is on it', () => {
    const back = stepDay(undefined, undefined, to)
    expect(back).toMatchObject({
      id: to.id,
      personId: 'p1',
      date: '2026-11-07',
      entries: to.entries,
    })
    expect(back?.picture).toBeUndefined()
  })

  it('leaves nothing where the edit made the day', () => {
    const made = cells({ quad: 10 }, { picture: null })
    expect(isBare(stepDay(made, made, undefined)!)).toBe(true)
    expect(isBare(stepDay({ ...made, picture: 'pic-1' }, made, undefined)!)).toBe(false)
  })
})

describe('a converted person, read from sets', () => {
  const logs = [
    log({ id: 'a', entries: [{ eid: 'quad', val: 7 }] }),
    log({
      id: 'b',
      entries: [
        { eid: 'quad', val: 3 },
        { eid: '__total__', val: 50 },
      ],
    }),
    log({ id: 'other', personId: 'p2', entries: [{ eid: 'quad', val: 9 }] }),
  ]
  const typed = [{ person: 'p1', exercise: 'quad', on: '2026-11-07', value: 10 }]

  it('reads the typed part from sets, never also from the logs still holding the originals', () => {
    const out = withConverted(logs, new Set(['p1']), typed)
    const quad = out
      .filter((l) => l.personId === 'p1')
      .flatMap((l) => l.entries)
      .filter((e) => e.eid === 'quad')
      .reduce((n, e) => n + e.val, 0)
    expect(quad).toBe(10)
  })

  it('keeps an imported total read in place, since it was never a cell', () => {
    const out = withConverted(logs, new Set(['p1']), typed)
    expect(out.flatMap((l) => l.entries).filter((e) => e.eid === '__total__')).toEqual([
      { eid: '__total__', val: 50 },
    ])
  })

  it('does not call the typed part sessions', () => {
    const out = withConverted(logs, new Set(['p1']), typed)
    expect(out.filter((l) => l.personId === 'p1').every((l) => !l.sessions)).toBe(true)
  })

  it('leaves everybody not converted exactly as they were', () => {
    expect(withConverted(logs, new Set(['p1']), typed).find((l) => l.id === 'other')).toEqual(
      logs[2],
    )
    expect(withConverted(logs, new Set(), typed)).toEqual(logs)
  })
})
