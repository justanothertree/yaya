import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The adapter's save path for a person linked to an account — the half of §19g(2) that lives in
 * the browser. The Supabase client is a stand-in that records what was asked of it, because the
 * question here is which call the adapter makes and with what, not what the server does with it:
 * supabase/tests/circuit-grid-sessions.sql asks the server.
 */
type Call = { kind: 'rpc' | 'upsert' | 'delete'; name: string; args?: unknown }
const calls: Call[] = []
/** every function asked, readers included — `calls` keeps only the writes */
const asked: string[] = []
/** what the board's realtime channel was given to call on a change */
const onChange: Array<() => void> = []
let rpcAnswer: (
  name: string,
  args: Record<string, unknown>,
) => { data?: unknown; error?: unknown } = () => ({})

const tables: Record<string, unknown[]> = {}
/**
 * Reads that fail, by table or function name. ⚠️ A FAILURE RESOLVES, it does not throw: supabase-js
 * answers a dropped connection, a 5xx or an RLS refusal with `{ data: null, error }`, and this is
 * the error a dropped connection carries (no code at all).
 */
const failing = new Set<string>()
const failure = (name: string) => ({
  data: null,
  error: { code: '', message: `TypeError: Failed to fetch (${name})` },
})
/** while set, every table read waits on it — the fresh board has not landed yet */
let held: Promise<void> | null = null
/** while set, a cell write waits on it — sent, and not yet answered */
let writing: Promise<void> | null = null
/** a request, which supabase-js lets a caller call off. Nothing here waits long enough to be */
const request = <T>(answer: Promise<T>) => Object.assign(answer, { abortSignal: () => answer })
const fake = {
  from(table: string) {
    return {
      /* the rows are read when the query is ASKED, and only the answer waits — a query held in
         flight answers with the table as it was, which is what a slow response is */
      select: async () => {
        const rows = tables[table] ?? []
        if (held) await held
        return failing.has(table) ? failure(table) : { data: rows, error: null }
      },
      upsert: (row: unknown) => {
        calls.push({ kind: 'upsert', name: table, args: row })
        return request(Promise.resolve({ error: null }))
      },
      /* a thenable narrowed by any number of filters, which is PostgREST's shape. ⚠️ EVERY ONE THE
         ADAPTER USES: a stand-in without one throws, and a test that a write is refused would pass
         on that. The conditions themselves are asked in rapidEntry.test.ts */
      delete: () => {
        const where: Record<string, string> = {}
        const q = {
          eq(col: string, v: string) {
            where[col] = v
            return q
          },
          containedBy: () => q,
          is: () => q,
          select: () => q,
          abortSignal: () => q,
          then<T>(res: (a: { data: unknown[]; error: null }) => T, rej?: (e: unknown) => T) {
            calls.push({ kind: 'delete', name: table, args: where })
            return Promise.resolve({ data: [{ id: where.id }], error: null }).then(res, rej)
          },
        }
        return q
      },
    }
  },
  rpc(name: string, args: Record<string, unknown>) {
    asked.push(name)
    /* the readers run on every load; the calls recorded are the writes */
    if (name !== 'circuit_session_sums' && name !== 'circuit_manual_sums')
      calls.push({ kind: 'rpc', name, args })
    if (failing.has(name)) return request(Promise.resolve(failure(name)))
    const answer = { data: null, error: null, ...rpcAnswer(name, args) }
    return request(
      name === 'circuit_cell_set' && writing ? writing.then(() => answer) : Promise.resolve(answer),
    )
  },
  channel: () => ({
    on: (_kind: string, _filter: unknown, cb: () => void) => void onChange.push(cb),
  }),
}
/* the suite runs without a DOM; the adapter caches the board in localStorage, so it gets a fresh one */
const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
})
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => fake,
  getSupabaseClientOrNull: () => fake,
  isSessionDefinitelyDead: () => false,
  subscribeLogged: () => undefined,
}))
vi.mock('./toast', () => ({ showToast: () => undefined }))

