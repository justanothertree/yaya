// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The Log as the room runs it: the hook the inputs are drawn from, the real store, the real adapter,
 * and the preview's double where the server is.
 *
 * ⚠️ BECAUSE WHAT THE INPUTS SHOW IS NOT ALWAYS THE DAY THE STORE HAS. rapidEntry.test.ts hands the
 * store a day built from its own, so a cell the inputs leave out is never missing from it. Here it
 * was, twice, and each was a number nobody touched going out as a 0. Each expectation is what the
 * double's server holds, which its cell writer decides.
 */
vi.mock('../../finance/client', () => ({
  /* no session: the sandbox rule, under which every board can be typed into */
  getSupabaseClientOrNull: () => null,
  getSupabaseClient: () => {
    throw new Error('the preview brings its own client')
  },
  subscribeLogged: () => undefined,
}))
const toasts: string[] = []
vi.mock('../toast', () => ({ showToast: (m: string) => void toasts.push(m) }))

const { useLog } = await import('./useLog')
const { circuitStore } = await import('../store')
const { todayISO } = await import('../dates')
const { createPreviewCircuitAdapter } = await import('../../dev/circuitPreview')
const pv = await import('../../dev/chroniclePreview')

const ME = 'pv-person'
const [QUAD, BENCH, PLANK] = ['pv-ex-quad', 'pv-ex-bench', 'pv-ex-plank']
const TOTAL = '__total__'

/** what the double's server holds typed into today */
const holds = () =>
  Object.fromEntries(
    pv
      .pvCircuitLogs()
      .filter((g) => g.person === ME && g.date === todayISO())
      .flatMap((g) => g.entries)
      .map((e) => [e.eid, e.val]),
  )
/** a day that is on the server before the room opens */
const today = (cells: Record<string, number>) =>
  pv.pvGiveCircuitLog(
    ME,
    todayISO(),
    Object.entries(cells).map(([eid, val]) => ({ eid, val })),
  )
/** another device types a number into today */
const elsewhere = (eid: string, val: number, over = 0) =>
  expect(pv.pvCellSet(ME, eid, todayISO(), val, 0, over)).toMatchObject({ total: val })

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** a board lands, as it does for a friend's edit or on coming back to the Circuit */
const board = () => act(() => circuitStore.refresh())

