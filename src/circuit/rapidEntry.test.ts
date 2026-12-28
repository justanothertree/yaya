import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, DayLog } from './types'

/**
 * Cells typed one after another, quicker than the server answers and quicker than the board's own
 * echo lands. A member typing down their own column was told "that day changed while you were
 * typing" on a day nobody else had touched (playtest, 22 Dec 2026).
 *
 * ⚠️ THE STAND-IN IS A SERVER, NOT A RECORDER. supabaseAdapter.test.ts asks which call the adapter
 * makes. This asks what happens when calls overlap, so the stand-in holds the rows, keeps
 * `circuit_cell_set`'s rule in the migration's own order and words
 * (supabase/migrations/20261110025332_circuit_grid_sessions.sql), and answers when the test says.
 * Every expectation is what the SERVER holds at the end and what the caller was told, never what
 * the adapter remembers.
 */
type Entry = { eid: string; val: number }
type Row = {
  id: string
  person_id: string
  date: string
  entries: Entry[]
  img: null
  picture?: string
}
type Answer = { data: unknown; error: { code: string; message: string } | null }

const DAY = '2026-12-22'
const ID = `l-mine-${DAY}`
const EXERCISES = ['pushups', 'situps', 'squats', 'quad']
const person = (id: string, owner: string | null) => ({
  id,
  name: id,
  color: null,
  goal: 100,
  exercises: EXERCISES.map((x, row) => ({ id: x, name: x, unit: 'reps', mult: 1, col: 0, row })),
  col_labels: ['Gym'],
  owner_user_id: owner,
  visibility: 'private',
})
const row = (cells: Record<string, number>, date = DAY, who = 'mine'): Row => ({
  id: `l-${who}-${date}`,
  person_id: who,
  date,
  entries: Object.entries(cells).map(([eid, val]) => ({ eid, val })),
  img: null,
})

/** the server's tables */
let people: ReturnType<typeof person>[] = []
let rows: Row[] = []
/** what Chronicle's sittings count toward a cell: the part a typed total may not go below */
let counted: Array<{ person: string; exercise: string; on: string; value: number }> = []

/** what `numeric` holds of a sum: exact decimals, with none of a float's noise */
const numeric = (n: number) => Math.round(n * 1e6) / 1e6
const ok = (data: unknown = null): Answer => ({ data, error: null })
const no = (message: string, code = 'P0001'): Answer => ({ data: null, error: { code, message } })

/** `circuit_cell_set`, in the migration's order and words: the parts a grid save can reach */
function cellSet(a: Record<string, unknown>): Answer {
  const who = String(a.p_person)
  const exercise = String(a.p_exercise)
  const on = String(a.p_day)
  const total = Number(a.p_total)
  const owned = people.find((p) => p.id === who && p.owner_user_id === 'user-1')
  if (!owned) return no('you cannot change that person')
  if (!owned.exercises.some((x) => x.id === exercise)) return no('no such exercise')
  if (!(total >= 0) || total > 1e9) return no('that is not a number of anything')
  const sessions = counted
    .filter((x) => x.person === who && x.exercise === exercise && x.on === on)
    .reduce((n, x) => n + x.value, 0)
  const here = rows.filter((r) => r.person_id === who && r.date === on)
  const holding = here.filter((r) => r.entries.some((e) => e.eid === exercise))
  const manual = numeric(
    holding
      .flatMap((r) => r.entries)
      .filter((e) => e.eid === exercise)
      .reduce((n, e) => n + e.val, 0),
  )
  if (holding.length > 1) {
    return no(
      `that day has ${holding.length} logs holding this exercise — put them together before changing it`,
    )
  }
  if (Number(a.p_seen_sessions) !== sessions || Number(a.p_seen_manual) !== manual) {
    return no(
      `that day changed while you were typing — it is now ${numeric(sessions + manual)} (${sessions} from sessions)`,
    )
  }
  if (total < sessions) {
    return no(`sessions count ${sessions} on that day — lower them in Chronicle, in that day's log`)
  }
  /* ⚠️ exact, as the server's is. Subtracted as floats this agreed with the client's own noise, and
     took a number the server refuses every time */
  const v = numeric(total - sessions)
  let target = holding[0] ?? [...here].sort((x, y) => x.id.localeCompare(y.id))[0]
  if (!target) {
    if (v === 0) return ok({ total, sessions, manual: 0 })
    target = row({}, on, who)
    rows.push(target)
  }
  target.entries = [
    ...target.entries.filter((e) => e.eid !== exercise),
    ...(v > 0 ? [{ eid: exercise, val: v }] : []),
  ]
  changed('circuit_logs')
  return ok({ total, sessions, manual: v })
}

/** every write the server was sent, in the order it was sent */
const sent: string[] = []
/** while on, a write is sent and waits: the server takes it up when the test says */
let slow = false
/**
 * The writes that are out, oldest first. Calling one is the server taking it up and answering.
 * Called with `true` it was lost on the way: the server never has it, and the caller is told what
 * supabase-js says of a dropped connection, which is an answer with no code and not a throw.
 */
const out: Array<(lost?: boolean) => void> = []
const LOST = 'TypeError: Failed to fetch'
/** a write on its way. One called off before the server had it never gets there, whenever it goes */
function reaches<T>(what: string, take: () => T) {
  sent.push(what)
  let off = false
  const said = slow
    ? new Promise<T>((res) =>
        out.push((lost) => {
          if (!off) res(lost ? (no(LOST, '') as T) : take())
        }),
      )
    : Promise.resolve(take())
  return Object.assign(said, {
    abortSignal(s: AbortSignal) {
      s.addEventListener('abort', () => (off = true))
      return said
    },
  })
}
/** a cell write by name: the cell and its total, and the day or person when not the usual ones */
const cellName = (a: Record<string, unknown>) =>
  `${String(a.p_exercise)} = ${String(a.p_total)}` +
  (a.p_day === DAY ? '' : ` on ${String(a.p_day)}`) +
  (a.p_person === 'mine' ? '' : ` for ${String(a.p_person)}`)

/** while set, a board that is asked for is READ at once and answered when this lets go */
let held: Promise<void> | null = null
/** while on, a board that is asked for does not come */
let down = false
function reads(value: unknown): Promise<Answer> {
  const answer = down ? no(LOST, '') : ok(structuredClone(value))
  return (held ?? Promise.resolve()).then(() => answer)
}

/** who realtime tells when a row of a table changes */
const watching = new Map<string, Array<() => void>>()
const changed = (table: string) => (watching.get(table) ?? []).forEach((cb) => cb())

/**
 * `@>` between two jsonb lists of cells: everything in `b` is somewhere in `a`, in any order. A cell
 * is in another when each field it names is there and equal.
 */
const contains = (a: object[], b: object[]) =>
  b.every((want) =>
    a.some((has) =>
      Object.entries(want).every(([k, v]) => (has as Record<string, unknown>)[k] === v),
    ),
  )