const { createSupabaseAdapter } = await import('./supabaseAdapter')
const { CellRefused } = await import('./cellRefused')
const { createCircuitStore } = await import('./store')

/** where a real session's board is kept between visits */
const CACHE = 'circuit_cloud_cache_v1'
/** every promise the adapter started has settled — the fake answers at once, so a macrotask will do */
const settle = () => new Promise((r) => setTimeout(r, 0))

const person = (id: string, owner: string | null) => ({
  id,
  name: id,
  color: null,
  goal: 100,
  exercises: [{ id: 'quad', name: 'Quad Curl', unit: 'reps', mult: 1, col: 0, row: 0 }],
  col_labels: [],
  owner_user_id: owner,
  visibility: 'private',
})

afterEach(() => void vi.useRealTimers())
beforeEach(() => {
  calls.length = 0
  asked.length = 0
  onChange.length = 0
  failing.clear()
  held = null
  writing = null
  tables.circuit_people = [person('mine', 'user-1'), person('nobody', null)]
  tables.circuit_logs = [
    {
      id: 'l-mine-2026-11-07',
      person_id: 'mine',
      date: '2026-11-07',
      entries: [{ eid: 'quad', val: 8 }],
      img: null,
    },
  ]
  rpcAnswer = (name) =>
    name === 'circuit_session_sums'
      ? { data: [{ person: 'mine', exercise: 'quad', on: '2026-11-07', value: 12 }] }
      : {}
  localStorage.clear()
})

describe('saving a day for a person linked to an account', () => {
  it('sends each changed cell as a total, with what the screen saw under it', async () => {
    const a = createSupabaseAdapter()
    const s = await a.load()
    const day = s.logs.find((l) => l.id === 'l-mine-2026-11-07')!
    expect(day.entries).toEqual([{ eid: 'quad', val: 20 }])
    await a.saveLog({ ...day, entries: [{ eid: 'quad', val: 25 }] })
    expect(calls).toEqual([
      {
        kind: 'rpc',
        name: 'circuit_cell_set',
        args: {
          p_person: 'mine',
          p_exercise: 'quad',
          p_day: '2026-11-07',
          p_total: 25,
          p_seen_sessions: 12,
          p_seen_manual: 8,
        },
      },
    ])
  })

  it('says the server reason when a cell is refused', async () => {
    const a = createSupabaseAdapter()
    const s = await a.load()
    rpcAnswer = (name) =>
      name === 'circuit_cell_set'
        ? {
            error: {
              code: 'P0001',
              message: 'sessions count 12 on that day — lower them in Chronicle',
            },
          }
        : {}
    const day = s.logs.find((l) => l.id === 'l-mine-2026-11-07')!
    await expect(a.saveLog({ ...day, entries: [{ eid: 'quad', val: 5 }] })).rejects.toBeInstanceOf(
      CellRefused,
    )
  })

  it('will not delete a day whose cells hold sessions', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    await expect(a.deleteLog('l-mine-2026-11-07')).rejects.toThrow('sessions count 12 on that day')
    expect(calls.filter((c) => c.kind === 'delete')).toEqual([])
  })

  it('falls back to the old write only where the server has no cell writer and there are no sessions', async () => {
    rpcAnswer = (name) =>
      name === 'circuit_cell_set'
        ? {
            error: {
              code: 'PGRST202',
              message: 'Could not find the function public.circuit_cell_set',
            },
          }
        : { data: [] }
    const a = createSupabaseAdapter()
    const s = await a.load()
    const day = s.logs.find((l) => l.id === 'l-mine-2026-11-07')!
    await a.saveLog({ ...day, entries: [{ eid: 'quad', val: 9 }] })
    expect(calls.map((c) => `${c.kind} ${c.name}`)).toEqual([
      'rpc circuit_cell_set',
      'upsert circuit_logs',
    ])
  })
})

