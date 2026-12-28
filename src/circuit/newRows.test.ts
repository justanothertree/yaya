import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Movie, Pool } from './types'

/**
 * ⚠️ A SERVER THAT KEEPS THE RULE THAT REFUSED EVERYBODY. A stand-in that accepts any write says
 * this works whichever verb the app sends, which is how the app's own preview said so for seven
 * weeks. This one holds rows, and answers the way Postgres does for a member who is not an admin:
 *
 *   an insert of an id it holds        23505, duplicate key
 *   an upsert of an id it does NOT     42501, refused by the row policy — the bug, kept on purpose
 *   an upsert of an id it holds        the row is replaced
 *
 * supabase/tests/new-reviews-and-pools.sql asks the real policies the same three questions.
 */
type Row = Record<string, unknown>
type Refusal = { code: string; message: string }
const held: Record<string, Map<string, Row>> = { circuit_movies: new Map(), pools: new Map() }
const sent: string[] = []
/** refuse the next write with this, whatever it is */
let refuse: Refusal | null = null
/** the rows a board read answers with, where that is not simply what is held */
let boardOf: Record<string, Row[]> = {}
/** while set, a board that is asked for is READ at once and answered when this lets go */
let late: Promise<void> | null = null

const policy = (table: string): Refusal => ({
  code: '42501',
  message: `new row violates row-level security policy for table "${table}"`,
})
function write(verb: 'insert' | 'upsert', table: string, row: Row): { error: Refusal | null } {
  sent.push(`${verb} ${table} ${String(row.id)}`)
  if (refuse) {
    const error = refuse
    refuse = null
    return { error }
  }
  const rows = held[table]
  const there = rows.has(String(row.id))
  if (verb === 'insert' && there)
    return {
      error: { code: '23505', message: 'duplicate key value violates unique constraint' },
    }
  if (verb === 'upsert' && !there) return { error: policy(table) }
  rows.set(String(row.id), { ...row })
  return { error: null }
}
const fake = {
  from: (table: string) => ({
    select: async () => {
      const data = boardOf[table] ?? [...(held[table]?.values() ?? [])]
      await late
      return { data, error: null }
    },
    insert: async (row: Row) => write('insert', table, row),
    upsert: async (row: Row) => write('upsert', table, row),
    delete: () => ({
      eq: async (_col: string, id: string) => {
        sent.push(`delete ${table} ${id}`)
        held[table].delete(id)
        return { error: null }
      },
    }),
  }),
  rpc: async () => ({ data: [], error: null }),
  channel: () => ({ on: () => undefined }),
}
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
const said: string[] = []
vi.mock('./toast', () => ({ showToast: (t: string) => void said.push(t) }))

const { createSupabaseAdapter } = await import('./supabaseAdapter')
const { createCircuitStore } = await import('./store')

const DUMPLINGS: Movie = {
  id: 'm-dumplings',
  title: 'Dumplings',
  kind: 'meal',
  date: '2026-12-24',
  rt: '88%',
  ratings: {},
  groupId: 'g-crew',
}
const DUMPLINGS_ROW = {
  id: 'm-dumplings',
  title: 'Dumplings',
  kind: 'meal',
  date: '2026-12-24',
  rt: '88%',
  group_id: 'g-crew',
}
const FRIDAY: Pool = {
  id: 'p-friday',
  name: 'Friday',
  audience: 'selected',
  ownerUserId: 'josh',
}
const FRIDAY_ROW = {
  id: 'p-friday',
  name: 'Friday',
  audience: 'selected',
  owner_user_id: 'josh',
}

