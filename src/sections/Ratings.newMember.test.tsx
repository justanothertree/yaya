// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitAdapter } from '../circuit/adapter'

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
 *   a delete reaches the same ones, and every one there is for an admin. A title's ratings go with it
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
  /** while set, an edit of a title is done and its answer waits for this */
  late: null as Promise<void> | null,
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
/**
 * PostgREST's shape: nothing is sent until it is awaited, and then with every condition on it. A write
 * answers with the rows it reached only when it is asked for them
 */
function narrowed(
  run: (fits: (r: Row) => boolean) => Answer,
  wait: () => Promise<void> | null = () => null,
  rows = false,
) {
  const where: Array<[string, unknown]> = []
  const q = {
    eq: (col: string, v: unknown) => (where.push([col, v]), q),
    is: (col: string, v: unknown) => (where.push([col, v]), q),
    select: () => ((rows = true), q),
    abortSignal: () => q,
    then: (done: (a: Answer) => unknown, fail?: (e: unknown) => unknown) =>
      Promise.resolve(wait())
        .then(() => structuredClone(run((r) => where.every(([c, v]) => (r[c] ?? null) === v))))
        .then((a) => (rows ? a : { ...a, data: null }))
        .then(done, fail),
  }
  return q
}
const deleting = (table: string) =>
  narrowed((fits) => {
    wrote.push(`delete ${table}`)
    const ofTitle = table === 'circuit_movies'
    const rows = ofTitle ? server.movies : server.ratings
    const yours = (r: Row) =>
      ofTitle ? inCircuit(r.group_id) || r.created_by === ME || server.admin : r.user_id === ME
    const gone = [...rows].filter(([, r]) => yours(r) && fits(r))
    for (const [k] of gone) rows.delete(k)
    if (ofTitle)
      for (const [k, r] of server.ratings)
        if (!server.movies.has(String(r.movie_id))) server.ratings.delete(k)
    return { data: gone.map(([, r]) => r), error: null }
  })
/** only titles are edited, and who made one is the database's to keep */
const updating = (table: string, cols: Row) =>
  narrowed(
    (fits) => {
      wrote.push(`update ${table}`)
      titlesSent.push(cols)
      const hit = [...server.movies.values()].filter(
        (m) => (inCircuit(m.group_id) || m.created_by === ME) && fits(m),
      )
      const now: Row[] = hit.map((m) => ({ ...m, ...cols, created_by: m.created_by }))
      for (const m of now) server.movies.set(String(m.id), m)
      return { data: now, error: null }
    },
    () => server.late,
  )