describe('saving a day for a person nobody has claimed', () => {
  it('writes the row as it always has', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    await a.saveLog({
      id: 'l-nobody-2026-11-07',
      personId: 'nobody',
      date: '2026-11-07',
      entries: [{ eid: 'quad', val: 3 }],
    })
    expect(calls.map((c) => `${c.kind} ${c.name}`)).toEqual(['upsert circuit_logs'])
  })
})

/**
 * ⚠️ THE STATE PRODUCTION IS IN, and for as long as no cutover runs: the grid's readers exist and
 * the conversion's does not (OPEN-DECISIONS §20d). So the board does not ask for the conversion's
 * reader at all. It used to ask on every load and read the 404 as "nobody is converted", which was
 * the right answer and left a red POST rpc/circuit_manual_sums in every member's console, on the
 * Circuit and on Ratings alike, again on every reopen and every friend's edit.
 */
describe('the conversion reader, which production does not have', () => {
  it('is not asked for when the board loads', async () => {
    await createSupabaseAdapter().load()
    expect(asked).toContain('circuit_session_sums')
    expect(asked).not.toContain('circuit_manual_sums')
  })

  it('is not asked for by the refresh behind a kept board, a reopen, or a friend’s edit', async () => {
    await createSupabaseAdapter().reload!()
    expect(localStorage.getItem(CACHE)).not.toBeNull()
    asked.length = 0
    const a = createSupabaseAdapter()
    a.subscribe(() => undefined)
    await a.load()
    await settle()
    await a.reload!()
    onChange[0]()
    /* the refetch waits a beat to gather a burst of changes into one load */
    await new Promise((r) => setTimeout(r, 400))
    /* three loads, each asking the reader production does have — so the count shows each one ran */
    expect(asked.filter((n) => n === 'circuit_session_sums')).toHaveLength(3)
    expect(asked).not.toContain('circuit_manual_sums')
  })
})

/**
 * ⚠️ THE DAY THE CONVERSION IS DEPLOYED, `{ conversion: true }` is that board. The reader not being
 * there is still excused on this path, because a cutover that flips the switch before the draft
 * lands must not break every board in the meantime — the refused call reads as "nobody is
 * converted", never as a broken board.
 */
describe('a server missing a reader', () => {
  const missing = (fn: string) => ({
    error: { code: 'PGRST202', message: `Could not find the function public.${fn}` },
  })
  it('loads the board when the conversion reader is not there, with the sessions still added in', async () => {
    rpcAnswer = (name) =>
      name === 'circuit_session_sums'
        ? { data: [{ person: 'mine', exercise: 'quad', on: '2026-11-07', value: 12 }] }
        : name === 'circuit_manual_sums'
          ? missing(name)
          : {}
    const s = await createSupabaseAdapter({ conversion: true }).load()
    expect(asked).toContain('circuit_manual_sums')
    const day = s.logs.find((l) => l.id === 'l-mine-2026-11-07')!
    expect(day.entries).toEqual([{ eid: 'quad', val: 20 }])
    expect(day.sessions).toEqual([{ eid: 'quad', val: 12 }])
  })

  it('keeps that board and saves from it, because a reader that is not there is an answer', async () => {
    rpcAnswer = (name) =>
      name === 'circuit_session_sums'
        ? { data: [{ person: 'mine', exercise: 'quad', on: '2026-11-07', value: 12 }] }
        : name === 'circuit_manual_sums'
          ? missing(name)
          : {}
    const a = createSupabaseAdapter({ conversion: true })
    const s = await a.load()
    expect(asked).toContain('circuit_manual_sums')
    expect(JSON.parse(localStorage.getItem(CACHE)!).logs).toEqual(s.logs)
    await a.saveLog({ ...s.logs[0], entries: [{ eid: 'quad', val: 25 }] })
    expect(calls.map((c) => `${c.kind} ${c.name}`)).toEqual(['rpc circuit_cell_set'])
  })

  /* ⚠️ THIS USED TO SAY THE OPPOSITE — "loads the board exactly as the rows say when neither reader
     is there" — about a server without the grid. Production has not been that server since
     20261110025332_circuit_grid_sessions was applied, so a session reader that is not found is
     something wrong, and reading it as "no sessions" is exactly what let a day holding sessions be
     deleted (the audit's circuit_session_sums row). */
  it('takes a session reader that is not there as a failed load, not as no sessions', async () => {
    rpcAnswer = (name) => missing(name)
    const a = createSupabaseAdapter()
    await a.load()
    expect(localStorage.getItem(CACHE)).toBeNull()
    await expect(a.deleteLog('l-mine-2026-11-07')).rejects.toThrow()
    expect(calls).toEqual([])
  })
})