const fake = {
  from(table: string) {
    return {
      select: () =>
        reads(table === 'circuit_people' ? people : table === 'circuit_logs' ? rows : []),
      /* only the columns it names, so the photograph on a row that is there stays on it */
      upsert: (r: Row) =>
        reaches(`row ${r.id}`, () => {
          const was = rows.find((x) => x.id === r.id)
          rows = [...rows.filter((x) => x !== was), { ...was, ...structuredClone(r) }]
          changed(table)
          return { error: null }
        }),
      /* the row or nothing: a key that is there already is refused */
      insert: (r: Row) =>
        reaches(`new row ${r.id}`, () => {
          if (rows.some((x) => x.id === r.id)) {
            return no('duplicate key value violates unique constraint "circuit_logs_pkey"', '23505')
          }
          rows = [...rows, structuredClone(r)]
          changed(table)
          return ok()
        }),
      /* ⚠️ THE CONDITIONS ARE ASKED OF THE ROW WHEN THE SERVER HAS IT, not when it is sent, and a
         delete that matches nothing is no error: it answers with no rows */
      delete: () => {
        const where: Array<(r: Row) => boolean> = []
        let id = ''
        let signal: AbortSignal | null = null
        const q = {
          eq(col: string, v: string) {
            if (col === 'id') id = v
            where.push((r) => (r as unknown as Record<string, unknown>)[col] === v)
            return q
          },
          containedBy(_col: 'entries', v: string) {
            where.push((r) => contains(JSON.parse(v) as Entry[], r.entries))
            return q
          },
          is(col: 'picture', v: null) {
            where.push((r) => (r[col] ?? null) === v)
            return q
          },
          select: () => q,
          abortSignal(s: AbortSignal) {
            signal = s
            return q
          },
          /* sent when it is awaited, which is PostgREST's shape */
          then<T>(res: (a: Answer) => T, rej?: (e: unknown) => T) {
            const call = reaches(`clear ${id}`, () => {
              const gone = rows.filter((r) => where.every((asks) => asks(r)))
              rows = rows.filter((r) => !gone.includes(r))
              if (gone.length) changed(table)
              return ok(gone.map((r) => ({ id: r.id })))
            })
            if (signal) call.abortSignal(signal)
            return call.then(res, rej)
          },
        }
        return q
      },
    }
  },
  rpc(name: string, args: Record<string, unknown>) {
    if (name === 'circuit_session_sums') return reads(counted)
    if (name === 'circuit_cell_set') return reaches(cellName(args), () => cellSet(args))
    return Promise.resolve(no(`Could not find the function public.${name}`, 'PGRST202'))
  },
  channel() {
    const ch = {
      on(_kind: string, filter: { table: string }, cb: () => void) {
        watching.set(filter.table, [...(watching.get(filter.table) ?? []), cb])
        return ch
      },
    }
    return ch
  },
  removeChannel: () => Promise.resolve('ok'),
}

/* the suite runs without a DOM, and the adapter keeps the board in localStorage */
const kept = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
  clear: () => kept.clear(),
})
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => fake,
  getSupabaseClientOrNull: () => fake,
  isSessionDefinitelyDead: () => false,
  subscribeLogged: () => undefined,
}))
const toasts: string[] = []
vi.mock('./toast', () => ({ showToast: (m: string) => void toasts.push(m) }))

const { createSupabaseAdapter } = await import('./supabaseAdapter')
const { CellRefused } = await import('./cellRefused')
const { createCircuitStore } = await import('./store')
const { daySave } = await import('./daySave')
type Store = ReturnType<typeof createCircuitStore>

/** everything already started has run as far as it can without the server */
const settle = (): Promise<unknown> =>
  vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(0) : new Promise((r) => setTimeout(r, 0))
/** the server works through what it is sent, oldest first, until nothing is out */
async function answerAll() {
  await settle()
  while (out.length) {
    out.shift()!()
    await settle()
  }
}
/** the same, newest first: two requests in flight at once are not promised an order */
async function answerNewestFirst() {
  await settle()
  while (out.length) {
    out.pop()!()
    await settle()
  }
}
/** what a caller was told about a save or a clear */
const told = (p: Promise<void>): Promise<string> =>
  p.then(
    () => 'saved',
    (e: unknown) => (e instanceof CellRefused ? `refused: ${e.message}` : `failed: ${String(e)}`),
  )
/** a day as the grid sends it: every cell it shows, under the id the grid gives that day */
const day = (cells: Record<string, number>, date = DAY, who = 'mine'): DayLog => ({
  id: `l-${who}-${date}`,
  personId: who,
  date,
  entries: EXERCISES.filter((x) => cells[x] > 0).map((eid) => ({ eid, val: cells[eid] })),
})
/** what the server holds typed into a day, cell by cell */
const holds = (date = DAY, who = 'mine') =>
  Object.fromEntries(
    rows
      .filter((r) => r.person_id === who && r.date === date)
      .flatMap((r) => r.entries)
      .map((e) => [e.eid, e.val]),
  )
/** the cells a board shows for a day */
const shows = (board: CircuitState, date = DAY, who = 'mine') =>
  Object.fromEntries(
    (board.logs.find((l) => l.personId === who && l.date === date)?.entries ?? []).map((e) => [
      e.eid,
      e.val,
    ]),
  )
/** the room, opened: a board loaded from the server and nothing kept from before */
async function open() {
  const a = createSupabaseAdapter()
  await a.load()
  return a
}
/** what the grid does 600ms after a number is typed: the day on screen, with that number in it */
function type(s: Store, eid: string, val: number) {
  const existing = s.getState().logs.find((l) => l.personId === 'mine' && l.date === DAY)
  const vals = new Map((existing?.entries ?? []).map((e) => [e.eid, e.val]))
  vals.set(eid, val)
  const entries = EXERCISES.map((x) => ({ eid: x, val: vals.get(x) ?? 0 })).filter((e) => e.val > 0)
  return s.saveLog(daySave(existing, 'mine', DAY, entries))
}

afterEach(() => void vi.useRealTimers())
beforeEach(() => {
  people = [person('mine', 'user-1'), person('second', 'user-1'), person('nobody', null)]
  rows = []
  counted = []
  sent.length = 0
  out.length = 0
  slow = false
  held = null
  down = false
  watching.clear()
  toasts.length = 0
  localStorage.clear()
})