beforeEach(() => {
  held.circuit_movies = new Map([
    [
      'm-heat',
      { id: 'm-heat', title: 'Heat', kind: 'movie', date: null, rt: '83%', group_id: 'g-crew' },
    ],
  ])
  held.pools = new Map([
    ['p-old', { id: 'p-old', name: 'Sundays', audience: 'friends', owner_user_id: 'josh' }],
  ])
  boardOf = {}
  late = null
  refuse = null
  sent.length = 0
  said.length = 0
  localStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => void vi.restoreAllMocks())

describe('something the server has never held', () => {
  it('a member’s new review is kept, whole', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    await a.saveMovie(DUMPLINGS)
    expect(held.circuit_movies.get('m-dumplings')).toEqual(DUMPLINGS_ROW)
  })

  it('a member’s new pool is kept, whole', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    await a.savePool(FRIDAY)
    expect(held.pools.get('p-friday')).toEqual(FRIDAY_ROW)
  })

  it('and stays on the screen, with nothing said about it', async () => {
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await s.saveMovie(DUMPLINGS)
    await s.savePool(FRIDAY)
    expect(said).toEqual([])
    expect(s.getState().movies.map((m) => m.title)).toEqual(['Heat', 'Dumplings'])
    expect(s.getState().pools?.map((p) => p.name)).toEqual(['Sundays', 'Friday'])
  })
})

describe('something the server holds', () => {
  it('a loaded review and a loaded pool are edited in one write each', async () => {
    const a = createSupabaseAdapter()
    const board = await a.load()
    await a.saveMovie({ ...board.movies[0], kind: 'show' })
    await a.savePool({ ...board.pools![0], name: 'Mondays' })
    expect(sent).toEqual(['upsert circuit_movies m-heat', 'upsert pools p-old'])
    expect(held.circuit_movies.get('m-heat')).toMatchObject({
      title: 'Heat',
      kind: 'show',
      rt: '83%',
      group_id: 'g-crew',
    })
    expect(held.pools.get('p-old')).toMatchObject({ name: 'Mondays', audience: 'friends' })
  })

  it('an edit made straight after adding it, before any board comes back, is kept', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    await a.saveMovie(DUMPLINGS)
    await a.saveMovie({ ...DUMPLINGS, kind: 'drink' })
    expect(sent).toEqual(['insert circuit_movies m-dumplings', 'upsert circuit_movies m-dumplings'])
    expect(held.circuit_movies.get('m-dumplings')).toEqual({ ...DUMPLINGS_ROW, kind: 'drink' })
  })

  /* a save whose answer was lost and is made again, and an edit from a board that never loaded it */
  it('one the board does not know about is edited, not refused as a duplicate', async () => {
    boardOf = { circuit_movies: [], pools: [] }
    held.circuit_movies.set('m-dumplings', { ...DUMPLINGS_ROW, title: 'Dumplngs' })
    held.pools.set('p-friday', { ...FRIDAY_ROW, name: 'Fri' })
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await s.saveMovie(DUMPLINGS)
    await s.savePool(FRIDAY)
    expect(held.circuit_movies.get('m-dumplings')).toEqual(DUMPLINGS_ROW)
    expect(held.pools.get('p-friday')).toEqual(FRIDAY_ROW)
    expect(said).toEqual([])
  })

  it('a review or a pool deleted and then brought back is a new one again', async () => {
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    await s.deleteMovie('m-heat')
    await s.undo()
    await s.deletePool('p-old')
    await s.undo()
    expect(said).toEqual([])
    expect(held.circuit_movies.get('m-heat')).toMatchObject({ title: 'Heat', rt: '83%' })
    expect(held.pools.get('p-old')).toMatchObject({ name: 'Sundays', audience: 'friends' })
  })
})

describe('a refusal that is not a duplicate', () => {
  it('is said out loud and taken back off the screen, not tried again as an edit', async () => {
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    refuse = policy('circuit_movies')
    await s.saveMovie(DUMPLINGS)
    await new Promise((r) => setTimeout(r, 0))
    expect(sent).toEqual(['insert circuit_movies m-dumplings'])
    expect(said).toEqual([
      'Not saved — the database refused it. That is a bug here, not something you did.',
    ])
    expect(s.getState().movies.map((m) => m.title)).toEqual(['Heat'])
  })

  it('leaves it new, so the next try is an insert again', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    refuse = { code: '', message: 'TypeError: Failed to fetch' }
    await expect(a.saveMovie(DUMPLINGS)).rejects.toThrow('Failed to fetch')
    await a.saveMovie(DUMPLINGS)
    expect(held.circuit_movies.get('m-dumplings')).toEqual(DUMPLINGS_ROW)
  })
})