/**
 * ⚠️ THE 27 NOV 2026 AUDIT (docs/2026-11-27-supabase-failure-audit.md), parts 2 and 4. Every read
 * here used to become `data ?? []`, so one table that did not answer was a board with nothing in
 * it — painted, cached over the good board for the next visit, and then SAVED from: a blank rating
 * editor erased a review, a blank day was typed over, and a day whose sessions did not load could be
 * deleted out from under them.
 *
 * ⚠️ EVERY TABLE HOLDS A ROW, deliberately. A table left at its default `[]` reads the same whether
 * its read worked or not, so a test of it would pass against the bug (CLAUDE.md §2, the fixture
 * sitting on defaults).
 */
describe('a board whose reads did not all answer', () => {
  beforeEach(() => {
    tables.circuit_movies = [{ id: 'm1', title: 'Heat', kind: 'movie', date: null, rt: null }]
    tables.circuit_watchlist = [{ id: 'w1', title: 'Ronin', rt: null, pool_id: 'pool-1' }]
    tables.circuit_person_groups = [{ person_id: 'mine', group_id: 'g1' }]
    tables.circuit_groups = [{ id: 'g1', name: 'Gym crew' }]
    tables.pools = [{ id: 'pool-1', name: 'Friday', audience: 'friends', owner_user_id: 'user-1' }]
    tables.pool_votes = [{ item_id: 'w1', user_id: 'user-1' }]
    tables.circuit_ratings = [
      {
        movie_id: 'm1',
        user_id: 'user-1',
        score: 8,
        icons: ['🔥'],
        review: { note: 'the bank scene' },
        picture: null,
      },
    ]
  })

  const READS = [
    'circuit_people',
    'circuit_logs',
    'circuit_movies',
    'circuit_watchlist',
    'circuit_person_groups',
    'circuit_groups',
    'pools',
    'pool_votes',
    'circuit_ratings',
    'circuit_session_sums',
  ]

  it.each(READS)('a failed %s read is not kept over the board this device had', async (read) => {
    const a = createSupabaseAdapter()
    await a.reload!()
    const good = localStorage.getItem(CACHE)
    expect(JSON.parse(good!).people).toHaveLength(2)
    failing.add(read)
    await a.reload!()
    expect(localStorage.getItem(CACHE)).toBe(good)
  })

  it('paints the board this device had, not a blank, when the fresh load fails', async () => {
    await createSupabaseAdapter().reload!()
    failing.add('circuit_people')
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await settle()
    expect(s.getState().people.map((p) => p.id)).toEqual(['mine', 'nobody'])
  })

  it('will not save or delete a rating while the ratings did not load', async () => {
    failing.add('circuit_ratings')
    const a = createSupabaseAdapter()
    await a.load()
    await expect(
      a.saveRating({ id: 'm1::user-1', movieId: 'm1', userId: 'user-1', score: 7 }),
    ).rejects.toThrow()
    await expect(a.deleteRating('m1::user-1')).rejects.toThrow()
    expect(calls).toEqual([])
  })

  it('will not write a day while the days did not load', async () => {
    failing.add('circuit_logs')
    const a = createSupabaseAdapter()
    await a.load()
    await expect(
      a.saveLog({
        id: 'l-nobody-2026-11-07',
        personId: 'nobody',
        date: '2026-11-07',
        entries: [{ eid: 'quad', val: 3 }],
      }),
    ).rejects.toThrow()
    expect(calls).toEqual([])
  })

  it('will not delete a day, or send its cells, while its sessions did not load', async () => {
    failing.add('circuit_session_sums')
    const a = createSupabaseAdapter()
    const s = await a.load()
    await expect(a.deleteLog('l-mine-2026-11-07')).rejects.toThrow()
    const day = s.logs.find((l) => l.id === 'l-mine-2026-11-07')!
    await expect(a.saveLog({ ...day, entries: [{ eid: 'quad', val: 25 }] })).rejects.toThrow()
    expect(calls).toEqual([])
  })

  it('takes a conversion reader that is there and fails as a failed load, not as nobody converted', async () => {
    failing.add('circuit_manual_sums')
    const a = createSupabaseAdapter({ conversion: true })
    const s = await a.load()
    const day = s.logs.find((l) => l.id === 'l-mine-2026-11-07')!
    await expect(a.saveLog({ ...day, entries: [{ eid: 'quad', val: 25 }] })).rejects.toThrow()
    expect(calls).toEqual([])
  })

  it('saves again once a load succeeds', async () => {
    failing.add('circuit_ratings')
    const a = createSupabaseAdapter()
    await a.load()
    failing.clear()
    await a.reload!()
    await a.saveRating({ id: 'm1::user-1', movieId: 'm1', userId: 'user-1', score: 7 })
    expect(calls.map((c) => `${c.kind} ${c.name}`)).toEqual(['upsert circuit_ratings'])
  })
})

