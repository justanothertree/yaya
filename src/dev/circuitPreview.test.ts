import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The Circuit's preview double, asked to take as long as a server does.
 *
 * ⚠️ IT ANSWERED IN THE TICK IT WAS ASKED, so the pane could not show cells typed one after another
 * being refused. That takes a board read before a save and landing after it, or a save still out
 * when the next one starts. circuit/rapidEntry.test.ts has both against a server written for that
 * file. This has them against the double the pane runs, whose cell writer is the copy in
 * dev/chroniclePreview.ts, through the real adapter and the real store, at the pace the grid saves.
 */
const kept = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
  clear: () => kept.clear(),
})
/* the preview hands the adapter its own client; nothing here may reach for the real one */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => {
    throw new Error('the preview brings its own client')
  },
  subscribeLogged: () => undefined,
}))
const toasts: string[] = []
vi.mock('../circuit/toast', () => ({ showToast: (m: string) => void toasts.push(m) }))

const { createPreviewCircuitAdapter } = await import('./circuitPreview')
const { pvCircuitLogPicture, pvCircuitLogs, pvReseed } = await import('./chroniclePreview')
const { createCircuitStore } = await import('../circuit/store')
const { daySave } = await import('../circuit/daySave')
const { todayISO } = await import('../circuit/dates')
type Store = ReturnType<typeof createCircuitStore>

const ME = 'pv-person'
const CELLS = ['pv-ex-quad', 'pv-ex-bench', 'pv-ex-plank']
/** the grid waits this long after a number is typed, then saves the day */
const AUTOSAVE_MS = 600

/** what the grid sends when its wait is over: the day on screen, with that number in it */
function save(s: Store, eid: string, val: number) {
  const day = todayISO()
  const existing = s.getState().logs.find((l) => l.personId === ME && l.date === day)
  const vals = new Map((existing?.entries ?? []).map((e) => [e.eid, e.val]))
  vals.set(eid, val)
  const entries = CELLS.map((x) => ({ eid: x, val: vals.get(x) ?? 0 })).filter((e) => e.val > 0)
  void s.saveLog(daySave(existing, ME, day, entries))
}
/** what the double's server holds typed into today */
const holds = () =>
  Object.fromEntries(
    pvCircuitLogs()
      .filter((g) => g.person === ME && g.date === todayISO())
      .flatMap((g) => g.entries)
      .map((e) => [e.eid, e.val]),
  )
/** today's cells on the board the room is showing */
const shows = (s: Store) => {
  const day = s.getState().logs.find((l) => l.personId === ME && l.date === todayISO())
  return Object.fromEntries((day?.entries ?? []).map((e) => [e.eid, e.val]))
}
/** the room, opened with the double answering at the pace asked for */
async function open(lag?: { read?: number; write?: number }) {
  if (lag) localStorage.setItem('circuit_preview_lag', JSON.stringify(lag))
  const s = createCircuitStore()
  const ready = s.init(createPreviewCircuitAdapter())
  await vi.advanceTimersByTimeAsync(lag?.read ?? 0)
  await ready
  return s
}

beforeEach(() => {
  vi.useFakeTimers()
  /* midday, so the seed and the grid agree on which day today is */
  vi.setSystemTime(new Date(2026, 11, 22, 12))
  kept.clear()
  toasts.length = 0
  pvReseed()
})
afterEach(() => void vi.useRealTimers())