describe('a cell typed while the save before it is still out', () => {
  it('is saved, and the cell before it is not sent a second time', async () => {
    const a = await open()
    slow = true
    const first = told(a.saveLog(day({ pushups: 24 })))
    const second = told(a.saveLog(day({ pushups: 24, situps: 20 })))
    await answerAll()
    expect([await first, await second]).toEqual(['saved', 'saved'])
    expect(holds()).toEqual({ pushups: 24, situps: 20 })
    expect(sent).toEqual(['pushups = 24', 'situps = 20'])
  })

  it('saves three cells typed in a row, each sent once', async () => {
    const a = await open()
    slow = true
    const all = [
      told(a.saveLog(day({ pushups: 24 }))),
      told(a.saveLog(day({ pushups: 24, situps: 20 }))),
      told(a.saveLog(day({ pushups: 24, situps: 20, squats: 20 }))),
    ]
    await answerAll()
    expect(await Promise.all(all)).toEqual(['saved', 'saved', 'saved'])
    expect(holds()).toEqual({ pushups: 24, situps: 20, squats: 20 })
    expect(sent).toEqual(['pushups = 24', 'situps = 20', 'squats = 20'])
  })

  /* the second waits for the first, and the third is typed while it does: it joins the second, and
     the 24 is never sent */
  it('lets one cell be typed three times: the last stands and nothing is refused', async () => {
    const a = await open()
    slow = true
    const all = [
      told(a.saveLog(day({ pushups: 2 }))),
      told(a.saveLog(day({ pushups: 24 }))),
      told(a.saveLog(day({ pushups: 240 }))),
    ]
    await answerAll()
    expect(await Promise.all(all)).toEqual(['saved', 'saved', 'saved'])
    expect(holds()).toEqual({ pushups: 240 })
    expect(sent).toEqual(['pushups = 2', 'pushups = 240'])
  })

  it('sends another day and another person at once, without waiting for it', async () => {
    const a = await open()
    slow = true
    const all = [
      told(a.saveLog(day({ pushups: 24 }))),
      told(a.saveLog(day({ pushups: 30 }, '2026-12-21'))),
      told(a.saveLog(day({ pushups: 12 }, DAY, 'second'))),
    ]
    await settle()
    /* all three are at the server before any has been answered */
    expect(sent).toEqual(['pushups = 24', 'pushups = 30 on 2026-12-21', 'pushups = 12 for second'])
    await answerNewestFirst()
    expect(await Promise.all(all)).toEqual(['saved', 'saved', 'saved'])
    expect([holds(), holds('2026-12-21'), holds(DAY, 'second')]).toEqual([
      { pushups: 24 },
      { pushups: 30 },
      { pushups: 12 },
    ])
  })

  /* 8 typed over 12 from a sitting. A total of 5 is below the sitting, which is a real refusal;
     the grid then puts the 20 back and adds a cell, while the first is still out */
  it('answers a refused save for itself, and saves the one typed behind it', async () => {
    rows = [row({ quad: 8 })]
    counted = [{ person: 'mine', exercise: 'quad', on: DAY, value: 12 }]
    const a = await open()
    slow = true
    const below = told(a.saveLog(day({ quad: 5 })))
    const after = told(a.saveLog(day({ quad: 20, pushups: 24 })))
    await answerAll()
    expect(await below).toBe(
      "refused: sessions count 12 on that day — lower them in Chronicle, in that day's log",
    )
    expect(await after).toBe('saved')
    expect(holds()).toEqual({ quad: 8, pushups: 24 })
  })

  /* the second number is typed over the first, so it was seen over a 2 the server never got */
  it('is saved over what the server does hold when the save before it was lost', async () => {
    rows = [row({ pushups: 1 })]
    const a = await open()
    slow = true
    const first = told(a.saveLog(day({ pushups: 2 }), day({ pushups: 1 })))
    const second = told(a.saveLog(day({ pushups: 24 }), day({ pushups: 2 })))
    out.shift()!(true)
    await answerAll()
    expect([await first, await second]).toEqual([`failed: Error: ${LOST}`, 'saved'])
    expect(holds()).toEqual({ pushups: 24 })
  })

  /* a board that did not load holds the writes made FROM it. This one was made from the board
     before, and is only waiting its turn */
  it('is still sent when a board asked for meanwhile does not load', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const a = await open()
    slow = true
    const first = told(a.saveLog(day({ pushups: 24 })))
    const second = told(a.saveLog(day({ pushups: 24, situps: 20 })))
    down = true
    expect((await a.reload!()).loadFailed?.length).toBeGreaterThan(0)
    quiet.mockRestore()
    await answerAll()
    expect([await first, await second]).toEqual(['saved', 'saved'])
    expect(holds()).toEqual({ pushups: 24, situps: 20 })
    /* and what is typed on that board waits for one that loads, as it always has */
    expect(await told(a.saveLog(day({ pushups: 24, situps: 20, squats: 20 })))).toContain(
      'the board did not load',
    )
  })

  /* the other way round for a clear. It takes a whole row on the word of the board, and by its turn
     the room says that board did not load */
  it('does not send a clear that was waiting when a board asked for meanwhile does not load', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    rows = [row({ pushups: 24 })]
    const a = await open()
    slow = true
    const save = told(a.saveLog(day({ pushups: 30 })))
    const clear = told(a.deleteLog(ID))
    down = true
    await a.reload!()
    quiet.mockRestore()
    await answerAll()
    expect(await save).toBe('saved')
    expect(await clear).toContain('the board did not load')
    expect(holds()).toEqual({ pushups: 30 })
  })
})

/**
 * Somebody nobody has claimed has no cell writer: their day goes as a whole row, which the server
 * takes whatever it holds. ⚠️ SO THE ORDER AND WHAT IS REMEMBERED ARE ALL THAT KEEP A NUMBER. Their
 * saves did not wait and were not remembered, and lost one three ways (review, 25 Dec 2026).
 */
describe('a person nobody has claimed', () => {
  const THEIRS = `l-nobody-${DAY}`
  /** what the grid does for them, 600ms after a number is typed */
  function typeFor(s: Store, eid: string, val: number) {
    const shown = s.getState().logs.find((l) => l.id === THEIRS)
    const cells = { ...(shown ? shows(s.getState(), DAY, 'nobody') : {}), [eid]: val }
    return s.saveLog(day(cells, DAY, 'nobody'))
  }
  async function room() {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    return s
  }

  it('has a day typed twice saved as whole rows, one after the other', async () => {
    const a = await open()
    slow = true
    const all = [
      told(a.saveLog(day({ pushups: 3 }, DAY, 'nobody'))),
      told(a.saveLog(day({ pushups: 3, situps: 4 }, DAY, 'nobody'))),
    ]
    await settle()
    expect(sent).toEqual([`row ${THEIRS}`])
    await answerNewestFirst()
    expect(await Promise.all(all)).toEqual(['saved', 'saved'])
    expect(sent).toEqual([`row ${THEIRS}`, `row ${THEIRS}`])
    expect(holds(DAY, 'nobody')).toEqual({ pushups: 3, situps: 4 })
  })

  it('keeps the number saved before one that was lost, when a third is typed before a board lands', async () => {
    const s = await room()
    held = new Promise<void>(() => undefined)
    await typeFor(s, 'pushups', 3)
    slow = true
    void typeFor(s, 'situps', 4)
    out.shift()!(true)
    await settle()
    expect(toasts).toEqual(['Not saved — check your connection'])
    expect(shows(s.getState(), DAY, 'nobody')).toEqual({ pushups: 3 })
    slow = false
    await typeFor(s, 'squats', 5)
    expect(holds(DAY, 'nobody')).toEqual({ pushups: 3, squats: 5 })
  })

  /* the store has its own save over the board for a few seconds, so the grid does not show the 9,
     and the whole row made from the grid wrote it away */
  it('keeps what another device typed that the grid is not showing yet', async () => {
    const s = await room()
    await typeFor(s, 'pushups', 3)
    rows[0].entries.push({ eid: 'situps', val: 9 })
    changed('circuit_logs')
    await vi.advanceTimersByTimeAsync(200)
    expect(shows(s.getState(), DAY, 'nobody')).toEqual({ pushups: 3 })
    await typeFor(s, 'squats', 5)
    expect(holds(DAY, 'nobody')).toEqual({ pushups: 3, situps: 9, squats: 5 })
  })

  it('keeps what is typed after a clear, whichever the server would have taken first', async () => {
    rows = [row({ pushups: 3 }, DAY, 'nobody')]
    const s = await room()
    slow = true
    void s.deleteLog(THEIRS)
    void typeFor(s, 'situps', 4)
    await answerNewestFirst()
    expect(toasts).toEqual([])
    expect(holds(DAY, 'nobody')).toEqual({ situps: 4 })
  })

  it('keeps what is typed after a clear on screen while the clear has no answer, and saves all of it', async () => {
    rows = [row({ pushups: 3 }, DAY, 'nobody')]
    const s = await room()
    slow = true
    void s.deleteLog(THEIRS)
    await vi.advanceTimersByTimeAsync(4100)
    /* a friend's edit brings a board, which still has the row */
    changed('circuit_people')
    await vi.advanceTimersByTimeAsync(200)
    expect(s.getState().logs.some((l) => l.id === THEIRS)).toBe(false)
    void typeFor(s, 'situps', 4)
    await vi.advanceTimersByTimeAsync(4500)
    changed('circuit_people')
    await vi.advanceTimersByTimeAsync(200)
    expect(shows(s.getState(), DAY, 'nobody')).toEqual({ situps: 4 })
    void typeFor(s, 'squats', 2)
    await answerAll()
    expect(toasts).toEqual([])
    expect(holds(DAY, 'nobody')).toEqual({ situps: 4, squats: 2 })
  })

  /* the page says so, and it is still so for them: the whole row goes */
  it('has an imported total replaced by what is typed over it, and put back by an undo', async () => {
    rows = [row({ __total__: 90 }, DAY, 'nobody')]
    const s = await room()
    await s.saveLog(day({ pushups: 3 }, DAY, 'nobody'))
    expect(holds(DAY, 'nobody')).toEqual({ pushups: 3 })
    await vi.advanceTimersByTimeAsync(5000)
    await s.undo()
    expect(holds(DAY, 'nobody')).toEqual({ __total__: 90 })
  })
})

