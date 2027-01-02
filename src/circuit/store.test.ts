import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts: string[] = []
vi.mock('./toast', () => ({ showToast: (m: string) => void toasts.push(m) }))

const { createCircuitStore } = await import('./store')
const { BoardNotLoaded } = await import('./boardLoad')
import type { CircuitAdapter } from './adapter'
import type { CircuitState, DayLog, Rating } from './types'

/**
 * `refresh()` — the Circuit opening again fetches the board again (OPEN-DECISIONS §20b). The adapter
 * is a stand-in whose server-side board can be changed behind the store's back, which is exactly
 * what Chronicle writing a set is.
 */
const day = (val: number, id = 'l-1'): DayLog => ({
  id,
  personId: 'p-1',
  date: '2026-11-06',
  entries: [{ eid: 'quad', val }],
})
/** mulberry32: the same runs every time, so one that fails can be looked at */
function numbers(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const upTo = (n: number) => Math.floor(next() * n)
  return { upTo, one: <T>(of: readonly T[]): T => of[upTo(of.length)] }
}
const board = (logs: DayLog[]): CircuitState => ({ people: [], logs, movies: [], watchlist: [] })

function stand(withReload = true) {
  let server = board([day(15)])
  const loads: string[] = []
  const a: CircuitAdapter = {
    load: async () => {
      loads.push('load')
      return structuredClone(server)
    },
    subscribe: () => () => undefined,
    saveLog: async (l) => {
      server = { ...server, logs: [...server.logs.filter((x) => x.id !== l.id), l] }
    },
    deleteLog: async () => undefined,
    savePerson: async () => undefined,
    deletePerson: async () => undefined,
    saveMovie: async () => undefined,
    deleteMovie: async () => undefined,
    saveWatchlist: async () => undefined,
    deleteWatchlist: async () => undefined,
    savePool: async () => undefined,
    deletePool: async () => undefined,
    saveVote: async () => undefined,
    deleteVote: async () => undefined,
    saveRating: async () => undefined,
    deleteRating: async () => undefined,
  }
  if (withReload) {
    a.reload = async () => {
      loads.push('reload')
      return structuredClone(server)
    }
  }
  return {
    a,
    loads,
    elsewhere: (logs: DayLog[]) => {
      server = board(logs)
    },
  }
}

