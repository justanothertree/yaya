// @vitest-environment happy-dom
/**
 * useLabMatch, mounted: what one turn of a match by turns does between the board and `lab-move`
 * (docs/2026-11-30-lab-send-on-tap.md). The rules it plays by are the toys' own, from games.ts,
 * and so are the rows that say whether a toy sends on the tap or waits for Send.
 *
 * ⚠️ ONLY THE SERVER IS FAKED. `getMatch` answers from the views below and `sendMove` hands back a
 * promise each case settles by hand, so a move can be held in flight for as long as a case wants
 * to look at it — which is the whole of what changed: a move that goes on the tap is on its way
 * for a round trip, and the board must not look as if the tap did nothing.
 *
 * ⚠️ AND NO VIEW SITS ON A FRESH BOARD. Gomoku is at seq 3 with two stones down, so "the stone is
 * shown" cannot be read off an empty board, and a send that used seq 0 or the wrong point fails.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MatchError, type MatchView } from './cloud'
import { MATCH_TOYS } from './games'
import { useLabMatch } from './useLabMatch'
import { tidy } from '../../gpu/dartsRoom'

type Held = { resolve: (v: MatchView) => void; reject: (e: unknown) => void }
const net = vi.hoisted(() => ({
  /** what getMatch answers for each match id, read at the call */
  views: {} as Record<string, unknown>,
  /** a getMatch answer held back by a case, for the next call only */
  holdLoad: null as null | { promise: Promise<unknown>; resolve: (v: unknown) => void },
  loads: [] as string[],
  sends: [] as unknown[][],
  held: [] as Held[],
  moved: [] as number[],
}))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => 'me' }))
vi.mock('./nudge', () => ({
  useNudge: () => ({ moved: (seq: number) => net.moved.push(seq), said: () => {} }),
}))
vi.mock('./useMatchChat', () => ({
  useMatchChat: () => ({
    ready: false,
    lines: [],
    send: () => {},
    busy: false,
    error: null,
    reload: () => {},
  }),
}))
vi.mock('./cloud', async (orig) => {
  const real = await orig<typeof import('./cloud')>()
  return {
    ...real,
    getMatch: async (id: string) => {
      net.loads.push(id)
      const held = net.holdLoad
      net.holdLoad = null
      if (held) await held.promise
      return structuredClone(net.views[id])
    },
    sendMove: (...a: unknown[]) => {
      net.sends.push(a)
      return new Promise<MatchView>((resolve, reject) => net.held.push({ resolve, reject }))
    },
  }
})

const seats: MatchView['seats'] = [
  { id: 'me', name: 'Ann' },
  { id: 'bo', name: 'Bo' },
]
const base = (over: Partial<MatchView>): MatchView => ({
  id: 'm1',
  demo: 'gomoku',
  mode: 'versus',
  settings: { size: 13 },
  seats,
  you: 0,
  status: 'active',
  seq: 3,
  turn: 0,
  turnSince: null,
  canClaim: false,
  result: null,
  rematchOf: null,
  updatedAt: '2026-11-30T00:00:00Z',
  ...over,
})
/** gomoku 13×13 at seq 3, two stones down and black (seat 0, the viewer) to play */
const gomoku = (over: Partial<MatchView> = {}) =>
  base({ state: { n: 13, moves: [84, 85] }, ...over })

/** settle a held promise inside act, and let what it sets render */
const settle = async (fn: () => void) => {
  await act(async () => {
    fn()
    await Promise.resolve()
    await Promise.resolve()
  })
}
const cells = (shown: unknown) => (shown as { cells: Record<number, number> }).cells

const open = async (demo: string, id = 'm1') => {
  location.hash = `#lab?demo=${demo}&match=${id}`
  const hook = renderHook(() => useLabMatch(demo))
  await waitFor(() => expect(hook.result.current.canPlay).toBe(true))
  return hook
}

beforeEach(() => {
  net.views = {
    m1: gomoku(),
    m2: gomoku({ id: 'm2', seq: 7, state: { n: 13, moves: [0, 1, 2, 3] } }),
  }
  net.holdLoad = null
  net.loads = []
  net.sends = []
  net.held = []
  net.moved = []
})
afterEach(() => {
  cleanup()
  location.hash = ''
})