/**
 * What is new is read off the last board, and a board is read at one moment and lands at another. An
 * add or a delete made in between is not in it (`wroteAt` in supabaseAdapter.ts).
 */
describe('a board that is slow to land', () => {
  /** from here a board asked for is read and not answered, until the function this gives is called */
  function slowBoards() {
    let land!: () => void
    late = new Promise((r) => (land = r))
    return land
  }
  const ids = (list: { id: string }[] | undefined) => (list ?? []).map((x) => x.id)

  it('leaves the board this device kept to say what is there', async () => {
    await createSupabaseAdapter().load()
    slowBoards()
    const a = createSupabaseAdapter()
    const board = await a.load()
    await a.saveMovie({ ...board.movies[0], kind: 'show' })
    await a.savePool({ ...board.pools![0], name: 'Mondays' })
    await a.saveMovie(DUMPLINGS)
    await a.savePool(FRIDAY)
    expect(sent).toEqual([
      'upsert circuit_movies m-heat',
      'upsert pools p-old',
      'insert circuit_movies m-dumplings',
      'insert pools p-friday',
    ])
  })

  it('does not make a review or a pool added since it was asked for new again', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    const land = slowBoards()
    const asked = a.reload!()
    await a.saveMovie(DUMPLINGS)
    await a.savePool(FRIDAY)
    land()
    const board = await asked
    expect([ids(board.movies), ids(board.pools)]).toEqual([['m-heat'], ['p-old']])
    sent.length = 0
    await a.saveMovie({ ...DUMPLINGS, kind: 'drink' })
    await a.savePool({ ...FRIDAY, name: 'Saturday' })
    expect(sent).toEqual(['upsert circuit_movies m-dumplings', 'upsert pools p-friday'])
  })

  /* the way round that loses something: an edit of a row that is not there is refused to a member */
  it('does not make one deleted since it was asked for there again, so it can be brought back', async () => {
    const s = createCircuitStore()
    await s.init(createSupabaseAdapter())
    const land = slowBoards()
    const asked = s.refresh()
    await s.deleteMovie('m-heat')
    await s.deletePool('p-old')
    land()
    await asked
    sent.length = 0
    await s.undo()
    await s.undo()
    expect(sent).toEqual(['insert pools p-old', 'insert circuit_movies m-heat'])
    expect(said).toEqual([])
    expect([...held.circuit_movies.keys(), ...held.pools.keys()]).toEqual(['m-heat', 'p-old'])
  })

  it('does not make one that was refused meanwhile known', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    const land = slowBoards()
    const asked = a.reload!()
    refuse = { code: '', message: 'TypeError: Failed to fetch' }
    await expect(a.saveMovie(DUMPLINGS)).rejects.toThrow('Failed to fetch')
    land()
    await asked
    await a.saveMovie(DUMPLINGS)
    expect(held.circuit_movies.get('m-dumplings')).toEqual(DUMPLINGS_ROW)
  })

  it('changes nothing when it lands behind one that was asked for after it', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    const land = slowBoards()
    const first = a.reload!()
    await a.saveMovie(DUMPLINGS)
    await a.deletePool('p-old')
    late = null
    await a.reload!()
    land()
    await first
    sent.length = 0
    await a.saveMovie({ ...DUMPLINGS, kind: 'drink' })
    await a.savePool({ id: 'p-old', name: 'Sundays', audience: 'friends', ownerUserId: 'josh' })
    expect(sent).toEqual(['upsert circuit_movies m-dumplings', 'insert pools p-old'])
  })

  it('is believed about one added here when it was asked for after the add', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    await a.saveMovie(DUMPLINGS)
    /* deleted on another device */
    held.circuit_movies.delete('m-dumplings')
    await a.reload!()
    sent.length = 0
    await a.saveMovie(DUMPLINGS)
    expect(sent).toEqual(['insert circuit_movies m-dumplings'])
  })
})