/**
 * ⚠️ THE MOMENT BETWEEN THE KEPT BOARD AND THE FRESH ONE. `load()` paints the board this device
 * had at once and fetches the fresh one behind it — and the write path asks `lastLogs` and `linked`,
 * which only a fresh load used to fill. So for that beat a linked person's day was saved as a plain
 * row (its sessions typed into it as if they were the manual part), and a day the screen showed
 * holding sessions could be deleted: the same harm as a failed session read, through another door.
 */
describe('the board this device had, before the fresh one lands', () => {
  async function keptBoardShowing() {
    await createSupabaseAdapter().reload!()
    let release!: () => void
    held = new Promise<void>((r) => (release = r))
    const a = createSupabaseAdapter()
    const s = await a.load()
    return { a, s, release }
  }

  it('will not delete a day it shows holding sessions', async () => {
    const { a, release } = await keptBoardShowing()
    await expect(a.deleteLog('l-mine-2026-11-07')).rejects.toThrow('sessions count 12 on that day')
    expect(calls.filter((c) => c.kind === 'delete')).toEqual([])
    release()
    await settle()
  })

  it('sends a linked person’s cell through the cell writer, against what it shows', async () => {
    const { a, s, release } = await keptBoardShowing()
    const day = s.logs.find((l) => l.id === 'l-mine-2026-11-07')!
    expect(day.entries).toEqual([{ eid: 'quad', val: 20 }])
    await a.saveLog({ ...day, entries: [{ eid: 'quad', val: 25 }] })
    expect(calls.map((c) => `${c.kind} ${c.name}`)).toEqual(['rpc circuit_cell_set'])
    expect(calls[0].args).toMatchObject({ p_seen_sessions: 12, p_seen_manual: 8 })
    release()
    await settle()
  })
})

/**
 * A board asked for earlier, landing after one asked for later (review of §30f, 4 Dec 2026). On an
 * invite link the room's first load and the join's own refresh overlap by construction, and the
 * first load coming back last put back the board from before the join.
 */
