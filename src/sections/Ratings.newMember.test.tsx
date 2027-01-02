// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A member in no circuit adds a title and rates it (Evan, 1 Jan 2027).
 *
 * ⚠️ THEY COULD ADD ONE AND NOTHING WOULD LET THEM RATE IT. The board gives a column to, and the
 * dialog offers Rate on, people with a circuit_people row, and that row comes with joining a circuit.
 * The database had always allowed it: a rating is keyed by account, and a title's maker can see it.
 *
 * The real room, store and Supabase adapter, over a server that answers as the real policies do:
 *   a title goes into a circuit you are in, or into none; into another it is refused
 *   a rating is yours, and only on a title you can see: your circuit's, one you made, one you rated
 * and `wrote` has every write that was sent, so "no circuit was made for them" is asked of it.
 */
type Row = Record<string, unknown>
const ME = 'acct-zed'
const server = {
  people: [] as Row[],
  personGroups: [] as Row[],
  /** the circuits you are in */
  mine: [] as { id: string; name: string }[],
  movies: new Map<string, Row>(),
  ratings: new Map<string, Row>(),
}
const wrote: string[] = []
const called: string[] = []

const inCircuit = (g: unknown) => server.mine.some((c) => c.id === g)
const key = (movie: unknown, user: unknown) => `${String(movie)}::${String(user)}`
const visible = (m: Row) =>
  inCircuit(m.group_id) || m.created_by === ME || server.ratings.has(key(m.id, ME))
const refused = (table: string) => ({
  error: {
    code: '42501',
    message: `new row violates row-level security policy for table "${table}"`,
  },
})
const rowsOf: Record<string, () => Row[]> = {
  circuit_people: () => server.people,
  circuit_person_groups: () => server.personGroups,
  circuit_groups: () => server.mine,
  circuit_movies: () => [...server.movies.values()].filter(visible),
  circuit_ratings: () =>
    [...server.ratings.values()].filter((r) => {
      const title = server.movies.get(String(r.movie_id))
      return !!title && visible(title)
    }),
}
function put(verb: 'insert' | 'upsert', table: string, row: Row) {
  wrote.push(`${verb} ${table}`)
  if (table === 'circuit_movies') {
    const was = server.movies.get(String(row.id))
    if (!was && verb === 'upsert') return refused(table)
    if (row.group_id != null && !inCircuit(row.group_id)) return refused(table)
    server.movies.set(String(row.id), { ...was, ...row, created_by: was ? was.created_by : ME })
    return { error: null }
  }
  if (table === 'circuit_ratings') {
    const title = server.movies.get(String(row.movie_id))
    if (row.user_id !== ME || !title || !visible(title)) return refused(table)
    const k = key(row.movie_id, row.user_id)
    server.ratings.set(k, { picture: null, ...server.ratings.get(k), ...row })
    return { error: null }
  }
  return refused(table)
}
function deleting(table: string) {
  const where: Array<[string, unknown]> = []
  const q = {
    eq: (col: string, v: unknown) => (where.push([col, v]), q),
    then: (done: (a: { error: null }) => unknown) => {
      wrote.push(`delete ${table}`)
      const rows = table === 'circuit_ratings' ? server.ratings : server.movies
      for (const [k, r] of rows) if (where.every(([c, v]) => r[c] === v)) rows.delete(k)
      return Promise.resolve({ error: null }).then(done)
    },
  }
  return q
}
const fake = {
  from: (table: string) => ({
    select: async () => ({
      data: structuredClone(rowsOf[table]?.() ?? []),
      error: null,
    }),
    insert: async (row: Row) => put('insert', table, structuredClone(row)),
    upsert: async (row: Row) => put('upsert', table, structuredClone(row)),
    delete: () => deleting(table),
  }),
  rpc: async (fn: string) => (called.push(fn), { data: [], error: null }),
  channel: () => ({ on: () => undefined }),
  removeChannel: async () => 'ok',
}
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => fake,
  getSupabaseClientOrNull: () => fake,
  isSessionDefinitelyDead: () => false,
  subscribeLogged: () => undefined,
}))
vi.mock('../circuit/connect', () => ({ connectCircuit: async () => undefined }))
vi.mock('../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))
const { circuitStore } = await import('../circuit/store')
const { createSupabaseAdapter } = await import('../circuit/supabaseAdapter')
const { onRatingsChanged } = await import('../profile/profileReads')
const { Ratings } = await import('./Ratings')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve()
  })
