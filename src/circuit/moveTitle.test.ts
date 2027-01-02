import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Movie } from './types'

/**
 * A title moved out of "Just me" and into a circuit (Evan, 1 Jan 2027).
 *
 * ⚠️ IT SHOWS PEOPLE SOMETHING, so the screen may not say it is done until the server has, and a title
 * that is in a circuit may not be drawn out of it again by a board, an undo or a device that is behind.
 *
 * One server, asked by more than one person, that answers as the real policies do on `circuit_movies`:
 *   you are sent a title of a circuit you are in, one you added, and one you have rated
 *   an update reaches the titles of your circuits and the ones you added. Any other is no row, and
 *     that is no error
 *   and the row it makes has to pass the same rule, which one you added always does
 * `draft` adds what docs/2027-01-01-a-title-moves-once.DRAFT.sql would: a move that is not allowed is
 * put back without a word, and the rest of that update is saved.
 * A change is heard by whoever can see the row as it is now, which is how Realtime asks the policies.
 */
type Row = Record<string, unknown>
type Answer = { data: Row[] | null; error: { code: string; message: string } | null }
let me: string | null = 'zed'
let draft = false
/** who runs the site: sent every title, and let edit every one */
let admin: string | null = null
const titles = new Map<string, Row>()
const ratings: Row[] = []
const members: Record<string, string[]> = {}
const sent: string[] = []
/** what the next answers are, in turn: nothing is the true one, and it is done either way */
type Fate = 'lost' | undefined
const fates: Fate[] = []
/** while set, a write is done and its answer waits for this */
let slow: Promise<void> | null = null
/** while set, a board is read at once and answered when this lets go */
let late: Promise<void> | null = null
const hearing = new Map<string, Set<() => void>>()

const isMember = (who: string | null, g: unknown) => !!who && !!members[String(g)]?.includes(who)
const canSee = (who: string | null, m: Row) =>
  who === admin ||
  isMember(who, m.group_id) ||
  m.created_by === who ||
  ratings.some((r) => r.movie_id === m.id && r.user_id === who)
const canEdit = (who: string | null, m: Row) =>
  who === admin || isMember(who, m.group_id) || m.created_by === who
const LOST: Answer = { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }

const read = (who: string, table: string): Row[] => {
  if (table === 'circuit_movies') return [...titles.values()].filter((m) => canSee(who, m))
  if (table === 'circuit_ratings')
    return ratings.filter(
      (r) => titles.has(String(r.movie_id)) && canSee(who, titles.get(String(r.movie_id))!),
    )
  if (table === 'circuit_groups')
    return Object.keys(members)
      .filter((g) => members[g].includes(who))
      .map((id) => ({ id, name: id }))
  return []
}
function update(who: string, cols: Row, where: Row): Answer {
  const hit = [...titles.values()].filter(
    (m) => canEdit(who, m) && Object.entries(where).every(([c, v]) => (m[c] ?? null) === v),
  )
  for (const was of hit) {
    const now: Row = { ...was, ...cols, created_by: was.created_by }
    if (draft && now.group_id !== was.group_id) {
      const mayMove = was.group_id === null && was.created_by === who && isMember(who, now.group_id)
      if (!mayMove) now.group_id = was.group_id
    }
    if (!canEdit(who, now))
      return {
        data: null,
        error: { code: '42501', message: 'new row violates row-level security' },
      }
    titles.set(String(was.id), now)
    tell(now)
  }
  return { data: hit.map((m) => ({ ...titles.get(String(m.id)) })), error: null }
}
const tell = (row: Row) => {
  for (const [who, hear] of hearing) if (canSee(who, row)) for (const h of hear) h()
}
/** PostgREST's shape: nothing is sent until it is awaited, and then with every condition on it */
function asking(
  say: (where: Row) => string | null,
  run: (where: Row) => Answer,
  wait: () => unknown,
) {
  const where: Row = {}
  const q = {
    eq: (col: string, v: unknown) => ((where[col] = v), q),
    is: (col: string, v: unknown) => ((where[col] = v), q),
    select: () => q,
    abortSignal: () => q,
    then: (done: (a: Answer) => unknown, fail?: (e: unknown) => unknown) => {
      const what = say(where)
      const answer = structuredClone(run(where))
      const fate = what ? fates.shift() : undefined
      if (what) sent.push(what)
      return Promise.resolve(wait())
        .then(() => (fate === 'lost' ? LOST : answer))
        .then(done, fail)
    },
  }
  return q
}
const clientFor = (who: string) => ({
  from: (table: string) => ({
    select: () =>
      asking(
        (where) => (where.id ? `look ${String(where.id)}` : null),
        (where) => ({
          data: read(who, table).filter((r) => !where.id || r.id === where.id),
          error: null,
        }),
        () => late,
      ),
    insert: (row: Row) =>
      asking(
        () => `add ${String(row.id)}`,
        () => {
          const now = { ...row, created_by: who }
          titles.set(String(row.id), now)
          tell(now)
          return { data: null, error: null }
        },
        () => slow,
      ),
    update: (cols: Row) =>
      asking(
        (where) =>
          `${'group_id' in cols ? `move to ${String(cols.group_id)}` : 'edit'} ${String(where.id)}`,
        (where) => update(who, cols, where),
        () => slow,
      ),
    delete: () =>
      asking(
        (where) => `delete ${String(where.id)}`,
        /* ⚠️ one that is not theirs to remove reaches nothing, and that is no error */
        (where) => {
          const title = titles.get(String(where.id))
          if (!title || !canEdit(who, title)) return { data: [], error: null }
          titles.delete(String(title.id))
          return { data: [{ id: title.id }], error: null }
        },
        () => slow,
      ),
  }),
  rpc: async () => ({ data: [], error: null }),
  channel: () => ({
    on: (_kind: string, filter: { table: string }, hear: () => void) => {
      if (filter.table !== 'circuit_movies') return
      hearing.set(who, (hearing.get(who) ?? new Set()).add(hear))
    },
  }),
  removeChannel: async () => 'ok',
})
const kept = new Map<string, string>()
vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
  clear: () => kept.clear(),
})
vi.mock('../finance/auth', () => ({
  peekPersistedUserId: () => me,
  isAuthDenial: () => false,
}))
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => null,
  subscribeLogged: () => undefined,
}))
const said: string[] = []
vi.mock('./toast', () => ({ showToast: (t: string) => void said.push(t) }))
const { createSupabaseAdapter } = await import('./supabaseAdapter')
const { createCircuitStore } = await import('./store')
const { createLocalAdapter } = await import('./localAdapter')
const { NotMoved } = await import('./notMoved')
const { emptyCircuitState } = await import('./types')

type Client = NonNullable<NonNullable<Parameters<typeof createSupabaseAdapter>[0]>['client']>
const adapterFor = (who = 'zed') =>
  createSupabaseAdapter({ client: clientFor(who) as unknown as Client, cacheKey: `board-${who}` })
async function open(who = 'zed') {
  const s = createCircuitStore()
  await s.init(adapterFor(who))
  return s
}
type Store = Awaited<ReturnType<typeof open>>
type Adapter = ReturnType<typeof adapterFor>
const SOUP: Movie = { id: 'm-soup', title: 'Soup', kind: 'food', ratings: {} }
const circuitOf = (s: Store, id = 'm-soup') => s.getState().movies.find((m) => m.id === id)?.groupId
const held = (id = 'm-soup') => titles.get(id)?.group_id
const title = (id: string, by: string | null, group: string | null): Row => ({
  id,
  title: id,
  kind: 'food',
  date: '2026-12-30',
  rt: null,
  group_id: group,
  created_by: by,
})
const why = (p: Promise<unknown>) =>
  p.then(
    () => 'moved',
    (e: unknown) => (e instanceof NotMoved ? (e.unsure ? 'not sure' : 'not moved') : String(e)),
  )
const settle = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve()
}
function heldBack() {
  let go!: () => void
  const until = new Promise<void>((r) => (go = r))
  return { until, go }
}