/**
 * ⚠️ MILES ARE NOT WHOLE NUMBERS. The server subtracts exactly and a browser does not: 4.3 less 1.2
 * is 3.0999999999999996 here. Sent as what was seen under the cell, that is not the 3.1 the server
 * holds, so the cell was refused every time it was typed, by the sentence for a day that changed.
 */
describe('a decimal typed over a decimal from a sitting', () => {
  it('is saved again and again, and stored as the server subtracts it', async () => {
    counted = [{ person: 'mine', exercise: 'quad', on: DAY, value: 1.2 }]
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await type(s, 'quad', 4.3)
    expect(holds()).toEqual({ quad: 3.1 })
    await type(s, 'quad', 5)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ quad: 3.8 })
    /* and typed over what a fresh board brings, as well as over what was remembered here */
    await vi.advanceTimersByTimeAsync(5000)
    await type(s, 'quad', 5.6)
    await vi.advanceTimersByTimeAsync(5000)
    expect(shows(s.getState())).toEqual({ quad: 5.6 })
    await type(s, 'quad', 6)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ quad: 4.8 })
  })
})

/* undo and redo put a whole day back, and copy-last puts one in. Each is sent as the cells it
   changes, against the day that was on screen when it was pressed */
describe('a whole day put in at once', () => {
  it('takes back and puts again only the cell it is about, down to a day with nothing in it', async () => {
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await type(s, 'pushups', 24)
    await type(s, 'situps', 20)
    await s.undo()
    expect(holds()).toEqual({ pushups: 24 })
    await s.undo()
    expect(rows).toEqual([])
    await s.redo()
    await s.redo()
    expect(holds()).toEqual({ pushups: 24, situps: 20 })
    expect(sent).toEqual([
      'pushups = 24',
      'situps = 20',
      'situps = 0',
      `clear ${ID}`,
      'pushups = 24',
      'situps = 20',
    ])
    expect(toasts).toEqual([])
  })

  it('replaces the numbers that differ when the last workout is copied over them, in one go with what is waiting', async () => {
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    slow = true
    void type(s, 'pushups', 24)
    void type(s, 'situps', 20)
    const today = s.getState().logs.find((l) => l.id === ID)
    void s.saveLog(
      daySave(today, 'mine', DAY, [
        { eid: 'pushups', val: 24 },
        { eid: 'squats', val: 40 },
      ]),
    )
    await answerAll()
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ pushups: 24, squats: 40 })
    /* the 20 was never sent, and the 24 is not sent again */
    expect(sent).toEqual(['pushups = 24', 'situps = 0', 'squats = 40'])
  })
})

/**
 * ⚠️ UNDO TAKES BACK THE CELLS THAT EDIT MOVED, AND A DAY HAS MORE ON IT BY THEN. It used to put the
 * day back as it was before the edit, so everything that had reached the day since was sent back too,
 * under figures the server agreed with: 8 typed under a sitting became 3, and another device's number
 * went to 0 (review, 25 Dec 2026).
 */
describe('an edit undone on a day that has moved on', () => {
  /** long enough that the store has stopped putting its own save back over what lands */
  const later = () => vi.advanceTimersByTimeAsync(5000)
  async function room() {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    return s
  }
  const sat = (value: number, exercise = 'quad') =>
    void counted.push({ person: 'mine', exercise, on: DAY, value })

  it('leaves the 8 typed in another cell when a sitting has counted under it since', async () => {
    rows = [row({ quad: 8 })]
    const s = await room()
    await type(s, 'pushups', 24)
    await later()
    sat(5)
    await s.refresh()
    expect(shows(s.getState())).toEqual({ quad: 13, pushups: 24 })
    await s.undo()
    expect(holds()).toEqual({ quad: 8 })
    await s.redo()
    expect(holds()).toEqual({ quad: 8, pushups: 24 })
    expect(toasts).toEqual([])
  })

  it('does not type back in what a sitting counted, once the sitting is taken back', async () => {
    rows = [row({ quad: 8 })]
    sat(5)
    const s = await room()
    await type(s, 'pushups', 24)
    await later()
    counted = []
    await s.refresh()
    await s.undo()
    expect(holds()).toEqual({ quad: 8 })
    expect(toasts).toEqual([])
  })

  it('leaves the number another device typed since, through an undo and a redo', async () => {
    rows = [row({ pushups: 24 })]
    const s = await room()
    await type(s, 'squats', 20)
    await later()
    rows[0].entries.push({ eid: 'situps', val: 9 })
    await s.refresh()
    await s.undo()
    expect(holds()).toEqual({ pushups: 24, situps: 9 })
    await s.redo()
    expect(holds()).toEqual({ pushups: 24, situps: 9, squats: 20 })
    expect(toasts).toEqual([])
  })

  /* 8 made 10, then five counted under it: undone, the typed part is 8 again and the day reads 13 */
  it('puts back the typed part of its own cell when a sitting has counted under that one', async () => {
    rows = [row({ quad: 8 })]
    const s = await room()
    await type(s, 'quad', 10)
    await later()
    sat(5)
    await s.refresh()
    expect(shows(s.getState())).toEqual({ quad: 15 })
    await s.undo()
    expect(holds()).toEqual({ quad: 8 })
    expect(shows(s.getState())).toEqual({ quad: 13 })
    expect(toasts).toEqual([])
  })

  /* the 30 is somebody's number and is on no undo list here: written over, nothing brings it back */
  it('does not write over its own cell when another device has typed in that one since, and says so', async () => {
    rows = [row({ quad: 8 })]
    const s = await room()
    await type(s, 'quad', 10)
    await later()
    rows[0].entries = [{ eid: 'quad', val: 30 }]
    await s.refresh()
    await s.undo()
    expect(holds()).toEqual({ quad: 30 })
    expect(toasts).toEqual(['Not undone — that day has changed since'])
    expect(s.getHistoryState()).toEqual({ canUndo: false, canRedo: false })
  })

  it('leaves the day standing when a photograph has been put on it since', async () => {
    const s = await room()
    await type(s, 'pushups', 24)
    await later()
    rows[0].picture = 'pic-1'
    await s.refresh()
    await s.undo()
    expect(rows).toMatchObject([{ id: ID, entries: [], picture: 'pic-1' }])
    await s.redo()
    expect(rows).toMatchObject([
      { id: ID, entries: [{ eid: 'pushups', val: 24 }], picture: 'pic-1' },
    ])
    expect(toasts).toEqual([])
  })

  it('has nothing to do, and says nothing, when another device has cleared the day', async () => {
    const s = await room()
    await type(s, 'pushups', 24)
    await later()
    rows = []
    await s.refresh()
    sent.length = 0
    await s.undo()
    expect(sent).toEqual([])
    expect(toasts).toEqual([])
  })

  /* an imported total is not a cell and the cell writer cannot put one on a day */
  it('puts back an imported day that was cleared, the total and the cells beside it', async () => {
    rows = [row({ __total__: 500, pushups: 24 })]
    const s = await room()
    await s.deleteLog(ID)
    expect(rows).toEqual([])
    await s.undo()
    expect(holds()).toEqual({ __total__: 500, pushups: 24 })
    await later()
    expect(shows(s.getState())).toEqual({ __total__: 500, pushups: 24 })
    expect(toasts).toEqual([])
  })

  it('puts back an imported day without the part a sitting has counted since', async () => {
    rows = [row({ __total__: 500, quad: 8 })]
    const s = await room()
    await s.deleteLog(ID)
    await later()
    sat(5)
    await s.refresh()
    await s.undo()
    expect(holds()).toEqual({ __total__: 500, quad: 8 })
    await later()
    await s.refresh()
    expect(shows(s.getState())).toEqual({ __total__: 500, quad: 13 })
    expect(toasts).toEqual([])
  })

  /* the sitting keeps the day, so this is not a clear any more, and there is no taking a total off
     a day that stays */
  it('says so when it cannot clear an imported day again', async () => {
    rows = [row({ __total__: 500 })]
    const s = await room()
    await s.deleteLog(ID)
    await s.undo()
    await later()
    sat(5)
    await s.refresh()
    await s.redo()
    expect(toasts).toEqual(['Not saved — that day changed while you were typing'])
    expect(holds()).toEqual({ __total__: 500 })
    await later()
    expect(shows(s.getState())).toEqual({ __total__: 500, quad: 5 })
  })

  it('does not put an imported day back over one that is there again', async () => {
    rows = [row({ __total__: 500 })]
    const s = await room()
    await s.deleteLog(ID)
    rows = [row({ situps: 9 })]
    await s.undo()
    expect(toasts).toEqual(['Not saved — that day changed while you were typing'])
    expect(holds()).toEqual({ situps: 9 })
  })
})