describe('the Circuit opening again', () => {
  it('shows what changed elsewhere since the board was loaded', async () => {
    const s = createCircuitStore()
    const t = stand()
    await s.init(t.a)
    t.elsewhere([day(4)])
    expect(s.getState().logs[0].entries[0].val).toBe(15)
    await s.refresh()
    expect(s.getState().logs[0].entries[0].val).toBe(4)
    expect(t.loads).toEqual(['load', 'reload'])
  })

  it('keeps undo, because it is the same board, newer', async () => {
    const s = createCircuitStore()
    const t = stand()
    await s.init(t.a)
    await s.saveLog(day(20, 'l-2'))
    expect(s.getHistoryState().canUndo).toBe(true)
    await s.refresh()
    expect(s.getHistoryState().canUndo).toBe(true)
  })

  /* on an invite link the join's own refresh brings a board first, and something is typed on it
     while the room's first load is still out */
  it('puts a write made while the first load was out back over it', async () => {
    const s = createCircuitStore()
    const t = stand()
    const load = t.a.load
    let land!: () => void
    const slow = new Promise<void>((r) => (land = r))
    t.a.load = async () => {
      const read = await load()
      await slow
      return read
    }
    const opened = s.init(t.a)
    await s.saveLog(day(20, 'l-2'))
    land()
    await opened
    expect(s.getState().logs.map((l) => l.id)).toEqual(['l-1', 'l-2'])
  })

  it('puts a write of the last few seconds back over a board fetched before it landed', async () => {
    const s = createCircuitStore()
    const t = stand()
    await s.init(t.a)
    void s.saveLog(day(30))
    /* the fresh board predates the write — the race realtime has too */
    t.elsewhere([day(15)])
    await s.refresh()
    expect(s.getState().logs.find((l) => l.id === 'l-1')?.entries[0].val).toBe(30)
  })

  it('does nothing for a board with nowhere else to come from, and nothing before a board exists', async () => {
    const s = createCircuitStore()
    await s.refresh()
    expect(s.getState().logs).toEqual([])
    const t = stand(false)
    await s.init(t.a)
    t.elsewhere([day(4)])
    await s.refresh()
    expect(s.getState().logs[0].entries[0].val).toBe(15)
    expect(t.loads).toEqual(['load'])
  })

  /* ⚠️ A REFRESH ASKED FOR WHILE ONE IS OUT WAS DROPPED, and a circuit joined in that moment was
     not on the board: the one in flight was asked before the join, and the second call returned at
     once without fetching (found 4 Dec 2026, refreshing after create, join and Add me) */
  it('runs again once the one in flight lands, so a write made in between is on the board', async () => {
    const s = createCircuitStore()
    const t = stand()
    await s.init(t.a)
    let land!: () => void
    const before = structuredClone(board([day(15)]))
    t.a.reload = () => {
      t.loads.push('reload')
      return new Promise((r) => (land = () => r(before)))
    }
    const first = s.refresh()
    /* the join lands, and its own refresh is asked for while the first is still out */
    t.elsewhere([day(4)])
    t.a.reload = async () => {
      t.loads.push('reload')
      return board([day(4)])
    }
    const second = s.refresh()
    land()
    await Promise.all([first, second])
    expect(s.getState().logs[0].entries[0].val).toBe(4)
    expect(t.loads).toEqual(['load', 'reload', 'reload'])
  })

  it('runs again once, however many asked while it was out', async () => {
    const s = createCircuitStore()
    const t = stand()
    await s.init(t.a)
    let land!: () => void
    const slow = t.a.reload!
    t.a.reload = () => new Promise((r) => (land = () => void slow().then(r)))
    const first = s.refresh()
    t.a.reload = slow
    await Promise.all([first, s.refresh(), s.refresh(), s.refresh(), (land(), Promise.resolve())])
    await s.refresh()
    expect(t.loads.filter((l) => l === 'reload')).toHaveLength(3)
  })

  /* ⚠️ A LINE THAT STALLS ANSWERS NOTHING FOR MINUTES, and everything asked for after it waited behind it:
     Retry sent nothing, and said "Retrying…" for ever (review, 2 Jan 2027) */
  describe('behind one that does not answer', () => {
    /** every fetch, in the order they were asked for, each answered when the test says so */
    async function stalled() {
      vi.useFakeTimers()
      const s = createCircuitStore()
      const t = stand()
      await s.init(t.a)
      const out: ((val: number) => Promise<unknown>)[] = []
      t.a.reload = () =>
        new Promise((r) =>
          out.push((val) => {
            r(board([day(val)]))
            return vi.advanceTimersByTimeAsync(0)
          }),
        )
      const ask = () => {
        const done = vi.fn()
        void s.refresh().then(done)
        return () => done.mock.calls.length === 1
      }
      const val = () => s.getState().logs[0].entries[0].val
      return { s, t, out, ask, val }
    }
    afterEach(() => void vi.useRealTimers())

    it('the next waits twenty seconds and no longer', async () => {
      const { out, ask, val } = await stalled()
      const first = ask()
      const next = ask()
      await vi.advanceTimersByTimeAsync(19_900)
      expect(out).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(200)
      expect(out).toHaveLength(2)
      /* ⚠️ and neither has been told that it was answered, because neither has */
      expect([first(), next()]).toEqual([false, false])
      await out[1](4)
      /* and now both have: what the first asked for is in there */
      expect([first(), next(), val()]).toEqual([true, true, 4])
      /* the older of the two, after the newer */
      await out[0](99)
      expect(val()).toBe(4)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('and it is shown all the same when it does come, with nothing newer', async () => {
      const { out, ask, val } = await stalled()
      const first = ask()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(first()).toBe(false)
      await out[0](4)
      expect([first(), val()]).toEqual([true, 4])
    })

    it('and coming late it does not let another out beside the one that is out by then', async () => {
      const { out, ask } = await stalled()
      ask()
      await vi.advanceTimersByTimeAsync(20_100)
      ask()
      expect(out).toHaveLength(2)
      await out[0](4)
      ask()
      await vi.advanceTimersByTimeAsync(0)
      expect(out).toHaveLength(2)
      await out[1](5)
      expect(out).toHaveLength(3)
    })

    /* ⚠️ A LOAD THAT FAILED ANSWERS TOO, with the board from before and a mark on it: "Couldn't load", with
       Save shut and nothing offered that the board would have to know about. An older whole one that came
       after it took the mark off, over a board from before a join (review, 2 Jan 2027). It is not shown,
       and since something has come down the line again, it is asked for again. */
    it('a whole one does not take the mark off a newer one that failed, and asks again', async () => {
      const { s, t, out, ask, val } = await stalled()
      ask()
      await vi.advanceTimersByTimeAsync(20_100)
      const reload = t.a.reload!
      t.a.reload = async () => ({ ...s.getState(), loadFailed: ['circuit_ratings'] })
      ask()
      await vi.advanceTimersByTimeAsync(0)
      t.a.reload = reload
      await out[0](4)
      expect([val(), s.getState().loadFailed]).toEqual([15, ['circuit_ratings']])
      expect(out).toHaveLength(2)
      await out[1](5)
      expect([val(), s.getState().loadFailed]).toEqual([5, undefined])
      /* and not for one that says nothing new */
      expect(out).toHaveLength(2)
    })

    it('and a failed one does not ask again: the line is not back', async () => {
      const { s, t, ask } = await stalled()
      const failed = async () => ({ ...s.getState(), loadFailed: ['circuit_ratings'] })
      let late!: () => void
      t.a.reload = () => new Promise((r) => (late = () => void failed().then(r)))
      ask()
      await vi.advanceTimersByTimeAsync(20_100)
      const reload = vi.fn(failed)
      t.a.reload = reload
      ask()
      await vi.advanceTimersByTimeAsync(0)
      late()
      await vi.advanceTimersByTimeAsync(0)
      expect(s.getState().loadFailed).toEqual(['circuit_ratings'])
      expect(reload).toHaveBeenCalledTimes(1)
    })

    /* the rules above, held to by sixty runs of asks and answers in any order */
    it('whatever order they are asked for and answered in', async () => {
      vi.useFakeTimers()
      for (let seed = 1; seed <= 60; seed++) {
        const { upTo, one } = numbers(seed)
        const s = createCircuitStore()
        const t = stand()
        await s.init(t.a)
        type Read = {
          sent: number
          came?: 'whole' | 'failed' | 'threw'
          at?: number
          shown?: boolean
        }
        const reads: Read[] = []
        t.a.reload = () =>
          new Promise((give, fail) => {
            const read: Read = { sent: Date.now() }
            const mine = reads.push(read)
            const ends = one(['whole', 'whole', 'failed', 'threw', 'never'] as const)
            if (ends === 'never') return
            setTimeout(
              () => {
                /* what was sent later and has said something already is the later board */
                read.shown =
                  ends !== 'threw' &&
                  !reads.slice(mine).some((r) => r.came === 'whole' || r.came === 'failed')
                read.came = ends
                read.at = Date.now()
                if (ends === 'threw') fail(new Error('offline'))
                else if (ends === 'whole') give(board([day(100 + mine)]))
                else give({ ...s.getState(), loadFailed: ['circuit_logs'] })
              },
              1 + upTo(one([2_000, 60_000])),
            )
          })
        const asks: { at: number; told: boolean }[] = []
        for (let i = 0; i < 8; i++)
          setTimeout(() => {
            const a = { at: Date.now(), told: false }
            asks.push(a)
            void s.refresh().then(() => (a.told = true))
          }, upTo(70_000))
        let marked = false
        for (let step = 1; step <= 300; step++) {
          await vi.advanceTimersByTimeAsync(1_000)
          const at = `seed ${seed}, ${step} s in`
          const whole = reads.map((r) => r.shown && r.came === 'whole').lastIndexOf(true) + 1
          const now = s.getState()
          expect(now.logs[0].entries[0].val, at).toBe(whole ? 100 + whole : 15)
          marked = reads.filter((r) => r.shown).at(-1)?.came === 'failed'
          expect(!!now.loadFailed, at).toBe(marked)
          /* and whoever asked has been told exactly when their own read has ended, or a board asked for
             since then is on screen */
          for (const a of asks) {
            const since = reads.filter((r) => r.sent >= a.at)
            expect(a.told, at).toBe(
              !!since[0]?.came || since.some((r) => r.shown && r.came === 'whole'),
            )
          }
        }
        /* nobody waited more than twenty seconds to be asked for, and no two went out together */
        const sentBy = (from: number) =>
          reads.some((r) => r.sent >= from && r.sent <= from + 20_000)
        for (const a of asks) expect(sentBy(a.at), `seed ${seed}`).toBe(true)
        expect(new Set(reads.map((r) => r.sent)).size).toBe(reads.length)
        /* and a whole one that could not be shown over a mark was asked for again */
        reads.forEach((r, i) => {
          if (r.came !== 'whole' || r.shown) return
          const over = reads.filter((o) => o.shown && o.at! < r.at!).at(-1)!
          if (over.came === 'failed') expect(sentBy(r.at!), `seed ${seed}, read ${i}`).toBe(true)
        })
        expect(vi.getTimerCount()).toBe(0)
      }
    })

    it('and not at all over the board of somebody who has signed in since', async () => {
      const { s, out, ask, val } = await stalled()
      ask()
      const theirs = stand()
      theirs.elsewhere([day(7)])
      await s.init(theirs.a)
      await out[0](4)
      expect(val()).toBe(7)
    })
  })

  it('leaves the board as it was when the fetch fails', async () => {
    const s = createCircuitStore()
    const t = stand()
    await s.init(t.a)
    t.a.reload = async () => {
      throw new Error('offline')
    }
    await expect(s.refresh()).resolves.toBeUndefined()
    expect(s.getState().logs[0].entries[0].val).toBe(15)
  })
})

/**
 * Whoever is signed in can change with a board on its way, and the store is given another adapter.
 *
 * ⚠️ NOTHING THE LAST ONE SAYS AFTER THAT IS FOR THIS ONE: not its first board, not the changes it goes on
 * hearing of, and not the board it fetches for a write that failed.
 */
describe('once another adapter has taken over', () => {
  const shows = (s: ReturnType<typeof createCircuitStore>) => s.getState().logs[0].entries[0].val
  const late = () => {
    let land!: () => void
    const until = new Promise<void>((go) => (land = go))
    return { land, until }
  }
  const settle = () => new Promise((go) => setTimeout(go))

  it('a first board that lands late is not shown, and is not listened to', async () => {
    const s = createCircuitStore()
    const [one, two] = [stand(), stand()]
    two.elsewhere([day(4)])
    const { land, until } = late()
    const load = one.a.load
    one.a.load = async () => (await until, load())
    const listens = vi.fn(() => () => undefined)
    one.a.subscribe = listens
    const opening = s.init(one.a)
    await s.init(two.a)
    land()
    await opening
    expect([shows(s), listens.mock.calls]).toEqual([4, []])
  })

  it('nor is a change it was already fetching', async () => {
    const s = createCircuitStore()
    const [one, two] = [stand(), stand()]
    two.elsewhere([day(4)])
    let hear: (b: CircuitState) => void = () => undefined
    one.a.subscribe = (f) => ((hear = f), () => undefined)
    await s.init(one.a)
    hear(board([day(9)]))
    expect(shows(s)).toBe(9)
    await s.init(two.a)
    hear(board([day(10)]))
    expect(shows(s)).toBe(4)
  })

  it('nor the board fetched for a write that failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const s = createCircuitStore()
    const [one, two] = [stand(), stand()]
    two.elsewhere([day(4)])
    await s.init(one.a)
    const { land, until } = late()
    const load = one.a.load
    one.a.load = async () => (await until, load())
    one.a.saveLog = async () => {
      throw new Error('Failed to fetch')
    }
    await s.saveLog(day(20))
    await s.init(two.a)
    land()
    await settle()
    expect(shows(s)).toBe(4)
    vi.restoreAllMocks()
  })
})

/**
 * A load that did not get every read (boardLoad.ts). The adapter answers it with the board marked
 * `loadFailed` instead of a blank — and the store keeps what is ON SCREEN, which is not the same
 * board: it holds every write made since the adapter's last good load.
 */
describe('a board whose load failed', () => {
  const failedLoad = (): CircuitState => ({ ...board([]), loadFailed: ['circuit_logs'] })

  it('keeps the board on screen, marked, rather than the blank the failure made', async () => {
    const s = createCircuitStore()
    const t = stand()
    await s.init(t.a)
    t.a.reload = async () => failedLoad()
    await s.refresh()
    expect(s.getState().logs.map((l) => l.entries[0].val)).toEqual([15])
    expect(s.getState().loadFailed).toEqual(['circuit_logs'])
  })

  it('takes the next board that loads whole, and stops saying it failed', async () => {
    const s = createCircuitStore()
    const t = stand()
    await s.init(t.a)
    const reload = t.a.reload!
    t.a.reload = async () => failedLoad()
    await s.refresh()
    t.a.reload = reload
    t.elsewhere([day(4)])
    await s.refresh()
    expect(s.getState().logs[0].entries[0].val).toBe(4)
    expect(s.getState().loadFailed).toBeUndefined()
  })

  it('says why a write made from it was not saved', async () => {
    const s = createCircuitStore()
    const t = stand()
    await s.init(t.a)
    t.a.saveLog = async () => {
      throw new BoardNotLoaded()
    }
    toasts.length = 0
    await s.saveLog(day(20))
    expect(toasts).toEqual(['Not saved — the board didn’t load. Retry first.'])
  })
})

/**
 * A rating's save never sends its photo: circuit_rating_picture is the only thing that writes that
 * column. So nothing the store does with a save may say what the photo is.
 */
describe('a rating and its photo', () => {
  const RATED = { id: 'm1::zed', movieId: 'm1', userId: 'zed', score: 80, picture: 'pic-1' }
  const row = (score: number): Rating => ({ id: 'm1::zed', movieId: 'm1', userId: 'zed', score })
  const room = async (ratings: Rating[] = [RATED]) => {
    const s = createCircuitStore()
    const t = stand()
    let server: CircuitState = { ...board([]), ratings }
    let heard: (b: CircuitState) => void = () => undefined
    t.a.load = async () => structuredClone(server)
    t.a.subscribe = (f) => ((heard = f), () => undefined)
    await s.init(t.a)
    toasts.length = 0
    const mine = () => s.getState().ratings?.find((r) => r.id === 'm1::zed')
    return {
      s,
      a: t.a,
      mine,
      /** a board from the server, as another device's write brings one */
      lands: (r: Rating[]) => heard((server = { ...board([]), ratings: r })),
    }
  }

  it('says whether the save landed, having said why when it did not', async () => {
    const { s, a } = await room()
    expect(await s.saveRating(row(90))).toBe(true)
    expect(toasts).toEqual([])
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)
    a.saveRating = async () => {
      throw new Error('Failed to fetch')
    }
    expect(await s.saveRating(row(20))).toBe(false)
    expect(toasts).toEqual(['Not saved — check your connection'])
  })

  it('leaves the photo on the board when the score beside it is saved', async () => {
    const { s, mine } = await room()
    await s.saveRating(row(90))
    expect(mine()).toMatchObject({ score: 90, picture: 'pic-1' })
    await s.undo()
    expect(mine()).toMatchObject({ score: 80, picture: 'pic-1' })
  })

  /* our last few seconds of saves are put back over every board that lands */
  it('takes the photo of a board that lands just after the save', async () => {
    const { s, mine, lands } = await room()
    await s.saveRating(row(90))
    lands([{ ...row(80), picture: 'pic-2' }])
    expect(mine()).toMatchObject({ score: 90, picture: 'pic-2' })
  })

  it('shows one the server has just taken, and sends nothing', async () => {
    const { s, a, mine } = await room()
    const sent = vi.fn(async () => undefined)
    a.saveRating = sent
    s.pictureHung('m1::zed', 'pic-9')
    expect(mine()).toMatchObject({ score: 80, picture: 'pic-9' })
    s.pictureHung('m1::zed', null)
    expect(mine()).toMatchObject({ score: 80, picture: null })
    expect(sent).not.toHaveBeenCalled()
    expect(s.getHistoryState().canUndo).toBe(false)
    /* and an undo of the score keeps the photo there is now */
    await s.saveRating(row(90))
    s.pictureHung('m1::zed', 'pic-9')
    await s.undo()
    expect(mine()).toMatchObject({ score: 80, picture: 'pic-9' })
  })

  /* the row that comes back is a new one, and a save never says what hangs on it */
  it('does not draw a photo on a rating that was cleared and brought back', async () => {
    const { s, mine } = await room()
    await s.deleteRating('m1::zed')
    await s.undo()
    expect(mine()).toMatchObject({ score: 80 })
    expect(mine()?.picture ?? null).toBeNull()
  })
})