describe('a toy whose row says tap (Gomoku)', () => {
  it('H1: a legal tap sends the move once, at the seq on screen, and nothing waits for Send', async () => {
    const { result } = await open('gomoku')
    act(() => {
      expect(result.current.play(0)).toBe(true)
    })
    expect(net.sends).toEqual([['m1', 3, 0]])
    expect(result.current.hasPending).toBe(false)
  })

  it('H2: while it is in flight the board shows the stone, says it is sending, and takes no tap', async () => {
    const { result } = await open('gomoku')
    act(() => void result.current.play(0))
    expect(result.current.sending).toBe(true)
    expect(result.current.hasPending).toBe(false)
    expect(cells(result.current.shown)[0]).toBe(1)
    expect(cells(result.current.game)[0]).toBe(0)
    expect(result.current.canPlay).toBe(false)
    act(() => void result.current.play(1))
    expect(net.sends).toHaveLength(1)
    // the answer lands: the server's board, nothing in flight, the friend's page told
    await settle(() =>
      net.held[0].resolve(gomoku({ seq: 4, turn: 1, state: { n: 13, moves: [84, 85, 0] } })),
    )
    expect(result.current.sending).toBe(false)
    expect(result.current.view?.seq).toBe(4)
    expect(cells(result.current.shown)[0]).toBe(1)
    expect(net.moved).toEqual([4])
  })

  it('H3: two taps in one tick send one move, by play or by commit', async () => {
    const { result } = await open('gomoku')
    let a = false
    let b = true
    act(() => {
      a = result.current.play(0)
      b = result.current.play(1)
    })
    expect([a, b]).toEqual([true, false])
    expect(net.sends).toEqual([['m1', 3, 0]])
    await settle(() =>
      net.held[0].resolve(gomoku({ seq: 4, turn: 1, state: { n: 13, moves: [84, 85, 0] } })),
    )
    net.views.m1 = gomoku({ seq: 5, state: { n: 13, moves: [84, 85, 0, 100] } })
    await act(async () => void (await result.current.reload()))
    await waitFor(() => expect(result.current.canPlay).toBe(true))
    act(() => {
      a = result.current.commit(1)
      b = result.current.commit(2)
    })
    expect([a, b]).toEqual([true, false])
    expect(net.sends).toEqual([
      ['m1', 3, 0],
      ['m1', 5, 1],
    ])
  })

  it('H4: a refusal takes the stone off at once, says why at the thumb, and loads the real board', async () => {
    const { result } = await open('gomoku')
    act(() => void result.current.play(0))
    // the reload the refusal asks for is held, so the board in between is the one being asked about
    let release: (v: unknown) => void = () => {}
    net.holdLoad = { promise: new Promise((r) => (release = r)), resolve: () => {} }
    net.views.m1 = gomoku({ seq: 5, state: { n: 13, moves: [84, 85, 100, 101] } })
    await settle(() =>
      net.held[0].reject(new MatchError('Somebody moved first: this is the board now.', 409)),
    )
    expect(result.current.sending).toBe(false)
    expect(result.current.hasPending).toBe(false)
    expect(cells(result.current.shown)[0]).toBe(0)
    expect(result.current.sendError).toBe('Somebody moved first: this is the board now.')
    expect(result.current.error).toBe('Somebody moved first: this is the board now.')
    expect(net.loads).toEqual(['m1', 'm1'])
    await settle(() => release(undefined))
    await waitFor(() => expect(result.current.view?.seq).toBe(5))
    expect(cells(result.current.shown)[100]).toBe(1)
    expect(cells(result.current.shown)[0]).toBe(0)
    // the reload clears the bar's line; the sentence at the thumb stays until the next move
    expect(result.current.sendError).toBe('Somebody moved first: this is the board now.')
    act(() => void result.current.play(0))
    expect(result.current.sendError).toBeNull()
    expect(net.sends.at(-1)).toEqual(['m1', 5, 0])
  })

  it('H5: a send that never reached the server keeps the move, offers it again, and retries the same seq', async () => {
    const { result } = await open('gomoku')
    act(() => void result.current.play(0))
    await settle(() =>
      net.held[0].reject(
        new MatchError('The move could not be sent. Check your connection and try again.'),
      ),
    )
    expect(result.current.sending).toBe(false)
    expect(result.current.hasPending).toBe(true)
    expect(result.current.canUndo).toBe(true)
    expect(result.current.sendError).toMatch(/could not be sent/)
    expect(cells(result.current.shown)[0]).toBe(1)
    expect(result.current.canPlay).toBe(false)
    expect(net.loads).toEqual(['m1'])
    act(() => void result.current.send())
    expect(net.sends).toEqual([
      ['m1', 3, 0],
      ['m1', 3, 0],
    ])
    expect(result.current.sending).toBe(true)
    await settle(() =>
      net.held[1].resolve(gomoku({ seq: 4, turn: 1, state: { n: 13, moves: [84, 85, 0] } })),
    )
    expect(result.current.hasPending).toBe(false)
    expect(result.current.sendError).toBeNull()
    expect(result.current.view?.seq).toBe(4)
  })

  it('H9: an answer for a match you have left never lands on the next one', async () => {
    const { result } = await open('gomoku')
    act(() => void result.current.play(0))
    expect(net.sends).toEqual([['m1', 3, 0]])
    location.hash = '#lab?demo=gomoku&match=m2'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await waitFor(() => expect(result.current.view?.id).toBe('m2'))
    await settle(() =>
      net.held[0].resolve(gomoku({ seq: 4, turn: 1, state: { n: 13, moves: [84, 85, 0] } })),
    )
    expect(result.current.view?.id).toBe('m2')
    expect(result.current.view?.seq).toBe(7)
    expect(net.moved).toEqual([])
    // and m1's flight is not m2's: m2 takes a move of its own
    expect(result.current.sending).toBe(false)
    act(() => void result.current.play(20))
    expect(net.sends.at(-1)).toEqual(['m2', 7, 20])
  })
})