describe('a day cleared while it is being typed into', () => {
  it('is cleared after the save that was out, whichever the server would have taken first', async () => {
    const a = await open()
    slow = true
    const save = told(a.saveLog(day({ pushups: 24 })))
    const clear = told(a.deleteLog(ID))
    await answerNewestFirst()
    expect([await save, await clear]).toEqual(['saved', 'saved'])
    expect(rows.filter((r) => r.date === DAY)).toEqual([])
  })

  it('can be typed into again at once', async () => {
    rows = [row({ pushups: 24 })]
    const a = await open()
    await a.deleteLog(ID)
    expect(await told(a.saveLog(day({ situps: 20 })))).toBe('saved')
    expect(holds()).toEqual({ situps: 20 })
  })

  /* the save waiting when the day is cleared is ahead of the clear and stays there: what is typed
     after the clear must not take its place */
  it('ends as it was last typed when saves, a clear and another save are all out together', async () => {
    const a = await open()
    slow = true
    const all = [
      told(a.saveLog(day({ pushups: 24 }))),
      told(a.saveLog(day({ pushups: 24, situps: 20 }))),
      told(a.deleteLog(ID)),
      told(a.saveLog(day({ squats: 20 }))),
    ]
    await answerAll()
    expect(await Promise.all(all)).toEqual(['saved', 'saved', 'saved', 'saved'])
    expect(holds()).toEqual({ squats: 20 })
  })

  it('stays cleared when a board read before the clear lands after it', async () => {
    rows = [row({ pushups: 24 })]
    const a = await open()
    let land!: () => void
    held = new Promise<void>((r) => (land = r))
    const board = a.reload!()
    held = null
    await a.deleteLog(ID)
    land()
    const shown = await board
    expect(await told(a.saveLog(day({ situps: 20 })))).toBe('saved')
    expect(holds()).toEqual({ situps: 20 })
    expect(shown.logs.some((l) => l.id === ID)).toBe(false)
  })
})

/**
 * Blanking the last number on screen clears the day, and a clear takes the whole row. The grid can be
 * a board behind the server, so the row can hold more than the grid was showing.
 *
 * ⚠️ THE SERVER IS WHO KNOWS. Asked of what this device has heard, a day nobody had told it about was
 * deleted whole (review, 25 Dec 2026), so the clear carries what was on screen and takes the row
 * only while that is still all there is on it.
 */
describe('a day cleared that holds something the grid was not showing', () => {
  const CHANGED = 'Not saved — that day changed while you were typing'
  async function room() {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    return s
  }

  it('is not cleared when nothing has told this device, and shows it as soon as the board lands', async () => {
    const s = await room()
    await type(s, 'pushups', 24)
    rows[0].entries.push({ eid: 'situps', val: 9 })
    await s.deleteLog(ID)
    expect(toasts).toEqual([CHANGED])
    expect(holds()).toEqual({ pushups: 24, situps: 9 })
    await vi.advanceTimersByTimeAsync(5000)
    expect(shows(s.getState())).toEqual({ pushups: 24, situps: 9 })
  })

  /* the sitting is Chronicle's and is not in the row, so the row is still all that was typed */
  it('is cleared when a sitting on screen in it has been taken back since', async () => {
    rows = [row({ quad: 8 })]
    counted = [{ person: 'mine', exercise: 'quad', on: DAY, value: 5 }]
    const s = await room()
    expect(shows(s.getState())).toEqual({ quad: 13 })
    const seen = s.getState().logs.find((l) => l.id === ID)!
    counted = []
    await s.refresh()
    await s.deleteLog(ID, seen)
    expect(toasts).toEqual([])
    expect(rows).toEqual([])
  })

  /* the same cell, and not the number that was blanked */
  it('is not cleared when the number in it has changed', async () => {
    rows = [row({ pushups: 24 })]
    const s = await room()
    rows[0].entries = [{ eid: 'pushups', val: 40 }]
    await s.deleteLog(ID)
    expect(toasts).toEqual([CHANGED])
    expect(holds()).toEqual({ pushups: 40 })
  })

  /* nothing is on it that was not on screen, and gone is what was asked for */
  it('is cleared when another device has already blanked part of it', async () => {
    rows = [row({ pushups: 24, situps: 9 })]
    const s = await room()
    rows = [row({ situps: 9 })]
    await s.deleteLog(ID)
    expect(toasts).toEqual([])
    expect(rows).toEqual([])
  })

  it('is not cleared behind a save that was refused for the number that is there', async () => {
    const s = await room()
    rows = [row({ pushups: 10 })]
    slow = true
    void type(s, 'pushups', 24)
    void s.deleteLog(ID)
    await answerAll()
    expect(toasts).toEqual([
      'Not saved — that day changed while you were typing — it is now 10 (0 from sessions)',
      CHANGED,
    ])
    expect(holds()).toEqual({ pushups: 10 })
  })

  /* a delete that failed answers with no rows, and so does one that found nothing to take */
  it('says the connection was lost when it was, and not that the day changed', async () => {
    rows = [row({ pushups: 24 })]
    const a = await open()
    slow = true
    const clear = told(a.deleteLog(ID))
    await vi.waitFor(() => expect(out).toHaveLength(1))
    out.shift()!(true)
    expect(await clear).toBe(`failed: Error: ${LOST}`)
    expect(holds()).toEqual({ pushups: 24 })
    /* and the day is still known here, so it can be cleared again */
    slow = false
    expect(await told(a.deleteLog(ID))).toBe('saved')
    expect(rows).toEqual([])
  })

  it('is not cleared when the photograph on it has not reached this screen', async () => {
    const s = await room()
    await type(s, 'pushups', 24)
    rows[0].picture = 'pic-1'
    await s.deleteLog(ID)
    expect(toasts).toEqual([CHANGED])
    expect(rows).toMatchObject([{ entries: [{ eid: 'pushups', val: 24 }], picture: 'pic-1' }])
  })

  /* the server puts a cell that was typed again at the end, and the screen leaves it where it was */
  it('is cleared whatever order the server holds the cells in', async () => {
    rows = [row({ pushups: 24, situps: 9 })]
    const s = await room()
    await type(s, 'pushups', 30)
    expect(rows[0].entries.map((e) => e.eid)).toEqual(['situps', 'pushups'])
    await s.deleteLog(ID)
    expect(toasts).toEqual([])
    expect(rows).toEqual([])
  })

  it('is not cleared, and shows what it holds, so the number is cleared by itself next', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await type(s, 'pushups', 24)
    /* another device types into the day, and the save's own echo brings it. The screen is still the
       day as it was typed */
    rows[0].entries.push({ eid: 'situps', val: 9 })
    await vi.advanceTimersByTimeAsync(200)
    expect(shows(s.getState())).toEqual({ pushups: 24 })
    await s.deleteLog(ID)
    await settle()
    expect(toasts).toEqual(['Not saved — that day changed while you were typing'])
    expect(holds()).toEqual({ pushups: 24, situps: 9 })
    expect(shows(s.getState())).toEqual({ pushups: 24, situps: 9 })
    /* with the 9 on screen, blanking the 24 is one cell */
    await type(s, 'pushups', 0)
    expect(holds()).toEqual({ situps: 9 })
    expect(sent).toEqual(['pushups = 24', `clear ${ID}`, 'pushups = 0'])
  })

  /* a photograph is not one of the day's numbers, and taking the row takes the comments and
     reactions on it too. The grid never asks for this; undo used to */
  it('is not cleared with a photograph on it, on screen or not', async () => {
    rows = [{ ...row({ pushups: 24, situps: 9 }), picture: 'pic-1' }]
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await s.deleteLog(ID)
    expect(toasts).toEqual([CHANGED])
    expect(rows).toMatchObject([{ picture: 'pic-1' }])
    expect(holds()).toEqual({ pushups: 24, situps: 9 })
  })

  it('is asked of a person nobody has claimed as well, cell by cell blanked or not', async () => {
    rows = [row({ pushups: 3, situps: 4 }, DAY, 'nobody')]
    const s = await room()
    await s.saveLog(day({ situps: 4 }, DAY, 'nobody'))
    await s.deleteLog(`l-nobody-${DAY}`)
    expect(toasts).toEqual([])
    expect(rows).toEqual([])
    rows = [row({ pushups: 3 }, '2026-12-21', 'nobody')]
    await s.refresh()
    rows[0].entries.push({ eid: 'situps', val: 9 })
    await s.deleteLog('l-nobody-2026-12-21')
    expect(toasts).toEqual([CHANGED])
    expect(holds('2026-12-21', 'nobody')).toEqual({ pushups: 3, situps: 9 })
  })
})