describe('two boards in flight at once', () => {
  const before = [{ id: 'g-old', name: 'The Crew' }]
  const after = [...before, { id: 'g-new', name: 'Band' }]

  it('answers a fetch that comes back behind a later one with the later board', async () => {
    tables.circuit_groups = before
    const a = createSupabaseAdapter()
    let release!: () => void
    held = new Promise<void>((r) => (release = r))
    const first = a.reload!()
    held = null
    tables.circuit_groups = after
    const second = await a.reload!()
    expect(second.groups!.map((g) => g.id)).toEqual(['g-old', 'g-new'])
    release()
    expect((await first).groups!.map((g) => g.id)).toEqual(['g-old', 'g-new'])
    /* and the copy kept for next visit is the later one too */
    expect(
      JSON.parse(localStorage.getItem(CACHE)!).groups.map((g: { id: string }) => g.id),
    ).toEqual(['g-old', 'g-new'])
  })

  it('keeps the join on the board when the room’s first load lands after the join’s refresh', async () => {
    tables.circuit_groups = before
    const s = createCircuitStore()
    const a = createSupabaseAdapter()
    let release!: () => void
    held = new Promise<void>((r) => (release = r))
    /* the room opens: its first load goes out, and is slow */
    const opened = s.init(a)
    held = null
    /* the join lands, and its refresh goes out after it */
    tables.circuit_groups = after
    await s.refresh()
    expect(s.getState().groups!.map((g) => g.id)).toEqual(['g-old', 'g-new'])
    release()
    await opened
    expect(s.getState().groups!.map((g) => g.id)).toEqual(['g-old', 'g-new'])
  })

  it('still takes an earlier whole board when the later one failed', async () => {
    tables.circuit_groups = after
    const a = createSupabaseAdapter()
    let release!: () => void
    held = new Promise<void>((r) => (release = r))
    const first = a.reload!()
    held = null
    failing.add('circuit_groups')
    const second = await a.reload!()
    expect(second.loadFailed).toEqual(['circuit_groups'])
    failing.clear()
    release()
    expect((await first).groups!.map((g) => g.id)).toEqual(['g-old', 'g-new'])
  })

  /**
   * ⚠️ WHAT THE SCREEN IS TOLD AND WHAT THE ADAPTER DOES ABOUT A WRITE ARE ONE ANSWER (review,
   * 10 Dec 2026). The screen gates on the board's mark and the adapter on its own record of the
   * failure, and a fetch answered with the later board used to hand it back unmarked whatever had
   * failed since: Retry came off the screen and the next save was refused with "Retry first".
   *
   * ⚠️ `failing` IS READ WHEN A TABLE ANSWERS, not when it is asked — so it is cleared before the
   * held fetch is let go, and the oldest lands WHOLE. Left set, it would fail that fetch as well.
   */
  it('keeps the mark when the oldest lands last, behind a whole board and a newer one that failed', async () => {
    tables.circuit_groups = before
    const a = createSupabaseAdapter()
    let release!: () => void
    held = new Promise<void>((r) => (release = r))
    const oldest = a.reload!()
    held = null
    tables.circuit_groups = after
    expect((await a.reload!()).loadFailed).toBeUndefined()
    failing.add('circuit_groups')
    expect((await a.reload!()).loadFailed).toEqual(['circuit_groups'])
    failing.clear()
    release()
    const shown = await oldest
    expect(shown.loadFailed).toEqual(['circuit_groups'])
    /* and it is the later whole board under the mark — not the oldest's own rows, and never a
       blank made of the failure */
    expect(shown.groups!.map((g) => g.id)).toEqual(['g-old', 'g-new'])
    await expect(
      a.saveRating({ id: 'm1::user-1', movieId: 'm1', userId: 'user-1', score: 7 }),
    ).rejects.toThrow('the board did not load')
    expect(calls).toEqual([])
  })

  /* the other way round, and the commoner one in the field: a request that hung and then errored,
     after a later load had already brought the board. Its failure is about rows nobody is shown. */
  it('answers a fetch that failed behind a later whole board with that board, and goes on saving', async () => {
    tables.circuit_groups = before
    const a = createSupabaseAdapter()
    let release!: () => void
    held = new Promise<void>((r) => (release = r))
    const first = a.reload!()
    held = null
    tables.circuit_groups = after
    await a.reload!()
    /* read when the held fetch answers, so this fails the earlier one and only it */
    failing.add('circuit_groups')
    release()
    const shown = await first
    expect(shown.loadFailed).toBeUndefined()
    expect(shown.groups!.map((g) => g.id)).toEqual(['g-old', 'g-new'])
    await a.saveRating({ id: 'm1::user-1', movieId: 'm1', userId: 'user-1', score: 7 })
    expect(calls.map((c) => `${c.kind} ${c.name}`)).toEqual(['upsert circuit_ratings'])
  })

  /**
   * ⚠️ A WRONG WRITE, NOT A STALE SCREEN. A linked person's day was saved as the cells that differed
   * from what the adapter last knew the day to be. Answered with the later board, the first load
   * put the screen back to before the save and left the adapter's copy after it — so the next cell
   * typed on that day sent the saved one back to its old value as well, and with the figures the
   * server holds under it, so nothing refused.
   *
   * ⚠️ A SAVE HAS BEEN THE CELLS THAT DIFFER FROM THE DAY ON SCREEN SINCE 24 DEC 2026
   * (rapidEntry.test.ts), so that write cannot be made this way any more, and what is sent below
   * says so whatever the screen shows. What is left to get wrong is the screen: a saved number gone
   * from it, which somebody types again and has refused. So each asks what the day shows once the
   * older board is in, in the three ways it can arrive.
   */
  describe('a cell saved on the later board, and then the earlier one lands', () => {
    const DAY = 'l-mine-2026-11-07'
    /** a linked person with two cells on one day: 8 typed and 12 from sessions, and 4 typed */
    function twoCells() {
      tables.circuit_people = [
        {
          ...person('mine', 'user-1'),
          exercises: [
            { id: 'quad', name: 'Quad Curl', unit: 'reps', mult: 1, col: 0, row: 0 },
            { id: 'calf', name: 'Calf Raise', unit: 'reps', mult: 1, col: 1, row: 0 },
          ],
        },
        person('nobody', null),
      ]
      tables.circuit_logs = [
        {
          id: DAY,
          person_id: 'mine',
          date: '2026-11-07',
          entries: [
            { eid: 'quad', val: 8 },
            { eid: 'calf', val: 4 },
          ],
          img: null,
        },
      ]
    }
    function room() {
      const s = createCircuitStore()
      const a = createSupabaseAdapter()
      const day = () => s.getState().logs.find((l) => l.id === DAY)!
      const typed = (eid: string, val: number) => ({
        ...day(),
        entries: day().entries.map((e) => (e.eid === eid ? { ...e, val } : e)),
      })
      const cells = () =>
        calls
          .filter((c) => c.name === 'circuit_cell_set')
          .map((c) => {
            const sent = c.args as { p_exercise: string; p_total: number }
            return `${sent.p_exercise} = ${sent.p_total}`
          })
      return { s, a, day, typed, cells }
    }
    const saved = [
      { eid: 'quad', val: 25 },
      { eid: 'calf', val: 4 },
    ]

    /* ⚠️ LONG AFTER, which is the half that matters. For a few seconds the store puts its own
       writes back on top of whatever lands, and that alone kept this green with the board
       answered bare. A first load that hangs is not that quick — past those seconds, the only
       thing keeping the saved cell on screen is the board the adapter answers with. */
    it('is not sent back to its old value when the room’s first load lands long after the save', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      twoCells()
      const { s, a, day, typed, cells } = room()
      let release!: () => void
      held = new Promise<void>((r) => (release = r))
      /* the room opens: its first load goes out, and is slow */
      const opened = s.init(a)
      held = null
      /* a later board lands, and a cell is typed on it and saved */
      await s.refresh()
      expect(day().entries).toEqual([
        { eid: 'quad', val: 20 },
        { eid: 'calf', val: 4 },
      ])
      await s.saveLog(typed('quad', 25))
      expect(cells()).toEqual(['quad = 25'])
      /* the first load lands behind it, and what was saved is still what the screen shows */
      vi.setSystemTime(Date.now() + 60_000)
      release()
      await opened
      expect(day().entries).toEqual(saved)
      calls.length = 0
      /* a different cell of that day */
      await s.saveLog(typed('calf', 6))
      expect(cells()).toEqual(['calf = 6'])
    })

    /**
     * ⚠️ THE SAME BOARD ARRIVING THE OTHER WAY: behind a kept board, as a friend's edit does, where
     * the answer goes out through the channel and not from `load`. Long after again: for its first
     * few seconds the store puts the save back on top and this could not fail.
     */
    it('stays on screen when the board behind a kept one lands long after the save', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      twoCells()
      /* this device has a kept board */
      await createSupabaseAdapter().reload!()
      const { s, a, day, typed, cells } = room()
      let release!: () => void
      held = new Promise<void>((r) => (release = r))
      /* the room opens on it at once, and the fresh board behind it is slow */
      await s.init(a)
      held = null
      await s.refresh()
      await s.saveLog(typed('quad', 25))
      expect(cells()).toEqual(['quad = 25'])
      vi.setSystemTime(Date.now() + 60_000)
      release()
      await settle()
      expect(day().entries).toEqual(saved)
      calls.length = 0
      await s.saveLog(typed('calf', 6))
      expect(cells()).toEqual(['calf = 6'])
    })

    /**
     * ⚠️ AND WITH THE SAVE STILL ON ITS WAY. The first load landing between a cell write being sent
     * and being answered wiped the typed cell off the screen. The adapter puts what is still out on
     * every board it answers with; the store's own way of keeping it is asked in store.test.ts.
     */
    it('stays on screen when the first load lands while its save is still out', async () => {
      twoCells()
      const { s, a, day, typed, cells } = room()
      let release!: () => void
      held = new Promise<void>((r) => (release = r))
      const opened = s.init(a)
      held = null
      await s.refresh()
      /* the cell is typed and its save is sent, and not yet answered */
      let answer!: () => void
      writing = new Promise<void>((r) => (answer = r))
      const saving = s.saveLog(typed('quad', 25))
      release()
      await opened
      expect(day().entries).toEqual(saved)
      answer()
      await saving
      writing = null
      calls.length = 0
      await s.saveLog(typed('calf', 6))
      expect(cells()).toEqual(['calf = 6'])
    })
  })
})

describe("a person's colour from the server", () => {
  /* ⚠️ the column is plain text, so the owner of a person can store anything in it, and every
     place it is drawn is a `background:` — see safeColor in catColors.ts */
  it('lets a hex colour through and turns anything else into grey', async () => {
    tables.circuit_people = [
      { ...person('mine', 'user-1'), color: '#2ec4b6' },
      { ...person('pixel', 'user-2'), color: 'url(https://a.example/px.gif)' },
      { ...person('blend', 'user-3'), color: 'red; background-image: url(https://a.example/x)' },
      { ...person('short', 'user-4'), color: '#fA0' },
    ]
    const s = await createSupabaseAdapter().load()
    const colour = Object.fromEntries(s.people.map((p) => [p.id, p.color]))
    expect(colour).toEqual({ mine: '#2ec4b6', pixel: '#888', blend: '#888', short: '#fA0' })
  })
})