describe('a move belongs to the board it was made on', () => {
  it('H10: a look that lands mid-flight shows the board it brings, not the move laid on top', async () => {
    const { result } = await open('gomoku')
    act(() => void result.current.play(0))
    // the friend's page, or a focus, looked again before the answer: Bo has resigned meanwhile
    net.views.m1 = gomoku({ seq: 4, status: 'finished', turn: null })
    await act(async () => void (await result.current.reload()))
    expect(result.current.view?.seq).toBe(4)
    expect(result.current.sending).toBe(true)
    expect(cells(result.current.shown)[0]).toBe(0)
  })

  it('H11: a move waiting on Send goes when the board moves on under it', async () => {
    const pool = MATCH_TOYS.pool.rulesFor({})!
    net.views.m1 = base({ demo: 'pool', settings: {}, state: pool.encode(pool.fresh('versus')) })
    const { result } = await open('pool')
    act(() => void result.current.play({ a: 0.25, p: 0.5 }))
    expect(result.current.hasPending).toBe(true)
    net.views.m1 = base({
      demo: 'pool',
      settings: {},
      seq: 4,
      status: 'finished',
      turn: null,
      state: pool.encode(pool.fresh('versus')),
    })
    await act(async () => void (await result.current.reload()))
    expect(result.current.hasPending).toBe(false)
    // and Send, pressed anyway, sends nothing against a board the shot was never aimed on
    act(() => void result.current.send())
    expect(net.sends).toEqual([])
  })
})

/**
 * ⚠️ A SEND WHOSE ANSWER WAS LOST MAY HAVE LANDED. Status 0 says this page heard nothing back, not
 * that the server heard nothing, so the move kept for Send again can turn out to be played already.
 * Two things find that out — a look (the connection coming back, a focus, the friend's nudge) or
 * Send again coming back 409 — and in both the sentence that said it failed must go with the move.
 */