/**
 * ⚠️ THE ONE THE PLAYTEST HIT. Every cell write is echoed by realtime, the echo fetches the board a
 * beat later, and that fetch is read at one moment and lands at another. A cell saved in between is
 * on the server and not in that board.
 */
describe('a board read before a save and landing after it', () => {
  it('does not take the saved cell back: the next cell is saved and that one is not sent again', async () => {
    const a = await open()
    await a.saveLog(day({ pushups: 24 }))
    /* the echo's fetch: asked now and read now, with the first cell and not the second */
    let land!: () => void
    held = new Promise<void>((r) => (land = r))
    const board = a.reload!()
    held = null
    await a.saveLog(day({ pushups: 24, situps: 20 }))
    land()
    const shown = await board
    expect(await told(a.saveLog(day({ pushups: 24, situps: 20, squats: 20 })))).toBe('saved')
    expect(holds()).toEqual({ pushups: 24, situps: 20, squats: 20 })
    expect(sent).toEqual(['pushups = 24', 'situps = 20', 'squats = 20'])
    /* and the board that landed shows what had been saved by then */
    expect(shows(shown)).toEqual({ pushups: 24, situps: 20 })
  })

  /* the same through the store and the board's own channel, as the room runs it: one cell typed,
     answered, and echoed, then the next */
  it('saves a column typed top to bottom while each echo is still bringing the board', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await type(s, 'pushups', 24)
    /* realtime has told the board; a beat later it asks again, and the answer is slow */
    let land!: () => void
    held = new Promise<void>((r) => (land = r))
    await vi.advanceTimersByTimeAsync(200)
    held = null
    /* the next cell is typed and answered while that board is on its way */
    await type(s, 'situps', 20)
    land()
    await settle()
    /* and the third with that board landed and the next echo not yet asked for */
    await type(s, 'squats', 20)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ pushups: 24, situps: 20, squats: 20 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(shows(s.getState())).toEqual({ pushups: 24, situps: 20, squats: 20 })
  })

  /* for four seconds the store puts the save back over whatever lands, and past that the number is
     on screen only if the board that landed has it. A number that left the screen is typed again,
     over a blank, and refused */
  it('leaves the saved cell on screen when it is slower than the store keeps a save there', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await type(s, 'pushups', 24)
    /* the first echo's board: read with the pushups in it and not the situps */
    let land!: () => void
    held = new Promise<void>((r) => (land = r))
    await vi.advanceTimersByTimeAsync(200)
    /* and the second echo's, which has both, is not here by the end of this */
    held = new Promise<void>(() => undefined)
    await type(s, 'situps', 20)
    await vi.advanceTimersByTimeAsync(5000)
    land()
    await settle()
    expect(shows(s.getState())).toEqual({ pushups: 24, situps: 20 })
    await type(s, 'situps', 25)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ pushups: 24, situps: 25 })
  })

  it('still brings what changed elsewhere when it was asked for after the save', async () => {
    const a = await open()
    await a.saveLog(day({ pushups: 24 }))
    /* another device types situps into the same day */
    rows[0].entries.push({ eid: 'situps', val: 9 })
    expect(shows(await a.reload!())).toEqual({ pushups: 24, situps: 9 })
    expect(await told(a.saveLog(day({ pushups: 24, situps: 12 })))).toBe('saved')
    expect(holds()).toEqual({ pushups: 24, situps: 12 })
  })

  it('keeps both cells when it was asked for with one save out and one waiting', async () => {
    const a = await open()
    slow = true
    const first = told(a.saveLog(day({ pushups: 24 })))
    const second = told(a.saveLog(day({ pushups: 24, situps: 20 })))
    let land!: () => void
    held = new Promise<void>((r) => (land = r))
    const board = a.reload!()
    held = null
    await answerAll()
    land()
    const shown = await board
    slow = false
    const third = await told(a.saveLog(day({ pushups: 24, situps: 20, squats: 20 })))
    expect([await first, await second, third]).toEqual(['saved', 'saved', 'saved'])
    expect(holds()).toEqual({ pushups: 24, situps: 20, squats: 20 })
    expect(shows(shown)).toEqual({ pushups: 24, situps: 20 })
  })
})

/**
 * A real refusal: Chronicle counted five situps on another device, and this board has not heard.
 * The save is three cells, sent in order, and the second is the one that moved.
 */