const fake = {
  from: (table: string) => ({
    select: () =>
      narrowed(
        (fits) =>
          server.down
            ? { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }
            : { data: (rowsOf[table]?.() ?? []).filter(fits), error: null },
        () => server.slow,
        true,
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
const { clearCloudCache, createSupabaseAdapter } = await import('../circuit/supabaseAdapter')
const { todayISO } = await import('../circuit/dates')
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
    late: null,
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

/** the button on your own card in a title's dialog, which says what it is for, and the number it has */
const RATE = /^Rate (?!it\b)/
const EDIT = /^Edit your rating, \d+ now$/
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
    press('Rate it: Fargo')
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
    press(RATE, dialog)
    await give('82', 'Zed · Fargo')
    expect(dialog.textContent).toContain('1 of 1 rated')
    expect(dialog.textContent).toContain('Zed82Edit')
    expect(dialog.textContent).not.toContain('Not rated yet')
    press(EDIT, dialog)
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
    press(RATE, dialog)
    await give('82', 'Zed · Fargo')
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'game' } })
    await settle()
    expect(theTitle()).toMatchObject({ title: 'Fargo', kind: 'game', group_id: null })
    expect(dialog.textContent).toContain('Zed82Edit')
    press(EDIT, dialog)
    await give('', 'Zed · Fargo')
    expect(theRatings()).toEqual([])
    expect(dialog.textContent).toContain('0 of 1 rated')
    expect(dialog.textContent).toContain('Not rated yet')
    expect(screen.getByRole('button', { name: 'Rate it: Fargo' })).toBeTruthy()
    /* who made it is the server's to say, and is never sent back to it */
    expect(titlesSent.map((t) => 'created_by' in t)).toEqual([false, false])
    nothingRefused()
  })

  it('finds all of it there on the next visit, still in no circuit', async () => {
    await open()
    await add('Fargo')
    press('Rate it: Fargo')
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
    press('Rate it: Fargo')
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
    press('Rate it: Fargo')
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
    press('Rate it: Heat')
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
    press(RATE, dialog)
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
    press(RATE, dialog)
    await give('82', 'Zed · Fargo')
    expect(dialog.textContent).toContain('1 of 1 rated')
    expect(dialog.textContent).not.toMatch(STRANGERS)
    press('📊 Stats')
    expect(pane()).not.toMatch(STRANGERS)
    /* and one rater is compared with nobody, so nothing here says how they compare */
    expect(pane()).not.toMatch(/vs room|Most prolific/)
    expect(pane()).toContain('Average scoreZed82.0 · 1')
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
    expect(pane().split('Average score')[1]).toBe('AlHidden · 1')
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
    /* ⚠️ nor in the pool's list of everything, which was made from every title the admin is sent, and
       one press puts what is in it in front of whoever the pool is shared with */
    server.pools = [{ id: 'p-1', name: 'Friday', audience: 'friends', owner_user_id: ME }]
    server.watchlist = Array.from({ length: 13 }, (_, i) => ({
      id: 'w' + i,
      title: `Option ${'abcdefghijklm'[i]}`,
      kind: 'movie',
      pool_id: null,
    }))
    await act(() => circuitStore.refresh())
    press('🎲 Pool')
    press(/^All \d+$/)
    expect(pane()).not.toMatch(/Private thing|Left behind/)
    for (const mine of ['My soup', 'Their soup', 'Heat']) expect(pane()).toContain(mine)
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
    expect([listed('Vanisher'), said()]).toEqual([false, '“Vanisher” was added for just you'])
    await addTo('Fargo', 'g-club')
    expect([listed('Fargo'), said()]).toEqual([false, '“Fargo” is in The Club'])
    /* the same, when it is a category that is being shown */
    view('')
    press('🍔 Food 1')
    await addTo('Alien', '')
    expect([listed('Alien'), said()]).toEqual([false, '“Alien” is under Movies'])
    press(/^All \d/)
    expect(['Vanisher', 'Fargo', 'Alien'].map(listed)).toEqual([true, true, true])
    /* and with every circuit in view it is on the page, and which one it went into is not */
    await addTo('Brazil', 'g-crew')
    expect([listed('Brazil'), said()]).toEqual([true, '“Brazil” is in The Crew'])
    await addTo('Casino', '')
    expect([listed('Casino'), said()]).toEqual([true, '“Casino” was added for just you'])
    nothingRefused()
  })

  /* the board of every circuit had titles from each, and nothing to say which nobody else has */
  it('a title kept to yourself says so beside its date, with every circuit in view', async () => {
    crew()
    server.movies.set('m-soup', { ...theTitle(), id: 'm-soup', title: 'Soup', group_id: null })
    rated('m-soup', ME, 44)
    await open()
    await add('Fargo')
    const month = todayISO().slice(0, 7)
    press(/^＋ Add/)
    fireEvent.change(goes(), { target: { value: '' } })
    fireEvent.change(screen.getByPlaceholderText('Movie title'), { target: { value: 'Ronin' } })
    press('Add')
    await settle()
    /* ⚠️ held together: a phone's column broke it, and "me" was left on a line with the ✕ */
    expect(rowOf('Ronin')).toContain(`Ronin${month} · Just\u00a0me✕`)
    expect(rowOf('Fargo')).toContain(`Fargo${month}✕`)
    /* somebody else's, in no circuit since, is not yours to keep */
    expect(rowOf('Soup')).toContain('Soup2026-11✕')
    /* in no circuit at all, every title there is would say it */
    server.mine = []
    await open()
    expect(rowOf('Ronin')).toContain(`Ronin${month}✕`)
  })

  it('a title’s own dialog always says where it is', async () => {
    crew()
    club()
    const soup = { ...theTitle(), title: 'Soup', group_id: null }
    server.movies.set('m-club', { ...soup, id: 'm-club', title: 'Ronin', group_id: 'g-club' })
    server.movies.set('m-mine', { ...soup, id: 'm-mine', title: 'Pho', created_by: ME })
    server.movies.set('m-was', { ...soup, id: 'm-was', title: 'Ramen', created_by: ME })
    server.movies.set('m-theirs', { ...soup, id: 'm-theirs' })
    for (const who of [ME, 'acct-al']) rated('m-theirs', who, 44)
    rated('m-was', 'acct-al', 44)
    await open()
    const where = (title: string) => {
      const dialog = look(title)
      const said = dialog.querySelector('.cz-move')?.textContent
      press('Close', dialog)
      return said
    }
    expect(where('Heat')).toBe('In The Crew.')
    expect(where('Ronin')).toBe('In The Club.')
    expect(where('Pho')).toBe('Just me: it isn’t in a circuit. Move to circuit')
    /* ⚠️ not "just me" of one that somebody else has rated, or added: they can see it too */
    expect(where('Ramen')).toBe('It isn’t in a circuit.')
    expect(where('Soup')).toBe('It isn’t in a circuit.')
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
    press('Rate it: Heat')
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
    press('Rate it: Fargo')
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
    const mine = look('Fargo').textContent
    expect(mine).not.toContain('Move to')
    expect(mine).toContain('Just me: it isn’t in a circuit.')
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
    press('Rate it: Fargo')
    await give('82', 'Zeddy · Fargo')
    press('📊 Stats')
    expect(facts()).not.toContain('vs room')
  })

  it('two who have, are', async () => {
    crew()
    await open()
    press('Rate it: Heat')
    await give('60', 'Zeddy · Heat')
    press('📊 Stats')
    expect(facts()).toContain('Most generousAl+31.0 vs room')
    expect(facts()).toContain('Harshest criticZeddy-31.0 vs room')
  })

  /* the one title you have rated that three people have was the most divisive and the strongest
     consensus, by the same number */
  it('and a most and a least of one title are not told apart', async () => {
    crew()
    server.people.push(person('p-cy', 'Cy', 'acct-cy'))
    server.personGroups.push({ person_id: 'p-cy', group_id: 'g-crew' })
    for (const [who, score] of [
      [ME, 60],
      ['acct-cy', 75],
    ] as const)
      rated('m-heat', who, score)
    await open()
    press('📊 Stats')
    expect(facts()).toContain('Group favoriteHeat')
    expect(facts()).not.toMatch(/Most divisive|Strongest consensus/)
    server.movies.set('m-up', { ...server.movies.get('m-heat'), id: 'm-up', title: 'Up' })
    for (const who of [ME, 'acct-al', 'acct-cy']) rated('m-up', who, 80)
    await act(() => circuitStore.refresh())
    expect(facts()).toContain('Most divisiveHeat31 pt spread')
    expect(facts()).toContain('Strongest consensusUp0 pt spread')
    /* nor two that are as far apart as each other, and it was the first of them that was both */
    for (const [who, score] of [
      [ME, 60],
      ['acct-al', 91],
      ['acct-cy', 75],
    ] as const)
      rated('m-up', who, score)
    await act(() => circuitStore.refresh())
    expect(facts()).toContain('Group favorite')
    expect(facts()).not.toMatch(/Most divisive|Strongest consensus/)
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

  it('and nobody has rated the most when nobody has rated anything, which is said', async () => {
    await open()
    await add('Fargo')
    press('📊 Stats')
    expect(pane()).not.toMatch(/Most prolific|Average score|0\.0/)
    expect(pane()).toContain('Nobody has given a score yet.')
  })

  /* it was 0.0, which is what the worst critic there could be has given */
  it('nor does somebody who has given no score have an average', async () => {
    crew()
    server.people.push(person('p-cy', 'Cy', 'acct-cy'))
    server.personGroups.push({ person_id: 'p-cy', group_id: 'g-crew' })
    await open()
    const averages = () => pane().split('Average score')[1]
    press('📊 Stats')
    expect(averages()).toBe('AlHidden · 1')
    /* and the most of one is no more than the only one */
    expect(facts()).not.toContain('Most prolific')
    press('📋 Board')
    press('Rate it: Heat')
    await give('60', 'Zeddy · Heat')
    press('📊 Stats')
    expect(averages()).toBe('Al91.0 · 1Zeddy60.0 · 1')
    expect(facts()).toContain('Most prolific')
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
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Rate it: Heat',
      'Rate it: Ronin',
    ])
    const rate = screen.getByRole('button', { name: 'Rate it: Heat' })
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
    const first = 'In The Crew.'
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
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: EDIT }))
  })

  it('and your own button says what it is for, and what you gave', async () => {
    crew()
    await open()
    const dialog = look('Heat')
    const mine = () =>
      within(dialog)
        .getAllByText(/^(Rate|Edit)$/)
        .map((b) => b.getAttribute('aria-label'))
    expect(mine()).toEqual(['Rate Heat'])
    press('Rate it', dialog)
    await give('60', 'Zeddy · Heat')
    expect(mine()).toEqual(['Edit your rating, 60 now'])
  })

  /* everybody's scores come on to the page at once, and nothing said so to somebody who cannot see it */
  it('the scores showing is said aloud, once, and not of a title that is only opened', async () => {
    await open()
    const dialog = look('Heat')
    const aloud = () =>
      within(dialog)
        .getAllByRole('status')
        .map((s) => s.textContent)
    const line = within(dialog).getAllByRole('status')[0]
    expect(aloud().join('')).toBe('')
    press('Rate it', dialog)
    await give('60', 'Zeddy · Heat')
    expect(aloud().filter(Boolean)).toEqual(['Scores are showing now.'])
    /* it was there to be heard before it had anything to say */
    expect(line.isConnected).toBe(true)
    press(EDIT, dialog)
    await give('', 'Zeddy · Heat')
    expect(aloud().join('')).toBe('')
    press(RATE, dialog)
    await give('70', 'Zeddy · Heat')
    press('Close', dialog)
    look('Heat')
    expect(screen.getByRole('dialog').querySelector('[role=status]')!.textContent).toBe('')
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
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: EDIT }))
  })

  it('goes from under the focus when you rate it on your phone, or somebody deletes it', async () => {
    inCrew('m-two', 'Ronin')
    for (const [elsewhere, then] of [
      [() => rated('m-heat', ME, 60), EDIT],
      [() => void server.movies.delete('m-heat'), RATE],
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
      press('Rate it: Casino')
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

  /**
   * ⚠️ AND OF EVERY SCREEN ONCE SOME HAVE BEEN RATED, which is when there are numbers to work out. With
   * nothing rated there is no average, no most divisive and no tooltip with a total in it, so one made
   * from the scores that are still waiting was on no screen the other test reads.
   */
  it('and are on no screen either when half of them are yours to see', async () => {
    const screens = async (waiting: number[][]) => {
      /* the two you have rated are the same both times */
      const scores = ONE.map((row, t) => (t < 2 ? row : waiting[t]))
      room(scores)
      for (const mine of ['Alien', 'Brazil']) rated(mine, ME, 50)
      await open()
      return everyScreen()
    }
    const one = await screens(ONE)
    const two = await screens(TWO)
    expect(one.size).toBe(32)
    for (const [name, page] of one)
      expect([name, differs(page, two.get(name))]).toEqual([name, null])
    /* and there are numbers on them: the ones that are yours to see */
    expect(one.get('the stats')).toMatch(/Most divisive|Group favorite/)
  })

  it('are in an order that says nothing: by title, under everything you have rated', async () => {
    room(ONE)
    await open()
    press('Rate it: Dune')
    await give('5', 'Zeddy · Dune')
    const order = () =>
      screen.getAllByRole('button', { name: /see all ratings$/ }).map((b) => b.textContent)
    for (const sort of ['Avg', 'Al', 'Zeddy'])
      for (const way of ['highest first', 'lowest first']) {
        press(new RegExp(`^${sort}( [↑↓])?$`))
        /* your own, lowest first, is how to get to what you have not rated */
        const unratedFirst = sort === 'Zeddy' && way === 'lowest first'
        expect([sort, way, order()]).toEqual([
          sort,
          way,
          unratedFirst
            ? ['Alien', 'Brazil', 'Casino', 'Dune']
            : ['Dune', 'Alien', 'Brazil', 'Casino'],
        ])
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
    press(EDIT, dialog)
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
    expect([...server.ratings]).toEqual(was)
    await act(() => circuitStore.deleteMovie('Casino'))
    await act(() => circuitStore.undo())
    await settle()
    expect(titlesSent).toHaveLength(3)
    for (const row of titlesSent) expect(row).not.toHaveProperty('ratings')
    /* its ratings went with the title, as the question before it says. The rest are as they were */
    expect([...server.ratings]).toEqual(was.filter(([k]) => !k.startsWith('Casino')))
    await act(() => circuitStore.refresh())
    whole()
    nothingRefused()
  })

  const EACH = 'Each title’s scores show once you’ve rated it.'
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
    expect(pane().split(EACH)).toHaveLength(2)
    expect(numbersOf('Al')).toBe(`Al✕4Rated${SAME}`)
    expect(stats()).toBe(
      `${WAIT}Most prolificAl4 ratedAverage scoreAlHidden · 4CyHidden · 4DiHidden · 4`,
    )
    press('Rate it: Casino')
    await give('50', 'Zeddy · Casino')
    expect(pane()).toContain(EACH)
    expect(numbersOf('Al')).toContain('4Rated73.0Avg73Highest73Lowest')
    expect(numbersOf('Al')).toContain(SOME)
    /* and the titles still waiting are not named in the list of them, which would say there is a score */
    expect(numbersOf('Al').split('Top rated')[1]).toBe('Casino73')
    /* yours are all there */
    expect(numbersOf('Zeddy')).not.toMatch(/Scores (show|here)/)
    expect(stats()).toContain(SOME)
    expect(stats()).toContain('Group favoriteCasino62.8 avg')
    expect(stats()).toContain('Average scoreCy91.0 · 4Al73.0 · 4Zeddy50.0 · 1Di37.0 · 4')
    for (const title of ['Alien', 'Brazil', 'Dune']) {
      press(`Rate it: ${title}`)
      await give('50', `Zeddy · ${title}`)
    }
    const all = pane() + numbersOf('Al') + stats()
    expect(all).not.toMatch(/scores? (show|here)|Hidden|Rate it/i)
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
    expect(pane()).toContain(EACH)
    press('🍔 Food 1')
    expect(pane()).not.toContain(EACH)
    expect(rowOf('Pho')).toContain('Rate it––––')
  })
})

/**
 * ⚠️ A REVIEW CAN HAVE NO SCORE: a note, a photo, a vibe. It counted for nothing while it was held back,
 * so the page said nobody had rated the title, and that removing it lost nothing else.
 */
const NO_UNDO = "It can't be undone here."
describe('a review with no score in it', () => {
  const NOTE = 'my long note about it'
  const left = (movie: string, user: string) => {
    rated(movie, user, 1)
    Object.assign(server.ratings.get(key(movie, user))!, {
      score: null,
      icons: ['boom'],
      review: { note: NOTE },
      picture: 'photo-al',
    })
  }
  beforeEach(() => {
    crew()
    left('m-heat', 'acct-al')
  })
  const first = (dialog: HTMLElement) => dialog.querySelector('.cz-rate-first')?.textContent
  const cards = (dialog: HTMLElement) => dialog.textContent!.split('RATINGS')[1]

  it('is said to be there, and waits for your score like one that has one', async () => {
    await open()
    const dialog = look('Heat')
    expect(dialog.textContent).toContain('0 of 2 rated')
    expect(first(dialog)).toBe(
      'Rate itNobody has given it a score yet. 1 person left a review without one.' +
        ' It shows once you’ve rated it.',
    )
    expect(cards(dialog)).toBe('·ZeddyRateNot rated yet·AlReview, no score')
    expect(html(dialog)).not.toMatch(/my long note|photo-al|💥/)
    press('Rate it', dialog)
    await give('60', 'Zeddy · Heat')
    expect(dialog.textContent).toContain('1 of 2 rated')
    expect(cards(dialog)).toContain(NOTE)
    expect(cards(dialog)).not.toMatch(/Not rated yet|no score/)
    expect(photosAsked).toContain('photo-al')
  })

  it('has no column, since there is no score to put in one, and no line about scores', async () => {
    await open()
    expect(columns()).toEqual(['#', 'Movie', 'Zeddy📊', 'Avg', 'RT%'])
    expect(rowOf('Heat')).toContain('Rate it–83%')
    expect(pane()).not.toMatch(/Hidden|scores? show/i)
  })

  it('is said to go when the title does, and so is your own', async () => {
    await open()
    const asked = () => {
      press('Remove Heat')
      const said = screen.getByRole('dialog').querySelector('p')!.textContent
      press('Keep it')
      return said
    }
    const undone = ` from the group. ${NO_UNDO}`
    expect(asked()).toBe('This also deletes 1 review with no score' + undone)
    left('m-heat', ME)
    await act(() => circuitStore.refresh())
    expect(asked()).toBe('This also deletes 2 reviews with no score' + undone)
    rated('m-heat', 'acct-cy', 40)
    await act(() => circuitStore.refresh())
    expect(asked()).toBe('This also deletes 1 rating and 2 reviews with no score' + undone)
    /* a title you kept to yourself is in no group for it to go from */
    server.movies.set('m-heat', { ...theTitle(), group_id: null, created_by: ME })
    await act(() => circuitStore.refresh())
    expect(asked()).toMatch(/^This also deletes 1 rating.*\. It can't be undone here\.$/)
    expect(asked()).not.toContain('group')
    server.ratings.clear()
    await act(() => circuitStore.refresh())
    expect(asked()).toBe('Nobody has rated this yet, so nothing else is lost.')
  })

  /* the question was about the title as it was when ✕ was pressed */
  it('and one that comes in while you are being asked is said too', async () => {
    server.ratings.clear()
    await open()
    press('Remove Heat')
    const said = () => screen.getByRole('dialog').textContent
    expect(said()).toContain('nothing else is lost')
    left('m-heat', 'acct-al')
    await act(() => circuitStore.refresh())
    expect(said()).toContain('1 review with no score')
  })
})

/**
 * ⚠️ A BOARD THIS DEVICE KEPT IS DRAWN BEFORE THE ONE ON ITS WAY, AND IT COUNTED AS LOADED. The rating
 * dialog filled from it is a rating as it was last visit, and Save writes all of it: the note written on
 * a phone since was wiped, or the whole rating taken away for looking empty.
 */
describe('the board this device kept, with the real one still coming', () => {
  /** the next visit to the same page, with the board asked for and not answered until `land` */
  const back = async () => {
    cleanup()
    let go!: () => void
    server.slow = new Promise((done) => (go = done))
    await circuitStore.init(createSupabaseAdapter())
    render(<Ratings authed myName="Zed" />)
    await settle()
    return async () => {
      server.slow = null
      go()
      await settle()
    }
  }
  const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement
  const score = () => screen.getByRole('spinbutton') as HTMLInputElement
  const says = () => document.querySelector('.rate-says')!.textContent
  const phone = { score: 80, icons: ['fire'], review: { note: 'written on the phone' } }
  beforeEach(crew)

  it('Save waits for it, and then what you typed is still there', async () => {
    await open()
    const land = await back()
    press('Rate it: Heat')
    fireEvent.change(score(), { target: { value: '70' } })
    expect([save().disabled, says()]).toEqual([true, 'Getting the latest ratings…'])
    await land()
    expect([save().disabled, says(), score().value]).toEqual([false, '', '70'])
    press('Save')
    await settle()
    expect(server.ratings.get(key('m-heat', ME))).toMatchObject({ score: 70 })
    nothingRefused()
  })

  it('and when yours has changed since, it is filled in from that one, and says so', async () => {
    await open()
    const land = await back()
    press('Rate it: Heat')
    rated('m-heat', ME, 80)
    Object.assign(server.ratings.get(key('m-heat', ME))!, phone)
    await land()
    expect([save().disabled, score().value]).toEqual([false, '80'])
    expect(says()).toContain('Filled in again from what is saved.')
    await give('90', 'Zeddy · Heat')
    expect(server.ratings.get(key('m-heat', ME))).toMatchObject({ ...phone, score: 90 })
  })

  it('with what you had typed kept, and the rest from that one', async () => {
    await open()
    const land = await back()
    press('Rate it: Heat')
    fireEvent.change(score(), { target: { value: '70' } })
    rated('m-heat', ME, 80)
    Object.assign(server.ratings.get(key('m-heat', ME))!, phone)
    await land()
    expect([save().disabled, score().value]).toEqual([false, '70'])
    expect(says()).toContain('What you filled in here is kept.')
    press('Save')
    await settle()
    expect(server.ratings.get(key('m-heat', ME))).toMatchObject({ ...phone, score: 70 })
    nothingRefused()
  })

  it('nor is a rating taken away for looking empty on a board from before it', async () => {
    rated('m-heat', ME, 50)
    Object.assign(server.ratings.get(key('m-heat', ME))!, { icons: null, review: null })
    await open()
    const land = await back()
    press(/^Rate Heat as Zeddy/)
    fireEvent.change(score(), { target: { value: '' } })
    Object.assign(server.ratings.get(key('m-heat', ME))!, phone)
    await land()
    press('Save')
    await settle()
    expect(server.ratings.get(key('m-heat', ME))).toMatchObject(phone)
  })

  it('a board that will not come says so, and Save goes on waiting', async () => {
    await open()
    const land = await back()
    press('Rate it: Heat')
    server.down = true
    await land()
    expect(save().disabled).toBe(true)
    expect(screen.getByRole('dialog').textContent).toContain('Couldn’t load the ratings. Retry')
    expect(says()).not.toContain('Getting')
    server.down = false
    press('Retry', screen.getByRole('dialog'))
    await settle()
    expect(save().disabled).toBe(false)
  })
})

describe('a write the server does not do', () => {
  beforeEach(crew)

  /* you can see it because you rated it once. A refused delete reaches nothing, which is no error */
  it('a title that is not yours to remove comes back, and says why', async () => {
    Object.assign(server.movies.get('m-heat')!, { group_id: 'g-left' })
    rated('m-heat', ME, 60)
    await open()
    press('Remove Heat')
    press('Remove', screen.getByRole('dialog'))
    await settle()
    expect(server.movies.has('m-heat')).toBe(true)
    expect(rowOf('Heat')).toContain('60')
    expect(
      screen.getByText(
        'Not saved — only people in its circuit, or whoever added it, can remove it',
      ),
    ).toBeTruthy()
  })

  it('and one that somebody has removed already is just gone', async () => {
    await open()
    press('Remove Heat')
    server.movies.clear()
    press('Remove', screen.getByRole('dialog'))
    await settle()
    expect(screen.queryByRole('button', { name: 'Remove Heat' })).toBeNull()
    nothingRefused()
  })

  /* it said the database refused it, "a bug here", of somebody else having removed the title */
  it('a rating of a title that has gone says that it has', async () => {
    for (const gone of [
      () => void server.movies.delete('m-heat'),
      () => void Object.assign(server.movies.get('m-heat')!, { group_id: 'g-left' }),
    ]) {
      crew()
      await open()
      press('Rate it: Heat')
      gone()
      await give('60', 'Zeddy · Heat')
      expect(document.querySelector('.toast-pill')!.textContent).toBe(
        'Not saved — that title is gone, or isn’t yours to rate any more',
      )
    }
  })
})

/**
 * ⚠️ UNDO IS PRESSED IN THE CIRCUIT, AND IT HAS NO QUESTION IN FRONT OF IT. Taking back "I added Fargo" is
 * a delete, and a title's ratings go with it, whoever gave them.
 */
describe('undoing a title you added', () => {
  const fargo = () => [...server.movies.values()].find((m) => m.title === 'Fargo')
  const undo = async () => {
    await act(() => circuitStore.undo())
    await settle()
  }
  beforeEach(crew)

  it('takes it back while it is only yours', async () => {
    await open()
    await add('Fargo')
    press('Rate it: Fargo')
    await give('60', 'Zeddy · Fargo')
    await undo()
    await undo()
    expect(fargo()).toBeUndefined()
    /* and with your own rating on it, given on another device */
    await add('Fargo')
    rated(String(fargo()!.id), ME, 60)
    await act(() => circuitStore.refresh())
    await undo()
    expect(fargo()).toBeUndefined()
    nothingRefused()
  })

  it('and not once somebody else has rated it, which is said', async () => {
    await open()
    await add('Fargo')
    const id = String(fargo()!.id)
    rated(id, 'acct-al', 88)
    await act(() => circuitStore.refresh())
    await undo()
    expect([!!fargo(), server.ratings.has(key(id, 'acct-al'))]).toEqual([true, true])
    expect(screen.getByText('Not undone — somebody else has rated “Fargo”')).toBeTruthy()
    /* and it is not waiting there to be pressed again */
    expect(circuitStore.getHistoryState()).toEqual({ canUndo: false, canRedo: false })
  })

  it('nor one you moved into a circuit since', async () => {
    await open()
    press(/^＋ Add/)
    fireEvent.change(screen.getByRole('combobox', { name: 'Where it goes' }), {
      target: { value: '' },
    })
    fireEvent.change(screen.getByPlaceholderText('Movie title'), { target: { value: 'Fargo' } })
    press('Add')
    await settle()
    const id = String(fargo()!.id)
    await act(() => circuitStore.moveMovie(id, 'g-crew'))
    /* a review with no score in it is somebody's writing too */
    rated(id, 'acct-al', 1)
    Object.assign(server.ratings.get(key(id, 'acct-al'))!, { score: null })
    await act(() => circuitStore.refresh())
    await undo()
    expect([fargo()?.group_id, server.ratings.size]).toEqual(['g-crew', 2])
  })

  it('and a delete put back is not done again over ratings given since', async () => {
    server.ratings.clear()
    server.movies.get('m-heat')!.created_by = ME
    await open()
    await act(() => circuitStore.deleteMovie('m-heat'))
    await undo()
    rated('m-heat', 'acct-al', 88)
    await act(() => circuitStore.refresh())
    await act(() => circuitStore.redo())
    await settle()
    expect(server.movies.has('m-heat')).toBe(true)
    expect(screen.getByText('Not redone — somebody else has rated “Heat”')).toBeTruthy()
  })
})

/** ⚠️ ONE PAGE CAN HAVE TWO PEOPLE ON IT, one after the other, and what was asked for the first comes
    back while the second is there */
describe('somebody else signing in on the same page', () => {
  const KEPT = 'circuit_cloud_cache_v1'
  const signedInAs = (id: string | null) =>
    id
      ? localStorage.setItem(
          'sb-test-auth-token',
          JSON.stringify({ user: { id }, refresh_token: 'r' }),
        )
      : localStorage.removeItem('sb-test-auth-token')
  /** a board asked for and not answered yet */
  const slowly = () => {
    let go!: () => void
    server.slow = new Promise((done) => (go = done))
    return go
  }
  beforeEach(crew)

  it('a board that lands after you have signed out is not kept on this device', async () => {
    await open()
    const go = slowly()
    void circuitStore.refresh()
    await settle()
    /* as connect.ts does it */
    signedInAs(null)
    clearCloudCache()
    await circuitStore.init(createLocalAdapter(emptyCircuitState()))
    go()
    await settle()
    expect(localStorage.getItem(KEPT)).toBeNull()
    expect(circuitStore.getState().movies).toEqual([])
  })

  it('nor given to whoever signs in next, by the same adapter or a new one', async () => {
    for (const next of [(a: CircuitAdapter) => a, () => createSupabaseAdapter()]) {
      cleanup()
      signedInAs(ME)
      localStorage.removeItem(KEPT)
      server.slow = null
      const one = createSupabaseAdapter()
      await circuitStore.init(one)
      const go = slowly()
      void circuitStore.refresh()
      await settle()
      signedInAs(null)
      clearCloudCache()
      await circuitStore.init(createLocalAdapter(emptyCircuitState()))
      signedInAs('acct-other')
      server.slow = new Promise(() => undefined)
      void circuitStore.init(next(one))
      go()
      await act(async () => void render(<Ratings authed myName="Other" />))
      await settle()
      expect(pane()).not.toContain('Heat')
      expect(localStorage.getItem(KEPT)).toBeNull()
    }
  })

  /* ⚠️ SIGNED OUT ON A VISIT THAT NEVER OPENED THIS ROOM, NOTHING WIPES WHAT WAS KEPT: that is done by
     a listener which only opening the room puts there. The next person was shown this one's circuit
     until their own had loaded, and for as long as it would not (review, 2 Jan 2027) */
  it('nor is a board left on this device by somebody else, however they signed out', async () => {
    await open()
    expect(localStorage.getItem(KEPT)).toContain('Heat')
    const was = localStorage.getItem(KEPT)!
    for (const next of ['acct-other', null]) {
      /* a page of its own, with nothing in it from the one before */
      cleanup()
      await circuitStore.init(createLocalAdapter(emptyCircuitState()))
      localStorage.setItem(KEPT, was)
      signedInAs(next)
      server.slow = new Promise(() => undefined)
      void circuitStore.init(createSupabaseAdapter())
      await act(async () => void render(<Ratings authed myName="Other" />))
      await settle()
      expect(pane()).not.toContain('Heat')
      /* and it does not stay there for the one after */
      expect(localStorage.getItem(KEPT)).toBeNull()
    }
  })

  it('nor while theirs will not load, nor one kept by a page from before it said whose it was', async () => {
    await open()
    const { of, ...old } = JSON.parse(localStorage.getItem(KEPT)!)
    expect(of).toBe(ME)
    for (const [id, kept] of [
      ['acct-other', { of, ...old }],
      [ME, old],
    ]) {
      cleanup()
      await circuitStore.init(createLocalAdapter(emptyCircuitState()))
      signedInAs(id)
      localStorage.setItem(KEPT, JSON.stringify(kept))
      server.down = true
      await circuitStore.init(createSupabaseAdapter())
      render(<Ratings authed myName="Other" />)
      await settle()
      expect(document.body.textContent).toContain('Couldn’t load the ratings')
      expect(document.body.textContent).not.toContain('Heat')
    }
  })

  it('and your own is still there the moment you come back', async () => {
    await open()
    cleanup()
    await circuitStore.init(createLocalAdapter(emptyCircuitState()))
    server.slow = new Promise(() => undefined)
    await circuitStore.init(createSupabaseAdapter())
    render(<Ratings authed myName="Zed" />)
    await settle()
    expect(pane()).toContain('Heat')
    /* whose it is, is for the one who reads the copy: it is no part of a board */
    expect(circuitStore.getState()).not.toHaveProperty('of')
  })

  /* its first load is out when somebody signs out: it came back over the next board */
  it('and a first board that lands late does not replace the one there is', async () => {
    const go = slowly()
    const opening = circuitStore.init(createSupabaseAdapter()).catch(() => undefined)
    signedInAs(null)
    await circuitStore.init(createLocalAdapter(emptyCircuitState()))
    go()
    await opening
    await settle()
    expect(circuitStore.getState().movies).toEqual([])
  })

  it('and the answer to a move is not said to them', async () => {
    server.movies.set('m-mine', {
      ...server.movies.get('m-heat'),
      id: 'm-mine',
      title: 'My soup',
      group_id: null,
      created_by: ME,
    })
    await open()
    press('Move to circuit', look('My soup'))
    await settle()
    let go!: () => void
    server.late = new Promise((done) => (go = done))
    press('Move it')
    await settle()
    signedInAs('acct-other')
    server.mine = []
    server.movies.clear()
    clearCloudCache()
    await act(() => circuitStore.init(createSupabaseAdapter()))
    cleanup()
    render(<Ratings authed myName="Other" />)
    go()
    await settle()
    expect(document.body.textContent).not.toContain('My soup')
  })
})

/**
 * ⚠️ WHOEVER RUNS THE SITE IS SENT EVERY TITLE, AND NOT THE RATINGS OF ONE IN A CIRCUIT THEY ARE NOT IN.
 * What was never sent was said not to be there.
 */
describe('a title in a circuit you are not in, which only an admin is sent', () => {
  beforeEach(async () => {
    crew()
    server.admin = true
    server.movies.set('m-far', {
      ...server.movies.get('m-heat'),
      id: 'm-far',
      title: 'Faraway',
      group_id: 'g-far',
    })
    for (const who of ['acct-pat', 'acct-mo']) rated('m-far', who, 73)
    await open()
  })

  it('does not say that nobody has rated it, and is not offered to rate', async () => {
    expect(rowOf('Faraway')).not.toContain('Rate it')
    expect(rowOf('Heat')).toContain('Rate it')
    const dialog = look('Faraway')
    expect(dialog.textContent).toContain(
      'In a circuit you’re not in. Its ratings can’t be seen from here.',
    )
    expect(dialog.textContent).not.toMatch(/Nobody|Not rated yet|of \d rated|Rate|RATINGS/)
    expect(within(dialog).queryByRole('button', { name: /^Rate/ })).toBeNull()
  })

  it('and is not said to lose nothing when it is removed', async () => {
    press('Remove Faraway')
    const ask = screen.getByRole('dialog')
    expect(ask.textContent).toContain(
      `Its ratings can’t be seen from here. Any there are go too. ${NO_UNDO}`,
    )
    press('Remove', ask)
    await settle()
    expect(server.movies.has('m-far')).toBe(false)
    nothingRefused()
  })

  /* you left the circuit, and what you rated in it is yours to see and to change */
  it('but one you have rated is as it always was', async () => {
    rated('m-far', ME, 60)
    await open()
    const dialog = look('Faraway')
    expect(dialog.textContent).toContain('3 of 3 rated')
    expect(dialog.textContent).toContain('In a circuit you’re not in.')
    expect(dialog.textContent).not.toContain('can’t be seen')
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
