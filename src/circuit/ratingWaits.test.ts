import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Movie, Rating } from './types'

/**
 * A rating made while the title it is of is still being added (1 Jan 2027).
 *
 * ⚠️ IT USED TO GO STRAIGHT OUT, AND THE SERVER REFUSED IT. Add a title and rate it at once and there
 * are two writes: a rating is taken only on a title you can see, and a title whose insert has not
 * landed cannot be seen by anybody. "Not saved — the database refused it", and the score was gone.
 *
 * The server here answers a write when the test lets it, and holds the rule the real one does.
 */
type Row = Record<string, unknown>
type Answer = { error: { code: string; message: string } | null }
const held = { movies: new Map<string, Row>(), ratings: new Map<string, Row>() }
/** every write, as the server was asked for it */
const sent: string[] = []
/** title inserts the server has been sent and has not answered: each lands it, or refuses it */
const out: Array<{ land: () => void; refuse: () => void }> = []
const no = (message: string): Answer => ({ error: { code: '42501', message } })
const key = (r: Row) => `${String(r.movie_id)}::${String(r.user_id)}`

const fake = {
  from: (table: string) => ({
    select: async () => ({
      data: table === 'circuit_movies' ? [...held.movies.values()] : [],
      error: null,
    }),
    insert: (row: Row) => {
      sent.push(`add ${String(row.id)}`)
      return new Promise<Answer>((answer) =>
        out.push({
          land: () => (held.movies.set(String(row.id), row), answer({ error: null })),
          refuse: () => answer(no('TypeError: Failed to fetch')),
        }),
      )
    },
    upsert: async (row: Row): Promise<Answer> => {
      if (table !== 'circuit_ratings') {
        sent.push(`edit ${String(row.id)}`)
        return { error: null }
      }
      sent.push(`rate ${String(row.movie_id)}`)
      if (!held.movies.has(String(row.movie_id)))
        return no('new row violates row-level security policy for table "circuit_ratings"')
      held.ratings.set(key(row), row)
      return { error: null }
    },
    delete: () => {
      const where: Row = {}
      const q = {
        eq: (col: string, v: unknown) => ((where[col] = v), q),
        then: (done: (a: Answer) => unknown) => {
          sent.push(`clear ${String(where.movie_id)}`)
          held.ratings.delete(key(where))
          return Promise.resolve({ error: null } as Answer).then(done)
        },
      }
      return q
    },
  }),
  rpc: async () => ({ data: [], error: null }),
  channel: () => ({ on: () => undefined }),
}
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
const said: string[] = []
vi.mock('./toast', () => ({ showToast: (t: string) => void said.push(t) }))
const { createSupabaseAdapter } = await import('./supabaseAdapter')
const { createCircuitStore } = await import('./store')

const FARGO: Movie = {
  id: 'm-fargo',
  title: 'Fargo',
  kind: 'movie',
  date: '2027-01-01',
  rt: '95%',
  ratings: {},
}
const rating = (movieId: string, score: number): Rating => ({
  id: `${movieId}::zed`,
  movieId,
  userId: 'zed',
  score,
  icons: ['fire'],
  review: { sentiment: 3, note: 'oh, jeez' },
})
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve()
}
const open = async () => {
  const s = createCircuitStore()
  await s.init(createSupabaseAdapter())
  return s
}

beforeEach(() => {
  held.movies = new Map([['m-heat', { id: 'm-heat', title: 'Heat', group_id: null }]])
  held.ratings = new Map()
  for (const list of [sent, out, said]) list.length = 0
  kept.clear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => void vi.restoreAllMocks())

describe('a rating of a title that is still being added', () => {
  it('is sent once the title is there, and kept whole', async () => {
    const s = await open()
    const added = s.saveMovie(FARGO)
    const rated = s.saveRating(rating('m-fargo', 82))
    await settle()
    expect(sent).toEqual(['add m-fargo'])
    /* and it is on screen meanwhile, as any save is */
    expect(s.getState().ratings?.map((r) => r.score)).toEqual([82])
    out[0].land()
    await Promise.all([added, rated])
    expect(sent).toEqual(['add m-fargo', 'rate m-fargo'])
    expect([...held.ratings.values()]).toMatchObject([
      {
        movie_id: 'm-fargo',
        user_id: 'zed',
        score: 82,
        icons: ['fire'],
        review: { sentiment: 3, note: 'oh, jeez' },
      },
    ])
    expect(said).toEqual([])
  })

  it('is not sent when the title is not kept, and says what stopped the title', async () => {
    const s = await open()
    const added = s.saveMovie(FARGO)
    const rated = s.saveRating(rating('m-fargo', 82))
    await settle()
    out[0].refuse()
    await Promise.all([added, rated])
    await settle()
    expect(sent).toEqual(['add m-fargo'])
    expect(new Set(said)).toEqual(new Set(['Not saved — check your connection']))
    expect(s.getState().ratings).toEqual([])
    expect(s.getState().movies.map((m) => m.title)).toEqual(['Heat'])
  })

  /* ⚠️ the way round a wait can lose: cleared ahead of the save it takes back, the save lands last */
  it('taken back before the title is there, is cleared after it is saved and not before', async () => {
    const s = await open()
    const added = s.saveMovie(FARGO)
    const rated = s.saveRating(rating('m-fargo', 82))
    const undone = s.undo()
    await settle()
    expect(sent).toEqual(['add m-fargo'])
    out[0].land()
    await Promise.all([added, rated, undone])
    expect(sent).toEqual(['add m-fargo', 'rate m-fargo', 'clear m-fargo'])
    expect(held.ratings.size).toBe(0)
    expect(said).toEqual([])
  })

  it('taken back, with the title then refused, asks the server for nothing more', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    const added = a.saveMovie(FARGO)
    const cleared = a.deleteRating('m-fargo::zed')
    await settle()
    out[0].refuse()
    await expect(added).rejects.toThrow('Failed to fetch')
    await expect(cleared).resolves.toBeUndefined()
    expect(sent).toEqual(['add m-fargo'])
  })
})

describe('nothing else waits', () => {
  it('a rating of another title goes at once', async () => {
    const s = await open()
    const added = s.saveMovie(FARGO)
    await s.saveRating(rating('m-heat', 70))
    expect(sent).toEqual(['add m-fargo', 'rate m-heat'])
    out[0].land()
    await added
  })

  it('nor a rating made after a title was refused and added again', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    const first = a.saveMovie(FARGO)
    out[0].refuse()
    await expect(first).rejects.toThrow()
    const again = a.saveMovie(FARGO)
    const rated = a.saveRating(rating('m-fargo', 82))
    out[1].land()
    await Promise.all([again, rated])
    expect(sent).toEqual(['add m-fargo', 'add m-fargo', 'rate m-fargo'])
    await a.saveRating(rating('m-fargo', 60))
    expect(held.ratings.get('m-fargo::zed')).toMatchObject({ score: 60 })
  })
})