describe('a save refused part of the way through', () => {
  const MOVED = 'that day changed while you were typing — it is now 5 (5 from sessions)'

  it('says the server reason, and the cell that landed before it is not sent again', async () => {
    const a = await open()
    counted.push({ person: 'mine', exercise: 'situps', on: DAY, value: 5 })
    expect(await told(a.saveLog(day({ pushups: 24, situps: 20, squats: 20 })))).toBe(
      `refused: ${MOVED}`,
    )
    expect(holds()).toEqual({ pushups: 24 })
    /* the next save shows the cell that landed and leaves the refused one alone */
    expect(await told(a.saveLog(day({ pushups: 24, squats: 20 })))).toBe('saved')
    expect(holds()).toEqual({ pushups: 24, squats: 20 })
    expect(sent).toEqual(['pushups = 24', 'situps = 20', 'squats = 20'])
  })

  /* the store answers a refusal by putting back the board this device kept, with the fresh one
     behind it. That board is from before the save, and the cell that landed has to be on it */
  it('leaves the cell that landed on screen, and the next cell typed does not take it back', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    counted.push({ person: 'mine', exercise: 'situps', on: DAY, value: 5 })
    /* every board asked for from here is slow */
    let land!: () => void
    held = new Promise<void>((r) => (land = r))
    await s.saveLog(day({ pushups: 24, situps: 20, squats: 20 }))
    await settle()
    expect(toasts).toEqual([`Not saved — ${MOVED}`])
    expect(holds()).toEqual({ pushups: 24 })
    expect(shows(s.getState())).toEqual({ pushups: 24 })
    toasts.length = 0
    await type(s, 'squats', 20)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ pushups: 24, squats: 20 })
    /* and the boards landing afterwards take neither cell off the screen */
    land()
    await vi.advanceTimersByTimeAsync(1000)
    expect(shows(s.getState())).toMatchObject({ pushups: 24, squats: 20 })
  })

  /**
   * ⚠️ A WRONG WRITE, NOT A REFUSAL. The cell here was saved whole, a moment before the one that
   * was refused. The board the store put back was kept before it, so it left the screen, and the
   * next cell typed sent it to the server as a 0 with the right figures under it: accepted.
   */
  it('does not send a cell saved just before it to the server as a 0', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    held = new Promise<void>(() => undefined)
    await type(s, 'pushups', 24)
    expect(holds()).toEqual({ pushups: 24 })
    counted.push({ person: 'mine', exercise: 'situps', on: DAY, value: 5 })
    await type(s, 'situps', 20)
    await settle()
    expect(toasts).toEqual([`Not saved — ${MOVED}`])
    await type(s, 'squats', 20)
    expect(holds()).toEqual({ pushups: 24, squats: 20 })
  })
})

/**
 * ⚠️ THE GRID HANDS OVER THE WHOLE DAY AS IT SHOWS IT, AND IT CAN BE BEHIND THE SERVER. The store
 * puts a save back over every board for a few seconds, a save can wait behind another, and a board
 * can bring news while it does. Each left the grid holding an older figure for a cell nobody had
 * typed in, and the save sent that figure back with the server's current ones under it: accepted.
 * Only the cells that were typed are the save's to send, with the figures that were on screen.
 */
describe('a day the grid shows older than the server holds it', () => {
  it('sends the cells that differ from the day the grid was showing, and no others', async () => {
    rows = [row({ pushups: 24, situps: 9 })]
    const a = await open()
    /* the grid is showing the day without the situps, and squats are typed into it */
    expect(await told(a.saveLog(day({ pushups: 24, squats: 20 }), day({ pushups: 24 })))).toBe(
      'saved',
    )
    expect(holds()).toEqual({ pushups: 24, situps: 9, squats: 20 })
    /* and showing no such day at all */
    expect(await told(a.saveLog(day({ quad: 3 }), null))).toBe('saved')
    expect(holds()).toEqual({ pushups: 24, situps: 9, squats: 20, quad: 3 })
    expect(sent).toEqual(['squats = 20', 'quad = 3'])
  })

  /* through the store, as the room runs it: the save's own echo brings the other device's cell,
     and the store shows the day as it was typed for a few seconds yet */
  it('does not take back what another device typed into the day when the next cell is typed', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await type(s, 'pushups', 24)
    rows[0].entries.push({ eid: 'situps', val: 9 })
    await vi.advanceTimersByTimeAsync(200)
    await type(s, 'squats', 20)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ pushups: 24, situps: 9, squats: 20 })
    expect(sent).toEqual(['pushups = 24', 'squats = 20'])
  })

  /* the same with a Chronicle sitting in place of the other device: a 0 for that cell is below
     what the sitting counts, so it was refused, and the cell that was typed went with it */
  it('is not refused over a cell a sitting counted into, which nobody typed in', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await type(s, 'pushups', 24)
    counted.push({ person: 'mine', exercise: 'situps', on: DAY, value: 5 })
    await vi.advanceTimersByTimeAsync(200)
    await type(s, 'squats', 20)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ pushups: 24, squats: 20 })
  })

  /* 8 typed into quad. A sitting counts five more while one save is out and one waits, and a
     board brings it: the save that waited was made on a grid showing 8 */
  it('leaves a cell alone when its news lands with one save out and one waiting', async () => {
    rows = [row({ quad: 8 })]
    const a = await open()
    slow = true
    const first = told(a.saveLog(day({ quad: 8, pushups: 24 })))
    const second = told(a.saveLog(day({ quad: 8, pushups: 24, situps: 20 })))
    counted.push({ person: 'mine', exercise: 'quad', on: DAY, value: 5 })
    await a.reload!()
    await answerAll()
    expect([await first, await second]).toEqual(['saved', 'saved'])
    /* the typed part is still 8, which is 13 with the sitting */
    expect(holds()).toEqual({ quad: 8, pushups: 24, situps: 20 })
    expect(sent).toEqual(['pushups = 24', 'situps = 20'])
  })

  /* the news is on the very cell that was typed. 10 typed over an 8 is two more by hand, or it is
     the day's new total with the five in it, and the server's rule is that nobody guesses. The
     board that lands while the save waits must not answer for the person */
  it('has a number refused when its cell got news while the save waited, and keeps what was typed', async () => {
    rows = [row({ quad: 8 })]
    const a = await open()
    slow = true
    const first = told(a.saveLog(day({ quad: 8, pushups: 24 }), day({ quad: 8 })))
    const second = told(a.saveLog(day({ quad: 10, pushups: 24 }), day({ quad: 8, pushups: 24 })))
    counted.push({ person: 'mine', exercise: 'quad', on: DAY, value: 5 })
    await a.reload!()
    await answerAll()
    expect([await first, await second]).toEqual([
      'saved',
      'refused: that day changed while you were typing — it is now 13 (5 from sessions)',
    ])
    expect(holds()).toEqual({ quad: 8, pushups: 24 })
  })

  /* and with nothing waiting: the other device's number is in what the adapter knows and not on
     screen, so a number typed over the blank would have replaced it with nothing said */
  it('has a number refused over one another device typed that the screen was not showing, and then shows it', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await type(s, 'pushups', 24)
    rows[0].entries.push({ eid: 'situps', val: 9 })
    await vi.advanceTimersByTimeAsync(200)
    await type(s, 'situps', 20)
    await settle()
    expect(toasts).toEqual([
      'Not saved — that day changed while you were typing — it is now 9 (0 from sessions)',
    ])
    expect(holds()).toEqual({ pushups: 24, situps: 9 })
    expect(shows(s.getState())).toEqual({ pushups: 24, situps: 9 })
    await type(s, 'situps', 20)
    expect(toasts).toHaveLength(1)
    expect(holds()).toEqual({ pushups: 24, situps: 20 })
  })
})