describe('a lost send that did land after all', () => {
  const LOST = 'The move could not be sent. Check your connection and try again.'
  /** the board the server has once it played the lost move: the stone at 0, Bo (seat 1) to move */
  const landed = () => gomoku({ seq: 4, turn: 1, state: { n: 13, moves: [84, 85, 0] } })

  it('H12: the look that comes when the connection does shows the stone, and no "could not be sent"', async () => {
    const { result } = await open('gomoku')
    act(() => void result.current.play(0))
    await settle(() => net.held[0].reject(new MatchError(LOST)))
    expect(result.current.hasPending).toBe(true)
    expect(result.current.sendError).toBe(LOST)
    net.views.m1 = landed()
    await act(async () => void window.dispatchEvent(new Event('online')))
    await waitFor(() => expect(result.current.view?.seq).toBe(4))
    expect(result.current.hasPending).toBe(false)
    expect(cells(result.current.shown)[0]).toBe(1)
    expect(result.current.sendError).toBeNull()
    // and Send, pressed anyway, sends nothing: the move belonged to seq 3
    act(() => void result.current.send())
    expect(net.sends).toEqual([['m1', 3, 0]])
  })

  it('H13: Send again on it comes back 409, and the reload is the answer: nothing says it was refused', async () => {
    const { result } = await open('gomoku')
    act(() => void result.current.play(0))
    await settle(() => net.held[0].reject(new MatchError(LOST)))
    act(() => void result.current.send())
    expect(net.sends).toEqual([
      ['m1', 3, 0],
      ['m1', 3, 0],
    ])
    // the reload the 409 asks for is held, so the page in between is the one being asked about
    let release: (v: unknown) => void = () => {}
    net.holdLoad = { promise: new Promise((r) => (release = r)), resolve: () => {} }
    net.views.m1 = landed()
    await settle(() => net.held[1].reject(new MatchError('it is not your turn', 409)))
    expect(net.loads).toEqual(['m1', 'm1'])
    expect(result.current.sendError).toBeNull()
    expect(result.current.error).toBeNull()
    await settle(() => release(undefined))
    await waitFor(() => expect(result.current.view?.seq).toBe(4))
    expect(cells(result.current.shown)[0]).toBe(1)
    expect(result.current.hasPending).toBe(false)
    expect(result.current.sendError).toBeNull()
  })

  it('H14: a first send refused 409 still says why, with the reload: only a resend of a lost move is quiet', async () => {
    const { result } = await open('gomoku')
    act(() => void result.current.play(0))
    net.views.m1 = gomoku({ seq: 4, turn: 0, state: { n: 13, moves: [84, 85, 100, 101] } })
    await settle(() => net.held[0].reject(new MatchError('the match has moved on', 409)))
    await waitFor(() => expect(result.current.view?.seq).toBe(4))
    expect(result.current.sendError).toBe('the match has moved on')
    // and a move kept after a loss, then refused for another reason, still says that reason
    act(() => void result.current.play(1))
    await settle(() => net.held[1].reject(new MatchError(LOST)))
    act(() => void result.current.send())
    await settle(() => net.held[2].reject(new MatchError('you are not in this match', 403)))
    expect(result.current.hasPending).toBe(false)
    expect(result.current.sendError).toBe('you are not in this match')
  })
})

describe('a toy whose row says confirm', () => {
  /* a preserve case: green before this change and after it, and red only if Pool stops asking */
  it('H6: Pool proposes the shot and sends nothing until Send', async () => {
    const pool = MATCH_TOYS.pool.rulesFor({})!
    net.views.m1 = base({
      demo: 'pool',
      settings: {},
      state: pool.encode(pool.fresh('versus')),
    })
    const { result } = await open('pool')
    const shot = { a: 0.25, p: 0.5 }
    expect(pool.legal(result.current.game, shot, 0)).toBe(true)
    act(() => void result.current.play(shot))
    expect(net.sends).toEqual([])
    expect(result.current.hasPending).toBe(true)
    act(() => void result.current.send())
    expect(net.sends).toEqual([['m1', 3, shot]])
  })

  it('H7: Backgammon sends a turn at once when the caller says it was the only one', async () => {
    const bg = MATCH_TOYS.backgammon.rulesFor({})!
    const state = BACKGAMMON_FORCED
    net.views.m1 = base({ demo: 'backgammon', settings: {}, state })
    const { result } = await open('backgammon')
    const turn = [
      [-1, 18],
      [-1, 20],
    ]
    expect(bg.legal(result.current.game, turn, 0)).toBe(true)
    // the same turn without `only` waits for Play this turn, as every unforced one does
    act(() => void result.current.play(turn))
    expect(net.sends).toEqual([])
    act(() => result.current.undo())
    act(() => void result.current.play(turn, { only: true }))
    expect(net.sends).toEqual([['m1', 3, turn]])
    expect(result.current.hasPending).toBe(false)
  })
})

