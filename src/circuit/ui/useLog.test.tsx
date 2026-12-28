// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, DayLog, Person } from '../types'
import { localISO, todayISO } from '../dates'

/**
 * The Log saves 600ms after a number is typed, with no Save button — so what it saves, and for
 * which day, has to be right when the day or the person changes inside that 600ms.
 *
 * It was not. The timer read the day when it was set, and stepping to another day re-set it: with
 * both days empty the number typed for today was saved on yesterday, and with a workout on the
 * other day it was saved nowhere.
 *
 * ⚠️ THE STORE HERE PAINTS A SAVE AT ONCE, the way the real one does (`dispatch` in store.ts
 * applies the change and tells its subscribers before the server is asked). That is what makes
 * "the other day shows its own numbers afterwards" a reading of the hook and not of a board that
 * never changed.
 */
const board = vi.hoisted(() => {
  let state = { people: [], logs: [], movies: [], watchlist: [] } as unknown as CircuitState
  const subs = new Set<() => void>()
  return {
    get: () => state,
    set(next: CircuitState) {
      state = next
      for (const f of subs) f()
    },
    subscribe(f: () => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
  }
})
const { saveLog, deleteLog } = vi.hoisted(() => ({
  saveLog: vi.fn(async (log: DayLog) => {
    const s = board.get()
    board.set({ ...s, logs: [...s.logs.filter((l) => l.id !== log.id), log] })
  }),
  deleteLog: vi.fn(async (id: string) => {
    const s = board.get()
    board.set({ ...s, logs: s.logs.filter((l) => l.id !== id) })
  }),
}))
vi.mock('../store', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useCircuit: () => useSyncExternalStore(board.subscribe, board.get),
    circuitStore: { getState: board.get, saveLog, deleteLog },
  }
})
/* no Supabase: the signed-out sandbox, where every board can be typed into */
vi.mock('../../finance/client', () => ({ getSupabaseClientOrNull: () => null }))

const { useLog } = await import('./useLog')

const TODAY = todayISO()
const dayBefore = (iso: string) => {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() - 1)
  return localISO(d)
}
const YESTERDAY = dayBefore(TODAY)

const person = (id: string): Person => ({
  id,
  name: id,
  color: '#7c6af7',
  goal: 100,
  exercises: [
    { id: 'push', name: 'Pushups', unit: 'reps', mult: 1, col: 0, row: 0 },
    { id: 'sit', name: 'Situps', unit: 'reps', mult: 1, col: 0, row: 1 },
  ],
  colLabels: ['Body'],
})
const logOf = (personId: string, date: string, push: number): DayLog => ({
  id: `l-${personId}-${date}`,
  personId,
  date,
  entries: [{ eid: 'push', val: push }],
})
const start = (...logs: DayLog[]) => {
  board.set({ people: [person('ana'), person('bo')], logs, movies: [], watchlist: [] })
  return renderHook(() => useLog({ viewGroup: '' }))
}
/** every day the board holds, as "who date exercise=value …" */
const onTheBoard = () =>
  board
    .get()
    .logs.map(
      (l) => `${l.personId} ${l.date} ${l.entries.map((e) => `${e.eid}=${e.val}`).join(' ')}`,
    )
    .sort()
/** let the autosave's wait run out, and then some */
const wait = (ms = 700) => act(() => void vi.advanceTimersByTime(ms))

