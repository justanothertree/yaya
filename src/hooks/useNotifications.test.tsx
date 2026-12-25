// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * What the bell counts while a Lab match is on screen, and as you leave it.
 *
 * ⚠️ THE LIST IS READ WHEN THE ADDRESS CHANGES AND ONCE A MINUTE, and accepting a challenge or
 * making a move changes no address. So the bell went on saying a match was waiting for you, about
 * the board you had just moved on. The stand-in server below answers only when a test says so,
 * because the moment that matters is the one between leaving and the answer.
 */
const seat = (id: string, name: string | null) => ({ id, name })
const match = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  demo: 'chess',
  mode: 'versus',
  settings: {},
  seats: [seat('u-sam', 'Sam'), seat('u-ada', 'Ada')],
  you: 1,
  status: 'active',
  seq: 6,
  turn: 1,
  turn_since: '2026-12-24T20:00:00Z',
  can_claim: false,
  result: null,
  ...over,
})
/** the matches the server would answer with now */
let matches: Record<string, unknown>[] = []
/** while set, reads are asked and not answered; each holds what the server had when it was asked */
let waiting: Array<() => void> | null = null
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string) => {
      const data =
        fn === 'lab_match_list'
          ? matches
          : fn === 'list_chat_overview'
            ? [{ id: 'r1', name: 'Crew', kind: 'group', unread: 3, last_body: 'dinner?' }]
            : []
      const answer = { data, error: null }
      if (fn !== 'lab_match_list' || !waiting) return Promise.resolve(answer)
      const line = waiting
      return new Promise((done) => line.push(() => done(answer)))
    },
    channel: () => {
      const ch = { on: () => ch, subscribe: () => ch }
      return ch
    },
    removeChannel: async () => 'ok',
  }),
}))
vi.mock('../finance/realtimeLife', () => ({ useRealtimeLife: () => 0 }))
vi.mock('../dev/previewMember', () => ({
  previewMember: false,
  PREVIEW_PEOPLE: [],
  PREVIEW_UNREAD: {},
  PREVIEW_ACTIVITY: [],
  previewOverview: () => [],
}))

const { useNotifications } = await import('./useNotifications')
const { TOY_EVENT } = await import('../lab/links')

const go = (hash: string) =>
  act(async () => {
    history.replaceState(null, '', hash)
    window.dispatchEvent(new Event('hashchange'))
  })
const pickToy = (hash: string) =>
  act(async () => {
    history.replaceState(null, '', hash)
    window.dispatchEvent(new Event(TOY_EVENT))
  })
const answer = () =>
  act(async () => {
    const line = waiting ?? []
    waiting = null
    line.forEach((done) => done())
  })
const bell = async (hash: string) => {
  history.replaceState(null, '', hash)
  const { result } = renderHook(() => useNotifications(true))
  await act(async () => undefined)
  return () => ({
    total: result.current.total,
    lab: result.current.labWaiting,
    says: result.current.items.filter((i) => i.kind === 'lab').map((i) => i.text),
  })
}
const SAM = 'Your move in Chess with Sam'
const CHALLENGE = 'Sam challenged you to Chess'

beforeEach(() => {
  waiting = null
  matches = [match('m1'), match('m2', { status: 'invited', seq: 0, turn: null })]
})
afterEach(() => {
  cleanup()
  history.replaceState(null, '', '#home')
})

describe('the bell and a match', () => {
  it('counts every match that waits on you, from anywhere else', async () => {
    const now = await bell('#home')
    expect(now()).toEqual({ total: 5, lab: 2, says: [SAM, CHALLENGE] })
  })

  it('leaves out the one on screen, and only that one', async () => {
    const now = await bell('#lab?demo=chess&match=m1')
    expect(now()).toEqual({ total: 4, lab: 1, says: [CHALLENGE] })
  })

  it('leaves it out from the moment it opens, before the list has been read again', async () => {
    const now = await bell('#home')
    waiting = []
    await go('#lab?demo=chess&match=m2')
    expect(now()).toEqual({ total: 4, lab: 1, says: [SAM] })
  })

  it('does not light up on the way out about a move already made', async () => {
    const now = await bell('#lab?demo=chess&match=m1')
    /* the move is made: no address changes, so nothing has read the list since */
    matches = [match('m1', { turn: 0, seq: 7 })]
    waiting = []
    await go('#chat')
    expect(now().says).toEqual([CHALLENGE])
    await answer()
    expect(now()).toEqual({ total: 3, lab: 0, says: [] })
  })

  it('counts it again once you leave with it still waiting on you', async () => {
    const now = await bell('#lab?demo=chess&match=m1')
    waiting = []
    await go('#chat')
    expect(now().says).toEqual([CHALLENGE])
    await answer()
    expect(now()).toEqual({ total: 5, lab: 2, says: [SAM, CHALLENGE] })
  })

  it('counts it again when another toy is picked, which moves the address without saying so', async () => {
    const now = await bell('#lab?demo=chess&match=m1')
    await pickToy('#lab?demo=pond')
    expect(now().says).toEqual([SAM, CHALLENGE])
  })

  it('going from one match to another swaps which is left out', async () => {
    const now = await bell('#lab?demo=chess&match=m1')
    await go('#lab?demo=chess&match=m2')
    expect(now().says).toEqual([SAM])
  })

  it('takes a match only from the Lab’s own address', async () => {
    const now = await bell('#chat?match=m1')
    expect(now().says).toEqual([SAM, CHALLENGE])
  })
})