async function room() {
  await circuitStore.init(createPreviewCircuitAdapter())
  const log = renderHook(() => useLog({ viewGroup: '', defaultPersonId: ME }))
  await pass(0)
  return {
    inputs: () => log.result.current.vals,
    type: (eid: string, v: string) => act(() => log.result.current.setVal(eid, v)),
    clear: () => act(() => log.result.current.clear()),
    /** what the sheet does when an exercise goes: its input is dropped */
    typing: () => log.result.current.setVals((v) => ({ ...v })),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  /* midday, so the seed and the grid agree on which day today is */
  vi.setSystemTime(new Date(2026, 11, 22, 12))
  localStorage.clear()
  toasts.length = 0
  pv.pvReseed()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('a number still waiting to be saved when a board lands', () => {
  it('stays in its input and is saved, and the other inputs take what the board brought', async () => {
    today({ [QUAD]: 12 })
    const log = await room()
    log.type(BENCH, '8')
    await pass(300)
    elsewhere(PLANK, 60)
    await board()
    expect(log.inputs()).toEqual({ [QUAD]: '12', [BENCH]: '8', [PLANK]: '60' })
    await pass(300)
    expect(holds()).toEqual({ [QUAD]: 12, [BENCH]: 8, [PLANK]: 60 })
    expect(toasts).toEqual([])
  })

  /* a friend typing down a column brings a board about once a second, and sooner than that when two
     do. Each one put off the save would put it off for as long as they type */
  it('is saved 600ms after it was typed however many boards land first', async () => {
    today({ [QUAD]: 12 })
    const log = await room()
    log.type(BENCH, '8')
    for (let i = 0; i < 2; i++) {
      await pass(250)
      await board()
    }
    await pass(100)
    expect(holds()).toEqual({ [QUAD]: 12, [BENCH]: 8 })
  })

  /* the board's 9 was never on this screen: the input had an 8 in it by then */
  it('is refused over a number another device put in the same cell meanwhile, and then shows that one', async () => {
    const log = await room()
    log.type(BENCH, '8')
    await pass(300)
    elsewhere(BENCH, 9)
    await board()
    log.type(BENCH, '85')
    await pass(600)
    expect(toasts).toEqual([
      'Not saved — that day changed while you were typing — it is now 9 (0 from sessions)',
    ])
    expect(holds()).toEqual({ [BENCH]: 9 })
    expect(log.inputs()).toEqual({ [BENCH]: '9' })
    log.type(BENCH, '85')
    await pass(600)
    expect(holds()).toEqual({ [BENCH]: 85 })
    expect(toasts).toHaveLength(1)
  })

  it('is what Clear clears, and not the number another device has put on the day since', async () => {
    today({ [QUAD]: 12 })
    const log = await room()
    log.clear()
    await pass(300)
    elsewhere(PLANK, 60)
    await board()
    await pass(600)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ [PLANK]: 60 })
    expect(log.inputs()).toEqual({ [PLANK]: '60' })
  })

  /* the 15 was never in the input: it was blank by the time that board landed */
  it('is refused as a Clear over a number another device has changed in the meantime', async () => {
    today({ [QUAD]: 12 })
    const log = await room()
    log.clear()
    await pass(300)
    elsewhere(QUAD, 15, 12)
    await board()
    await pass(600)
    expect(toasts).toEqual(['Not saved — that day changed while you were typing'])
    expect(holds()).toEqual({ [QUAD]: 15 })
    expect(log.inputs()).toEqual({ [QUAD]: '15' })
  })

  /* typed and taken out again: there is nothing to save, and the 9 is there to be seen */
  it('leaves the number another device put in its cell when it was blanked again', async () => {
    today({ [QUAD]: 12 })
    const log = await room()
    log.type(BENCH, '8')
    await pass(300)
    elsewhere(BENCH, 9)
    await board()
    log.type(BENCH, '')
    await pass(600)
    expect(toasts).toEqual([])
    expect(log.inputs()).toEqual({ [QUAD]: '12', [BENCH]: '9' })
    expect(holds()).toEqual({ [QUAD]: 12, [BENCH]: 9 })
  })

  /* the wait ends after the board has landed and before the page has drawn it */
  it('shows what a board brought when there turned out to be nothing to save', async () => {
    today({ [QUAD]: 12 })
    const log = await room()
    log.type(BENCH, '8')
    log.type(BENCH, '')
    elsewhere(PLANK, 60)
    await act(async () => {
      await circuitStore.refresh()
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(log.inputs()).toEqual({ [QUAD]: '12', [PLANK]: '60' })
  })

  it('is refused as a Clear when that number has not reached this screen', async () => {
    today({ [QUAD]: 12 })
    const log = await room()
    log.clear()
    elsewhere(PLANK, 60)
    await pass(600)
    expect(toasts).toEqual(['Not saved — that day changed while you were typing'])
    expect(holds()).toEqual({ [QUAD]: 12, [PLANK]: 60 })
    expect(log.inputs()).toEqual({ [QUAD]: '12', [PLANK]: '60' })
  })
})

/**
 * An imported day has a total and no cells, and a linked person's typed cells are put beside it: the
 * cell writer has no way to take the total off. The inputs were left blank for as long as it was
 * there, over cells that had been saved.
 */
describe('an imported day of your own', () => {
  it('shows the cells typed into it, and keeps them when the next one is typed', async () => {
    today({ [TOTAL]: 90 })
    const log = await room()
    expect(log.inputs()).toEqual({})
    log.type(QUAD, '5')
    await pass(6000)
    await board()
    expect(log.inputs()).toEqual({ [QUAD]: '5' })
    log.type(BENCH, '3')
    await pass(600)
    expect(holds()).toEqual({ [TOTAL]: 90, [QUAD]: 5, [BENCH]: 3 })
    expect(toasts).toEqual([])
  })

  it('keeps its total when the number typed into it is blanked again, soon or late', async () => {
    today({ [TOTAL]: 90 })
    const log = await room()
    for (const later of [0, 6000]) {
      log.type(QUAD, '5')
      await pass(600 + later)
      log.type(QUAD, '')
      await pass(600)
      expect(holds()).toEqual({ [TOTAL]: 90 })
      await pass(6000)
    }
    expect(toasts).toEqual([])
  })

  /* the photograph keeps the day, and nothing can take the total off a day that stays */
  it('keeps its total through a Clear that leaves its photograph', async () => {
    today({ [TOTAL]: 90, [QUAD]: 5 })
    const [{ id }] = pv.pvCircuitLogs().filter((g) => g.date === todayISO())
    pv.pvCircuitLogPicture(id, 'pic-1')
    const log = await room()
    log.clear()
    await pass(600)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ [TOTAL]: 90 })
    expect(pv.pvCircuitLogs().find((g) => g.id === id)?.picture).toBe('pic-1')
  })

  it('is removed by Clear, and comes back with undo', async () => {
    today({ [TOTAL]: 90 })
    const log = await room()
    log.clear()
    await pass(600)
    expect(holds()).toEqual({})
    await act(() => circuitStore.undo())
    expect(holds()).toEqual({ [TOTAL]: 90 })
    expect(toasts).toEqual([])
  })
})