beforeEach(() => {
  me = 'zed'
  draft = false
  admin = null
  slow = late = null
  titles.clear()
  hearing.clear()
  for (const list of [sent, said, fates, ratings]) list.length = 0
  for (const g of Object.keys(members)) delete members[g]
  Object.assign(members, { crew: ['zed', 'al'], club: ['al', 'cy'] })
  titles.set('m-soup', title('m-soup', 'zed', null))
  kept.clear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe.each([
  ['as the database is', false],
  ['with the draft applied', true],
])('moving a title, %s', (_, applied) => {
  beforeEach(() => void (draft = applied))

  it('puts it in the circuit, and the board says so once the server has', async () => {
    const s = await open()
    const { until, go } = heldBack()
    slow = until
    const moving = s.moveMovie('m-soup', 'crew')
    await settle()
    expect(sent).toEqual(['move to crew m-soup'])
    expect(circuitOf(s)).toBeNull()
    go()
    await moving
    expect([held(), circuitOf(s)]).toEqual(['crew', 'crew'])
    expect(said).toEqual([])
  })

  it('changes nothing else about it, and is not something to undo', async () => {
    const s = await open()
    const was = titles.get('m-soup')
    await s.moveMovie('m-soup', 'crew')
    expect(titles.get('m-soup')).toEqual({ ...was, group_id: 'crew' })
    expect(s.getHistoryState()).toEqual({ canUndo: false, canRedo: false })
  })

  it('does not move one that somebody else added, or that does not say who did', async () => {
    titles.set('m-theirs', title('m-theirs', 'cy', null))
    titles.set('m-old', title('m-old', null, null))
    for (const id of ['m-theirs', 'm-old'])
      ratings.push({ movie_id: id, user_id: 'zed', score: 50 })
    const s = await open()
    for (const id of ['m-theirs', 'm-old']) {
      expect(await why(s.moveMovie(id, 'crew'))).toBe('not moved')
      expect([held(id), circuitOf(s, id)]).toEqual([null, null])
    }
    expect(said).toEqual([])
  })

  /* the database lets whoever runs the site edit any title, and this one is not theirs to show people */
  it('nor does whoever runs the site move somebody else’s', async () => {
    admin = 'zed'
    titles.set('m-theirs', title('m-theirs', 'cy', null))
    const s = await open()
    expect(await why(s.moveMovie('m-theirs', 'crew'))).toBe('not moved')
    expect(held('m-theirs')).toBeNull()
  })

  it('does not take one out of the circuit it is in', async () => {
    members.club.push('zed')
    const s = await open()
    /* moved on another device, and this one has not heard */
    titles.get('m-soup')!.group_id = 'club'
    expect(await why(s.moveMovie('m-soup', 'crew'))).toBe('not moved')
    expect(held()).toBe('club')
    /* and the board catches up with where it is, or it would be offered here for ever */
    await settle()
    expect(circuitOf(s)).toBe('club')
  })

  /* today the database would take it: the rule is the app's until the draft is applied */
  it('does not put it in a circuit you are not in', async () => {
    const s = await open()
    expect(await why(s.moveMovie('m-soup', 'club'))).toBe('not moved')
    expect([sent, held(), circuitOf(s)]).toEqual([[], null, null])
  })

  /* ⚠️ everything asked of a title waits for what was asked of it before. With no end to one the server
     never answers, nothing done to that title would ever be sent again, and nothing would say so */
  it.each([
    [
      'an add',
      'add m-pie',
      (a: Adapter) => a.saveMovie({ id: 'm-pie', title: 'Pie', ratings: {} }),
    ],
    ['an edit', 'edit m-soup', (a: Adapter) => a.saveMovie({ ...SOUP, kind: 'drink' })],
    ['a delete', 'delete m-soup', (a: Adapter) => a.deleteMovie('m-soup')],
    ['a move', 'move to crew m-soup', (a: Adapter) => a.moveMovie!('m-soup', 'crew')],
  ])(
    '%s that is never answered is given up on, and the next has its turn',
    async (_, what, ask) => {
      const a = adapterFor()
      await a.load()
      vi.useFakeTimers()
      /* what a look at how it went is answered with too */
      slow = late = new Promise(() => undefined)
      const became = why(ask(a))
      const next = { ...SOUP, id: what.split(' ').at(-1)! }
      void a.saveMovie(next).catch(() => undefined)
      await vi.advanceTimersByTimeAsync(14_900)
      expect(sent).toEqual([what])
      /* a move is looked up once more before it is given up on */
      await vi.advanceTimersByTimeAsync(what.startsWith('move') ? 15_200 : 200)
      expect(sent.filter((s) => !s.startsWith('look'))).toEqual([what, expect.any(String)])
      expect(await became).toBe(
        what.startsWith('move') ? 'not sure' : 'Error: the server did not answer',
      )
    },
  )

  it('of a title you have only just added waits for it, and then moves it', async () => {
    const s = await open()
    const { until, go } = heldBack()
    slow = until
    const added = s.saveMovie({ id: 'm-pie', title: 'Pie', kind: 'food', ratings: {} })
    const moving = s.moveMovie('m-pie', 'crew')
    await settle()
    expect(sent).toEqual(['add m-pie'])
    go()
    await Promise.all([added, moving])
    expect(sent).toEqual(['add m-pie', 'move to crew m-pie'])
    expect([held('m-pie'), circuitOf(s, 'm-pie')]).toEqual(['crew', 'crew'])
  })

  it('pressed again after an answer that was lost, counts as moved', async () => {
    const s = await open()
    /* the move's answer, and then the look at how it went */
    fates.push('lost', 'lost')
    expect(await why(s.moveMovie('m-soup', 'crew'))).toBe('not sure')
    expect([held(), circuitOf(s)]).toEqual(['crew', null])
    expect(await why(s.moveMovie('m-soup', 'crew'))).toBe('moved')
    expect(circuitOf(s)).toBe('crew')
  })

  it('is looked at again when its answer is lost, and believed', async () => {
    const s = await open()
    fates.push('lost')
    expect(await why(s.moveMovie('m-soup', 'crew'))).toBe('moved')
    expect(sent).toEqual(['move to crew m-soup', 'look m-soup'])
    expect(circuitOf(s)).toBe('crew')
  })
})

/* the draft answers a move it does not allow with the row, and no error */
it('a title that came back in another circuit was not moved', async () => {
  draft = true
  const a = adapterFor()
  await a.load()
  expect(await why(a.moveMovie!('m-soup', 'club'))).toBe('not moved')
  expect(held()).toBeNull()
})

it('nothing is sent when nobody is signed in, and the demo has nowhere to move one to', async () => {
  const a = adapterFor()
  await a.load()
  me = null
  expect(await why(a.moveMovie!('m-soup', 'crew'))).toBe('not moved')
  expect(sent).toEqual([])
  const demo = createCircuitStore()
  const soup: Movie = { id: 'm-soup', title: 'Soup', ratings: {} }
  await demo.init(createLocalAdapter({ ...emptyCircuitState(), movies: [soup] }))
  expect(await why(demo.moveMovie('m-soup', 'crew'))).toBe('not moved')
})

/* ⚠️ a shared device: whoever it was has signed out, and somebody else's board is up by the time the
   answer comes. It is not theirs to be changed by it */
it('an answer that comes after somebody else has signed in changes nothing of theirs', async () => {
  members.club.push('zed')
  const s = await open()
  const { until, go } = heldBack()
  slow = until
  const moving = s.moveMovie('m-soup', 'crew')
  await settle()
  /* and the title has been somewhere else since */
  titles.get('m-soup')!.group_id = 'club'
  await s.init(adapterFor('al'))
  expect(circuitOf(s)).toBe('club')
  go()
  await moving
  expect(circuitOf(s)).toBe('club')
})

describe('once it is moved, nothing that is behind draws it back', () => {
  it('not a board that was asked for before', async () => {
    const s = await open()
    const { until, go } = heldBack()
    late = until
    const asked = s.refresh()
    /* read, and not yet answered */
    await settle()
    await s.moveMovie('m-soup', 'crew')
    late = null
    go()
    await asked
    expect(circuitOf(s)).toBe('crew')
    /* and one asked for after is believed again, whatever it says */
    titles.get('m-soup')!.group_id = 'club'
    await s.refresh()
    expect(circuitOf(s)).toBe('club')
  })

  /* the answer to a board asked for earlier is the newer one, which is from before the move too */
  it('not one that landed before it, given for an older one still on its way', async () => {
    const a = adapterFor()
    await a.load()
    const { until, go } = heldBack()
    late = until
    const older = a.reload!()
    await settle()
    late = null
    await a.reload!()
    await a.moveMovie!('m-soup', 'crew')
    go()
    expect((await older).movies).toMatchObject([{ id: 'm-soup', groupId: 'crew' }])
  })

  it('not one from before the title was even added', async () => {
    const s = await open()
    const { until, go } = heldBack()
    late = until
    const asked = s.refresh()
    /* read, and not yet answered */
    await settle()
    await s.saveMovie({ id: 'm-pie', title: 'Pie', ratings: {} })
    await s.moveMovie('m-pie', 'crew')
    go()
    await asked
    expect(circuitOf(s, 'm-pie')).toBe('crew')
  })

  /* a write that fails paints the board this device kept, and the next visit opens on it */
  it('nor the board this device kept', async () => {
    const s = await open()
    await s.moveMovie('m-soup', 'crew')
    late = new Promise(() => undefined)
    fates.push('lost')
    await s.saveMovie({ id: 'm-pie', title: 'Pie', ratings: {} })
    await settle()
    expect(said).toEqual(['Not saved — check your connection'])
    expect(circuitOf(s)).toBe('crew')
    expect(circuitOf(await open())).toBe('crew')
  })

  it('nor an edit made just before it, put back over the next board', async () => {
    const s = await open()
    await s.saveMovie({ ...s.getState().movies[0], kind: 'drink' })
    await s.moveMovie('m-soup', 'crew')
    await s.refresh()
    expect(s.getState().movies).toMatchObject([{ id: 'm-soup', kind: 'drink', groupId: 'crew' }])
  })

  it('nor an undo or a redo of an edit older than it', async () => {
    const s = await open()
    await s.saveMovie({ ...s.getState().movies[0], kind: 'drink' })
    await s.moveMovie('m-soup', 'crew')
    for (const [step, kind] of [
      [s.undo, 'food'],
      [s.redo, 'drink'],
    ] as const) {
      await step()
      expect(s.getState().movies).toMatchObject([{ kind, groupId: 'crew' }])
      expect(titles.get('m-soup')).toMatchObject({ kind, group_id: 'crew' })
    }
  })

  it('nor an undo on a device that heard of the move from somewhere else', async () => {
    const s = await open()
    await s.saveMovie({ ...s.getState().movies[0], kind: 'drink' })
    titles.get('m-soup')!.group_id = 'crew'
    await s.refresh()
    await s.undo()
    expect(s.getState().movies).toMatchObject([{ kind: 'food', groupId: 'crew' }])
    expect(held()).toBe('crew')
  })

  it('and one added, moved, taken back and put again is put back where it was', async () => {
    const s = await open()
    await s.saveMovie({ id: 'm-pie', title: 'Pie', ratings: {} })
    await s.moveMovie('m-pie', 'crew')
    await s.undo()
    expect(titles.has('m-pie')).toBe(false)
    await s.redo()
    expect([held('m-pie'), circuitOf(s, 'm-pie')]).toEqual(['crew', 'crew'])
  })

  it('nor bringing it back after deleting it while the move was out', async () => {
    const s = await open()
    const { until, go } = heldBack()
    slow = until
    const all = [s.moveMovie('m-soup', 'crew'), s.deleteMovie('m-soup')]
    await settle()
    go()
    await Promise.all(all)
    expect(titles.has('m-soup')).toBe(false)
    await s.undo()
    expect([held(), circuitOf(s)]).toEqual(['crew', 'crew'])
  })
})

/**
 * What the people of the circuit see, and when. Their board hears of the title because Realtime asks
 * who can see the row as it is NOW; and it fetches the whole board, so the ratings of a title that was
 * out of sight come with it, though not one of them has changed.
 */
it('the others in the circuit are shown it, with its rating and photo, and nobody else is', async () => {
  vi.useFakeTimers()
  ratings.push({
    movie_id: 'm-soup',
    user_id: 'zed',
    score: 82,
    icons: ['fire'],
    review: { note: 'hot' },
    picture: 'pic-1',
  })
  const [zed, al, cy] = [await open('zed'), await open('al'), await open('cy')]
  const shown = (s: Store) => [
    s.getState().movies.map((m) => m.id),
    (s.getState().ratings ?? []).map((r) => [r.score, r.review?.note, r.picture]),
  ]
  expect(shown(al)).toEqual([[], []])
  await zed.moveMovie('m-soup', 'crew')
  await vi.advanceTimersByTimeAsync(200)
  expect(shown(al)).toEqual([['m-soup'], [[82, 'hot', 'pic-1']]])
  expect(shown(cy)).toEqual([[], []])
})