/**
 * A save that fails, with another typed behind it. The store answers the failure by painting the
 * board again, and the save behind is still to be sent.
 */
describe('a save lost on the way, with another waiting behind it', () => {
  it('leaves the one behind on screen and saved, when a third cell is typed before a board lands', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    /* no board lands from here on */
    held = new Promise<void>(() => undefined)
    slow = true
    void type(s, 'pushups', 24)
    void type(s, 'situps', 20)
    await settle()
    out.shift()!(true)
    await settle()
    expect(toasts).toEqual(['Not saved — check your connection'])
    /* the number that was not saved is off the screen, and the one still to be sent is on it */
    expect(shows(s.getState())).toEqual({ situps: 20 })
    await answerAll()
    slow = false
    expect(holds()).toEqual({ situps: 20 })
    await type(s, 'squats', 20)
    /* and the one that was lost is still not saved, which is what the room said */
    expect(holds()).toEqual({ situps: 20, squats: 20 })
    expect(shows(s.getState())).toEqual({ situps: 20, squats: 20 })
    expect(toasts).toHaveLength(1)
    /* so it is typed again, and it is there */
    await type(s, 'pushups', 24)
    expect(holds()).toEqual({ pushups: 24, situps: 20, squats: 20 })
    expect(toasts).toHaveLength(1)
  })
})

describe('a write the server never answers', () => {
  it('is given up on after fifteen seconds, and the save behind it is sent', async () => {
    vi.useFakeTimers()
    const a = await open()
    slow = true
    const first = told(a.saveLog(day({ pushups: 24 })))
    const second = told(a.saveLog(day({ pushups: 24, situps: 20 })))
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sent).toEqual(['pushups = 24'])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sent).toEqual(['pushups = 24', 'situps = 20'])
    expect(await first).toBe('failed: Error: the server did not answer')
    /* the first is still out; the second is taken up and answered */
    out.pop()!()
    expect(await second).toBe('saved')
    expect(holds()).toEqual({ situps: 20 })
    /* and the first goes at last. It was called off, so what the room said of it stays true */
    out.shift()!()
    expect(holds()).toEqual({ situps: 20 })
  })

  it('gives up on a clear the same way, and the day can be typed into after it', async () => {
    rows = [row({ pushups: 24 })]
    vi.useFakeTimers()
    const a = await open()
    slow = true
    const clear = told(a.deleteLog(ID))
    const after = told(a.saveLog(day({ situps: 20 })))
    await vi.advanceTimersByTimeAsync(15_000)
    expect(await clear).toBe('failed: Error: the server did not answer')
    expect(sent).toEqual([`clear ${ID}`, 'situps = 20'])
    /* the clear never reached the server, so the day is as it was with the new cell in it */
    out.pop()!()
    expect(await after).toBe('saved')
    expect(holds()).toEqual({ pushups: 24, situps: 20 })
    /* ⚠️ and it goes at last, which nothing on the server would refuse: a clear carries no figures.
       Only having been called off keeps the row, and the number typed since */
    out.shift()!()
    expect(holds()).toEqual({ pushups: 24, situps: 20 })
  })

  /* the store puts a save back over a board for four seconds, counted from when it was typed. A
     save that waited longer than that was off the screen at the next board, and the next number
     typed was then the whole day: the waiting cell was never sent and the one out went to 0 */
  it('keeps what is typed behind a slow save on screen, and saves all of it, when a board lands', async () => {
    vi.useFakeTimers()
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    slow = true
    void type(s, 'pushups', 24)
    void type(s, 'situps', 20)
    await vi.advanceTimersByTimeAsync(5000)
    /* a friend's edit brings a board */
    changed('circuit_people')
    await vi.advanceTimersByTimeAsync(200)
    expect(shows(s.getState())).toEqual({ pushups: 24, situps: 20 })
    void type(s, 'squats', 20)
    await answerAll()
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ pushups: 24, situps: 20, squats: 20 })
    expect(sent).toEqual(['pushups = 24', 'situps = 20', 'squats = 20'])
  })
})

/**
 * ⚠️ A DAY WITH EVERYTHING ON IT. Every day above starts with no sessions and no photograph, and a
 * day rebuilt without them passes all of it. What a sitting counts decides what a typed total is
 * stored as and whether the day may be cleared, and both are asked of the day as it is remembered.
 */
describe('a day holding a sitting and a photograph', () => {
  beforeEach(() => {
    rows = [{ ...row({ quad: 8 }), picture: 'pic-1' }]
    counted = [{ person: 'mine', exercise: 'quad', on: DAY, value: 12 }]
  })
  const REFUSED =
    "refused: sessions count 12 on that day — lower them in Chronicle, in that day's log"

  it('keeps both through a save, and through a board read before that save and landing after it', async () => {
    const a = await open()
    let land!: () => void
    held = new Promise<void>((r) => (land = r))
    const board = a.reload!()
    held = null
    /* a second cell, typed and saved while that board is on its way */
    expect(await told(a.saveLog(day({ quad: 20, pushups: 30 })))).toBe('saved')
    land()
    const today = (await board).logs.find((l) => l.id === ID)!
    expect(today.entries).toEqual([
      { eid: 'quad', val: 20 },
      { eid: 'pushups', val: 30 },
    ])
    expect(today.sessions).toEqual([{ eid: 'quad', val: 12 }])
    expect(today.picture).toBe('pic-1')
    /* 25 typed over the 20: sent against the 12 and the 8 under it, and stored as 13 */
    expect(await told(a.saveLog(day({ quad: 25, pushups: 30 })))).toBe('saved')
    expect(holds()).toEqual({ quad: 13, pushups: 30 })
    /* and the day is still not the grid's to clear */
    expect(await told(a.deleteLog(ID))).toBe(REFUSED)
    expect(sent).toEqual(['pushups = 30', 'quad = 25'])
  })

  it('shows a cell that is still out on the day as it is, the sitting and the photograph with it', async () => {
    const a = await open()
    slow = true
    const save = told(a.saveLog(day({ quad: 20, pushups: 30 })))
    const today = (await a.reload!()).logs.find((l) => l.id === ID)!
    expect(today.entries).toEqual([
      { eid: 'quad', val: 20 },
      { eid: 'pushups', val: 30 },
    ])
    expect(today.sessions).toEqual([{ eid: 'quad', val: 12 }])
    expect(today.picture).toBe('pic-1')
    /* and only for as long as it is out: the board kept for next visit is what the server holds */
    const kept = JSON.parse(localStorage.getItem('circuit_cloud_cache_v1')!) as CircuitState
    expect(shows(kept)).toEqual({ quad: 20 })
    await answerAll()
    expect(await save).toBe('saved')
  })
})

describe('the board this device kept, asked for again after a save', () => {
  it('shows the saved cell once a fresh board has landed in this session', async () => {
    const a = await open()
    await a.saveLog(day({ pushups: 24 }))
    held = new Promise<void>(() => undefined)
    expect(shows(await a.load())).toEqual({ pushups: 24 })
  })

  it('shows it, and saves the next cell, while the first fresh board is still out', async () => {
    /* an earlier visit keeps the board */
    await open()
    held = new Promise<void>(() => undefined)
    const a = createSupabaseAdapter()
    await a.load()
    await a.saveLog(day({ pushups: 24 }))
    /* the store asks again, as it does after any write that failed */
    const again = await a.load()
    expect(await told(a.saveLog(day({ pushups: 24, situps: 20 })))).toBe('saved')
    expect(holds()).toEqual({ pushups: 24, situps: 20 })
    expect(shows(again)).toEqual({ pushups: 24 })
  })
})
