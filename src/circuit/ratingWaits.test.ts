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
/** while this is on, a rating or a clear is taken by the server and its answer waits here */
let holding = false
const answers: Array<(a?: Answer) => void> = []
/** the requests called off, as sent */
const off: string[] = []
/** one write of a rating: what it does is done as it is sent, as a slow answer's is */
function request(what: string, write: () => Answer) {
  sent.push(what)
  const said = write()
  const answer = holding
    ? new Promise<Answer>((done) => answers.push((a = said) => done(a)))
    : Promise.resolve(said)
  return Object.assign(answer, {
    abortSignal(s: AbortSignal) {
      s.addEventListener('abort', () => off.push(what))
      return answer
    },
  })
}
const key = (r: Row) => `${String(r.movie_id)}::${String(r.user_id)}`

const fake = {
  from: (table: string) => ({
    select: async () => ({
      data: table === 'circuit_movies' ? [...held.movies.values()] : [],
      error: null,
    }),
    insert: (row: Row) => {
      sent.push(`add ${String(row.id)}`)
      const answer = new Promise<Answer>((done) =>
        out.push({
          land: () => (held.movies.set(String(row.id), row), done({ error: null })),
          refuse: () => done(no('TypeError: Failed to fetch')),
        }),
      )
      return Object.assign(answer, { abortSignal: () => answer })
    },
    upsert: (row: Row) => {
      return request(`rate ${String(row.movie_id)} ${String(row.score)}`, () => {
        if (!held.movies.has(String(row.movie_id)))
          return no('new row violates row-level security policy for table "circuit_ratings"')
        held.ratings.set(key(row), row)
        return { error: null }
      })
    },
    /* an edit of a title, which the tests refuse or answer as they do a rating */
    update: () => {
      let id = ''
      const q = {
        eq: (_col: string, v: string) => ((id = v), q),
        select: () => q,
        abortSignal: () => q,
        then: (done: (a: Answer & { data: Row[] }) => unknown, fail?: (e: unknown) => unknown) =>
          request(`edit ${id}`, () => ({ error: null }))
            .then((a) => ({ ...a, data: [{ id }] }))
            .then(done, fail),
      }
      return q
    },
    delete: () => {
      const where: Row = {}
      /* PostgREST's shape: nothing is sent until it is awaited */
      const signals: AbortSignal[] = []
      const q = {
        eq: (col: string, v: unknown) => ((where[col] = v), q),
        select: () => q,
        abortSignal: (s: AbortSignal) => (signals.push(s), q),
        then: (done: (a: Answer & { data: Row[] }) => unknown, fail?: (e: unknown) => unknown) => {
          const ofTitle = table === 'circuit_movies'
          const asked = request(
            ofTitle ? `drop ${String(where.id)}` : `clear ${String(where.movie_id)}`,
            () => {
              if (ofTitle) held.movies.delete(String(where.id))
              else held.ratings.delete(key(where))
              return { error: null }
            },
          )
          for (const s of signals) asked.abortSignal(s)
          return asked.then((a) => ({ ...a, data: [{ id: where.id }] })).then(done, fail)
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
  for (const list of [sent, out, said, answers, off]) list.length = 0
  holding = false
  kept.clear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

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
    expect(sent).toEqual(['add m-fargo', 'rate m-fargo 82'])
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
    expect(sent).toEqual(['add m-fargo', 'rate m-fargo 82', 'clear m-fargo'])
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

/**
 * ⚠️ A BOARD CAN LAND BEFORE A SLOW WRITE IS ANSWERED, without what was written. The store puts its own
 * writes back over one for four seconds, and an add that took five went off the screen.
 */
describe('a write slower than the board', () => {
  const titles = (s: Awaited<ReturnType<typeof open>>) => s.getState().movies.map((m) => m.title)
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  /** a board asked for now: the server has none of it yet */
  const landed = async (s: Awaited<ReturnType<typeof open>>) => {
    await s.refresh()
    return [titles(s), s.getState().ratings?.map((r) => r.score)]
  }

  it('a title and its rating stay on screen for as long as they are out', async () => {
    const s = await open()
    vi.useFakeTimers()
    const all = [s.saveMovie(FARGO), s.saveRating(rating('m-fargo', 82))]
    await pass(9_000)
    expect(await landed(s)).toEqual([['Heat', 'Fargo'], [82]])
    /* and for the few seconds after, which start with the answer: a board read just before it is out too */
    out[0].land()
    await Promise.all(all)
    held.movies.delete('m-fargo')
    await pass(3_900)
    expect(await landed(s)).toEqual([['Heat', 'Fargo'], [82]])
    await pass(200)
    expect(await landed(s)).toEqual([['Heat'], []])
  })

  it('and one that fails takes only itself off, not a later one still out', async () => {
    const s = await open()
    holding = true
    const first = s.saveRating(rating('m-heat', 40))
    await settle()
    const second = s.saveRating(rating('m-heat', 70))
    answers[0](no('TypeError: Failed to fetch'))
    await first
    await settle()
    /* the board fetched because of it does not have the second either */
    expect((await landed(s))[1]).toEqual([70])
    answers[1]()
    await second
    expect(said).toEqual(['Not saved — check your connection'])
  })
})

/**
 * ⚠️ WHAT WAITED FOR A TITLE WAS LET GO TOGETHER, and the last to land won. A clear took longer over
 * it than a save, so rated, cleared and rated again, the clear was sent last: the server held
 * nothing, the new score was on screen and nothing was said (review, 1 Jan 2027).
 */
describe('several writes of one rating', () => {
  const now = (s: { getState: () => { ratings?: Rating[] } }) =>
    s.getState().ratings?.map((r) => r.score)
  const scores = () => [...held.ratings.values()].map((r) => r.score)

  it('rated, cleared and rated again before the title is there, is the last of them', async () => {
    const s = await open()
    const all = [
      s.saveMovie(FARGO),
      s.saveRating(rating('m-fargo', 82)),
      s.deleteRating('m-fargo::zed'),
      s.saveRating(rating('m-fargo', 64)),
    ]
    await settle()
    expect(sent).toEqual(['add m-fargo'])
    out[0].land()
    await Promise.all(all)
    expect(sent).toEqual(['add m-fargo', 'rate m-fargo 82', 'clear m-fargo', 'rate m-fargo 64'])
    expect(scores()).toEqual([64])
    expect(now(s)).toEqual([64])
    expect(said).toEqual([])
  })

  it('so is rated, undone and redone', async () => {
    const s = await open()
    const all = [s.saveMovie(FARGO), s.saveRating(rating('m-fargo', 82)), s.undo(), s.redo()]
    await settle()
    out[0].land()
    await Promise.all(all)
    expect(sent).toEqual(['add m-fargo', 'rate m-fargo 82', 'clear m-fargo', 'rate m-fargo 82'])
    expect(scores()).toEqual([82])
    expect(now(s)).toEqual([82])
  })

  it('the second is not sent until the first is answered, with no title to wait for either', async () => {
    const s = await open()
    holding = true
    const first = s.saveRating(rating('m-heat', 82))
    const second = s.saveRating(rating('m-heat', 64))
    await settle()
    expect(sent).toEqual(['rate m-heat 82'])
    answers[0]()
    await first
    await settle()
    expect(sent).toEqual(['rate m-heat 82', 'rate m-heat 64'])
    answers[1]()
    await second
    expect(scores()).toEqual([64])
  })

  it('one that fails does not take the next with it', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    holding = true
    const first = a.saveRating(rating('m-heat', 82))
    const second = a.saveRating(rating('m-heat', 64))
    await settle()
    answers[0](no('TypeError: Failed to fetch'))
    await expect(first).rejects.toThrow('Failed to fetch')
    await settle()
    answers[1]()
    await second
    expect(scores()).toEqual([64])
  })

  /* without an end to it, every score given after one on a stalled connection would wait unsent,
     with nothing said */
  it('one the server never answers is called off, and the next has its turn', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    vi.useFakeTimers()
    holding = true
    const first = a.deleteRating('m-heat::zed')
    const failed = expect(first).rejects.toThrow('did not answer')
    const second = a.saveRating(rating('m-heat', 64))
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sent).toEqual(['clear m-heat'])
    await vi.advanceTimersByTimeAsync(1_000)
    await failed
    expect(off).toEqual(['clear m-heat'])
    expect(sent).toEqual(['clear m-heat', 'rate m-heat 64'])
    answers[1]()
    await second
    expect(off).toEqual(['clear m-heat'])
  })

  it('none of them is sent when the title is not kept, and none blames the database', async () => {
    const s = await open()
    const all = [
      s.saveMovie(FARGO),
      s.saveRating(rating('m-fargo', 82)),
      s.deleteRating('m-fargo::zed'),
      s.saveRating(rating('m-fargo', 64)),
    ]
    await settle()
    out[0].refuse()
    await Promise.all(all)
    await settle()
    expect(sent).toEqual(['add m-fargo'])
    expect(new Set(said)).toEqual(new Set(['Not saved — check your connection']))
    expect(now(s)).toEqual([])
  })
})

describe('a rating given while its title is being edited', () => {
  it('goes after the edit, and goes all the same when the edit does not land', async () => {
    const a = createSupabaseAdapter()
    await a.load()
    holding = true
    const edited = a.saveMovie({ id: 'm-heat', title: 'Heat', kind: 'tv', ratings: {} })
    const rated = a.saveRating(rating('m-heat', 82))
    await settle()
    expect(sent).toEqual(['edit m-heat'])
    answers[0](no('TypeError: Failed to fetch'))
    await expect(edited).rejects.toThrow('Failed to fetch')
    await settle()
    answers[1]()
    await rated
    expect(sent).toEqual(['edit m-heat', 'rate m-heat 82'])
    expect([...held.ratings.values()].map((r) => r.score)).toEqual([82])
  })
})

/* ⚠️ sent together, the drop could land first and take away nothing, and the title stayed for good */
describe('a title taken back before it is there', () => {
  it('is dropped after it lands, and not before', async () => {
    const s = await open()
    const all = [s.saveMovie(FARGO), s.undo()]
    await settle()
    expect(sent).toEqual(['add m-fargo'])
    out[0].land()
    await Promise.all(all)
    expect(sent).toEqual(['add m-fargo', 'drop m-fargo'])
    expect([...held.movies.keys()]).toEqual(['m-heat'])
    expect(said).toEqual([])
  })
})

describe('nothing else waits', () => {
  it('a rating of another title goes while one is still out', async () => {
    const s = await open()
    held.movies.set('m-ronin', { id: 'm-ronin', title: 'Ronin', group_id: null })
    holding = true
    const heat = s.saveRating(rating('m-heat', 82))
    const ronin = s.saveRating(rating('m-ronin', 70))
    await settle()
    expect(sent).toEqual(['rate m-heat 82', 'rate m-ronin 70'])
    for (const answer of answers) answer()
    await Promise.all([heat, ronin])
  })

  it('a rating of another title goes at once', async () => {
    const s = await open()
    const added = s.saveMovie(FARGO)
    await s.saveRating(rating('m-heat', 70))
    expect(sent).toEqual(['add m-fargo', 'rate m-heat 70'])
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
    expect(sent).toEqual(['add m-fargo', 'add m-fargo', 'rate m-fargo 82'])
    await a.saveRating(rating('m-fargo', 60))
    expect(held.ratings.get('m-fargo::zed')).toMatchObject({ score: 60 })
  })
})