/* the cell stays on the day when its exercise is taken off the sheet, and has no input to be seen in */
describe('a day holding a number for an exercise since removed', () => {
  it('sends only the cell that was typed, and keeps the number that has no input', async () => {
    today({ 'pv-ex-gone': 10, [QUAD]: 24 })
    const log = await room()
    log.type(BENCH, '20')
    await pass(600)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ 'pv-ex-gone': 10, [QUAD]: 24, [BENCH]: 20 })
  })

  it('keeps it when the last number that has an input is blanked', async () => {
    today({ 'pv-ex-gone': 10, [QUAD]: 24 })
    const log = await room()
    log.type(QUAD, '')
    await pass(600)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ 'pv-ex-gone': 10 })
  })

  /* the server refuses a cell of an exercise it does not know, about an input that has gone */
  it('does not send a number typed into it just before it went, and sends the one beside it', async () => {
    today({ [QUAD]: 24 })
    const log = await room()
    log.type(QUAD, '30')
    log.type(BENCH, '20')
    const me = circuitStore.getState().people.find((p) => p.id === ME)!
    pv.pvGiveCircuit(
      ME,
      me.exercises.filter((x) => x.id !== QUAD),
    )
    await act(() =>
      circuitStore.savePerson({ ...me, exercises: me.exercises.filter((x) => x.id !== QUAD) }),
    )
    await board()
    await pass(600)
    expect(toasts).toEqual([])
    expect(holds()).toEqual({ [QUAD]: 24, [BENCH]: 20 })
  })

  /* or the next undo would be of a save that did nothing, and look broken */
  it('leaves nothing to undo when that was the only number typed', async () => {
    today({ [BENCH]: 8 })
    const log = await room()
    const me = circuitStore.getState().people.find((p) => p.id === ME)!
    log.type(QUAD, '30')
    await act(() =>
      circuitStore.savePerson({ ...me, exercises: me.exercises.filter((x) => x.id !== QUAD) }),
    )
    await act(() => log.typing())
    await pass(600)
    await act(() => circuitStore.undo())
    expect(circuitStore.getState().people.find((p) => p.id === ME)!.exercises).toHaveLength(
      me.exercises.length,
    )
  })
})