describe('a toy whose row says perform (Darts)', () => {
  it('H8: a throw that could not be sent is offered again, and never undone', async () => {
    const darts = MATCH_TOYS.darts.rulesFor({})!
    net.views.m1 = base({ demo: 'darts', settings: {}, state: darts.encode(darts.fresh('versus')) })
    const { result } = await open('darts')
    const dart = tidy({ x: 12.34, y: -45.67 })
    expect(darts.legal(result.current.game, dart, 0)).toBe(true)
    act(() => void result.current.play(dart))
    expect(net.sends).toEqual([['m1', 3, dart]])
    await settle(() => net.held[0].reject(new MatchError('The move could not be sent.')))
    expect(result.current.hasPending).toBe(true)
    expect(result.current.canUndo).toBe(false)
    // Undo, asked for anyway, keeps the throw: a performance is never thrown again
    act(() => result.current.undo())
    expect(result.current.hasPending).toBe(true)
    act(() => void result.current.send())
    expect(net.sends).toEqual([
      ['m1', 3, dart],
      ['m1', 3, dart],
    ])
  })
})

/**
 * Backgammon, seat 0 to play 6-4 from the bar, where the only two orders end in the same place:
 * found by seeded random play (seed 5) for docs/2026-11-30-lab-send-on-tap.md.
 */
const BACKGAMMON_FORCED = {
  open: [2, 5],
  turns: [
    [5, 2, 16, 21, 0, 2],
    [6, 5, 23, 17, 5, 0],
    [3, 2, -1, 2, 2, 4],
    [6, 1, 7, 1, 23, 22],
    [3, 4, 11, 14, 18, 22],
    [6, 3, -1, 21, 12, 6],
    [6, 1, -1, 0, 16, 22],
    [3, 5, -1, 19, 6, 3],
    [4, 3, 18, 21, 16, 20],
    [3, 4, -1, 21, 12, 8],
    [2, 5, -1, 1, 11, 16],
    [3, 6, -1, 21, 8, 2],
    [6, 2, -1, 1, 11, 17],
    [2, 6],
    [4, 3, 1, 4, 11, 15],
    [1, 1, -1, 23, 2, 1, 7, 6, 7, 6],
    [1, 5, -1, 0, 15, 20],
    [1, 3, 6, 5, 5, 2],
    [3, 1, 14, 15, 20, 23],
    [2, 2],
    [4, 5, 16, 20, 18, 23],
    [4, 1],
    [2, 1, 0, 1, 11, 13],
    [6, 6],
    [1, 3, 13, 14, 4, 7],
    [3, 1, -1, 21],
    [5, 5, 4, 9, 9, 14, 15, 20, 18, 23],
    [4, 6, -1, 18, 5, 1],
    [5, 6, -1, 4],
    [4, 6, 19, 15, 12, 6],
    [6, 2, -1, 1, 4, 10],
    [6, 2, -1, 18, 2, 0],
    [5, 4, -1, 3, 3, 8],
    [5, 2, -1, 19, 5, 3],
    [5, 3, 14, 19, 17, 20],
    [3, 4, -1, 21, 6, 2],
    [1, 4, 7, 11, 8, 9],
    [2, 1, 15, 13, 2, 1],
    [4, 3, -1, 2, 2, 6],
    [2, 2],
    [2, 2, 20, 22, 11, 13, 20, 22, 13, 15],
    [1, 4],
    [3, 2, 10, 13, 20, 22],
  ],
  dice: [6, 4],
}