beforeEach(() => {
  vi.useFakeTimers()
  saveLog.mockClear()
  deleteLog.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('a number typed and left alone', () => {
  it('is saved once, 600ms later, on the day it was typed for', () => {
    const log = start()
    act(() => log.result.current.setVal('push', '20'))
    wait(599)
    expect(onTheBoard()).toEqual([])
    wait(1)
    expect(onTheBoard()).toEqual([`ana ${TODAY} push=20`])
    /* and stepping away afterwards has nothing left to save */
    act(() => log.result.current.shiftDay(-1))
    wait()
    expect(saveLog).toHaveBeenCalledTimes(1)
  })
})

describe('a number below nothing', () => {
  it('is not saved, and leaves its input', () => {
    const log = start(logOf('ana', TODAY, 20))
    act(() => log.result.current.setVal('sit', '-5'))
    wait()
    expect(saveLog).not.toHaveBeenCalled()
    expect(log.result.current.vals).toEqual({ push: '20' })
  })
})

describe('a number whose wait ends as a board lands', () => {
  /* one act: the board is in the store and the page has not drawn it yet */
  it('is saved on the day that board brought, with the number it brought still on it', () => {
    const log = start(logOf('ana', TODAY, 20))
    act(() => log.result.current.setVal('push', '30'))
    const theirs = logOf('ana', TODAY, 20)
    theirs.entries.push({ eid: 'sit', val: 9 })
    act(() => {
      board.set({ ...board.get(), logs: [theirs] })
      vi.advanceTimersByTime(600)
    })
    expect(onTheBoard()).toEqual([`ana ${TODAY} push=30 sit=9`])
  })
})

describe('a number typed just before stepping to another day', () => {
  it('is saved on the day it was typed for when the other day is empty too', () => {
    const log = start()
    act(() => log.result.current.setVal('push', '20'))
    act(() => log.result.current.shiftDay(-1))
    wait()
    expect(log.result.current.date).toBe(YESTERDAY)
    expect(onTheBoard()).toEqual([`ana ${TODAY} push=20`])
    expect(saveLog).toHaveBeenCalledTimes(1)
  })

  it('is saved on the day it was typed for when the other day has a workout', () => {
    const log = start(logOf('ana', YESTERDAY, 5))
    act(() => log.result.current.setVal('push', '20'))
    act(() => log.result.current.shiftDay(-1))
    wait()
    expect(onTheBoard()).toEqual([`ana ${YESTERDAY} push=5`, `ana ${TODAY} push=20`].sort())
    /* and the day stepped to shows its own number, not the one just typed */
    expect(log.result.current.vals).toEqual({ push: '5' })
  })

  it('is saved the same way when the day is picked in the date box', () => {
    const log = start()
    act(() => log.result.current.setVal('push', '20'))
    act(() => log.result.current.setDate('2026-01-05'))
    wait()
    expect(onTheBoard()).toEqual([`ana ${TODAY} push=20`])
  })

  it('does not stay on screen as the other day’s number', () => {
    const log = start()
    act(() => log.result.current.setVal('push', '20'))
    act(() => log.result.current.shiftDay(-1))
    expect(log.result.current.vals).toEqual({})
    /* so what is typed next on that day is saved alone, without today's pushups carried along */
    act(() => log.result.current.setVal('sit', '3'))
    wait()
    expect(onTheBoard()).toEqual([`ana ${YESTERDAY} sit=3`, `ana ${TODAY} push=20`].sort())
  })
})

describe('a number typed just before tapping another person', () => {
  it('is saved for the person it was typed for', () => {
    const log = start()
    act(() => log.result.current.setVal('push', '20'))
    act(() => log.result.current.setSelPid('bo'))
    wait()
    expect(log.result.current.pid).toBe('bo')
    expect(onTheBoard()).toEqual([`ana ${TODAY} push=20`])
    expect(log.result.current.vals).toEqual({})
  })
})

describe('a day cleared just before stepping away', () => {
  it('removes that day and leaves the one stepped to', () => {
    const log = start(logOf('ana', TODAY, 20), logOf('ana', YESTERDAY, 5))
    act(() => log.result.current.clear())
    act(() => log.result.current.shiftDay(-1))
    wait()
    expect(onTheBoard()).toEqual([`ana ${YESTERDAY} push=5`])
    expect(deleteLog).toHaveBeenCalledTimes(1)
    expect(deleteLog.mock.calls[0][0]).toBe(`l-ana-${TODAY}`)
  })
})

describe('a number typed just before the board fails to load', () => {
  /* nothing can be saved from a board that did not load, and the number is still in its input */
  it('waits in its input and is saved once a board does', () => {
    const log = start()
    act(() => log.result.current.setVal('push', '20'))
    const whole = board.get()
    act(() => board.set({ ...whole, loadFailed: ['circuit_logs'] }))
    wait()
    expect(saveLog).not.toHaveBeenCalled()
    expect(log.result.current.vals).toEqual({ push: '20' })
    act(() => board.set(whole))
    wait()
    expect(onTheBoard()).toEqual([`ana ${TODAY} push=20`])
  })

  it('is not carried to another day', () => {
    const log = start()
    act(() => log.result.current.setVal('push', '20'))
    const whole = board.get()
    act(() => board.set({ ...whole, loadFailed: ['circuit_logs'] }))
    act(() => log.result.current.shiftDay(-1))
    expect(log.result.current.vals).toEqual({})
    act(() => board.set(whole))
    wait()
    expect(onTheBoard()).toEqual([])
  })
})

/** Nobody has claimed ana, so the page says "Entering values below will replace it." */
describe('an imported day of somebody nobody has claimed', () => {
  const imported = (): DayLog => ({
    ...logOf('ana', TODAY, 0),
    entries: [{ eid: '__total__', val: 90 }],
  })

  it('has its total replaced by the first number typed', () => {
    const log = start(imported())
    expect(log.result.current.vals).toEqual({})
    act(() => log.result.current.setVal('push', '20'))
    wait()
    expect(onTheBoard()).toEqual([`ana ${TODAY} push=20`])
  })

  it('keeps it when the number was blanked again before it was saved', () => {
    const log = start(imported())
    act(() => log.result.current.setVal('push', '2'))
    act(() => log.result.current.setVal('push', ''))
    wait()
    expect(onTheBoard()).toEqual([`ana ${TODAY} __total__=90`])
  })

  it('keeps it when a number beside it is blanked', () => {
    const both = imported()
    both.entries.push({ eid: 'push', val: 5 })
    const log = start(both)
    act(() => log.result.current.setVal('push', ''))
    wait()
    expect(onTheBoard()).toEqual([`ana ${TODAY} __total__=90`])
  })

  it('is removed by Clear', () => {
    const log = start(imported())
    act(() => log.result.current.clear())
    wait()
    expect(onTheBoard()).toEqual([])
  })
})

describe('the flourish for reaching the goal', () => {
  it('is for a number typed, not for a day that was there already', () => {
    const log = start(logOf('ana', YESTERDAY, 100))
    act(() => log.result.current.setVal('push', '100'))
    expect(log.result.current.celebrate).toBe(true)
    wait(2000)
    act(() => log.result.current.setDate('2026-01-05'))
    act(() => log.result.current.setDate(YESTERDAY))
    expect(log.result.current.hit).toBe(true)
    expect(log.result.current.celebrate).toBe(false)
  })
})

describe('Copy last', () => {
  /* the day it fills had a situps of its own, which the last workout did not */
  it('makes the day the last one, blanking what that one did not have', () => {
    const log = start(logOf('ana', YESTERDAY, 5), {
      ...logOf('ana', TODAY, 20),
      entries: [
        { eid: 'push', val: 20 },
        { eid: 'sit', val: 7 },
      ],
    })
    act(() => log.result.current.copyLast())
    wait()
    expect(onTheBoard()).toEqual([`ana ${YESTERDAY} push=5`, `ana ${TODAY} push=5`].sort())
  })
})

describe('a number typed just before leaving the Log', () => {
  it('is saved rather than dropped with the page', () => {
    const log = start()
    act(() => log.result.current.setVal('push', '20'))
    log.unmount()
    expect(onTheBoard()).toEqual([`ana ${TODAY} push=20`])
    wait()
    expect(saveLog).toHaveBeenCalledTimes(1)
  })
})