/** the room opened from nothing: a new adapter, and no board kept on this device */
const open = async (myName: string | null = 'Zed') => {
  cleanup()
  localStorage.removeItem('circuit_cloud_cache_v1')
  await circuitStore.init(createSupabaseAdapter())
  render(<Ratings authed myName={myName} />)
  await settle()
}
const told = vi.fn()
let stop: () => void
beforeEach(() => {
  localStorage.clear()
  /* the session, as supabase-js keeps one */
  localStorage.setItem(
    'sb-test-auth-token',
    JSON.stringify({ user: { id: ME }, refresh_token: 'r' }),
  )
  window.scrollTo = () => undefined
  Object.assign(server, {
    people: [],
    personGroups: [],
    mine: [],
    movies: new Map(),
    ratings: new Map(),
  })
  wrote.length = 0
  called.length = 0
  told.mockClear()
  stop = onRatingsChanged(told)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  stop()
  cleanup()
  vi.restoreAllMocks()
})

const press = (name: string | RegExp, where: HTMLElement = document.body) =>
  fireEvent.click(within(where).getByRole('button', { name }))
const add = async (title: string) => {
  press(/^＋ Add/)
  const sheet = screen.getByRole('dialog', { name: 'Add a review' })
  fireEvent.change(within(sheet).getByPlaceholderText('Movie title'), { target: { value: title } })
  press('Add', sheet)
  await settle()
}
/** the score put in the sheet that is open, and saved */
const give = async (score: string, sheetName: string) => {
  const sheet = screen.getByRole('dialog', { name: sheetName })
  fireEvent.change(within(sheet).getByRole('spinbutton'), { target: { value: score } })
  press('Save', sheet)
  await settle()
}
const columns = () => screen.getAllByRole('columnheader').map((h) => h.textContent)
const theTitle = () => [...server.movies.values()][0]
const theRatings = () =>
  [...server.ratings.values()].map((r) => [r.movie_id, r.user_id, r.score] as const)
/** nothing went wrong on the way: a refused write says so in a toast */
const nothingRefused = () => expect(screen.queryByText(/Not saved/)).toBeNull()

describe('a member in no circuit', () => {
  it('adds a title, which is theirs alone, and has a column to rate it in', async () => {
    await open()
    await add('Fargo')
    expect(theTitle()).toMatchObject({ title: 'Fargo', group_id: null, created_by: ME })
    expect(columns()).toEqual(['#', 'Movie', 'Zed📊', 'Avg', 'RT%'])
    nothingRefused()
  })

  it('rates it from the board, under their own account, and an open profile is told', async () => {
    await open()
    await add('Fargo')
    press('Rate Fargo as Zed')
    await give('82', 'Zed · Fargo')
    expect(theRatings()).toEqual([[theTitle().id, ME, 82]])
    expect(told).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Rate Fargo as Zed, 82 now' })).toBeTruthy()
    nothingRefused()
  })

  it('rates and edits it from the title’s own dialog, which shows each score as it is given', async () => {
    await open()
    await add('Fargo')
    press('Fargo — see all ratings')
    const dialog = screen.getByRole('dialog', { name: /Fargo/ })
    expect(dialog.textContent).toContain('0 of 1 rated')
    press('Rate', dialog)
    await give('82', 'Zed · Fargo')
    expect(dialog.textContent).toContain('1 of 1 rated')
    expect(dialog.textContent).toContain('Zed82Edit')
    expect(dialog.textContent).not.toContain('Not rated yet')
    press('Edit', dialog)
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('82')
    await give('64', 'Zed · Fargo')
    expect(dialog.textContent).toContain('Zed64Edit')
    expect(theRatings()).toEqual([[theTitle().id, ME, 64]])
    expect(told).toHaveBeenCalledTimes(2)
    nothingRefused()
  })

  it('finds all of it there on the next visit, still in no circuit', async () => {
    await open()
    await add('Fargo')
    press('Rate Fargo as Zed')
    await give('82', 'Zed · Fargo')
    await open()
    expect(screen.getByRole('button', { name: 'Rate Fargo as Zed, 82 now' })).toBeTruthy()
    expect(circuitStore.getState().movies).toMatchObject([{ title: 'Fargo', groupId: null }])
    /* and an edit of it after the visit keeps it in no circuit */
    press('Rate Fargo as Zed, 82 now')
    await give('50', 'Zed · Fargo')
    await open()
    expect(screen.getByRole('button', { name: 'Rate Fargo as Zed, 50 now' })).toBeTruthy()
    expect(theTitle()).toMatchObject({ group_id: null })
  })

  it('is in the stats, and has numbers of their own', async () => {
    await open()
    await add('Fargo')
    press('Rate Fargo as Zed')
    await give('82', 'Zed · Fargo')
    press('📊 Stats')
    expect(document.querySelector('.cz-pane')!.textContent).toContain('Average scoreZed82.0 · 1')
    press('📋 Board')
    fireEvent.click(screen.getByTitle("Zed's rating stats"))
    const mine = screen.getByRole('dialog', { name: 'Zed' }).textContent!
    expect(mine).toContain('1Rated82.0Avg82Highest82Lowest')
    expect(mine).toContain('Top ratedFargo82')
  })

  it('and nothing else is made for them: no circuit, no board, no chat room', async () => {
    await open()
    await add('Fargo')
    press('Rate Fargo as Zed')
    await give('82', 'Zed · Fargo')
    expect(wrote).toEqual(['insert circuit_movies', 'upsert circuit_ratings'])
    expect([...new Set(called)]).toEqual(['circuit_session_sums'])
    expect(circuitStore.getState().people).toEqual([])
  })

  it('is called You until their name is known', async () => {
    await open(null)
    await add('Fargo')
    expect(columns()).toEqual(['#', 'Movie', 'You📊', 'Avg', 'RT%'])
  })

  /* the picked circuit came from where most titles are, and those can be in a circuit they left:
     a title you rated stays yours to see. Into that circuit, the server refuses a new one */
  it('adds a title of their own after leaving a circuit whose titles they still see', async () => {
    server.movies.set('m-old', {
      id: 'm-old',
      title: 'Alien',
      kind: 'movie',
      date: '2026-10-31',
      rt: '93%',
      group_id: 'g-left',
      created_by: 'acct-jo',
    })
    server.ratings.set(key('m-old', ME), {
      movie_id: 'm-old',
      user_id: ME,
      score: 77,
      icons: ['fire'],
      review: null,
      picture: null,
    })
    await open()
    await add('Fargo')
    nothingRefused()
    expect([...server.movies.values()].map((m) => [m.title, m.group_id])).toEqual([
      ['Alien', 'g-left'],
      ['Fargo', null],
    ])
  })
})

