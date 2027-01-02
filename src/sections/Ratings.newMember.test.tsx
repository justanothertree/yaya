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
 *   an edit reaches the titles of your circuits and the ones you made. Any other is no row, and no error
 *   a rating is yours, and only on a title you can see: your circuit's, one you made, one you rated
 * and an admin is sent every title there is, and may rate no more of them than anybody else.
 * `wrote` has every write that was sent, so "no circuit was made for them" is asked of it.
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
  /** who is in which circuit, and what they are called */
  members: {} as Record<string, string[]>,
  names: {} as Record<string, string>,
  /** whether you run the site */
  admin: false,
  pools: [] as Row[],
  watchlist: [] as Row[],
  /** a table whose writes are all refused */
  refuse: '',
  /** while set, a read is not answered until this lets go; and then it can be answered with nothing */
  slow: null as Promise<void> | null,
  down: false,
}
const wrote: string[] = []
/** every title sent, as it was sent */
const titlesSent: Row[] = []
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
  circuit_group_members: () =>
    Object.entries(server.members)
      .filter(([g]) => inCircuit(g))
      .flatMap(([group_id, ids]) => ids.map((user_id) => ({ group_id, user_id }))),
  circuit_people: () => server.people,
  circuit_person_groups: () => server.personGroups,
  circuit_groups: () => server.mine,
  pools: () => server.pools,
  circuit_watchlist: () => server.watchlist,
  circuit_movies: () => [...server.movies.values()].filter((m) => visible(m) || server.admin),
  circuit_ratings: () =>
    [...server.ratings.values()].filter((r) => {
      const title = server.movies.get(String(r.movie_id))
      return !!title && visible(title)
    }),
}
function put(verb: 'insert' | 'upsert', table: string, row: Row) {
  wrote.push(`${verb} ${table}`)
  if (server.refuse === table) return refused(table)
  if (table === 'circuit_movies') {
    titlesSent.push(row)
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
type Answer = { data: Row[] | null; error: { code: string; message: string } | null }
/** PostgREST's shape: nothing is sent until it is awaited, and then with every condition on it */
function narrowed(
  run: (fits: (r: Row) => boolean) => Answer,
  wait: () => Promise<void> | null = () => null,
) {
  const where: Array<[string, unknown]> = []
  const q = {
    eq: (col: string, v: unknown) => (where.push([col, v]), q),
    is: (col: string, v: unknown) => (where.push([col, v]), q),
    select: () => q,
    abortSignal: () => q,
    then: (done: (a: Answer) => unknown, fail?: (e: unknown) => unknown) =>
      Promise.resolve(wait())
        .then(() => structuredClone(run((r) => where.every(([c, v]) => (r[c] ?? null) === v))))
        .then(done, fail),
  }
  return q
}
const deleting = (table: string) =>
  narrowed((fits) => {
    wrote.push(`delete ${table}`)
    const rows = table === 'circuit_ratings' ? server.ratings : server.movies
    for (const [k, r] of rows) if (fits(r)) rows.delete(k)
    return { data: null, error: null }
  })
/** only titles are edited, and who made one is the database's to keep */
const updating = (table: string, cols: Row) =>
  narrowed((fits) => {
    wrote.push(`update ${table}`)
    titlesSent.push(cols)
    const hit = [...server.movies.values()].filter(
      (m) => (inCircuit(m.group_id) || m.created_by === ME) && fits(m),
    )
    const now: Row[] = hit.map((m) => ({ ...m, ...cols, created_by: m.created_by }))
    for (const m of now) server.movies.set(String(m.id), m)
    return { data: now, error: null }
  })
const fake = {
  from: (table: string) => ({
    select: () =>
      narrowed(
        (fits) =>
          server.down
            ? { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }
            : { data: (rowsOf[table]?.() ?? []).filter(fits), error: null },
        () => server.slow,
      ),
    insert: (row: Row) => {
      const answer = Promise.resolve(put('insert', table, structuredClone(row)))
      return Object.assign(answer, { abortSignal: () => answer })
    },
    update: (cols: Row) => updating(table, structuredClone(cols)),
    upsert: (row: Row) => {
      const answer = Promise.resolve(put('upsert', table, structuredClone(row)))
      return Object.assign(answer, { abortSignal: () => answer })
    },
    delete: () => deleting(table),
  }),
  rpc: async (fn: string) => (
    called.push(fn),
    {
      data:
        fn === 'list_member_directory'
          ? Object.entries(server.names).map(([user_id, name]) => ({ user_id, name }))
          : [],
      error: null,
    }
  ),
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
/** every photo whose address was asked for */
const photosAsked: string[] = []
vi.mock('../pictures/seen', () => ({
  useSeenPicture: (id?: string | null) => (id && photosAsked.push(id), null),
}))
vi.mock('../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))
const { circuitStore } = await import('../circuit/store')
const { createSupabaseAdapter } = await import('../circuit/supabaseAdapter')
const { createLocalAdapter } = await import('../circuit/localAdapter')
const { emptyCircuitState } = await import('../circuit/types')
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
    members: {},
    names: {},
    admin: false,
    pools: [],
    watchlist: [],
    refuse: '',
    slow: null,
    down: false,
  })
  for (const list of [wrote, called, titlesSent, photosAsked]) list.length = 0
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
const look = (title: string) => {
  press(`${title} — see all ratings`)
  return screen.getByRole('dialog', { name: new RegExp(title) })
}
const pane = () => document.querySelector('.cz-pane')!.textContent!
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
    press('Rate Fargo')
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

  /* the category was saved with everybody's scores folded into the title, and a score in the title
     outlives its row: cleared, it stayed in the dialog and on the board, and Save put it back */
  it('changes its category, and a score cleared after that is gone', async () => {
    await open()
    await add('Fargo')
    /* as the next visit has it, with who made it read */
    await open()
    press('Fargo — see all ratings')
    const dialog = screen.getByRole('dialog', { name: /Fargo/ })
    press('Rate', dialog)
    await give('82', 'Zed · Fargo')
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'game' } })
    await settle()
    expect(theTitle()).toMatchObject({ title: 'Fargo', kind: 'game', group_id: null })
    expect(dialog.textContent).toContain('Zed82Edit')
    press('Edit', dialog)
    await give('', 'Zed · Fargo')
    expect(theRatings()).toEqual([])
    expect(dialog.textContent).toContain('0 of 1 rated')
    expect(dialog.textContent).toContain('Not rated yet')
    expect(screen.getByRole('button', { name: 'Rate Fargo' })).toBeTruthy()
    /* who made it is the server's to say, and is never sent back to it */
    expect(titlesSent.map((t) => 'created_by' in t)).toEqual([false, false])
    nothingRefused()
  })

  it('finds all of it there on the next visit, still in no circuit', async () => {
    await open()
    await add('Fargo')
    press('Rate Fargo')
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
    press('Rate Fargo')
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
    press('Rate Fargo')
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

const person = (id: string, name: string, owner: string, visibility = 'private'): Row => ({
  id,
  name,
  color: '#c33333',
  goal: 40,
  exercises: [],
  col_labels: [],
  owner_user_id: owner,
  visibility,
})
/** Al and you, in The Crew, which has Heat in it. Al has rated it */
function crew() {
  server.mine = [{ id: 'g-crew', name: 'The Crew' }]
  server.people = [person('p-al', 'Al', 'acct-al'), person('p-zed', 'Zeddy', ME)]
  server.personGroups = [
    { person_id: 'p-al', group_id: 'g-crew' },
    { person_id: 'p-zed', group_id: 'g-crew' },
  ]
  server.members = { 'g-crew': ['acct-al', ME] }
  server.names = { 'acct-al': 'Al' }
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
}

/** a rating already on the server when you arrive */
const rated = (movie: string, user: string, score: number) =>
  server.ratings.set(key(movie, user), {
    movie_id: movie,
    user_id: user,
    score,
    icons: ['fire'],
    review: { sentiment: 2 },
    picture: null,
  })
const inCrew = (id: string, title: string) =>
  server.movies.set(id, {
    id,
    title,
    kind: 'movie',
    date: '2026-12-02',
    rt: '71%',
    group_id: 'g-crew',
    created_by: 'acct-al',
  })

describe('a member with a place on a board already', () => {
  beforeEach(crew)

  it('goes by the name on it, once, and first', async () => {
    await open()
    expect(columns()).toEqual(['#', 'Movie', 'Zeddy📊', 'Al📊', 'Avg', 'RT%'])
    press('Rate Heat')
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

/**
 * ⚠️ EVERYBODY WHOSE FITNESS BOARD YOU CAN SEE WAS SOMEBODY WHO RATES. A board can be open to all
 * members or to anybody, so its person row is on your device, and with no circuit to go by every one
 * of them was listed: under a title in no circuit, and through the stats of the whole board.
 */
describe('people you share no circuit with', () => {
  const STRANGERS = /Pat|Mo\b/
  /* a link between a person and a circuit reaches only that circuit's members, so a stranger's row
     arrives with no circuit on it, whatever they are in */
  const strangers = () =>
    server.people.push(
      person('p-pat', 'Pat', 'acct-pat', 'public'),
      person('p-mo', 'Mo', 'acct-mo', 'members'),
    )
  const cards = (dialog: HTMLElement) =>
    within(dialog)
      .getAllByTitle(/rating stats/)
      .map((b) => b.textContent)

  it('are nowhere for a title in no circuit: not listed, counted, in a column or in the stats', async () => {
    strangers()
    await open()
    await add('Fargo')
    expect(circuitStore.getState().people.map((p) => p.name)).toEqual(['Pat', 'Mo'])
    expect(columns()).toEqual(['#', 'Movie', 'Zed📊', 'Avg', 'RT%'])
    const dialog = look('Fargo')
    expect(dialog.textContent).toContain('0 of 1 rated')
    press('Rate', dialog)
    await give('82', 'Zed · Fargo')
    expect(dialog.textContent).toContain('1 of 1 rated')
    expect(dialog.textContent).not.toMatch(STRANGERS)
    press('📊 Stats')
    expect(pane()).not.toMatch(STRANGERS)
    /* and one rater is compared with nobody, so nothing here says how they compare */
    expect(pane()).not.toContain('vs room')
    expect(pane()).toContain('Most prolificZed1 rated')
    nothingRefused()
  })

  it('nor for the whole board, where the circuit’s own people still are', async () => {
    crew()
    strangers()
    await open()
    await add('Fargo')
    expect(columns()).toEqual(['#', 'Movie', 'Zeddy📊', 'Al📊', 'Avg', 'RT%'])
    press('📊 Stats')
    expect(pane()).not.toMatch(STRANGERS)
    expect(pane().split('Average score')[1]).toBe('Zeddy0.0 · 0AlHidden · 1')
  })

  it('a circuit’s title lists its people and you, rated or not', async () => {
    crew()
    server.people.push(person('p-cy', 'Cy', 'acct-cy'))
    server.personGroups.push({ person_id: 'p-cy', group_id: 'g-crew' })
    strangers()
    await open()
    const dialog = look('Heat')
    expect(dialog.textContent).toContain('1 of 3 rated')
    expect(cards(dialog)).toEqual(['Zeddy', 'Al', 'Cy'])
  })

  /* in a circuit and on no board of it, or gone from it since: nothing here has their name */
  it('but whoever has rated it is listed and counted, as a member when there is no name', async () => {
    crew()
    strangers()
    rated('m-heat', 'acct-gone', 40)
    await open()
    expect(columns()).toEqual(['#', 'Movie', 'Zeddy📊', 'Al📊', 'A member📊', 'Avg', 'RT%'])
    /* nobody rates as them, as with anybody else's column */
    expect(screen.queryByRole('button', { name: /as A member/ })).toBeNull()
    const dialog = look('Heat')
    expect(dialog.textContent).toContain('2 of 3 rated')
    expect(cards(dialog)).toEqual(['Zeddy', 'Al', 'A member'])
    press('Rate it', dialog)
    await give('40', 'Zeddy · Heat')
    /* (91 + 40 + 40) / 3, which is what the board says too */
    expect(dialog.textContent).toContain('57.0')
    press('Close', dialog)
    expect(rowOf('Heat')).toContain('4091405783%')
    press('📊 Stats')
    expect(pane().split('Average score')[1]).toBe('Al91.0 · 1Zeddy40.0 · 1A member40.0 · 1')
  })

  /* a public board's owner who did rate it is somebody you know the name of */
  it('and by their name when there is one', async () => {
    crew()
    strangers()
    rated('m-heat', 'acct-mo', 55)
    await open()
    expect(columns()).toEqual(['#', 'Movie', 'Zeddy📊', 'Al📊', 'Mo📊', 'Avg', 'RT%'])
    expect(cards(look('Heat'))).toEqual(['Zeddy', 'Al', 'Mo'])
  })

  /* the site's admin is sent every title, whoever it is for, and was offered a Rate button under each
     that the server refuses. "Only me" means nobody else, the owner of the site included */
  it('and a title somebody keeps to themselves is not on the admin’s board', async () => {
    crew()
    server.admin = true
    const alone = (id: string, title: string, by: string | null) =>
      server.movies.set(id, {
        id,
        title,
        kind: 'food',
        date: '2026-12-05',
        rt: null,
        group_id: null,
        created_by: by,
      })
    alone('m-mine', 'My soup', ME)
    alone('m-theirs', 'Private thing', 'acct-pat')
    alone('m-nobodys', 'Left behind', null)
    /* somebody else's, and you have rated it: you were let, and still are */
    alone('m-shared', 'Their soup', 'acct-pat')
    rated('m-shared', ME, 44)
    await open()
    expect(circuitStore.getState().movies.map((m) => m.title)).toContain('Private thing')
    const titles = () =>
      screen.getAllByRole('button', { name: /see all ratings/ }).map((b) => b.textContent)
    expect(titles()).toEqual(['🍔Their soup', '🎬Heat', '🍔My soup'])
    expect(pane()).toContain('3 titles')
    expect(pane()).not.toMatch(/Private thing|Left behind/)
  })

  /* you, named to somebody else: there is no row of yours to take it from */
  it('a match in taste with you is by your name, from the board and from a title', async () => {
    crew()
    server.people = [server.people[0]]
    inCrew('m-two', 'Ronin')
    inCrew('m-three', 'Sicario')
    rated('m-heat', ME, 90)
    for (const [movie, mine, theirs] of [
      ['m-two', 60, 58],
      ['m-three', 71, 75],
    ] as const) {
      rated(movie, ME, mine)
      rated(movie, 'acct-al', theirs)
    }
    await open()
    const closest = () => screen.getByRole('dialog', { name: 'Al' }).textContent
    fireEvent.click(screen.getByTitle("Al's rating stats"))
    expect(closest()).toContain('Closest to Zed (avg')
    press('Close', screen.getByRole('dialog', { name: 'Al' }))
    press('Al — rating stats', look('Heat'))
    expect(closest()).toContain('Closest to Zed (avg')
  })

  it('a match in taste is never named by an account id', async () => {
    crew()
    inCrew('m-two', 'Ronin')
    inCrew('m-three', 'Sicario')
    for (const [movie, mine, theirs] of [
      ['m-heat', 80, 83],
      ['m-two', 60, 58],
      ['m-three', 71, 75],
    ] as const) {
      rated(movie, ME, mine)
      rated(movie, 'acct-gone', theirs)
    }
    await open()
    fireEvent.click(screen.getByTitle("Zeddy's rating stats"))
    const mine = screen.getByRole('dialog', { name: 'Zeddy' }).textContent!
    expect(mine).toContain('Closest to A member (avg 3.0 apart, 3 shared)')
    expect(mine).not.toContain('acct-')
  })
})

/**
 * Where a title goes, asked from the room as somebody uses it. There are two ways into the Add dialog, an
 * empty board's and a full one's, and the second was never told of the circuits or of the one in view.
 */
describe('where a new title goes, and moving it later', () => {
  const club = () => {
    server.mine.push({ id: 'g-club', name: 'The Club' })
    server.members['g-club'] = [ME]
  }
  const goes = () => screen.getByRole('combobox', { name: 'Where it goes' }) as HTMLSelectElement
  const groupOf = (title: string) =>
    [...server.movies.values()].find((m) => m.title === title)?.group_id

  it('from a board with titles on it, is the circuit in view, and says so first', async () => {
    crew()
    club()
    await open()
    press(/^＋ Add/)
    expect([...goes().options].map((o) => o.textContent)).toEqual([
      'The Crew',
      'The Club',
      'Just me',
    ])
    expect(goes().value).toBe('g-crew')
    press('Cancel')
    fireEvent.change(screen.getByRole('combobox', { name: 'Which circuit to show' }), {
      target: { value: 'g-club' },
    })
    await add('Fargo')
    await add('Ronin')
    expect([groupOf('Fargo'), groupOf('Ronin')]).toEqual(['g-club', 'g-club'])
    nothingRefused()
  })

  /* a friend's title arrives, and the room draws the board it did not have a moment ago */
  it('keeps what was typed when the first title lands behind it', async () => {
    server.mine = [{ id: 'g-crew', name: 'The Crew' }]
    await open()
    press('＋ Add a review')
    const typed = () => screen.getByPlaceholderText('Movie title') as HTMLInputElement
    fireEvent.change(typed(), { target: { value: 'Fargo' } })
    fireEvent.change(goes(), { target: { value: '' } })
    crew()
    await act(() => circuitStore.refresh())
    expect(columns()).toContain('Al📊')
    expect([typed().value, goes().value]).toEqual(['Fargo', ''])
  })

  /* ⚠️ it was saved, and the board went on showing what it showed. Nothing said so, and a title that
     looks lost is added again */
  it('is said after, when the board in view is not showing it', async () => {
    crew()
    club()
    server.movies.set('m-pho', { ...theTitle(), id: 'm-pho', title: 'Pho', kind: 'food' })
    await open()
    const view = (id: string) =>
      fireEvent.change(screen.getByRole('combobox', { name: 'Which circuit to show' }), {
        target: { value: id },
      })
    const addTo = async (title: string, group: string) => {
      press(/^＋ Add/)
      fireEvent.change(goes(), { target: { value: group } })
      fireEvent.change(screen.getByPlaceholderText('Movie title'), { target: { value: title } })
      press('Add')
      await settle()
    }
    const listed = (title: string) => !!screen.queryByRole('button', { name: `Remove ${title}` })
    const said = () => document.querySelector('.toast-pill')?.textContent
    view('g-crew')
    await addTo('Ronin', 'g-crew')
    expect([listed('Ronin'), said()]).toEqual([true, undefined])
    await addTo('Vanisher', '')
    expect([listed('Vanisher'), said()]).toEqual([false, '“Vanisher” is in Just me'])
    await addTo('Fargo', 'g-club')
    expect([listed('Fargo'), said()]).toEqual([false, '“Fargo” is in The Club'])
    /* the same, when it is a category that is being shown */
    view('')
    press('🍔 Food 1')
    await addTo('Alien', '')
    expect([listed('Alien'), said()]).toEqual([false, '“Alien” is under Movies'])
    press(/^All \d/)
    expect(['Vanisher', 'Fargo', 'Alien'].map(listed)).toEqual([true, true, true])
    nothingRefused()
  })

  /* ⚠️ Add waits for the circuits now, so the title could not be saved before the load it waits for
     took the dialog down, and what was typed with it */
  it('keeps the dialog, and what was typed, when the first load of the board fails', async () => {
    cleanup()
    localStorage.removeItem('circuit_cloud_cache_v1')
    server.mine = [{ id: 'g-crew', name: 'The Crew' }]
    /* a visit that has nothing yet, from anywhere */
    await circuitStore.init(createLocalAdapter(emptyCircuitState()))
    let go!: () => void
    server.slow = new Promise((done) => (go = done))
    const opening = circuitStore.init(createSupabaseAdapter())
    render(<Ratings authed myName="Zed" />)
    press('＋ Add a review')
    const typed = () => screen.getByPlaceholderText('Movie title') as HTMLInputElement
    fireEvent.change(typed(), { target: { value: 'Fargo' } })
    server.down = true
    go()
    await act(() => opening)
    await settle()
    expect(typed().value).toBe('Fargo')
    const sheet = screen.getByRole('dialog', { name: 'Add a review' })
    expect(within(sheet).getByRole('alert').textContent).toContain('which circuits you’re in')
    /* and the board behind it still does not say that there is nothing on it */
    expect(pane()).toBe('Couldn’t load the ratings. Retry')
    server.down = false
    press('Retry', sheet)
    await settle()
    expect([typed().value, goes().value]).toEqual(['Fargo', 'g-crew'])
    press('Add', sheet)
    await settle()
    expect(groupOf('Fargo')).toBe('g-crew')
    nothingRefused()
  })

  /* the notice went in over the board, and the board was made again under it, with nothing open */
  it('and a later load that fails leaves a half-given rating as it was', async () => {
    crew()
    await open()
    press('Rate Heat')
    const score = () => screen.getByRole('spinbutton') as HTMLInputElement
    fireEvent.change(score(), { target: { value: '64' } })
    server.down = true
    await act(() => circuitStore.refresh())
    expect(pane()).toContain('Couldn’t load the ratings. Retry')
    expect(score().value).toBe('64')
  })

  /* the button that opened it goes with the empty board, and the focus went to the page */
  it('the first title, added from the keyboard, leaves the focus on Add', async () => {
    await open()
    const first = screen.getByRole('button', { name: '＋ Add a review' })
    first.focus()
    fireEvent.click(first)
    const box = screen.getByPlaceholderText('Movie title')
    fireEvent.change(box, { target: { value: 'Fargo' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '＋ Add' }))
  })

  it('and is not offered any more when it has moved, or gone, somewhere else', async () => {
    crew()
    const soup = { ...theTitle(), id: 'm-soup', title: 'Soup', group_id: null, created_by: ME }
    for (const elsewhere of [
      () => void (server.movies.get('m-soup')!.group_id = 'g-crew'),
      () => void server.movies.delete('m-soup'),
    ]) {
      server.movies.set('m-soup', { ...soup })
      await open()
      const dialog = look('Soup')
      expect(dialog.textContent).toContain('Move to circuit')
      elsewhere()
      await act(() => circuitStore.refresh())
      expect(dialog.isConnected).toBe(true)
      expect(dialog.textContent).not.toMatch(/Move to|Just me/)
    }
  })

  it('kept to yourself, then moved: with its rating, to the people who were named', async () => {
    crew()
    club()
    await open()
    press(/^＋ Add/)
    fireEvent.change(goes(), { target: { value: '' } })
    fireEvent.change(screen.getByPlaceholderText('Movie title'), { target: { value: 'Fargo' } })
    press('Add')
    await settle()
    press('Rate Fargo')
    await give('82', 'Zeddy · Fargo')
    expect(groupOf('Fargo')).toBeNull()
    wrote.length = 0
    const dialog = look('Fargo')
    expect(dialog.textContent).toContain('1 of 1 rated')
    press('Move to circuit', dialog)
    const sheet = screen.getByRole('dialog', { name: 'Move “Fargo” to a circuit' })
    fireEvent.change(within(sheet).getByRole('combobox'), { target: { value: 'g-crew' } })
    await settle()
    expect(sheet.textContent).toContain('Al will see it. So will anyone who joins later.')
    expect(sheet.textContent).toContain('Your rating goes with it.')
    press('Move it', sheet)
    await settle()
    expect(wrote).toEqual(['update circuit_movies'])
    expect(groupOf('Fargo')).toBe('g-crew')
    expect(theRatings()).toContainEqual([expect.any(String), ME, 82])
    /* and the title is that circuit's now: its people are listed, and it is not offered again */
    expect(dialog.textContent).toContain('It’s in The Crew now.')
    expect(dialog.textContent).toContain('1 of 2 rated')
    press('Close', dialog)
    expect(look('Fargo').textContent).not.toMatch(/Move to|Just me/)
    nothingRefused()
  })

  it('is offered for nothing else: not theirs, not a circuit’s, and not with no circuit', async () => {
    crew()
    server.movies.set('m-soup', {
      ...server.movies.get('m-heat'),
      id: 'm-soup',
      title: 'Soup',
      group_id: null,
    })
    server.ratings.set(key('m-soup', ME), { movie_id: 'm-soup', user_id: ME, score: 44 })
    await open()
    for (const title of ['Heat', 'Soup']) {
      const dialog = look(title)
      expect(dialog.textContent).not.toMatch(/Move to|Just me/)
      press('Close', dialog)
    }
    server.mine = []
    await open()
    await add('Fargo')
    expect(look('Fargo').textContent).not.toMatch(/Move to|Just me/)
  })

  it('an edit made by somebody who is behind says so when the title has gone', async () => {
    crew()
    await open()
    const dialog = look('Heat')
    server.movies.delete('m-heat')
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'tv' } })
    await settle()
    expect(
      screen.getByText('Not saved — that title is gone, or isn’t yours to change any more'),
    ).toBeTruthy()
    expect(server.movies.size).toBe(0)
  })
})

describe('the stats compare a person with the room only where there is one', () => {
  const facts = () => document.querySelector('.cz-pane')!.textContent!.split('Average score')[0]

  it('two people who have rated nothing in common are not compared', async () => {
    crew()
    await open()
    await add('Fargo')
    press('Rate Fargo')
    await give('82', 'Zeddy · Fargo')
    press('📊 Stats')
    expect(facts()).not.toContain('vs room')
  })

  it('two who have, are', async () => {
    crew()
    await open()
    press('Rate Heat')
    await give('60', 'Zeddy · Heat')
    press('📊 Stats')
    expect(facts()).toContain('Most generousAl+31.0 vs room')
    expect(facts()).toContain('Harshest criticZeddy-31.0 vs room')
  })

  /* Cy is in The Club and not in The Crew, and is no part of the room while you look at The Crew */
  it('and the room is the circuit you are looking at', async () => {
    crew()
    server.mine.push({ id: 'g-club', name: 'The Club' })
    server.people.push(person('p-cy', 'Cy', 'acct-cy'))
    server.personGroups.push({ person_id: 'p-cy', group_id: 'g-club' })
    server.movies.set('m-club', {
      ...server.movies.get('m-heat'),
      id: 'm-club',
      title: 'Ronin',
      group_id: 'g-club',
    })
    const gave = (movie: string, user: string, score: number) =>
      server.ratings.set(key(movie, user), { movie_id: movie, user_id: user, score })
    gave('m-heat', ME, 60)
    gave('m-club', ME, 70)
    gave('m-club', 'acct-al', 50)
    gave('m-club', 'acct-cy', 90)
    await open()
    const versus = () => {
      fireEvent.click(screen.getByTitle("Al's rating stats"))
      const al = screen.getByRole('dialog', { name: 'Al' })
      const said = al.textContent!.match(/Lowest(.*?)vs room/)?.[1]
      press('Close', al)
      return said
    }
    /* 31 over you on Heat, and 30 under you and Cy on Ronin. Then without Cy, 20 under you */
    expect(versus()).toBe('+0.5')
    fireEvent.change(screen.getByRole('combobox', { name: 'Which circuit to show' }), {
      target: { value: 'g-crew' },
    })
    expect(versus()).toBe('+5.5')
  })

  it('and nobody has rated the most when nobody has rated anything', async () => {
    await open()
    await add('Fargo')
    press('📊 Stats')
    expect(facts()).not.toContain('Most prolific')
  })
})

/** how a screen reads, with React's made-up ids taken out */
const html = (el: Element = document.documentElement) =>
  el.outerHTML.replace(/[:«_]r_?[0-9a-z]+[:»_]/g, 'id')
const rowOf = (title: string) =>
  screen.getByRole('button', { name: `Remove ${title}` }).closest('tr')!.textContent

describe('“Rate it”', () => {
  beforeEach(crew)
  const buttons = () => screen.queryAllByText('Rate it')

  it('is a filled button in your own column, for what you have not rated, and nowhere else', async () => {
    inCrew('m-two', 'Ronin')
    await open()
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual(['Rate Heat', 'Rate Ronin'])
    const rate = screen.getByRole('button', { name: 'Rate Heat' })
    expect([rate.tagName, [...rate.classList].includes('btn')]).toEqual(['BUTTON', true])
    expect(rate.classList.contains('btn-ghost')).toBe(false)
    /* the cell is the target, as it was round the "–" */
    fireEvent.click(rate.closest('td')!)
    press('Cancel')
    rate.focus()
    fireEvent.click(rate)
    await give('60', 'Zeddy · Heat')
    /* and then it is the score, to press again. The same button, so the focus has somewhere to be */
    const now = screen.getByRole('button', { name: 'Rate Heat as Zeddy, 60 now' })
    expect([now.textContent, now.classList.contains('btn')]).toEqual(['60', false])
    expect(document.activeElement).toBe(now)
    expect(buttons()).toHaveLength(1)
  })

  it('comes first in a title’s own dialog, and says how many have', async () => {
    inCrew('m-two', 'Ronin')
    inCrew('m-three', 'Sicario')
    for (const who of ['acct-al', 'acct-gone']) rated('m-three', who, 37)
    await open()
    await add('Fargo')
    const says = (title: string) => {
      const dialog = look(title)
      const said = [...dialog.querySelectorAll('.cz-rate-first > *')].map((e) => e.textContent)
      const after = dialog.querySelector('.cz-rate-first')?.nextElementSibling?.textContent
      press('Close', dialog)
      return [...said, after]
    }
    const first = 'RATINGS'
    expect(says('Ronin')).toEqual(['Rate it', 'Nobody has rated it yet.', first])
    const shows = ' Scores show once you’ve rated it.'
    expect(says('Heat')).toEqual(['Rate it', '1 person has rated it.' + shows, first])
    expect(says('Sicario')).toEqual(['Rate it', '2 people have rated it.' + shows, first])
  })

  it('goes once you have, and leaves the focus on your own rating', async () => {
    await open()
    const dialog = look('Heat')
    const rate = within(dialog).getByRole('button', { name: 'Rate it' })
    rate.focus()
    fireEvent.click(rate)
    fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'Escape' })
    expect(document.activeElement).toBe(rate)
    fireEvent.click(rate)
    await give('60', 'Zeddy · Heat')
    expect(dialog.querySelector('.cz-rate-first')).toBeNull()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Edit' }))
  })

  it('leaves it there too when you rated it on your phone with the sheet open here', async () => {
    await open()
    const dialog = look('Heat')
    const rate = within(dialog).getByRole('button', { name: 'Rate it' })
    rate.focus()
    fireEvent.click(rate)
    rated('m-heat', ME, 60)
    await act(() => circuitStore.refresh())
    const sheet = screen.getByRole('dialog', { name: 'Zeddy · Heat' })
    expect(sheet.contains(document.activeElement)).toBe(true)
    press('Cancel', sheet)
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Edit' }))
  })

  it('goes from under the focus when you rate it on your phone, or somebody deletes it', async () => {
    inCrew('m-two', 'Ronin')
    for (const [elsewhere, then] of [
      [() => rated('m-heat', ME, 60), 'Edit'],
      [() => void server.movies.delete('m-heat'), 'Rate'],
    ] as const) {
      await open()
      const dialog = look('Heat')
      within(dialog).getByRole('button', { name: 'Rate it' }).focus()
      elsewhere()
      await act(() => circuitStore.refresh())
      expect(within(dialog).queryByRole('button', { name: 'Rate it' })).toBeNull()
      expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: then }))
      server.ratings.delete(key('m-heat', ME))
    }
  })
})