describe('the preview board with a server that takes time', () => {
  /* a number a second: each save is answered, and its echo asks for a board that is on its way
     back when the next number is saved */
  it('saves three cells typed a second apart while the boards they set off are slow to land', async () => {
    const s = await open({ read: 1500 })
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS)
    save(s, 'pv-ex-quad', 12)
    await vi.advanceTimersByTimeAsync(1000)
    save(s, 'pv-ex-bench', 8)
    await vi.advanceTimersByTimeAsync(1000)
    save(s, 'pv-ex-plank', 60)
    await vi.advanceTimersByTimeAsync(6000)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ 'pv-ex-quad': 12, 'pv-ex-bench': 8, 'pv-ex-plank': 60 })
    expect(shows(s)).toEqual({ 'pv-ex-quad': 12, 'pv-ex-bench': 8, 'pv-ex-plank': 60 })
  })

  /* the second number is saved before the first save has been answered */
  it('saves a second cell typed while the first save is still out', async () => {
    const s = await open({ read: 1500, write: 900 })
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS)
    save(s, 'pv-ex-quad', 12)
    await vi.advanceTimersByTimeAsync(700)
    save(s, 'pv-ex-bench', 8)
    await vi.advanceTimersByTimeAsync(8000)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ 'pv-ex-quad': 12, 'pv-ex-bench': 8 })
    expect(shows(s)).toEqual({ 'pv-ex-quad': 12, 'pv-ex-bench': 8 })
  })

  /* a lag past the fifteen seconds a write is given: the double has the number and its answer never
     comes. Nobody here can know that, so the room says it was not saved, and the board is right */
  it('gives up on a save it has no answer to, and shows what the board says is there', async () => {
    const s = await open({ write: 20_000 })
    save(s, 'pv-ex-quad', 12)
    await vi.advanceTimersByTimeAsync(700)
    save(s, 'pv-ex-bench', 8)
    localStorage.removeItem('circuit_preview_lag')
    await vi.advanceTimersByTimeAsync(14_200)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ 'pv-ex-quad': 12 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(toasts).toEqual(['Not saved — check your connection'])
    expect(holds()).toEqual({ 'pv-ex-quad': 12, 'pv-ex-bench': 8 })
    expect(shows(s)).toEqual({ 'pv-ex-quad': 12, 'pv-ex-bench': 8 })
    /* and typing on, over the number that was in doubt, is saved */
    save(s, 'pv-ex-quad', 15)
    await vi.advanceTimersByTimeAsync(1000)
    expect(toasts).toHaveLength(1)
    expect(holds()).toEqual({ 'pv-ex-quad': 15, 'pv-ex-bench': 8 })
  })

  /* the conditions a clear carries, and the key an insert has to be the first with. A double without
     them shows a day going that the server keeps */
  it('keeps a day that has a photograph on it, or a number that was not on screen', async () => {
    const s = await open()
    save(s, 'pv-ex-quad', 12)
    await vi.advanceTimersByTimeAsync(0)
    const day = s.getState().logs.find((l) => l.personId === ME && l.date === todayISO())!
    pvCircuitLogPicture(day.id, 'pic-1')
    const a = createPreviewCircuitAdapter()
    await a.load()
    await expect(a.deleteLog(day.id)).rejects.toThrow('that day changed while you were typing')
    pvCircuitLogPicture(day.id, null)
    await expect(a.deleteLog(day.id, { ...day, entries: [] })).rejects.toThrow(
      'that day changed while you were typing',
    )
    expect(holds()).toEqual({ 'pv-ex-quad': 12 })
    await a.deleteLog(day.id)
    expect(holds()).toEqual({})
  })

  it('will not put an imported day back over one that is there', async () => {
    const s = await open()
    save(s, 'pv-ex-quad', 12)
    await vi.advanceTimersByTimeAsync(0)
    const a = createPreviewCircuitAdapter()
    await a.load()
    const back = daySave(undefined, ME, todayISO(), [{ eid: '__total__', val: 90 }])
    await expect(a.saveLog(back, null)).rejects.toThrow('that day changed while you were typing')
    expect(holds()).toEqual({ 'pv-ex-quad': 12 })
  })

  /* a review and a pool are added by an insert; a pool is edited by an upsert and a review by an update.
     Each is a write like a day's: answered when the lag says */
  it('takes a new review and a new pool, and an edit of each, at the pace of any other write', async () => {
    const a = createPreviewCircuitAdapter()
    await a.load()
    localStorage.setItem('circuit_preview_lag', '{"write":900}')
    const film = { id: 'm-1', title: 'Heat', kind: 'movie', ratings: {} }
    const pool = { id: 'p-1', name: 'Friday', audience: 'friends' as const, ownerUserId: 'me' }
    const answered: string[] = []
    const round = async () => {
      answered.length = 0
      void a.saveMovie(film).then(() => answered.push('review'))
      void a.savePool(pool).then(() => answered.push('pool'))
      await vi.advanceTimersByTimeAsync(899)
      expect(answered).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      expect(answered).toEqual(['review', 'pool'])
    }
    await round()
    await round()
  })

  /* an edit says which columns it writes, and answers with no row when there is no title to write */
  it('keeps a review and its rating, and edits only one that is there', async () => {
    const a = createPreviewCircuitAdapter()
    await a.load()
    const film = { id: 'm-2', title: 'Ronin', kind: 'movie', ratings: {} }
    await a.saveMovie(film)
    await a.saveMovie({ ...film, kind: 'tv', groupId: 'elsewhere' })
    await a.saveRating({ id: 'm-2::jo', movieId: 'm-2', userId: 'jo', score: 70 })
    const now = async () => (await a.reload!()).movies.find((m) => m.id === 'm-2')
    expect(await now()).toMatchObject({ title: 'Ronin', kind: 'tv', groupId: null })
    expect((await a.reload!()).ratings).toMatchObject([{ movieId: 'm-2', score: 70 }])
    await a.deleteMovie('m-2')
    expect(await now()).toBeUndefined()
    /* and its ratings go with it, as the server's do */
    expect((await a.reload!()).ratings).toEqual([])
    /* another device has it open still, which here is another adapter told of it before */
    const b = createPreviewCircuitAdapter()
    await b.saveMovie(film)
    await a.deleteMovie('m-2')
    await expect(b.saveMovie(film)).rejects.toThrow('that title is gone')
    expect(await now()).toBeUndefined()
  })

  it('answers a read with what was held when it was asked, not when it lands', async () => {
    const s = await open({ read: 1500 })
    const a = createPreviewCircuitAdapter()
    const asked = a.load()
    /* saved after that board was asked for, and before it lands */
    save(s, 'pv-ex-quad', 12)
    await vi.advanceTimersByTimeAsync(1500)
    expect(holds()).toEqual({ 'pv-ex-quad': 12 })
    const days = (await asked).logs.filter((l) => l.personId === ME).map((l) => l.date)
    /* the day the seed typed two days ago came, and the one saved since did not */
    expect(days).toContain('2026-12-20')
    expect(days).not.toContain(todayISO())
  })

  it('answers in the tick it is asked when no lag is set, and when what is set is not a time', async () => {
    /* fake timers are on and nothing advances them: an answer behind a timer would never come */
    for (const set of [null, 'soon', '{"read":"soon","write":-5}', '[]', '7']) {
      kept.clear()
      if (set !== null) localStorage.setItem('circuit_preview_lag', set)
      const a = createPreviewCircuitAdapter()
      const board = await a.load()
      expect(board.people.map((p) => p.id)).toContain(ME)
      await a.saveLog(daySave(undefined, ME, todayISO(), [{ eid: 'pv-ex-quad', val: 5 }]))
      expect(holds()).toEqual({ 'pv-ex-quad': 5 })
      await a.deleteLog(`l-${ME}-${todayISO()}`)
      expect(holds()).toEqual({})
    }
  })
})