describe('a member with a place on a board already', () => {
  const person = (id: string, name: string, owner: string): Row => ({
    id,
    name,
    color: '#c33333',
    goal: 40,
    exercises: [],
    col_labels: [],
    owner_user_id: owner,
    visibility: 'private',
  })
  beforeEach(() => {
    server.mine = [{ id: 'g-crew', name: 'The Crew' }]
    server.people = [person('p-al', 'Al', 'acct-al'), person('p-zed', 'Zeddy', ME)]
    server.personGroups = [
      { person_id: 'p-al', group_id: 'g-crew' },
      { person_id: 'p-zed', group_id: 'g-crew' },
    ]
    server.movies.set('m-heat', {
      id: 'm-heat',
      title: 'Heat',
      kind: 'movie',
      date: '2026-11-02',
      rt: '83%',
      group_id: 'g-crew',
      created_by: 'acct-al',
    })
    server.ratings.set(key('m-heat', 'acct-al'), {
      movie_id: 'm-heat',
      user_id: 'acct-al',
      score: 91,
      icons: ['fire'],
      review: { sentiment: 4 },
      picture: null,
    })
  })

  it('goes by the name on it, once, and first', async () => {
    await open()
    expect(columns()).toEqual(['#', 'Movie', 'Zeddy📊', 'Al📊', 'Avg', 'RT%'])
    press('Rate Heat as Zeddy')
    await give('60', 'Zeddy · Heat')
    expect(theRatings()).toEqual([
      ['m-heat', 'acct-al', 91],
      ['m-heat', ME, 60],
    ])
    nothingRefused()
  })

  /* in the circuit and not on its board: the row can be missing, and was the whole of the fault */
  it('can rate the circuit’s titles without a row of their own', async () => {
    server.people = [server.people[0]]
    await open()
    expect(columns()).toEqual(['#', 'Movie', 'Zed📊', 'Al📊', 'Avg', 'RT%'])
    press('Heat — see all ratings')
    const dialog = screen.getByRole('dialog', { name: /Heat/ })
    press('Rate', dialog)
    await give('60', 'Zed · Heat')
    expect(dialog.textContent).toContain('2 of 2 rated')
    expect(theRatings()).toContainEqual(['m-heat', ME, 60])
    nothingRefused()
  })
})

/* ⚠️ App draws the room in two places, its own tab and a window on the canvas, and no test renders
   App. A name passed in one of them only is a member called You in the other. */
it('the room is given your name in both of the places it is drawn', async () => {
  const app = (await import('../App.tsx?raw')).default
  const drawn = app.match(/<Ratings\b[^/]*\/>/g) ?? []
  expect(drawn).toHaveLength(2)
  for (const tag of drawn) expect(tag).toMatch(/\bmyName=\{called\}/)
})