/**
 * What other people gave a title waits until you have given it a score (Evan, 1 Jan 2027).
 *
 * ⚠️ ASKED OF THE WHOLE PAGE, TWICE. A number gets out by more ways than a number: a colour, a bar, the
 * order of a list, a name read aloud. So the same room is read with two sets of scores that share no
 * order, one with everything a rating can hold and one with the score alone, and every screen has to be
 * the same to the letter. Whatever shows through, some way nobody thought of, makes them differ.
 */
describe('other people’s scores, before you have given yours', () => {
  const TITLES = ['Alien', 'Brazil', 'Casino', 'Dune']
  const OTHERS = ['acct-al', 'acct-cy', 'acct-di']
  /* by title, and then by person */
  const ONE = [
    [37, 37, 73],
    [91, 91, 73],
    [73, 91, 37],
    [37, 73, 91],
  ]
  const TWO = [
    [91, 91, 73],
    [37, 73, 37],
    [91, 37, 37],
    [73, 37, 73],
  ]
  const room = (scores: number[][], everything = true) => {
    crew()
    for (const [id, name, owner] of [
      ['p-cy', 'Cy', 'acct-cy'],
      ['p-di', 'Di', 'acct-di'],
    ]) {
      server.people.push(person(id, name, owner))
      server.personGroups.push({ person_id: id, group_id: 'g-crew' })
    }
    server.movies.clear()
    server.ratings.clear()
    /* not in the order of their names, so that a list which is has been put in it */
    for (const title of ['Casino', 'Dune', 'Alien', 'Brazil']) inCrew(title, title)
    TITLES.forEach((title, t) => {
      OTHERS.forEach((who, w) => {
        rated(title, who, scores[t][w])
        const row = server.ratings.get(key(title, who))!
        const photo = `photo-${title}-${who}`
        const review = { sentiment: w, rewatch: 3, rec: 'n', tips: ['plot'], tags: ['slow'] }
        Object.assign(
          row,
          everything
            ? { icons: ['boom'], review: { ...review, note: 'the ending' }, picture: photo }
            : { icons: null, review: null, picture: null },
        )
      })
    })
    /* one pool with something in it and one with enough to fill the list of everything */
    server.pools = ['p-1', 'p-2'].map((id) => ({
      id,
      name: id,
      audience: 'just_me',
      owner_user_id: ME,
    }))
    server.watchlist = Array.from({ length: 13 }, (_, i) => ({
      id: 'w' + i,
      title: `Option ${'abcdefghijklm'[i]}`,
      kind: 'movie',
      pool_id: i ? 'p-2' : 'p-1',
    }))
  }
  /** every screen of the room, as it is in the page, and each way of sorting both ways round */
  const everyScreen = () => {
    const seen = new Map<string, string>()
    const keep = (name: string) => seen.set(name, html())
    keep('the board')
    for (const sort of ['Avg', 'A–Z', 'RT%', 'Date', 'Zeddy', 'Al', 'Cy', 'Di'])
      for (const way of ['one way', 'the other']) {
        press(new RegExp(`^${sort}( [↑↓])?$`))
        keep(`by ${sort}, ${way}`)
      }
    press(/Columns/)
    keep('the columns')
    for (const title of TITLES) {
      const dialog = look(title)
      keep(title)
      press('Close', dialog)
      press(`Remove ${title}`)
      keep(`removing ${title}`)
      press('Keep it')
    }
    for (const who of ['Zeddy', 'Al', 'Cy', 'Di']) {
      fireEvent.click(screen.getByTitle(`${who}'s rating stats`))
      keep(`${who}’s numbers`)
      press('Close')
    }
    press('📊 Stats')
    keep('the stats')
    press('🎲 Pool')
    press(/^All 16$/)
    keep('the pool')
    press('📝 Reviews')
    return seen
  }
  /** the first thing in one page that is not in the other */
  const differs = (a = '', b = '') => {
    const [x, y] = [a, b].map((s) => s.split('><'))
    const i = x.findIndex((tag, n) => tag !== y[n])
    return i < 0 && x.length === y.length ? null : [x[i], y[i]]
  }
  /* a number on its own, the colours scores are drawn in, and the words the full ones hold */
  const LEAKS = [
    /(?<![\d.])(37|73|91)(?!\d)/,
    /hsl\(\d+ 60% 42%\)/,
    /the ending|#slow|💥|📖|photo-|Never again|Forever/,
  ]

  it('are on no screen, by any way out, and each title shows its own once you have rated it', async () => {
    room(ONE)
    await open()
    const one = everyScreen()
    expect(photosAsked).toEqual([])
    room(TWO, false)
    await open()
    const two = everyScreen()
    expect(one.size).toBe(32)
    for (const [name, page] of one) {
      expect([name, differs(page, two.get(name))]).toEqual([name, null])
      expect([name, ...LEAKS.map((l) => page.match(l)?.[0])]).toEqual([
        name,
        ...LEAKS.map(() => undefined),
      ])
    }

    /* and the same question when one of them has been rated: of that one, and of the rest */
    const afterOne = async (scores: number[][], everything: boolean) => {
      room(scores, everything)
      await open()
      press('Rate Casino')
      await give('50', 'Zeddy · Casino')
      return TITLES.map((title) => {
        const dialog = look(title)
        const said = html(dialog)
        press('Close', dialog)
        return said
      })
    }
    const a = await afterOne(ONE, true)
    const photos = [...new Set(photosAsked)]
    expect(rowOf('Casino')).toContain('507391376')
    expect(rowOf('Dune')).toContain('Rate itRatedRatedRatedHidden')
    const b = await afterOne(TWO, false)
    expect(TITLES.map((_, i) => differs(a[i], b[i]) === null)).toEqual([true, true, false, true])
    for (const leak of LEAKS) expect(a[2]).toMatch(leak)
    expect(photos).toEqual(OTHERS.map((who) => `photo-Casino-${who}`))
  })

  it('are in an order that says nothing: by title, under everything you have rated', async () => {
    room(ONE)
    await open()
    press('Rate Dune')
    await give('5', 'Zeddy · Dune')
    const order = () =>
      screen.getAllByRole('button', { name: /see all ratings$/ }).map((b) => b.textContent)
    for (const sort of ['Avg', 'Zeddy', 'Al'])
      for (const way of ['one way', 'the other']) {
        press(new RegExp(`^${sort}( [↑↓])?$`))
        expect([sort, way, order()]).toEqual([sort, way, ['Dune', 'Alien', 'Brazil', 'Casino']])
      }
  })

  it('are still counted, wherever ratings are', async () => {
    room(ONE)
    await open()
    expect(columns()).toEqual(['#', 'Movie', 'Zeddy📊', 'Al📊', 'Cy📊', 'Di📊', 'Avg', 'RT%'])
    const dialog = look('Dune')
    expect(dialog.textContent).toContain('3 of 4 rated')
    expect(dialog.textContent!.split('RATINGS')[1]).toBe(
      '·ZeddyRateNot rated yet·AlRated·CyRated·DiRated',
    )
    press('Close', dialog)
    press('Remove Dune')
    expect(screen.getByRole('dialog').textContent).toContain('This also deletes 3 ratings')
    press('Keep it')
    press('📊 Stats')
    expect(pane()).toContain('Most prolificAl4 rated')
  })

  it('keep a title you added where it is, when somebody has rated it', async () => {
    room(ONE)
    Object.assign(server.movies.get('Dune')!, { group_id: null, created_by: ME })
    await open()
    expect(look('Dune').textContent).not.toContain('Move to circuit')
  })

  it('show in the same dialog as soon as you save, and go again when you clear your score', async () => {
    room(ONE)
    await open()
    const dialog = look('Casino')
    press('Rate it', dialog)
    const sheet = screen.getByRole('dialog', { name: 'Zeddy · Casino' })
    fireEvent.change(within(sheet).getByRole('spinbutton'), { target: { value: '50' } })
    press('Save', sheet)
    /* nothing awaited: the server has not been heard from */
    for (const leak of LEAKS) expect(html(dialog)).toMatch(leak)
    expect(dialog.textContent).toMatch(/^Casino62\.8/)
    expect(dialog.textContent).toContain('4 of 4 rated')
    await settle()
    press('Edit', dialog)
    await give('', 'Zeddy · Casino')
    for (const leak of LEAKS) expect(html(dialog)).not.toMatch(leak)
    expect(dialog.textContent).toContain('3 of 4 rated')
    expect(within(dialog).getByRole('button', { name: 'Rate it' })).toBeTruthy()
    nothingRefused()
  })

  it('go back when your score was not saved', async () => {
    room(ONE)
    await open()
    const dialog = look('Casino')
    server.refuse = 'circuit_ratings'
    press('Rate it', dialog)
    await give('50', 'Zeddy · Casino')
    expect(screen.getByText(/Not saved/)).toBeTruthy()
    for (const leak of LEAKS) expect(html(dialog)).not.toMatch(leak)
  })

  it('wait for a score: not for a note of yours, a title you added, or running the site', async () => {
    room(ONE)
    server.admin = true
    server.movies.get('Casino')!.created_by = ME
    rated('Casino', ME, 1)
    Object.assign(server.ratings.get(key('Casino', ME))!, { score: null, review: { note: 'mine' } })
    await open()
    expect(rowOf('Casino')).toContain('Rate itRatedRatedRatedHidden')
    const dialog = look('Casino')
    expect(dialog.textContent).toContain('"mine"')
    for (const leak of LEAKS) expect(html(dialog)).not.toMatch(leak)
  })

  /* what is drawn has them taken out, and an edit starts from what is drawn */
  it('are never written back without them', async () => {
    room(ONE)
    const was = structuredClone([...server.ratings])
    const cached = () => localStorage.getItem('circuit_cloud_cache_v1')!
    const whole = () => {
      expect(cached()).toContain('the ending')
      for (const board of [cached(), JSON.stringify(circuitStore.getState())])
        expect(board).not.toContain('scoreHidden')
    }
    await open()
    fireEvent.change(within(look('Casino')).getByRole('combobox'), { target: { value: 'game' } })
    await settle()
    whole()
    await act(() => circuitStore.undo())
    await settle()
    await act(() => circuitStore.deleteMovie('Casino'))
    await act(() => circuitStore.undo())
    await settle()
    expect(titlesSent).toHaveLength(3)
    for (const row of titlesSent) expect(row).not.toHaveProperty('ratings')
    expect([...server.ratings]).toEqual(was)
    await act(() => circuitStore.refresh())
    whole()
    nothingRefused()
  })

  const WAIT = 'Scores show once you’ve rated a title.'
  const SOME = 'Scores here are only from titles you’ve rated.'
  const SAME = 'Scores show once you’ve rated the same titles.'
  const numbersOf = (who: string) => {
    fireEvent.click(screen.getByTitle(`${who}'s rating stats`))
    const said = screen.getByRole('dialog', { name: who }).textContent!
    press('Close')
    return said
  }
  const stats = () => {
    press('📊 Stats')
    const said = pane().split('📊 Stats')[1]
    press('📋 Board')
    return said
  }

  it('are said to be missing wherever numbers are, and only while some are', async () => {
    room(ONE)
    await open()
    expect(pane().split(WAIT)).toHaveLength(2)
    expect(numbersOf('Al')).toBe(`Al✕4Rated${SAME}`)
    expect(stats()).toBe(
      `${WAIT}Most prolificAl4 ratedAverage scoreZeddy0.0 · 0AlHidden · 4CyHidden · 4DiHidden · 4`,
    )
    press('Rate Casino')
    await give('50', 'Zeddy · Casino')
    expect(pane()).toContain(WAIT)
    expect(numbersOf('Al')).toContain('4Rated73.0Avg73Highest73Lowest')
    expect(numbersOf('Al')).toContain(SOME)
    /* yours are all there */
    expect(numbersOf('Zeddy')).not.toMatch(/Scores (show|here)/)
    expect(stats()).toContain(SOME)
    expect(stats()).toContain('Group favoriteCasino62.8 avg')
    expect(stats()).toContain('Average scoreCy91.0 · 4Al73.0 · 4Zeddy50.0 · 1Di37.0 · 4')
    for (const title of ['Alien', 'Brazil', 'Dune']) {
      press(`Rate ${title}`)
      await give('50', `Zeddy · ${title}`)
    }
    const all = pane() + numbersOf('Al') + stats()
    expect(all).not.toMatch(/Scores (show|here)|Hidden|Rate it/)
  })

  it('and not over a board, or a category, where there are none', async () => {
    room(ONE)
    server.movies.set('m-pho', {
      ...server.movies.get('Dune'),
      id: 'm-pho',
      title: 'Pho',
      kind: 'food',
    })
    await open()
    expect(pane()).toContain(WAIT)
    press('🍔 Food 1')
    expect(pane()).not.toContain(WAIT)
    expect(rowOf('Pho')).toContain('Rate it––––')
  })
})

it('a saved “again” is said in the words of the category', async () => {
  crew()
  server.movies.get('m-heat')!.kind = 'game'
  rated('m-heat', ME, 80)
  server.ratings.get(key('m-heat', ME))!.review = { rewatch: 3 }
  await open()
  const dialog = look('Heat')
  expect(within(dialog).getByTitle('Always playing it').textContent).toBe('♾️')
  expect(within(dialog).queryByTitle('Forever')).toBeNull()
})

/* ⚠️ App draws the room in two places, its own tab and a window on the canvas, and no test renders
   App. A name passed in one of them only is a member called You in the other. */
it('the room is given your name in both of the places it is drawn', async () => {
  const app = (await import('../App.tsx?raw')).default
  const drawn = app.match(/<Ratings\b[^/]*\/>/g) ?? []
  expect(drawn).toHaveLength(2)
  for (const tag of drawn) expect(tag).toMatch(/\bmyName=\{called\}/)
})
