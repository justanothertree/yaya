// @vitest-environment happy-dom
/**
 * One turn of a match by turns, played on the toy itself the way a person plays it: a click on the
 * point, the pit, the piece and then its square, or the keys on a board drawn on a canvas. Each
 * case asks the two things a player would notice (docs/2026-11-30-lab-send-on-tap.md): did the move
 * reach `lab-move` on the act that completed it, exactly once, and is there a Send left to press.
 *
 * ⚠️ ONLY THE EDGES ARE FAKED. The toy, its rules, useLabMatch, MatchBar and MatchSend are the real
 * ones; `getMatch` answers the view a case gives it and `sendMove` records the move and never
 * answers, so the move stays on its way and the board is the one a player sees mid-flight. The
 * call's party channel is a wire to nowhere, and the few Go and Four in a row cases that sit at a
 * call's table get the table from a double of useLabRoom (`net.call`, below) whose rooms are made
 * and moved by room.ts's own openRoom, present, act and receive, Ann's tab and Bo's: what the toy
 * is handed is what useLabRoom's take() would hand it, and nothing is sent anywhere.
 *
 * ⚠️ NO BOARD IS FRESH. Each view is a few moves in, made by the toy's own rules from the first
 * legal move each side has, so "the move that went" cannot be read off an opening position, and a
 * send at the wrong `seq` (every view is at 5) or for the wrong square fails.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useCallback, useRef, type ComponentType } from 'react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { MatchError, type MatchView } from '../lab/matches/cloud'
import { MatchSend } from '../lab/matches/MatchBar'
import type { LabMatch } from '../lab/matches/useLabMatch'
import { MATCH_TOYS } from '../lab/matches/games'
import {
  BACKGAMMON_FORCED,
  BACKGAMMON_FORCED_POINTS,
  BACKGAMMON_OPENING,
  CHESS_FORCED,
  DRAUGHTS_FORCED,
  DRAUGHTS_FORCED_JUMPS,
} from '../lab/matches/forcedFixtures'
import {
  act as roomAct,
  openRoom,
  present,
  receive,
  type Action,
  type Room,
  type Rules,
  type Seat,
  type Wire,
} from '../lab/social/room'
import { BACKGAMMON_KEY, type Pos } from './backgammon'
import { CHESS_KEY } from './chess'
import { chessRules } from './chessRoom'
import { colOf, moves as draughtsMoves, rowOf } from './draughts'
import { draughtsRules } from './draughtsRoom'
import { rescueFocus } from './focusRescue'
import { HOLES } from './halma'
import { at, emptyBuild } from './shadowbox'
import { CATS } from './yacht'
import { PASS } from './goboard'
import { goRules, type GoGame } from './goRoom'
import { fourRowRules } from './fourrowRoom'
import { SWAP } from './hexRoom'
import { clueOf, randomBox, standIn, type BoxGame } from './shadowboxRoom'
import { ArtilleryDemo } from './ArtilleryDemo'
import { BackgammonDemo } from './BackgammonDemo'
import { BowlingDemo } from './BowlingDemo'
import { CodebreakerDemo } from './CodebreakerDemo'
import { DiceDemo } from './DiceDemo'
import { EightsDemo } from './EightsDemo'
import { PuttDemo } from './PuttDemo'
import { RpsDemo } from './RpsDemo'
import { SeaBattleDemo } from './SeaBattleDemo'
import { ShadowboxDemo } from './ShadowboxDemo'
import { ShutDemo } from './ShutDemo'
import { YachtDemo } from './YachtDemo'
import { BreakthroughDemo } from './BreakthroughDemo'
import { ChessDemo } from './ChessDemo'
import { CubeDemo } from './CubeDemo'
import { DotsDemo } from './DotsDemo'
import { DraughtsDemo } from './DraughtsDemo'
import { FencesDemo } from './FencesDemo'
import { FourRowDemo } from './FourRowDemo'
import { FoxDemo } from './FoxDemo'
import { GoDemo } from './GoDemo'
import { GomokuDemo } from './GomokuDemo'
import { HalmaDemo } from './HalmaDemo'
import { HexDemo } from './HexDemo'
import { MancalaDemo } from './MancalaDemo'
import { MorrisDemo } from './MorrisDemo'
import { PoolDemo } from './PoolDemo'
import { ReversiDemo } from './ReversiDemo'
import { UltimateDemo } from './UltimateDemo'

const net = vi.hoisted(() => {
  const told = new Set<() => void>()
  return {
    view: null as unknown,
    sends: [] as unknown[][],
    /** how lab-move answers the next send: never, unless a case says otherwise */
    answer: null as null | (() => Promise<unknown>),
    /** what lab-move shows the viewer of their own hidden side: a fleet, a code, a hand */
    hidden: null as unknown,
    /** the computer's next replies at chess, as UCI, for the case that plays alone; else its own */
    chessReplies: [] as string[],
    /** where a game of backgammon alone starts, for the case that needs a forced roll alone */
    bgStart: null as unknown,
    /** every other call to the server a press makes: a rematch's challenge, a resign, a claim */
    other: [] as unknown[][],
    /** the call's table, as useLabRoom hands it to the toy, when a case sits at one */
    call: null as null | { live: boolean; room: unknown; act: (a: unknown) => void; names: object },
    /** what the toy asked the call's table to do, as useLabRoom's act() takes it */
    acted: [] as unknown[],
    /** the match's chat is there (a case about where the focus goes beside it); else it is not */
    chat: false,
    listen: (fn: () => void) => {
      told.add(fn)
      return () => void told.delete(fn)
    },
    tell: () => told.forEach((fn) => fn()),
  }
})
vi.mock('../finance/auth', () => ({ peekPersistedUserId: () => 'me' }))
vi.mock('../voice/voiceSession', () => ({
  myPeerId: () => null,
  onParty: () => () => {},
  sendParty: () => {},
  voiceSession: { subscribe: () => () => {}, getState: () => ({ peers: [], phase: 'idle' }) },
}))
vi.mock('../lab/matches/nudge', () => ({ useNudge: () => ({ moved: () => {}, said: () => {} }) }))
vi.mock('../lab/matches/useMatchChat', () => ({
  useMatchChat: () => ({
    ready: net.chat,
    lines: [],
    send: () => {},
    busy: false,
    error: null,
    reload: () => {},
  }),
}))
vi.mock('../lab/matches/useSignedIn', () => ({ useSignedIn: () => true }))
vi.mock('./chess', async (orig) => {
  const real = await orig<typeof import('./chess')>()
  return {
    ...real,
    choose: (...a: Parameters<typeof real.choose>) => {
      const next = net.chessReplies.shift()
      const m =
        next && real.moves(a[0]).find((x) => `${real.sqName(x.from)}${real.sqName(x.to)}` === next)
      return m ?? real.choose(...a)
    },
  }
})
vi.mock('./backgammon', async (orig) => {
  const real = await orig<typeof import('./backgammon')>()
  return {
    ...real,
    startPos: () => (net.bgStart ? (structuredClone(net.bgStart) as Pos) : real.startPos()),
  }
})
vi.mock('../lab/matches/cloud', async (orig) => {
  const real = await orig<typeof import('../lab/matches/cloud')>()
  return {
    ...real,
    getMatch: async () => structuredClone(net.view),
    sendMove: (...a: unknown[]) => {
      net.sends.push(a)
      return net.answer ? net.answer() : new Promise(() => {})
    },
    myHidden: async () => structuredClone(net.hidden),
    challenge: (...a: unknown[]) => {
      net.other.push(['lab_match_challenge', ...a])
      return new Promise(() => {})
    },
    resignMatch: (...a: unknown[]) => {
      net.other.push(['lab_match_resign', ...a])
      return new Promise(() => {})
    },
    claimMatch: (...a: unknown[]) => {
      net.other.push(['lab_match_claim', ...a])
      return new Promise(() => {})
    },
  }
})
/* the GPU stage, which has no device here: it says it is live, so a toy that keeps its match's
   controls behind a working GPU (Shadow box) shows them, and draws nothing */
vi.mock('./LabStage', async () => {
  const { useEffect } = await import('react')
  return {
    LabStage: ({ onLive }: { onLive?: (live: boolean) => void }) => {
      useEffect(() => onLive?.(true), [onLive])
      return null
    },
  }
})
/* the real hook always runs (with no peer it is never live, as before); a case at a call's table
   sets `net.call`, and the toy is handed that instead */
vi.mock('../lab/social/useLabRoom', async (orig) => {
  const real = await orig<typeof import('../lab/social/useLabRoom')>()
  const { useSyncExternalStore } = await import('react')
  return {
    ...real,
    useLabRoom: (...a: Parameters<typeof real.useLabRoom>) => {
      const call = useSyncExternalStore(net.listen, () => net.call)
      const mine = real.useLabRoom(...a)
      return call ?? mine
    },
  }
})

const SEQ = 5

/**
 * a game a few moves in: each side plays the first of `cands` its rules allow, `plies` times.
 * Generic over the toy, like `callTable` below: a `Rules<G, M>` is invariant in both, so no one
 * type takes every toy's rules, and each helper here keeps the game and move it was handed.
 */
function playedIn<G, M>(rules: Rules<G, M>, plies: number, cands: M[], g = rules.fresh('versus')) {
  for (let k = 0; k < plies; k++) {
    const by = rules.turn(g) as Seat
    const m = cands.find((x) => rules.legal(g, x, by))
    if (m === undefined) throw new Error(`no move at ply ${k}`)
    g = rules.apply(g, m, by)
  }
  return g
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const pairs = (n: number) => range(n * n).map((k) => [Math.floor(k / n), k % n])

/**
 * mount `Toy` on a match at seq 5, the viewer in seat `you` and to move — or, `watching`, with Bo
 * to move and the viewer looking on
 */
async function open(
  Toy: ComponentType,
  demo: string,
  settings: Record<string, unknown>,
  g: unknown,
  you: Seat = 0,
  { watching = false } = {},
) {
  const rules = MATCH_TOYS[demo].rulesFor(settings)!
  const turn = rules.turn(g) as Seat
  expect(turn === you).toBe(!watching)
  net.view = {
    id: 'm1',
    demo,
    mode: 'versus',
    settings,
    seats: [
      { id: 'me', name: 'Ann' },
      { id: 'bo', name: 'Bo' },
    ],
    you,
    status: 'active',
    seq: SEQ,
    turn,
    turnSince: null,
    canClaim: false,
    result: null,
    rematchOf: null,
    updatedAt: '2026-11-30T00:00:00Z',
    state: rules.encode(g),
  } satisfies MatchView
  location.hash = `#lab?demo=${demo}&match=m1`
  render(<Toy />)
  await screen.findByText(watching ? 'Bo’s move.' : 'Your move.')
  /* ⚠️ AND THEN LET THE TOY CATCH UP. The line is MatchBar's, rendered in the same commit as the
     board, but a canvas toy copies the match's board into its own ref in a passive effect, which
     can run after findByText has already returned. Measured without this: Reversi sent nothing in 1
     of 5 runs on its own (its cursor went to the fresh board's first square) and Hex's Swap failed
     in 2 of 3 runs beside the matches suite. With it, 0 of 13. */
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
  return rules
}

/** the toy's hints turned off, as a player who turned them off has them kept, for this case only */
const hintsOff = (key: string) => {
  localStorage.setItem(key, JSON.stringify({ hints: false }))
  onTestFinished(() => localStorage.removeItem(key))
}
/** the square a jump from `a` to `b` passes over: between them on the diagonal, by the board */
const overName = (a: number, b: number) =>
  `${'abcdefgh'[(colOf(a) + colOf(b)) / 2]}${8 - (rowOf(a) + rowOf(b)) / 2}`

/** what went to lab-move, read the way the server reads it */
const sent = <G, M>(rules: Rules<G, M>) =>
  net.sends.map(([id, at, m]) => [id, at, JSON.stringify(rules.readMove(m))])
const wire = <G, M>(rules: Rules<G, M>, m: unknown) => [
  ['m1', SEQ, JSON.stringify(rules.readMove(m))],
]
/** is there a Send of any kind to press: the corner after the board, or a button saying Send */
const sendLeft = () =>
  !!document.querySelector('.match-send') ||
  screen.queryAllByRole('button').some((b) => /^(Send|Take the shot)/.test(b.textContent ?? ''))
/** every button on the page, a board's own included (Go's and Chess's points are gridcells) */
const buttons = () => [...document.querySelectorAll('button')]
/**
 * every status line on the page (the match bar's, and the toy's own lines and notes) telling the
 * player to send, while no button on it says Send: a toy that names its own confirm (Take the
 * shot, Play this turn, Fire and keep this fleet) or sends on the tap must not be described as
 * waiting on a Send that is not there. The rules' prose is not asked: Pool's "send a ball to a
 * cushion" is about the ball.
 */
const sendWithoutSend = () =>
  buttons().some((b) => /^Send\b/.test(b.textContent ?? ''))
    ? []
    : [...document.querySelectorAll('p.mc-line, p.mc-note')]
        .map((p) => p.textContent ?? '')
        .filter((t) => /\bsend\b/i.test(t))
/** a board button, by the name the toy gives its square */
const square = (name: string) => {
  const b = buttons().find((x) => (x.getAttribute('aria-label') ?? '').split(':')[0] === name)
  if (!b) throw new Error(`no square named ${name}`)
  return b
}
/** a draughts square by the name the toy gives it: its column letter and row from the bottom */
const drName = (i: number) => `${'abcdefgh'[colOf(i)]}${8 - rowOf(i)}`
const press = (el: Element) => act(() => void fireEvent.click(el))
const key = (el: Element, k: string) => act(() => void fireEvent.keyDown(el, { key: k }))

/** after the act: it went once, as this move, and nothing is left to send */
const wentOnTap = <G, M>(rules: Rules<G, M>, m: unknown) => {
  expect(sendLeft()).toBe(false)
  expect(sent(rules)).toEqual(wire(rules, m))
  expect(screen.getByText('Sending your move…')).toBeTruthy()
}

/** where the focus is, by name: BODY when it is on nothing */
const focusedName = () => {
  const at = document.activeElement as HTMLElement | null
  return !at || at === document.body ? 'BODY' : (at.getAttribute('aria-label') ?? at.textContent)
}
/** a turn of the event loop: React's effects, and the rescue's watcher after them */
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
/** a look, as the match brings a friend's move: here the match over, or `how` nothing at all */
const matchEnds = async (how: 'resigned' | 'timeout' | 'nothing') => {
  if (how !== 'nothing')
    net.view = {
      ...(net.view as MatchView),
      seq: SEQ + 1,
      status: 'finished',
      turn: null,
      // resigned: Bo gave up; timeout: Bo claimed the win on Ann's time
      result: { winner: how === 'resigned' ? 0 : 1, how },
    }
  await act(async () => {
    window.dispatchEvent(new Event('online'))
    await new Promise((r) => setTimeout(r, 0))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
  if (how !== 'nothing')
    expect(screen.getByText(how === 'resigned' ? /Bo resigned/ : /Bo claimed the win/)).toBeTruthy()
}
/** Go in a match, Bo has just passed, Pass… pressed: by the keys (it held the focus) or not */
const askedInMatch = async (byKeys: boolean) => {
  const rules = MATCH_TOYS.go.rulesFor({})!
  await open(GoDemo, 'go', {}, rules.decode({ moves: [40, 41, 30, PASS] }))
  const pass = screen.getByRole('button', { name: 'Pass…' })
  if (byKeys) pass.focus()
  await press(pass)
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
  expect(screen.getByRole('button', { name: 'Yes, pass and count' })).toBeTruthy()
}

/**
 * A toy at a call's table: Ann's tab and Bo's, each holding a room made and moved by room.ts's own
 * protocol. Ann hosts, hers being the lower id, unless `annHosts` is false: then Bo's tab has the
 * lower id, and what Ann does is asked of him and comes back as his `state`. The wire between them
 * delivers at once, unless `hold` has been called: then it waits for `deliver`, the round trip a
 * guest's ask takes. The toy is handed Ann's room (`net.call`); what it asks of the table is kept in
 * `net.acted` and done as useLabRoom's act() does it, and refused, as that is, while the table is
 * not live.
 */
function callTable<G, M>(rules: Rules<G, M>, demo: string, annHosts = true) {
  const tabs = ['ann', 'bo'] as const
  type Tab = (typeof tabs)[number]
  /** each tab's id in the call: the lowest present hosts */
  const idOf: Record<Tab, string> = { ann: 'ann', bo: annHosts ? 'bo' : 'al' }
  const rooms = {} as Record<Tab, Room<G>>
  const wire: { from: Tab; body: Wire }[] = []
  const send = (from: Tab, out: Wire[]) => wire.push(...out.map((body) => ({ from, body })))
  let live = true
  let held = false
  const show = () => {
    net.call = {
      live,
      room: rooms.ann,
      names: { [idOf.bo]: 'Bo' },
      act: (a) => {
        if (!live) return
        net.acted.push(a)
        by('ann', a as Action<M>)
      },
    }
    net.tell()
  }
  const flush = () => {
    for (let k = 0; wire.length && k < 200; k++) {
      const { from, body } = wire.shift()!
      for (const to of tabs) {
        if (to === from) continue
        const r = receive(rules, rooms[to], idOf[from], body, 0)
        rooms[to] = r.room
        send(to, r.out)
      }
    }
  }
  const by = (tab: Tab, a: Action<M>) => {
    const s = roomAct(rules, rooms[tab], a)
    rooms[tab] = s.room
    send(tab, s.out)
    if (!held) flush()
    show()
  }
  // each tab opens its room and says hello, then sees the other on the toy; the first act delivers
  for (const tab of tabs) {
    const s = openRoom(rules, demo, idOf[tab], 0)
    rooms[tab] = s.room
    send(tab, s.out)
  }
  for (const tab of tabs) {
    const s = present(
      rules,
      rooms[tab],
      tabs.filter((x) => x !== tab).map((x) => idOf[x]),
      0,
    )
    rooms[tab] = s.room
    send(tab, s.out)
  }
  return {
    by,
    /** the call goes from under Ann (Bo closed his tab): useLabRoom keeps the last room */
    leave: () => {
      live = false
      show()
    },
    /** from now on the wire waits for `deliver` */
    hold: () => {
      held = true
    },
    /** what waited on the wire arrives, and it goes at once again */
    deliver: () => {
      held = false
      flush()
      show()
    },
  }
}
/** Go at a call's table (callTable) */
const goTable = (annHosts = true) => callTable<GoGame, number>(goRules, 'go', annHosts)
/**
 * Ann at the table in `seat`, Bo has just passed, and Pass… is pressed: from the keys or not.
 * Ann hosts unless `annHosts` is false.
 */
const askedAtTable = async (seat: 'black' | 'white', byKeys: boolean, annHosts = true) => {
  const t = goTable(annHosts)
  if (seat === 'black') {
    t.by('ann', { t: 'sit', seat: 0 })
    t.by('bo', { t: 'sit', seat: 1 })
    t.by('ann', { t: 'move', move: 40 })
  } else {
    t.by('bo', { t: 'sit', seat: 0 })
    t.by('ann', { t: 'sit', seat: 1 })
    t.by('bo', { t: 'move', move: 40 })
    t.by('ann', { t: 'move', move: 30 })
  }
  t.by('bo', { t: 'move', move: PASS })
  location.hash = '#lab?demo=go'
  render(<GoDemo />)
  await press(screen.getByRole('button', { name: '👥 With the call' }))
  const pass = screen.getByRole('button', { name: 'Pass…' })
  if (byKeys) pass.focus()
  await press(pass)
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
  expect(screen.getByRole('button', { name: 'Yes, pass and count' })).toBeTruthy()
  expect(net.acted).toEqual([])
  return {
    table: t,
    /** Bo starts a new game, stands up, or leaves the call */
    bo: async (how: 'new' | 'stands' | 'leaves') => {
      await act(async () => {
        if (how === 'new') t.by('bo', { t: 'new' })
        else if (how === 'stands') t.by('bo', { t: 'stand' })
        else t.leave()
        await new Promise((r) => setTimeout(r, 0))
      })
    },
  }
}

beforeEach(() => {
  net.view = null
  net.sends = []
  net.answer = null
  net.hidden = null
  net.chessReplies = []
  net.bgStart = null
  net.other = []
  net.call = null
  net.acted = []
  net.chat = false
})
afterEach(() => {
  cleanup()
  location.hash = ''
})

describe('one-tap boards send on the tap', () => {
  it('Gomoku: a point', async () => {
    const rules = MATCH_TOYS.gomoku.rulesFor({ size: 13 })!
    const g = rules.decode({ n: 13, moves: [84, 85, 70, 71] })
    await open(GomokuDemo, 'gomoku', { size: 13 }, g)
    await press(square('A13'))
    wentOnTap(rules, 0)
  })

  it('Reversi: the arrow keys and Enter, on the canvas board', async () => {
    const settings = { size: 8 }
    const rules = MATCH_TOYS.reversi.rulesFor(settings)!
    const g = playedIn(rules, 2, range(64))
    await open(ReversiDemo, 'reversi', settings, g)
    const board = screen.getByLabelText(/^The board\. Arrow keys move/)
    // the first arrow puts the cursor on the first legal square, Enter places the disc
    const first = range(64).find((i) => rules.legal(g, i, 0))
    await key(board, 'ArrowRight')
    expect(net.sends).toEqual([])
    await key(board, 'Enter')
    wentOnTap(rules, first)
  })

  it('Hex: a cell by the keys, on the canvas board', async () => {
    const settings = { size: 9, swap: false }
    const rules = MATCH_TOYS.hex.rulesFor(settings)!
    const g = playedIn(rules, 2, range(81))
    await open(HexDemo, 'hex', settings, g)
    const board = screen.getByLabelText(/^The board\. Arrow keys move/)
    // the first arrow lands on the middle cell (40), one more to the right is 41
    await key(board, 'ArrowRight')
    await key(board, 'ArrowRight')
    await key(board, 'Enter')
    wentOnTap(rules, 41)
  })

  it('Hex: the Swap press', async () => {
    const settings = { size: 9, swap: true }
    const rules = MATCH_TOYS.hex.rulesFor(settings)!
    const g = playedIn(rules, 1, [30])
    await open(HexDemo, 'hex', settings, g, 1)
    await press(screen.getByRole('button', { name: /Swap — take that stone/ }))
    wentOnTap(rules, SWAP)
  })

  it('Go: a point', async () => {
    const rules = MATCH_TOYS.go.rulesFor({})!
    const g = rules.decode({ moves: [40, 41, 30, 31] })
    await open(GoDemo, 'go', {}, g)
    // C8: column C (2), row 8 (the second from the top): point 11
    await press(square('C8'))
    wentOnTap(rules, 11)
  })

  it('Go: a pass that does not end the game goes on the press', async () => {
    const rules = MATCH_TOYS.go.rulesFor({})!
    const g = rules.decode({ moves: [40, 41, 30, 31] })
    await open(GoDemo, 'go', {}, g)
    expect(screen.queryByRole('button', { name: 'Pass…' })).toBeNull()
    await press(screen.getByRole('button', { name: 'Pass' }))
    wentOnTap(rules, PASS)
  })

  it('Go: the pass that ends the game asks once, and Keep playing sends nothing', async () => {
    const rules = MATCH_TOYS.go.rulesFor({})!
    // white has just passed: a pass now ends the game and counts the board
    const g = rules.decode({ moves: [40, 41, 30, PASS] })
    await open(GoDemo, 'go', {}, g)
    expect(screen.queryByRole('button', { name: 'Pass' })).toBeNull()
    await press(screen.getByRole('button', { name: 'Pass…' }))
    expect(net.sends).toEqual([])
    expect(screen.getByText(/passing too ends the game/)).toBeTruthy()
    await press(screen.getByRole('button', { name: 'Keep playing' }))
    expect(net.sends).toEqual([])
    expect(screen.queryByRole('button', { name: 'Yes, pass and count' })).toBeNull()
    // asked again, and this time meant
    await press(screen.getByRole('button', { name: 'Pass…' }))
    await press(screen.getByRole('button', { name: 'Yes, pass and count' }))
    wentOnTap(rules, PASS)
  })

  it('Go: a point tapped while the ending pass is asked plays the point, and takes the question away', async () => {
    const rules = MATCH_TOYS.go.rulesFor({})!
    const g = rules.decode({ moves: [40, 41, 30, PASS] })
    await open(GoDemo, 'go', {}, g)
    await press(screen.getByRole('button', { name: 'Pass…' }))
    await press(square('C8'))
    wentOnTap(rules, 11)
    expect(screen.queryByRole('button', { name: 'Yes, pass and count' })).toBeNull()
  })

  it('Go: a tap on a taken point while the ending pass is asked takes the question away', async () => {
    const rules = MATCH_TOYS.go.rulesFor({})!
    const g = rules.decode({ moves: [40, 41, 30, PASS] })
    await open(GoDemo, 'go', {}, g)
    await press(screen.getByRole('button', { name: 'Pass…' }))
    // E5 is black's own stone: not a move, but not a yes either
    await press(square('E5'))
    expect(net.sends).toEqual([])
    expect(screen.getByText('That point is taken.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Yes, pass and count' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Pass…' })).toBeTruthy()
  })

  /**
   * ⚠️ THE QUESTION'S SENTENCE LASTS EXACTLY AS LONG AS THE QUESTION. Kept in state, it outlived
   * it, and only Keep playing, a tap or a real pass cleared it: measured in Chromium on 2 Dec,
   * "They passed: passing too ends the game…" still under "🏆 Josh resigned. You win." six
   * seconds on, and under a new game's "Your turn." beside a plain Pass, where it is false.
   */
  describe('Go: the ending pass’s sentence goes when the question does', () => {
    const SAID = /passing too ends the game/
    it.each([
      ['resigns', 'resigned'],
      ['claims the win on time', 'timeout'],
    ] as const)('in a match, Bo %s', async (_, how) => {
      await askedInMatch(false)
      expect(screen.getByText(SAID)).toBeTruthy()
      await matchEnds(how)
      expect(screen.queryByRole('button', { name: 'Yes, pass and count' })).toBeNull()
      expect(screen.queryByText(SAID)?.textContent ?? null).toBeNull()
    })

    it('in a match, a rule’s note from before the question does not come back', async () => {
      const rules = MATCH_TOYS.go.rulesFor({})!
      await open(GoDemo, 'go', {}, rules.decode({ moves: [40, 41, 30, PASS] }))
      // E5 is black's own stone
      await press(square('E5'))
      expect(screen.getByText('That point is taken.')).toBeTruthy()
      await press(screen.getByRole('button', { name: 'Pass…' }))
      expect(screen.queryByText('That point is taken.')).toBeNull()
      await matchEnds('resigned')
      expect(screen.queryByText('That point is taken.')).toBeNull()
      expect(screen.queryByText(SAID)).toBeNull()
    })

    it('in a match, a look that changes nothing leaves the question and its sentence', async () => {
      await askedInMatch(false)
      await matchEnds('nothing')
      expect(screen.getByRole('button', { name: 'Yes, pass and count' })).toBeTruthy()
      expect(screen.getByText(SAID)).toBeTruthy()
    })

    it.each([
      ['Ann black, Bo starts a new game', 'black', 'new'],
      ['Ann white, Bo starts a new game', 'white', 'new'],
      ['Bo leaves the call', 'black', 'leaves'],
      /* Evan, 10 Dec: an empty seat stops a game under way, so it takes the question with it */
      ['Ann black, Bo stands up', 'black', 'stands'],
      ['Ann white, Bo stands up', 'white', 'stands'],
    ] as const)('at a call’s table, %s', async (_, seat, how) => {
      const t = await askedAtTable(seat, false)
      expect(screen.getByText(SAID)).toBeTruthy()
      await t.bo(how)
      expect(screen.queryByRole('button', { name: 'Yes, pass and count' })).toBeNull()
      expect(screen.queryByText(SAID)?.textContent ?? null).toBeNull()
      // the game moved on: black to play a fresh board, and Pass is plain and Ann's to press
      if (how === 'new' && seat === 'black')
        expect(screen.getByRole('button', { name: 'Pass' }).hasAttribute('disabled')).toBe(false)
    })
  })

  /**
   * Evan, 10 Dec 2026: "Go at a call table allows pass-and-count with the other seat empty". Bo
   * passes and then stands up, and Ann's next pass would end the game and count the board: a
   * shared game decided with nobody in the other chair, its win kept as hers. Each case presses
   * what a person can press — Pass, and Yes if it asks — and then asks the room, not the buttons.
   */
  describe('Go at a call’s table with the other seat empty', () => {
    /** Ann black, Bo white: E5, Bo passes, and then Bo stands up (or not, the control) */
    const boPassesThen = async (stands: boolean) => {
      const t = goTable()
      t.by('ann', { t: 'sit', seat: 0 })
      t.by('bo', { t: 'sit', seat: 1 })
      t.by('ann', { t: 'move', move: 40 })
      t.by('bo', { t: 'move', move: PASS })
      if (stands) t.by('bo', { t: 'stand' })
      location.hash = '#lab?demo=go'
      render(<GoDemo />)
      await press(screen.getByRole('button', { name: '👥 With the call' }))
      return t
    }
    /** Ann passes and, if it asks, says yes: what the room holds afterwards */
    const annPassesAndCounts = async () => {
      await press(screen.getByRole('button', { name: /^Pass/ }))
      const yes = screen.queryByRole('button', { name: 'Yes, pass and count' })
      if (yes) await press(yes)
      const room = net.call!.room as Room<GoGame>
      return { acted: net.acted, over: room.game.g.over, passes: room.game.g.passes }
    }

    it('Bo passes and stands up: Ann’s pass cannot end and count the game', async () => {
      await boPassesThen(true)
      expect(await annPassesAndCounts()).toEqual({ acted: [], over: false, passes: 1 })
      expect(screen.queryByRole('button', { name: 'Yes, pass and count' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Pass' }).hasAttribute('disabled')).toBe(true)
      // nor can a point be played against nobody
      await press(square('C7'))
      expect(net.acted).toEqual([])
      expect(screen.getByText('Waiting for somebody to take the other seat.')).toBeTruthy()
    })

    it('left alone, Ann keeps the board: carry on against the computer from it', async () => {
      await boPassesThen(true)
      await press(screen.getByRole('button', { name: 'Carry on against the computer' }))
      expect(
        screen.getByRole('button', { name: 'Against the computer' }).getAttribute('aria-pressed'),
      ).toBe('true')
      expect(square('E5').getAttribute('aria-label')).toBe('E5: black stone')
      expect(screen.getByText('Carrying on against the computer. Your move.')).toBeTruthy()
    })

    it('somebody watching who sits down carries on the same game, and passing then counts it', async () => {
      const t = await boPassesThen(true)
      // Bo sits back down: it could as well be anybody watching
      await act(async () => {
        t.by('bo', { t: 'sit', seat: 1 })
        await new Promise((r) => setTimeout(r, 0))
      })
      expect(await annPassesAndCounts()).toEqual({
        acted: [{ t: 'move', move: PASS }],
        over: true,
        passes: 2,
      })
    })

    it('the control: with Bo still seated, the same presses end and count the game', async () => {
      await boPassesThen(false)
      expect(await annPassesAndCounts()).toEqual({
        acted: [{ t: 'move', move: PASS }],
        over: true,
        passes: 2,
      })
    })
  })

  /* Four in a row draws its own table rather than CallTable's, so its carry-on is its own too */
  it('Four in a row at a call’s table: Bo standing up stops the game there too, with the carry-on', async () => {
    const t = callTable(fourRowRules('classic', 4), 'fourrow')
    t.by('ann', { t: 'sit', seat: 0 })
    t.by('bo', { t: 'sit', seat: 1 })
    t.by('ann', { t: 'move', move: 3 })
    t.by('bo', { t: 'move', move: 3 })
    t.by('bo', { t: 'stand' })
    location.hash = '#lab?demo=fourrow'
    render(<FourRowDemo />)
    await press(screen.getByRole('button', { name: '👥 With the call' }))
    await key(screen.getByLabelText(/^The grid\./), '4')
    expect(net.acted).toEqual([])
    expect(screen.getByText('Waiting for somebody to take the other seat.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Carry on against the computer' })).toBeTruthy()
  })

  /* the same line's other half (Evan, queued 11 Dec): a FINISHED game's result stays the line until
     the next game, whoever stands up afterwards — table.test.ts asks it of CallTable's line */
  it('Four in a row at a call’s table: a won game’s line stays when either player stands up', async () => {
    const t = callTable(fourRowRules('classic', 4), 'fourrow')
    t.by('ann', { t: 'sit', seat: 0 })
    t.by('bo', { t: 'sit', seat: 1 })
    // Ann down the first column, Bo down the second: Ann's fourth disc is four in a row
    for (const col of [0, 1, 0, 1, 0, 1, 0])
      t.by(col === 0 ? 'ann' : 'bo', { t: 'move', move: col })
    location.hash = '#lab?demo=fourrow'
    render(<FourRowDemo />)
    await press(screen.getByRole('button', { name: '👥 With the call' }))
    expect(screen.getByText('🏆 You win!')).toBeTruthy()
    await act(async () => {
      t.by('bo', { t: 'stand' })
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(screen.getByText('🏆 You win!')).toBeTruthy()
    await act(async () => {
      t.by('ann', { t: 'stand' })
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(screen.getByText('🏆 You win!')).toBeTruthy()
    expect(screen.queryByText(/take the other seat|Take a seat/)).toBeNull()
  })

  /**
   * ⚠️ WITH THE LAB'S FOCUS RESCUE MOUNTED, AS GPULAB MOUNTS IT, because the danger is where it
   * puts the focus. "Pass…" goes away when it asks, so a keyboard player's focus is moved on; it
   * went to the board's first point in a match (and to Stand up at a call's table), and the same
   * key again played that point, sent on the tap. Enter or Space clicks the focused button.
   */
  describe('Go: the ending pass by the keyboard', () => {
    let stop = () => {}
    beforeEach(() => {
      stop = rescueFocus(document.body)
    })
    afterEach(() => stop())
    /** the key again: a click on whatever has the focus once the rescue has moved it; its name */
    const again = async () => {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0))
      })
      const at = document.activeElement as HTMLElement
      const name = at.getAttribute('aria-label') ?? at.textContent
      await press(at)
      return name
    }

    it('the same key twice: the question, then Keep playing, and nothing is sent', async () => {
      const rules = MATCH_TOYS.go.rulesFor({})!
      await open(GoDemo, 'go', {}, rules.decode({ moves: [40, 41, 30, PASS] }))
      const pass = screen.getByRole('button', { name: 'Pass…' })
      pass.focus()
      await press(pass)
      expect(screen.getByRole('button', { name: 'Yes, pass and count' })).toBeTruthy()
      const second = await again()
      expect(net.sends).toEqual([])
      expect(second).toBe('Keep playing')
      // and the third press asks again: the focus went back to Pass…, not on to the board
      expect(await again()).toBe('Pass…')
      expect(net.sends).toEqual([])
      expect(screen.getByRole('button', { name: 'Yes, pass and count' })).toBeTruthy()
    })

    it('Yes by the keys sends one pass, and the focus goes to the line saying so', async () => {
      const rules = MATCH_TOYS.go.rulesFor({})!
      await askedInMatch(true)
      // Shift+Tab from Keep playing, where the rescue put it
      screen.getByRole('button', { name: 'Yes, pass and count' }).focus()
      await again()
      wentOnTap(rules, PASS)
      // and the same key again lands on the sentence, which sends nothing more
      expect(await again()).toBe('Sending your move…')
      expect(document.activeElement?.matches('.mc-line')).toBe(true)
      wentOnTap(rules, PASS)
    })

    /**
     * ⚠️ THE MATCH OR THE TABLE CAN TAKE THE QUESTION AWAY WHILE AN ANSWER HOLDS THE FOCUS. The
     * friend resigns or claims the time, starts a new game at a call's table, or leaves the call,
     * and Keep playing goes. Naming only Pass…, the rescue waited with the focus on the page (BODY,
     * a key doing nothing); naming `.go-pass || button` it found a button that acted on the next
     * key, measured in Chromium on 2 Dec: ↻ Rematch sent a rematch invitation, "Against the
     * computer" took Ann off the live table, and a new game's plain Pass passed in it. So the
     * focus goes to the line that says what happened, and a key there does nothing.
     */
    describe('the question taken away: the focus to the line, a key there sends nothing', () => {
      /** the key again, from wherever the rescue put the focus: its text, and nothing sent */
      const keyThere = async (says: RegExp) => {
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0))
        })
        const at = document.activeElement as HTMLElement
        const landed = {
          // the sentence saying what happened, not a control and not the page
          line: at.matches('.mc-line'),
          says: at === document.body ? 'BODY' : at.textContent,
        }
        await again()
        expect({ ...landed, sends: net.sends, other: net.other, acted: net.acted }).toEqual({
          line: true,
          says: expect.stringMatching(says),
          sends: [],
          other: [],
          acted: [],
        })
      }

      it.each([
        ['resigns', 'resigned', /Bo resigned/],
        ['claims the win on time', 'timeout', /Bo claimed the win/],
      ] as const)('in a match, Bo %s', async (_, how, says) => {
        await askedInMatch(true)
        // the rescue moved the focus from Pass… to Keep playing, as the fix for two presses does
        expect(focusedName()).toBe('Keep playing')
        await matchEnds(how)
        expect(screen.queryByRole('button', { name: 'Keep playing' })).toBeNull()
        await keyThere(says)
      })

      it('in a match, Keep playing focused by hand, then Bo resigns', async () => {
        await askedInMatch(false)
        screen.getByRole('button', { name: 'Keep playing' }).focus()
        await matchEnds('resigned')
        await keyThere(/Bo resigned/)
      })

      it.each([
        [
          'Ann black, Bo starts a new game: her turn, and Pass is usable',
          'black',
          'new',
          /Your turn/,
        ],
        ['Ann white, Bo starts a new game: his turn', 'white', 'new', /Bo’s turn/],
        ['Bo leaves the call', 'black', 'leaves', /carry on from here/],
        ['Bo stands up', 'black', 'stands', /Waiting for somebody to take the other seat/],
      ] as const)('at a call’s table, %s', async (_, seat, how, says) => {
        const t = await askedAtTable(seat, true)
        expect(focusedName()).toBe('Keep playing')
        await t.bo(how)
        expect(screen.queryByRole('button', { name: 'Keep playing' })).toBeNull()
        await keyThere(says)
        // still at the call's table: not carried on alone, not started afresh, still seated
        const withCall = screen.getByRole('button', { name: '👥 With the call' })
        expect(withCall.getAttribute('aria-pressed')).toBe('true')
        if (how !== 'new')
          expect(screen.getByRole('button', { name: 'Carry on against the computer' })).toBeTruthy()
        if (how !== 'leaves') expect(screen.getByRole('button', { name: 'Stand up' })).toBeTruthy()
      })

      it('at a call’s table, Yes focused by hand when Bo starts a new game', async () => {
        const t = await askedAtTable('black', false)
        screen.getByRole('button', { name: 'Yes, pass and count' }).focus()
        await t.bo('new')
        await keyThere(/Your turn/)
      })

      /**
       * ⚠️ AND PASS… ITSELF CAN HOLD THE FOCUS WHEN THE QUESTION GOES, which its own hint did not
       * allow for: it named only Keep playing, so once Pass… was disabled the rescue waited for a
       * Keep playing that never came, with the focus on the page (third recheck, 3 Dec: BODY in
       * Chromium after Keep playing by the keys and then a resign or a time claim).
       */
      it.each([
        ['resigns', 'resigned', /Bo resigned/],
        ['claims the win on time', 'timeout', /Bo claimed the win/],
      ] as const)('in a match, Keep playing by the keys, then Bo %s', async (_, how, says) => {
        await askedInMatch(true)
        expect(await again()).toBe('Keep playing')
        await settle()
        expect(focusedName()).toBe('Pass…')
        await matchEnds(how)
        await keyThere(says)
      })

      it.each([
        ['Ann white, Bo starts a new game: his turn', 'white', 'new', /Bo’s turn/],
        ['Bo leaves the call', 'black', 'leaves', /carry on from here/],
      ] as const)(
        'at a call’s table, Keep playing by the keys, then %s',
        async (_, seat, how, says) => {
          const t = await askedAtTable(seat, true)
          expect(await again()).toBe('Keep playing')
          await settle()
          expect(focusedName()).toBe('Pass…')
          await t.bo(how)
          await keyThere(says)
        },
      )

      /**
       * ⚠️ A GUEST'S YES COMES BACK THROUGH THE HOST, and until it does the board is the one asked
       * on: Pass… is back, still Ann's to press, and the rescue hands Yes's focus to it. Then the
       * host's state ends the game and disables it (third recheck, 3 Dec: the focus fell to BODY,
       * at 375 and 1440, with Bo hosting).
       */
      it('at a call’s table as a guest, Yes by the keys: the line once the host has counted', async () => {
        const t = await askedAtTable('black', true, false)
        screen.getByRole('button', { name: 'Yes, pass and count' }).focus()
        t.table.hold()
        await again()
        // asked of the host, who has not answered: the board is still the one the question was on
        expect(net.acted).toEqual([{ t: 'move', move: PASS }])
        expect(screen.getByRole('button', { name: 'Pass…' }).hasAttribute('disabled')).toBe(false)
        await act(async () => {
          t.table.deliver()
          await new Promise((r) => setTimeout(r, 0))
        })
        expect(screen.getByRole('button', { name: 'Pass' }).hasAttribute('disabled')).toBe(true)
        await settle()
        const at = document.activeElement as HTMLElement
        const landed = {
          line: at.matches('.mc-line'),
          says: at === document.body ? 'BODY' : at.textContent,
        }
        await again()
        expect({ ...landed, acted: net.acted }).toEqual({
          line: true,
          says: expect.stringMatching(/You win/),
          acted: [{ t: 'move', move: PASS }],
        })
      })
    })

    /**
     * Not a rescue at all: the friend starts a new game while Keep playing has handed the focus
     * back to Pass…, and with Ann to play it is a plain Pass, still usable, so the focus stays on
     * it. Pinned because it is the one place a key after the question goes still acts: it passes
     * once in the new game, which cannot end that game (nobody has passed before it).
     */
    it('at a call’s table, Keep playing by the keys, then Bo starts a new game with Ann to play: a key passes once, and the game goes on', async () => {
      const t = await askedAtTable('black', true)
      expect(await again()).toBe('Keep playing')
      await t.bo('new')
      await settle()
      expect(focusedName()).toBe('Pass')
      expect(await again()).toBe('Pass')
      expect(net.acted).toEqual([{ t: 'move', move: PASS }])
      const room = net.call!.room as Room<GoGame>
      expect({ passes: room.game.g.passes, over: room.game.g.over }).toEqual({
        passes: 1,
        over: false,
      })
    })

    /* a usable control and not the status line: the line can hold the focus too (it has no
       `disabled` to fail on), and it is for a question taken away, which this pass is not, or for
       a press that leaves nothing in the toy to press, which this one does not either */
    it('an ordinary pass hands the focus on to a control, as before: no hint that waits for nothing, and not the line', async () => {
      const rules = MATCH_TOYS.go.rulesFor({})!
      await open(GoDemo, 'go', {}, rules.decode({ moves: [40, 41, 30, 31] }))
      const pass = screen.getByRole('button', { name: 'Pass' })
      pass.focus()
      await press(pass)
      wentOnTap(rules, PASS)
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0))
      })
      const at = document.activeElement as HTMLButtonElement
      expect({
        tag: at.tagName,
        line: at.matches('.mc-line'),
        usable: at.isConnected && !at.disabled,
      }).toEqual({ tag: 'BUTTON', line: false, usable: true })
    })
  })

  it('Mancala: a pit', async () => {
    const rules = MATCH_TOYS.mancala.rulesFor({})!
    const g = playedIn(rules, 2, [3, 4, 2, 1, 0, 5, 7, 8, 9, 10, 11, 12])
    await open(MancalaDemo, 'mancala', {}, g)
    const pit = buttons().find((b) => /^Your pit 1,/.test(b.getAttribute('aria-label') ?? ''))!
    expect(pit).toBeTruthy()
    const before = net.sends.length
    await press(pit)
    expect(net.sends.length - before).toBe(1)
    const m = net.sends[0][2] as number
    expect(rules.legal(g, m, 0)).toBe(true)
    wentOnTap(rules, m)
  })

  it('Four in a row: a number key drops in that column, on the canvas board', async () => {
    const rules = MATCH_TOYS.fourrow.rulesFor({})!
    const g = playedIn(rules, 2, [3])
    await open(FourRowDemo, 'fourrow', {}, g)
    await key(screen.getByLabelText(/^The grid\./), '3')
    wentOnTap(rules, 2)
  })

  it('Dots: the arrow keys and Enter draw a line, on the canvas board', async () => {
    const settings = { size: 4 }
    const rules = MATCH_TOYS.dots.rulesFor(settings)!
    const g = rules.decode({ n: 4, lines: [10, 20] })
    await open(DotsDemo, 'dots', settings, g)
    const board = screen.getByLabelText(/^The board\. Arrow keys move between lines/)
    // the first arrow shows the cursor where it is, on the first line
    await key(board, 'ArrowRight')
    await key(board, 'Enter')
    wentOnTap(rules, 0)
  })

  it('Cube: a cell', async () => {
    const rules = MATCH_TOYS.cube.rulesFor({})!
    const g = rules.decode({ moves: [0, 21] })
    await open(CubeDemo, 'cube', {}, g)
    await press(square('top layer B1'))
    wentOnTap(rules, 1)
  })

  it('Ultimate: a square in the board it must be', async () => {
    const rules = MATCH_TOYS.ultimate.rulesFor({})!
    // cross in the top left square of the top left board, nought in its centre: centre board next
    const g = rules.decode({ moves: [0, 4] })
    await open(UltimateDemo, 'ultimate', {}, g)
    await press(square('centre board, top left square'))
    wentOnTap(rules, 36)
  })
})

describe('from-then-to boards send on the tap that completes the move', () => {
  it('Chess: the piece, then its square', async () => {
    const rules = MATCH_TOYS.chess.rulesFor({})!
    const g = rules.decode({ moves: ['e2e4', 'e7e5', 'b1c3', 'b8c6'] })
    await open(ChessDemo, 'chess', {}, g)
    await press(square('g1'))
    expect(net.sends).toEqual([])
    expect(sendLeft()).toBe(false)
    await press(square('f3'))
    wentOnTap(rules, 'g1f3')
  })

  it('Chess: the press in the promotion picker', async () => {
    const rules = MATCH_TOYS.chess.rulesFor({})!
    const g = rules.decode({
      moves: ['e2e4', 'd7d5', 'e4d5', 'c7c6', 'd5c6', 'g8f6', 'c6b7', 'b8d7'],
    })
    await open(ChessDemo, 'chess', {}, g)
    await press(square('b7'))
    await press(square('a8'))
    expect(net.sends).toEqual([])
    await press(screen.getByRole('button', { name: /knight/i }))
    wentOnTap(rules, 'b7a8n')
  })

  it('Breakthrough: the pawn, then its square', async () => {
    const settings = { size: 8 }
    const rules = MATCH_TOYS.breakthrough.rulesFor(settings)!
    const cands = pairs(64).map(([from, to]) => ({ from, to }))
    const g = playedIn(rules, 2, cands)
    await open(BreakthroughDemo, 'breakthrough', settings, g)
    const m = cands.find((x) => rules.legal(g, x, 0))!
    const name = (i: number) => `${'abcdefgh'[i % 8]}${8 - Math.floor(i / 8)}`
    await press(square(name(m.from)))
    expect(net.sends).toEqual([])
    await press(square(name(m.to)))
    wentOnTap(rules, m)
  })

  it('Fox and geese: the goose, then where it goes', async () => {
    const settings = { side: 'geese' }
    const rules = MATCH_TOYS.fox.rulesFor(settings)!
    const cands = pairs(49).map(([a, b]) => ({ path: [a, b], takes: [] }))
    const g = playedIn(rules, 2, cands)
    await open(FoxDemo, 'fox', settings, g)
    const m = cands.find((x) => rules.legal(g, x, 0))!
    const name = (i: number) => `${'ABCDEFG'[i % 7]}${7 - Math.floor(i / 7)}`
    await press(square(name(m.path[0])))
    expect(net.sends).toEqual([])
    await press(square(name(m.path[1])))
    wentOnTap(rules, m)
  })

  it('Halma: the peg, then the hole it ends in', async () => {
    const rules = MATCH_TOYS.halma.rulesFor({})!
    const cands = pairs(HOLES.length).map(([from, to]) => ({ from, to, path: [] }))
    const g = playedIn(rules, 2, cands)
    await open(HalmaDemo, 'halma', {}, g)
    const m = cands.find((x) => rules.legal(g, x, 0))!
    const name = (i: number) => `row ${HOLES[i].r + 9}, ${HOLES[i].q + 9}`
    await press(square(name(m.from)))
    expect(net.sends).toEqual([])
    await press(square(name(m.to)))
    wentOnTap(rules, m)
  })

  it('Morris: a point that makes a mill, then the man it takes', async () => {
    const rules = MATCH_TOYS.morris.rulesFor({})!
    // white on outer top left and top middle, black on two middle-ring corners: top right is a mill
    const g = rules.decode({
      moves: [
        [-1, 0, -1],
        [-1, 10, -1],
        [-1, 1, -1],
        [-1, 12, -1],
      ],
    })
    await open(MorrisDemo, 'morris', {}, g)
    await press(square('outer top right'))
    expect(net.sends).toEqual([])
    expect(sendLeft()).toBe(false)
    await press(square('middle top right'))
    wentOnTap(rules, [-1, 2, 10])
  })

  it('Draughts: the man, then the landing that makes its path whole', async () => {
    const rules = MATCH_TOYS.draughts.rulesFor({})!
    const cands = pairs(32)
    const g = playedIn(rules, 2, cands)
    await open(DraughtsDemo, 'draughts', {}, g)
    const m = cands.find((x) => rules.legal(g, x, 0))!
    const name = (i: number) => `${'abcdefgh'[colOf(i)]}${8 - rowOf(i)}`
    await press(square(name(m[0])))
    expect(net.sends).toEqual([])
    await press(square(name(m[1])))
    wentOnTap(rules, m)
  })

  it('Draughts: a take with a choice of men goes on its landing', async () => {
    const rules = MATCH_TOYS.draughts.rulesFor({})!
    // the top side to move with two takes on, 4 to 13 and 5 to 12 (found by seeded random play):
    // nothing forced, so the man is picked first and the landing sends, as any other move
    const g = rules.decode({
      moves: [
        [22, 18],
        [9, 13],
        [21, 17],
        [13, 22],
        [26, 17],
        [8, 13],
        [17, 8],
      ],
    })
    expect(draughtsMoves(g.g).map((x) => x.path)).toEqual([
      [4, 13],
      [5, 12],
    ])
    await open(DraughtsDemo, 'draughts', {}, g, 1)
    await press(square(drName(4)))
    expect(net.sends).toEqual([])
    expect(sendLeft()).toBe(false)
    await press(square(drName(13)))
    wentOnTap(rules, [4, 13])
  })
})

describe('Fences: a step on the tap, a fence by touch on the second tap', () => {
  const settings = { size: 9 }
  /** each side steps forward once: seat 0 from e1 to e2, seat 1 from e9 to e8 */
  const twoSteps = <G, M>(rules: Rules<G, M>) =>
    rules.decode({
      n: 9,
      moves: [
        ['s', 7, 4],
        ['s', 1, 4],
      ],
    })
  /** the board's box as a browser would lay it out, so a pointer lands on a crossing */
  const layOut = () => {
    const board = document.querySelector('.fe-board') as HTMLElement
    board.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 360, height: 360, right: 360, bottom: 360, x: 0, y: 0 }) as DOMRect
    return board
  }

  it('a step goes on the lit square', async () => {
    const rules = MATCH_TOYS.fences.rulesFor(settings)!
    const g = twoSteps(rules)
    await open(FencesDemo, 'fences', settings, g)
    const lit = buttons().find((b) => /you can step here/.test(b.getAttribute('aria-label') ?? ''))!
    await press(lit)
    expect(net.sends).toHaveLength(1)
    const m = net.sends[0][2]
    expect(rules.legal(g, rules.readMove(m), 0)).toBe(true)
    wentOnTap(rules, m)
  })

  it('a fence by touch is aimed, then put down by tapping it again', async () => {
    const rules = MATCH_TOYS.fences.rulesFor(settings)!
    const g = twoSteps(rules)
    await open(FencesDemo, 'fences', settings, g)
    await press(screen.getByRole('button', { name: /Fence/ }))
    const board = layOut()
    // 40 px a square: (120, 120) is the crossing after the third row and column
    const up = { pointerType: 'touch', clientX: 120, clientY: 120, pointerId: 1 }
    await act(() => void fireEvent.pointerUp(board, up))
    // aimed and shown, not put down: by touch the first tap only aims, so a slip costs nothing
    expect(net.sends).toEqual([])
    expect(document.querySelector('.fe-fence.is-ghost')).toBeTruthy()
    expect(sendLeft()).toBe(false)
    await act(() => void fireEvent.pointerUp(board, up))
    expect(net.sends).toHaveLength(1)
    const m = net.sends[0][2]
    expect(rules.readMove(m)).toMatchObject({ kind: 'fence', r: 2, c: 2 })
    wentOnTap(rules, m)
  })

  it('a fence with a mouse goes on the one click', async () => {
    const rules = MATCH_TOYS.fences.rulesFor(settings)!
    const g = twoSteps(rules)
    await open(FencesDemo, 'fences', settings, g)
    await press(screen.getByRole('button', { name: /Fence/ }))
    const board = layOut()
    await act(
      () =>
        void fireEvent.pointerUp(board, {
          pointerType: 'mouse',
          clientX: 120,
          clientY: 120,
          pointerId: 1,
        }),
    )
    expect(net.sends).toHaveLength(1)
    wentOnTap(rules, net.sends[0][2])
  })
})

describe('a confirm stays where it protects something', () => {
  it('Pool: Enter proposes the shot and sends nothing until Take the shot', async () => {
    const rules = MATCH_TOYS.pool.rulesFor({})!
    await open(PoolDemo, 'pool', {}, rules.fresh('versus'))
    const table = screen.getByLabelText(/^The table\. Drag back/)
    await key(table, 'ArrowUp')
    await key(table, 'Enter')
    expect(net.sends).toEqual([])
    expect(sendWithoutSend()).toEqual([])
    const take = screen.getByRole('button', { name: 'Take the shot' })
    expect(screen.getByRole('button', { name: 'Aim again' })).toBeTruthy()
    await press(take)
    expect(net.sends).toHaveLength(1)
  })
})

/**
 * ⚠️ THE STATUS LINE CAN HOLD THE FOCUS (`tabindex="-1"`), so that Go's answers can hand it there.
 * Two things must not come with that: a stop on Tab for everybody, in every toy with a match bar or
 * a call's table; and a toy losing its keys to a click, which now focuses the line rather than the
 * toy round it. Shadow box answered only keys aimed at its own wrapper, so after a click on its
 * status line its arrows went on to App's section arrows and left the Lab (third recheck, 3 Dec).
 */
describe('the status line, which can hold the focus', () => {
  it.each(['in a match', 'at a call’s table'] as const)(
    '%s: it takes the focus, and is never a stop on Tab',
    async (where) => {
      if (where === 'in a match') {
        const rules = MATCH_TOYS.go.rulesFor({})!
        await open(GoDemo, 'go', {}, rules.decode({ moves: [40, 41, 30, 31] }))
      } else await askedAtTable('black', false)
      const lines = [...document.querySelectorAll<HTMLElement>('.mc-line')]
      expect(lines.length).toBe(1)
      lines[0].focus()
      // a negative tabIndex is what keeps an element focusable and out of the Tab order
      expect({ focused: document.activeElement === lines[0], tabIndex: lines[0].tabIndex }).toEqual(
        {
          focused: true,
          tabIndex: -1,
        },
      )
    },
  )

  it('Shadow box: with the focus on the line, its keys are still the toy’s, and a control’s its own', async () => {
    const Shadowbox = () => (
      <ShadowboxDemo running={false} setRunning={() => {}} onAdapter={() => {}} />
    )
    let seed = 7
    const box = randomBox(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646)
    const g: BoxGame = {
      rounds: 1,
      boxes: [[], [box]],
      clues: [[], [clueOf(box)]],
      rebuilds: [[], []],
    }
    await open(Shadowbox, 'shadowbox', { rounds: 1 }, g)
    const line = document.querySelector<HTMLElement>('.match-bar .mc-line')!
    line.focus()
    expect(document.activeElement).toBe(line)
    // fireEvent answers false when the key's default was prevented: the toy took it, and App's
    // section arrows (which skip a key already answered) leave the page where it is
    const taken = (el: Element, k: string) => !fireEvent.keyDown(el, { key: k })
    expect({ arrow: taken(line, 'ArrowRight'), digit: taken(line, '3') }).toEqual({
      arrow: true,
      digit: true,
    })
    const resign = screen.getByRole('button', { name: 'Resign…' })
    expect({ arrow: taken(resign, 'ArrowRight'), digit: taken(resign, '3') }).toEqual({
      arrow: false,
      digit: false,
    })
  })
})

describe('the corner after the board, when a send does not land', () => {
  const gomoku = () => MATCH_TOYS.gomoku.rulesFor({ size: 13 })!
  const g = () => gomoku().decode({ n: 13, moves: [84, 85, 70, 71] })
  const stone = () => square('A13').getAttribute('aria-label')

  it('a refusal takes the stone off and says why at the thumb, once on the page', async () => {
    net.answer = () => Promise.reject(new MatchError('it is not your turn', 409))
    await open(GomokuDemo, 'gomoku', { size: 13 }, g())
    await press(square('A13'))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(stone()).toBe('A13: empty')
    const corner = document.querySelector('.match-send')!
    expect(corner.textContent).toBe('it is not your turn')
    // at the thumb (sticky at every width: is-said), and once on the page, as one alert
    expect(corner.classList.contains('is-said')).toBe(true)
    expect(corner.querySelector('[role="alert"]')?.textContent).toBe('it is not your turn')
    expect(screen.getAllByText('it is not your turn')).toHaveLength(1)
    expect(sendLeft()).toBe(true)
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull()
  })

  it('a lost connection keeps the stone, with Send again and Undo, and Send again sends it again', async () => {
    net.answer = () =>
      Promise.reject(
        new MatchError('The move could not be sent. Check your connection and try again.'),
      )
    await open(GomokuDemo, 'gomoku', { size: 13 }, g())
    await press(square('A13'))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(stone()).toBe('A13: black stone, last move')
    expect(document.querySelector('.match-send.is-said [role="alert"]')?.textContent).toMatch(
      /could not be sent/,
    )
    // said once on the page: the bar does not say it again as an error
    expect(screen.getAllByText(/could not be sent/)).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
    net.answer = null
    await press(screen.getByRole('button', { name: 'Send again' }))
    expect(net.sends).toEqual([
      ['m1', SEQ, 0],
      ['m1', SEQ, 0],
    ])
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeTruthy()
  })

  it('a lost send that did land: the look when the connection comes back shows the stone and leaves no corner', async () => {
    net.answer = () =>
      Promise.reject(
        new MatchError('The move could not be sent. Check your connection and try again.'),
      )
    await open(GomokuDemo, 'gomoku', { size: 13 }, g())
    await press(square('A13'))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(screen.getByRole('button', { name: 'Send again' })).toBeTruthy()
    // the server had played it: seq 6, A13 black's, Bo to move
    net.view = {
      ...(net.view as MatchView),
      seq: SEQ + 1,
      turn: 1,
      state: gomoku().encode(gomoku().apply(g(), 0, 0)),
    }
    await act(async () => {
      window.dispatchEvent(new Event('online'))
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(screen.getByText('Bo’s move.')).toBeTruthy()
    expect(stone()).toBe('A13: black stone, last move')
    expect(document.querySelector('.match-send')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('Undo after a lost connection takes the stone back and the board is yours again', async () => {
    net.answer = () => Promise.reject(new MatchError('The move could not be sent.'))
    await open(GomokuDemo, 'gomoku', { size: 13 }, g())
    await press(square('A13'))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(screen.getByRole('button', { name: 'Send again' })).toBeTruthy()
    await press(screen.getByRole('button', { name: 'Undo' }))
    expect(stone()).toBe('A13: empty')
    expect(sendLeft()).toBe(false)
    expect(screen.getByText('Your move.')).toBeTruthy()
  })
})

describe('the corner, asked directly', () => {
  /** the hook's answer for a move kept after a send that never arrived */
  const kept = (over: Partial<LabMatch>) =>
    ({
      view: { status: 'active' },
      hasPending: true,
      sending: false,
      busy: false,
      canUndo: true,
      sendError: 'The move could not be sent.',
      send: () => {},
      undo: () => {},
      ...over,
    }) as unknown as LabMatch

  it('offers Undo only when the hook says the move may be taken back: never a performance', () => {
    render(<MatchSend lm={kept({ canUndo: true })} />)
    expect(screen.getByRole('button', { name: 'Send again' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
    cleanup()
    render(<MatchSend lm={kept({ canUndo: false })} />)
    expect(screen.getByRole('button', { name: 'Send again' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  /* every toy but Sea battle's first shot leaves the focus to focusRescue.ts's own choice: a
     corner given no `sendFocus` or `undoFocus` names nowhere, chosen, sending or lost */
  it('names nowhere for the focus unless a toy asks it to', () => {
    const named = () =>
      [...document.querySelectorAll('.match-send button')].map((b) => [
        b.textContent,
        b.getAttribute('data-focus-next'),
      ])
    render(<MatchSend lm={kept({ sendError: null })} />)
    expect(named()).toEqual([
      ['Send move', null],
      ['Undo', null],
    ])
    cleanup()
    render(<MatchSend lm={kept({ sendError: null, sending: true, busy: true })} />)
    expect(named()).toEqual([
      ['Sending…', null],
      ['Undo', null],
    ])
    cleanup()
    render(<MatchSend lm={kept({})} send="Take the shot" undo="Aim again" />)
    expect(named()).toEqual([
      ['Send again', null],
      ['Aim again', null],
    ])
    cleanup()
    // and what a toy asks for is what it gets
    render(<MatchSend lm={kept({ sendError: null })} sendFocus=".a" undoFocus=".b" />)
    expect(named()).toEqual([
      ['Send move', '.a'],
      ['Undo', '.b'],
    ])
  })

  it('is empty when nothing is chosen and nothing failed: a tap toy shows no bar at all', () => {
    const { container } = render(
      <MatchSend lm={kept({ hasPending: false, sendError: null, sending: true })} />,
    )
    expect(container.innerHTML).toBe('')
  })
})

/* ── step 3B: the presses, the performances, Sea battle's shots and the forced moves ────────── */

describe('a labelled press sends on the press', () => {
  it('Ten thousand: Keep and roll, once', async () => {
    const rules = MATCH_TOYS.dice.rulesFor({})!
    // a 5 kept and four more rolled; now 1 2 3 4 6 on the table, the 1 the one die that scores
    const g = rules.decode({
      log: [
        [5, 2, 2, 3, 4, 6],
        [0, 0, 0],
        [1, 2, 3, 4, 6],
      ],
    })
    await open(DiceDemo, 'dice', {}, g)
    await press(screen.getByRole('button', { name: 'Die showing 1' }))
    expect(net.sends).toEqual([])
    await press(screen.getByRole('button', { name: /^Keep and roll 4/ }))
    wentOnTap(rules, { keep: [0], bank: false })
  })

  it('Ten thousand: Keep and bank, once', async () => {
    const rules = MATCH_TOYS.dice.rulesFor({})!
    const g = rules.decode({
      log: [
        [5, 2, 2, 3, 4, 6],
        [0, 0, 0],
        [1, 2, 3, 4, 6],
      ],
    })
    await open(DiceDemo, 'dice', {}, g)
    await press(screen.getByRole('button', { name: 'Die showing 1' }))
    // the 50 kept before and the 100 now
    await press(screen.getByRole('button', { name: /^Keep and bank 150/ }))
    wentOnTap(rules, { keep: [0], bank: true })
  })

  describe('Yacht', () => {
    const rules = () => MATCH_TOYS.yacht.rulesFor({})!
    /** one box each filled, and now 6 6 1 2 3 on the table with two rolls left */
    const sixes = () =>
      rules().decode({
        log: [
          [1, 1, 2, 3, 4],
          [9, 0],
          [2, 2, 3, 4, 5],
          [9, 1],
          [6, 6, 1, 2, 3],
        ],
      })

    it('12 in sixes goes on the one press', async () => {
      await open(YachtDemo, 'yacht', {}, sixes())
      await press(screen.getByRole('button', { name: 'Score 12 in sixes' }))
      wentOnTap(rules(), { box: 'sixes' })
    })

    it('Roll again goes on the press, with the dice kept', async () => {
      await open(YachtDemo, 'yacht', {}, sixes())
      await press(screen.getByRole('button', { name: 'Die 1 showing 6' }))
      await press(screen.getByRole('button', { name: 'Die 2 showing 6' }))
      expect(net.sends).toEqual([])
      await press(screen.getByRole('button', { name: /Roll again/ }))
      wentOnTap(rules(), { hold: [true, true, false, false, false] })
    })

    it('a box that would score 0 asks once in place, and the second press crosses it out', async () => {
      await open(YachtDemo, 'yacht', {}, sixes())
      await press(screen.getByRole('button', { name: 'Score 0 in yacht' }))
      expect(net.sends).toEqual([])
      expect(sendLeft()).toBe(false)
      // asked on the box itself, which keeps its place in the card
      const asking = screen.getByRole('button', { name: /^Cross out Yacht\?/ })
      expect(asking.closest('tr')?.querySelector('th')?.textContent).toMatch(/^Yacht/)
      await press(asking)
      wentOnTap(rules(), { box: 'yacht' })
    })

    it('any other press while a zero asks only takes the question away: the neighbour is not scored', async () => {
      await open(YachtDemo, 'yacht', {}, sixes())
      await press(screen.getByRole('button', { name: 'Score 0 in yacht' }))
      // Choice is the row above Yacht, 44 by 32 like it: a slip there must not score it
      await press(screen.getByRole('button', { name: 'Score 18 in choice' }))
      expect(net.sends).toEqual([])
      expect(screen.queryByRole('button', { name: /^Cross out/ })).toBeNull()
      expect(screen.getByRole('button', { name: 'Score 0 in yacht' })).toBeTruthy()
      // and a press after that is a press again
      await press(screen.getByRole('button', { name: 'Score 18 in choice' }))
      wentOnTap(rules(), { box: 'choice' })
    })

    /** Yacht asking, as the first press on its 0 leaves it */
    const askYacht = async () => {
      await open(YachtDemo, 'yacht', {}, sixes())
      await press(screen.getByRole('button', { name: 'Score 0 in yacht' }))
      expect(screen.getByRole('button', { name: /^Cross out Yacht\?/ })).toBeTruthy()
    }
    /** the question gone, Yacht a box again, and nothing sent */
    const unasked = () => {
      expect(net.sends).toEqual([])
      expect(screen.queryByRole('button', { name: /^Cross out/ })).toBeNull()
      expect(screen.getByRole('button', { name: 'Score 0 in yacht' })).toBeTruthy()
    }

    it('a die pressed while a zero asks only takes the question away: the die is not kept', async () => {
      await askYacht()
      await press(screen.getByRole('button', { name: 'Die 1 showing 6' }))
      unasked()
      expect(
        screen.getByRole('button', { name: 'Die 1 showing 6' }).getAttribute('aria-pressed'),
      ).toBe('false')
      // and the next press on it keeps it, as any press does
      await press(screen.getByRole('button', { name: 'Die 1 showing 6' }))
      expect(screen.getByRole('button', { name: 'Die 1 showing 6, kept' })).toBeTruthy()
    })

    it('Roll again pressed while a zero asks only takes the question away: nothing is rolled', async () => {
      await askYacht()
      await press(screen.getByRole('button', { name: /Roll again/ }))
      unasked()
      await press(screen.getByRole('button', { name: /Roll again/ }))
      wentOnTap(rules(), { hold: [false, false, false, false, false] })
    })

    it('a question left asking does not outlive its dice: the next roll that comes is asked afresh', async () => {
      await askYacht()
      // the turn played elsewhere (another tab), Bo's after it, and a new roll for Ann: Yacht still
      // open, and still 0 with these dice, but nobody has pressed it on them
      net.view = {
        ...(net.view as MatchView),
        seq: SEQ + 2,
        state: rules().encode(
          rules().decode({
            log: [
              [1, 1, 2, 3, 4],
              [9, 0],
              [2, 2, 3, 4, 5],
              [9, 1],
              [6, 6, 1, 2, 3],
              [9, 5],
              [3, 3, 1, 2, 4],
              [9, 2],
              [6, 6, 6, 1, 2],
            ],
          }),
        ),
      }
      await act(async () => {
        window.dispatchEvent(new Event('online'))
        await new Promise((r) => setTimeout(r, 0))
      })
      await settle()
      expect(screen.getByRole('button', { name: 'Die 3 showing 6' })).toBeTruthy()
      unasked()
    })

    it('dice picked but never sent do not outlive their roll: the next roll starts with none kept', async () => {
      await open(YachtDemo, 'yacht', {}, sixes())
      await press(screen.getByRole('button', { name: 'Die 1 showing 6' }))
      expect(screen.getByRole('button', { name: 'Die 1 showing 6, kept' })).toBeTruthy()
      // the same turn played elsewhere, as above: a different five dice, and no pick made on them
      net.view = {
        ...(net.view as MatchView),
        seq: SEQ + 2,
        state: rules().encode(
          rules().decode({
            log: [
              [1, 1, 2, 3, 4],
              [9, 0],
              [2, 2, 3, 4, 5],
              [9, 1],
              [6, 6, 1, 2, 3],
              [9, 5],
              [3, 3, 1, 2, 4],
              [9, 2],
              [6, 6, 6, 1, 2],
            ],
          }),
        ),
      }
      await act(async () => {
        window.dispatchEvent(new Event('online'))
        await new Promise((r) => setTimeout(r, 0))
      })
      await settle()
      expect(screen.getByRole('button', { name: 'Die 3 showing 6' })).toBeTruthy()
      expect(screen.queryByRole('button', { name: /, kept$/ })).toBeNull()
      expect(net.sends).toEqual([])
    })
  })

  describe('Shut the box', () => {
    const rules = () => MATCH_TOYS.shut.rulesFor({})!
    const bit = (...t: number[]) => t.reduce((a, x) => a | (1 << (x - 1)), 0)
    /**
     * the 9, 8 and 7 shut, two dice chosen, then the 6, 2 and 3 shut: the 1, 4 and 5 left, and one
     * die or two to choose again (a roll is its faces, a shut 0 and the tiles' bits, a choice 9)
     */
    const log = [
      [6, 3],
      [0, bit(9)],
      [4, 4],
      [0, bit(8)],
      [5, 2],
      [0, bit(7)],
      [9, 2],
      [6, 5],
      [0, bit(2, 3, 6)],
    ]

    it('Roll two and Roll one each go on the press', async () => {
      const g = rules().decode({ log })
      expect(g.due).toBe('dice')
      await open(ShutDemo, 'shut', {}, g)
      await press(screen.getByRole('button', { name: /Roll two/ }))
      wentOnTap(rules(), { dice: 2 })
      cleanup()
      net.sends = []
      await open(ShutDemo, 'shut', {}, g)
      await press(screen.getByRole('button', { name: /Roll one/ }))
      wentOnTap(rules(), { dice: 1 })
    })

    it('with a choice of tiles, the tile that completes the total sends', async () => {
      // all nine up and 7 to shut: the 7, or 6 and 1, or 5 and 2, or 4 and 3 …
      const g = rules().decode({ log: [[3, 4]] })
      await open(ShutDemo, 'shut', {}, g)
      await press(screen.getByRole('button', { name: '4: up' }))
      expect(net.sends).toEqual([])
      await press(screen.getByRole('button', { name: '3: up' }))
      wentOnTap(rules(), { shut: bit(3, 4) })
    })

    it('with one way to make the total, a tap on any of its tiles sends it whole', async () => {
      // the 1, 4 and 5 up and 9 to shut: only the 4 and the 5 make it
      const g = rules().decode({ log: [...log, [9, 2], [5, 4]] })
      expect(g.up[0]).toBe(bit(1, 4, 5))
      await open(ShutDemo, 'shut', {}, g)
      expect(screen.getByRole('button', { name: '1: up' })).toBeTruthy()
      const five = screen.getByRole('button', { name: /^5: up/ })
      expect(five.getAttribute('aria-label')).toBe('5: up, one of the only two that make 9')
      // ringed, the two that make it and not the one that does not
      const ringed = [1, 4, 5].filter((t) =>
        screen
          .getByRole('button', { name: new RegExp(`^${t}: up`) })
          .classList.contains('is-advised'),
      )
      expect(ringed).toEqual([4, 5])
      await press(five)
      wentOnTap(rules(), { shut: bit(4, 5) })
    })

    it('with one way to make the total, a tile outside it is a pick, and then the way waits for the total', async () => {
      const g = rules().decode({ log: [...log, [9, 2], [5, 4]] })
      await open(ShutDemo, 'shut', {}, g)
      // the 1 is no part of 4 + 5: a pick, as any tile is
      await press(screen.getByRole('button', { name: /^1: up/ }))
      expect(net.sends).toEqual([])
      expect(screen.getByRole('button', { name: '1: picked' })).toBeTruthy()
      // with the 1 picked there is no longer one way from here: the 5 joins the pick (6 of 9)
      await press(screen.getByRole('button', { name: /^5: up/ }))
      expect(net.sends).toEqual([])
      expect(screen.getByRole('button', { name: '5: picked' })).toBeTruthy()
      // the 1 put back and the 4 added: 4 + 5 make 9, and that tile sends it
      await press(screen.getByRole('button', { name: '1: picked' }))
      expect(net.sends).toEqual([])
      await press(screen.getByRole('button', { name: /^4: up/ }))
      wentOnTap(rules(), { shut: bit(4, 5) })
    })
  })

  describe('Rock, paper, scissors', () => {
    const settings = { firstTo: 3 }
    const rules = () => MATCH_TOYS.rps.rulesFor(settings)!
    /** two rounds played, the challenger to seal the third */
    const third = () =>
      rules().decode({
        rounds: [
          [0, 1],
          [2, 2],
        ],
        sealed: false,
      })

    it('a hand goes on the press', async () => {
      await open(RpsDemo, 'rps', settings, third())
      await press(screen.getByRole('button', { name: /scissors/i }))
      wentOnTap(rules(), { play: 2 })
    })

    it('a number key goes on the key', async () => {
      await open(RpsDemo, 'rps', settings, third())
      // from the page, as a real key comes: the toy listens on the window, where it bubbles to
      await act(() => void fireEvent.keyDown(document.body, { code: 'Digit2', key: '2' }))
      wentOnTap(rules(), { play: 1 })
    })
  })

  describe('Codebreaker', () => {
    const settings = {}
    const rules = () => MATCH_TOYS.codebreaker.rulesFor(settings)!
    const colour = (name: string) =>
      press(screen.getByRole('button', { name: new RegExp(`^${name} \\(key`) }))

    it('the turn that also hides your code says so on the press, and sends both at once', async () => {
      // the friend hid theirs with their yes; the challenger's first guess hides theirs
      const g = rules().decode({ placed: [false, true], guesses: [] })
      await open(CodebreakerDemo, 'codebreaker', settings, g)
      for (const c of ['red', 'blue', 'green', 'yellow']) await colour(c)
      expect(net.sends).toEqual([])
      await press(screen.getByRole('button', { name: '🔒 Hide my code and guess' }))
      expect(sendLeft()).toBe(false)
      expect(net.sends).toHaveLength(1)
      const m = rules().readMove(net.sends[0][2])!
      expect(m.guess).toEqual([0, 1, 2, 3])
      expect(m.code).toHaveLength(4)
      expect(rules().legal(g, m, 0)).toBe(true)
      expect(screen.getByText('Sending your move…')).toBeTruthy()
    })

    it('a later guess goes on Guess', async () => {
      net.hidden = [5, 4, 3, 2]
      const g = rules().decode({
        placed: [true, true],
        guesses: [
          [0, 0, 1, 1, 0, 1],
          [3, 3, 4, 4, 1, 0],
        ],
      })
      await open(CodebreakerDemo, 'codebreaker', settings, g)
      for (const c of ['teal', 'violet', 'orange', 'green']) {
        if (screen.queryByRole('button', { name: new RegExp(`^${c} \\(key`) })) await colour(c)
      }
      // six colours here: teal is not one, so the guess is violet, orange, green … and one more
      await colour('red')
      await press(screen.getByRole('button', { name: /^Guess \(2 of 10\)/ }))
      wentOnTap(rules(), { guess: [4, 5, 2, 0] })
    })
  })

  describe('Shadow box', () => {
    const Toy = () => <ShadowboxDemo running setRunning={() => {}} onAdapter={() => {}} />
    /** a box of two stacks, front and side lamps on */
    const boxA = () => {
      const build = emptyBuild()
      build[at(1, 1)] = 2
      build[at(3, 2)] = 1
      return { build, show: { front: true, side: true, top: false } }
    }
    const boxB = () => {
      const build = emptyBuild()
      build[at(2, 0)] = 3
      return { build, show: { front: true, side: false, top: true } }
    }
    /** build `target` on the grid by tapping each stack up to its height */
    const buildOnGrid = async (target: number[]) => {
      for (let i = 0; i < target.length; i++)
        for (let h = 0; h < target[i]; h++)
          await press(square(`Column ${(i % 5) + 1}, row ${Math.floor(i / 5) + 1} from the front`))
    }

    it('a round that also hides a box says so on the press, and sends both at once', async () => {
      const rules = MATCH_TOYS.shadowbox.rulesFor({ rounds: 1 })!
      // the friend's box came with their yes: the challenger rebuilds it and owes one back
      const g = rules.decode(
        rules.encode({
          rounds: 1,
          boxes: [[], [null]],
          clues: [[], [clueOf(boxA())]],
          rebuilds: [[], []],
        }),
      )
      await open(Toy, 'shadowbox', { rounds: 1 }, g)
      await buildOnGrid(standIn(clueOf(boxA())))
      expect(net.sends).toEqual([])
      await press(screen.getByRole('button', { name: '✔ Play round 1 and hide this box' }))
      expect(sendLeft()).toBe(false)
      expect(net.sends).toHaveLength(1)
      const m = rules.readMove(net.sends[0][2]) as { rebuild: number[]; box?: unknown }
      expect(m.rebuild).toEqual(standIn(clueOf(boxA())))
      expect(m.box).toBeTruthy()
      expect(rules.legal(g, m, 0)).toBe(true)
    })

    it('a round that hides nothing is Play round alone, and goes on the press', async () => {
      const rules = MATCH_TOYS.shadowbox.rulesFor({ rounds: 1 })!
      // one round each: the challenger has rebuilt and hidden; the friend's rebuild owes nothing
      const g = rules.decode(
        rules.encode({
          rounds: 1,
          boxes: [[null], [null]],
          clues: [[clueOf(boxB())], [clueOf(boxA())]],
          rebuilds: [[standIn(clueOf(boxA()))], []],
        }),
      )
      await open(Toy, 'shadowbox', { rounds: 1 }, g, 1)
      await buildOnGrid(standIn(clueOf(boxB())))
      await press(screen.getByRole('button', { name: '✔ Play round 1' }))
      wentOnTap(rules, { rebuild: standIn(clueOf(boxB())) })
    })

    /**
     * ⚠️ 3A'S KEY GUARD AND 3B'S PRESS MEET HERE. Since the match's status line can hold the focus,
     * Shadow box answers every key in the box except one aimed inside a control; the press that
     * hides a box is a control. So the whole rebuild is made by keys from the line, a key on the
     * press is the press's own, and the press still sends the rebuild and the box at once.
     */
    it('from the status line the keys build the rebuild, and "…and hide this box" still sends on the press', async () => {
      const rules = MATCH_TOYS.shadowbox.rulesFor({ rounds: 1 })!
      const g = rules.decode(
        rules.encode({
          rounds: 1,
          boxes: [[], [null]],
          clues: [[], [clueOf(boxA())]],
          rebuilds: [[], []],
        }),
      )
      await open(Toy, 'shadowbox', { rounds: 1 }, g)
      const line = document.querySelector<HTMLElement>('.match-bar .mc-line')!
      line.focus()
      const target = standIn(clueOf(boxA()))
      /** the keys the toy did not take (fireEvent answers true when nothing prevented the default) */
      const refused: string[] = []
      const fromLine = (k: string) =>
        act(() => {
          if (fireEvent.keyDown(line, { key: k })) refused.push(k)
        })
      // the cursor starts at column 3, row 3: walk it to each stack and type its height
      let [cx, cz] = [2, 2]
      for (let i = 0; i < target.length; i++) {
        if (!target[i]) continue
        const [x, z] = [i % 5, Math.floor(i / 5)]
        for (; cx < x; cx++) await fromLine('ArrowRight')
        for (; cx > x; cx--) await fromLine('ArrowLeft')
        for (; cz < z; cz++) await fromLine('ArrowUp')
        for (; cz > z; cz--) await fromLine('ArrowDown')
        await fromLine(String(target[i]))
      }
      const n = target.reduce((a, h) => a + h, 0)
      const count = `${n} blocks · par ${n} · ✓ their shadows`
      expect({
        refused,
        focus: document.activeElement === line,
        sends: net.sends,
        count: screen.queryByText(count)?.textContent ?? null,
      }).toEqual({ refused: [], focus: true, sends: [], count })
      const play = screen.getByRole('button', { name: '✔ Play round 1 and hide this box' })
      // a key aimed at the press is the press's own: the toy leaves it and the rebuild is as built
      let left = false
      await act(() => {
        left = fireEvent.keyDown(play, { key: '0' })
      })
      expect({ toyLeftIt: left, count: screen.queryByText(count)?.textContent ?? null }).toEqual({
        toyLeftIt: true,
        count,
      })
      await press(play)
      expect(sendLeft()).toBe(false)
      expect(net.sends).toHaveLength(1)
      const m = rules.readMove(net.sends[0][2]) as { rebuild: number[]; box?: unknown }
      expect(m.rebuild).toEqual(target)
      expect(m.box).toBeTruthy()
      expect(rules.legal(g, m, 0)).toBe(true)
      expect(screen.getByText('Sending your move…')).toBeTruthy()
    })
  })

  it('Artillery: 💥 Fire sends the shot', async () => {
    const rules = MATCH_TOYS.artillery.rulesFor({})!
    await open(ArtilleryDemo, 'artillery', {}, rules.fresh('versus'))
    await press(screen.getByRole('button', { name: /Fire/ }))
    expect(sendLeft()).toBe(false)
    expect(net.sends).toHaveLength(1)
    expect(rules.legal(rules.fresh('versus'), rules.readMove(net.sends[0][2]), 0)).toBe(true)
    expect(screen.getByText('Sending your move…')).toBeTruthy()
  })
})

describe('a performance goes as it is performed, and is never undone', () => {
  const lost = () =>
    Promise.reject(
      new MatchError('The move could not be sent. Check your connection and try again.'),
    )

  it('Bowling: letting go bowls it, once, and a lost send offers it again with no Undo', async () => {
    net.answer = lost
    const rules = MATCH_TOYS.bowling.rulesFor({})!
    await open(BowlingDemo, 'bowling', {}, rules.fresh('versus'))
    const bowl = screen.getByRole('button', { name: /Hold to swing, let go to bowl/ })
    await act(() => void fireEvent.pointerDown(bowl, { pointerId: 1 }))
    expect(net.sends).toEqual([])
    await act(() => void fireEvent.pointerUp(bowl, { pointerId: 1 }))
    expect(net.sends).toHaveLength(1)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    // the ball the line said would stray is kept as it was let go: sent again, never re-bowled
    expect(screen.getByRole('button', { name: 'Send again' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(screen.getByText('Your move is kept as you made it: send it again.')).toBeTruthy()
  })

  it('Putt: the release putts it, once, and a lost send has no Undo', async () => {
    net.answer = lost
    const rules = MATCH_TOYS.putt.rulesFor({})!
    await open(PuttDemo, 'putt', {}, rules.fresh('versus'))
    const green = screen.getByRole('group', { name: /^The green\./ })
    await key(green, 'ArrowUp')
    await key(green, 'ArrowUp')
    expect(net.sends).toEqual([])
    await key(green, 'Enter')
    expect(net.sends).toHaveLength(1)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(screen.getByRole('button', { name: 'Send again' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(screen.queryByText(/undo it/)).toBeNull()
  })
})

describe('Sea battle: the first shot fixes your fleet, so it asks; every later shot goes', () => {
  const settings = {}
  const rules = () => MATCH_TOYS.seabattle.rulesFor(settings)!
  const theirSea = () => within(screen.getByRole('grid', { name: /^Their sea/ }))

  it('the first shot asks "Fire and keep this fleet", and sends nothing until then', async () => {
    const g = rules().decode({ placed: [false, true], shots: [] })
    await open(SeaBattleDemo, 'seabattle', settings, g)
    await press(theirSea().getByRole('button', { name: /^C3,/ }))
    expect(net.sends).toEqual([])
    expect(screen.getByRole('button', { name: 'Move my ships' })).toBeTruthy()
    // the bar and the toy say what waits without naming a Send that is not there
    expect(sendWithoutSend()).toEqual([])
    // while it waits the fleet cannot move under it: what is kept is what is shown
    expect(screen.queryByRole('button', { name: /Shuffle my fleet/ })).toBeNull()
    await press(screen.getByRole('button', { name: 'Fire and keep this fleet' }))
    expect(net.sends).toHaveLength(1)
    const m = rules().readMove(net.sends[0][2])!
    expect(m.at).toBe(22)
    expect(m.fleet).toBeTruthy()
    expect(rules().legal(g, m, 0)).toBe(true)
  })

  it('Move my ships takes the shot back, and the fleet can be moved again', async () => {
    const g = rules().decode({ placed: [false, true], shots: [] })
    await open(SeaBattleDemo, 'seabattle', settings, g)
    await press(theirSea().getByRole('button', { name: /^C3,/ }))
    await press(screen.getByRole('button', { name: 'Move my ships' }))
    expect(net.sends).toEqual([])
    expect(sendLeft()).toBe(false)
    expect(screen.getByRole('button', { name: /Shuffle my fleet/ })).toBeTruthy()
  })

  /**
   * ⚠️ THE FLEET'S CONTROLS ARE HIDDEN WHILE THE SHOT WAITS, so when Move my ships went the rescue
   * had nothing of the fleet's to hand the focus to: it went back up the page to the match bar's
   * "← Back to playing alone" (the chat's field at 375), and the next Enter left the match —
   * measured in Chromium on 3 Dec. Move my ships names the ship being moved instead.
   */
  it('Move my ships hands the focus to the ship being moved, and the next key stays in the match', async () => {
    const stop = rescueFocus(document.body)
    try {
      const g = rules().decode({ placed: [false, true], shots: [] })
      await open(SeaBattleDemo, 'seabattle', settings, g)
      const dock = () => within(screen.getByRole('region', { name: 'Your ships' }))
      const second = dock().getAllByRole('button')[1]
      const name = second.textContent
      await press(second)
      expect(second.getAttribute('aria-pressed')).toBe('true')
      const c3 = theirSea().getByRole('button', { name: /^C3,/ })
      c3.focus()
      await press(c3)
      const back = screen.getByRole('button', { name: 'Move my ships' })
      back.focus()
      await press(back)
      await settle()
      const at = document.activeElement as HTMLElement
      expect({ inDock: !!at.closest('.sb-dock'), at: focusedName(), sends: net.sends }).toEqual({
        inDock: true,
        at: name,
        sends: [],
      })
      // the next Enter is the ship's own: it stays picked, and the match stays on screen
      await press(at)
      expect(location.hash).toBe('#lab?demo=seabattle&match=m1')
      expect(screen.getByRole('button', { name: 'Resign…' })).toBeTruthy()
    } finally {
      stop()
    }
  })

  /**
   * ⚠️ AND THE FIRST SHOT ITSELF HIDES EVERYTHING IT WAS AIMED FROM. Their sea waits on the
   * answer and the fleet's controls are held still, so the rescue found nothing usable in the toy:
   * the focus went to "← Back to playing alone" (the chat's field at 375), and the next Enter left
   * the match with the shot thrown away — measured in Chromium on 3 Dec, where main kept the focus
   * in the toy. It goes to Move my ships, the answer a repeated key does no harm with (as Go's
   * Pass… goes to Keep playing); Fire is one Shift+Tab back.
   */
  it('the first shot by the keys hands the focus to Move my ships, and the key again only takes it back', async () => {
    const stop = rescueFocus(document.body)
    try {
      const g = rules().decode({ placed: [false, true], shots: [] })
      await open(SeaBattleDemo, 'seabattle', settings, g)
      const c3 = theirSea().getByRole('button', { name: /^C3,/ })
      c3.focus()
      await press(c3)
      await settle()
      expect({ at: focusedName(), sends: net.sends }).toEqual({ at: 'Move my ships', sends: [] })
      // the same key again: the shot taken back, the focus on the ship being moved, in the match
      await press(document.activeElement!)
      await settle()
      const at = document.activeElement as HTMLElement
      expect({ inDock: !!at.closest('.sb-dock'), sends: net.sends }).toEqual({
        inDock: true,
        sends: [],
      })
      expect(location.hash).toBe('#lab?demo=seabattle&match=m1')
      expect(screen.getByRole('button', { name: /Shuffle my fleet/ })).toBeTruthy()
    } finally {
      stop()
    }
  })

  /**
   * ⚠️ AND FIRE GOES THE SAME WAY, because the fleet stays held while the shot is on its way. On
   * main the dock was still there and Send move handed the focus to "↕ Down"; here everything in
   * the toy was disabled or hidden, so it went to "← Back to playing alone" and the next Enter left
   * the match with the shot in flight (measured in Chromium on 3 Dec, at 820 and 1440).
   */
  it('Fire by the keys hands the focus to the status line, and the key again stays in the match', async () => {
    const stop = rescueFocus(document.body)
    try {
      const g = rules().decode({ placed: [false, true], shots: [] })
      await open(SeaBattleDemo, 'seabattle', settings, g)
      const c3 = theirSea().getByRole('button', { name: /^C3,/ })
      c3.focus()
      await press(c3)
      await settle()
      // Shift+Tab from Move my ships, where the rescue put it
      const fire = screen.getByRole('button', { name: 'Fire and keep this fleet' })
      fire.focus()
      await press(fire)
      await settle()
      expect(net.sends).toHaveLength(1)
      expect({
        line: !!document.activeElement?.matches('.match-bar .mc-line'),
        at: focusedName(),
      }).toEqual({ line: true, at: 'Sending your move…' })
      await press(document.activeElement!)
      await settle()
      expect(net.sends).toHaveLength(1)
      expect(location.hash).toBe('#lab?demo=seabattle&match=m1')
    } finally {
      stop()
    }
  })

  /* the hint must not leave the focus waiting on the page when the match, not the shot, takes
     their sea away: it goes to the status line, saying so, as Go's answers do (it went to my sea's
     A1 before the hint, and to the page with the hint alone) */
  it('a match that ends under a first shot’s aim hands the focus to the status line', async () => {
    const stop = rescueFocus(document.body)
    try {
      const g = rules().decode({ placed: [false, true], shots: [] })
      await open(SeaBattleDemo, 'seabattle', settings, g)
      theirSea().getByRole('button', { name: /^C3,/ }).focus()
      await matchEnds('resigned')
      await settle()
      expect({
        line: !!document.activeElement?.matches('.match-bar .mc-line'),
        says: /Bo resigned/.test(focusedName() ?? ''),
        sends: net.sends,
      }).toEqual({ line: true, says: true, sends: [] })
    } finally {
      stop()
    }
  })

  it('a later shot goes on the tap', async () => {
    const g = rules().decode({
      placed: [true, true],
      shots: [
        [0, 1],
        [0, 1],
      ],
    })
    await open(SeaBattleDemo, 'seabattle', settings, g)
    await press(theirSea().getByRole('button', { name: /^C3,/ }))
    wentOnTap(rules(), { at: 22 })
  })

  /**
   * ⚠️ ONLY THE FIRST SHOT SAYS WHERE THE FOCUS GOES. A later shot asks nothing and goes on the
   * tap, so nothing of the fleet is hidden under it and focusRescue.ts is left to make its own
   * choice. Nothing in the toy is left to press while the shot flies, so since bug (a) (11 Dec)
   * that choice is the status line, the match's resting place, where it had been "← Back to
   * playing alone" (the next Enter left the match). The first shot's hint carried on would land
   * on the same line, so the attribute, asked first, is what tells the two apart.
   */
  it('a later shot names nowhere for the focus: the rescue makes its own choice, the line', async () => {
    const stop = rescueFocus(document.body)
    try {
      const g = rules().decode({
        placed: [true, true],
        shots: [
          [0, 1],
          [0, 1],
        ],
      })
      await open(SeaBattleDemo, 'seabattle', settings, g)
      const seas = screen.getAllByRole('grid')
      expect(seas.flatMap((s) => [...s.querySelectorAll('[data-focus-next]')])).toEqual([])
      const c3 = theirSea().getByRole('button', { name: /^C3,/ })
      c3.focus()
      await press(c3)
      await settle()
      expect(net.sends).toHaveLength(1)
      expect({
        line: !!document.activeElement?.matches('.match-bar .mc-line'),
        at: focusedName(),
      }).toEqual({ line: true, at: 'Sending your move…' })
      // and the key again there sends nothing more and leaves the match on screen
      await press(document.activeElement!)
      await settle()
      expect(net.sends).toHaveLength(1)
      expect(location.hash).toBe('#lab?demo=seabattle&match=m1')
    } finally {
      stop()
    }
  })

  /* and a later shot whose send was lost offers Send again and Undo as every toy does, naming
     nowhere: Fire's hint is the first shot's, while the fleet is held still under it */
  it('a later shot’s lost send names nowhere for the focus either', async () => {
    net.answer = () => Promise.reject(new MatchError('The move could not be sent.'))
    const g = rules().decode({
      placed: [true, true],
      shots: [
        [0, 1],
        [0, 1],
      ],
    })
    await open(SeaBattleDemo, 'seabattle', settings, g)
    await press(theirSea().getByRole('button', { name: /^C3,/ }))
    await settle()
    const again = screen.getByRole('button', { name: 'Send again' })
    const undo = screen.getByRole('button', { name: 'Undo' })
    expect([again, undo].map((b) => b.getAttribute('data-focus-next'))).toEqual([null, null])
  })
})

describe('Backgammon: the whole turn waits on Play this turn, unless the roll is forced', () => {
  const rules = () => MATCH_TOYS.backgammon.rulesFor({})!
  /** a point, by the number the player sees on it, or the bar */
  const point = (n: number | 'bar') => square(n === 'bar' ? 'The bar' : `Point ${n}`)
  /** the toy's own line, under its controls: not the match bar's */
  const toyLine = () =>
    [...document.querySelectorAll('p.mc-line')].find((p) => !p.closest('.match-bar'))?.textContent

  it('an opening 6-1 played step by step waits on Play this turn', async () => {
    const g = rules().decode(BACKGAMMON_OPENING)
    await open(BackgammonDemo, 'backgammon', {}, g)
    // 13 to 7 and 8 to 7: the classic point
    await press(point(13))
    await press(point(7))
    await press(point(8))
    await press(point(7))
    expect(net.sends).toEqual([])
    // the toy's own line names the button that is there, and nothing says Send
    expect(sendWithoutSend()).toEqual([])
    expect(toyLine()).toMatch(/Play this turn sends it/)
    await press(screen.getByRole('button', { name: 'Play this turn' }))
    expect(net.sends).toHaveLength(1)
    expect(rules().legal(g, rules().readMove(net.sends[0][2]), 0)).toBe(true)
    // on its way, the button reads Sending… and the line no longer asks for it
    expect(toyLine()).not.toMatch(/Play this turn/)
    expect(sendWithoutSend()).toEqual([])
  })

  /* a toy's Send other than Sea battle's first shot names nowhere, so when it is disabled under
     the focus the rescue makes its own choice, a control in the Tab order, as on main (the board's
     look, "Walnut"); the status line is out of the Tab order (tabindex -1), and the rescue rests
     there only when nothing in the toy is left to press, so here only a hint could send it there */
  it('Play this turn by the keys leaves the focus to the rescue’s own choice', async () => {
    const stop = rescueFocus(document.body)
    try {
      await open(BackgammonDemo, 'backgammon', {}, rules().decode(BACKGAMMON_OPENING))
      for (const n of [13, 7, 8, 7] as const) await press(point(n))
      const play = screen.getByRole('button', { name: 'Play this turn' })
      expect(play.getAttribute('data-focus-next')).toBeNull()
      play.focus()
      await press(play)
      await settle()
      expect(net.sends).toHaveLength(1)
      const at = document.activeElement as HTMLElement
      expect({
        moved: at !== play && at !== document.body,
        line: at.matches('.match-bar .mc-line'),
        tabOrder: at.tabIndex >= 0,
      }).toEqual({ moved: true, line: false, tabOrder: true })
    } finally {
      stop()
    }
  })

  it('a turn whose send was lost is asked for again as Send again, not as Play this turn', async () => {
    net.answer = () =>
      Promise.reject(
        new MatchError('The move could not be sent. Check your connection and try again.'),
      )
    await open(BackgammonDemo, 'backgammon', {}, rules().decode(BACKGAMMON_OPENING))
    for (const n of [13, 7, 8, 7] as const) await press(point(n))
    await press(screen.getByRole('button', { name: 'Play this turn' }))
    await settle()
    expect(screen.getByRole('button', { name: 'Send again' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Play this turn' })).toBeNull()
    expect(toyLine()).toBe('Not sent yet: send it again, and the server rolls for the next.')
  })

  it('a forced roll goes whole on one tap of a lit checker', async () => {
    const g = rules().decode(BACKGAMMON_FORCED)
    await open(BackgammonDemo, 'backgammon', {}, g)
    expect(point('bar').getAttribute('aria-label')).toMatch(/bring one in/)
    // a tap anywhere else is not the turn: Point 13 holds none that may move
    await press(point(13))
    expect(net.sends).toEqual([])
    await press(point('bar'))
    expect(sendLeft()).toBe(false)
    expect(net.sends).toHaveLength(1)
    const m = rules().readMove(net.sends[0][2])!
    expect([...m].sort()).toEqual([
      [-1, 18],
      [-1, 20],
    ])
    expect(screen.getByText('Sending your move…')).toBeTruthy()
    expect(sendWithoutSend()).toEqual([])
    // and the toy says so too, as it does for a turn sent by Play this turn
    expect(toyLine()).toBe('Your turn is on its way, and the server rolls for the next.')
  })
})

describe('Backgammon: the forced turn is lit with the hints off, and alone it is not one tap', () => {
  const rules = () => MATCH_TOYS.backgammon.rulesFor({})!
  const point = (n: number | 'bar') => square(n === 'bar' ? 'The bar' : `Point ${n}`)
  /** the points and the bar lit as ones that may move */
  const lit = () =>
    buttons()
      .filter((b) => b.classList.contains('can-move'))
      .map((b) => (b.getAttribute('aria-label') ?? '').split(':')[0])

  it('from the bar, with the hints off: the bar is lit, since one tap there is the whole turn', async () => {
    hintsOff(BACKGAMMON_KEY)
    await open(BackgammonDemo, 'backgammon', {}, rules().decode(BACKGAMMON_FORCED))
    expect(lit()).toEqual(['The bar'])
  })

  it('from two points, with the hints off: both lit, nothing else, and either sends the turn', async () => {
    hintsOff(BACKGAMMON_KEY)
    const g = rules().decode(BACKGAMMON_FORCED_POINTS)
    await open(BackgammonDemo, 'backgammon', {}, g)
    // Point 23 to 18 and Point 9 to 3: the two checkers the turn moves, as the player counts
    expect(lit().sort()).toEqual(['Point 23', 'Point 9'])
    expect(point(9).getAttribute('aria-label')).toMatch(/plays the only turn/)
    await press(point(9))
    expect(net.sends).toHaveLength(1)
    const m = rules().readMove(net.sends[0][2])!
    expect([...m].sort((a, b) => a[0] - b[0])).toEqual([
      [8, 2],
      [22, 17],
    ])
    expect(rules().legal(g, m, 0)).toBe(true)
  })

  it('alone, the same roll is played step by step as ever: a tap picks the checker and no more', async () => {
    // the forced fixture's board, alone: the player rolls 6 to the computer's 4 and starts with 6-4
    net.bgStart = rules().decode(BACKGAMMON_FORCED).pos
    location.hash = '#lab?demo=backgammon'
    render(<BackgammonDemo />)
    const dice = vi.spyOn(Math, 'random').mockReturnValueOnce(0.9).mockReturnValueOnce(0.55)
    await press(screen.getByRole('button', { name: '🎲 Opening roll' }))
    dice.mockRestore()
    expect(screen.getByText(/^You rolled 6–4\. Bring your checker in/)).toBeTruthy()
    expect(point('bar').getAttribute('aria-label')).toMatch(/bring one in$/)
    await press(point('bar'))
    // picked, with where it may go lit: the turn is still the player's, a step at a time
    expect(point('bar').classList.contains('is-picked')).toBe(true)
    expect(
      buttons().filter((b) => /can go here/.test(b.getAttribute('aria-label') ?? '')),
    ).toHaveLength(2)
    expect(screen.getByRole('button', { name: '↶ Undo' })).toBeTruthy()
    expect(net.sends).toEqual([])
  })
})

describe('a forced move is ready to go, and goes on the player’s own tap', () => {
  it('Chess: the only move’s piece is picked already, and one tap on its square sends it', async () => {
    const rules = MATCH_TOYS.chess.rulesFor({})!
    const g = rules.decode(CHESS_FORCED)
    await open(ChessDemo, 'chess', {}, g, 1)
    // shown, not played: nothing has gone before the tap
    expect(net.sends).toEqual([])
    expect(square('g7').getAttribute('aria-label')).toMatch(/picked/)
    expect(square('g6').getAttribute('aria-label')).toMatch(/can move here/)
    // a tap on another piece of Black's, or on an empty square, is no move at all
    await press(square('b8'))
    await press(square('a6'))
    expect(net.sends).toEqual([])
    expect(square('g7').getAttribute('aria-label')).toMatch(/picked: the only move/)
    await press(square('g6'))
    wentOnTap(rules, 'g7g6')
  })

  it('Chess, hints off: the only move’s square is still lit, since a tap there plays it', async () => {
    hintsOff(CHESS_KEY)
    await open(ChessDemo, 'chess', {}, MATCH_TOYS.chess.rulesFor({})!.decode(CHESS_FORCED), 1)
    const lit = buttons().filter(
      (b) => b.classList.contains('is-to') || b.classList.contains('is-take'),
    )
    expect(lit.map((b) => (b.getAttribute('aria-label') ?? '').split(':')[0])).toEqual(['g6'])
  })

  it('Chess: Bo’s only move is not picked on Ann’s screen, and a tap there sends nothing', async () => {
    const rules = MATCH_TOYS.chess.rulesFor({})!
    // Black to move after Qh5+, and Ann is White, looking on
    await open(ChessDemo, 'chess', {}, rules.decode(CHESS_FORCED), 0, { watching: true })
    expect(square('g7').getAttribute('aria-label')).not.toMatch(/picked/)
    expect(screen.queryByText(/One move only/)).toBeNull()
    await press(square('g6'))
    expect(net.sends).toEqual([])
  })

  it('Chess: a tap on the picked piece itself sends it too', async () => {
    const rules = MATCH_TOYS.chess.rulesFor({})!
    await open(ChessDemo, 'chess', {}, rules.decode(CHESS_FORCED), 1)
    await press(square('g7'))
    wentOnTap(rules, 'g7g6')
  })

  it('Draughts: the forced man is picked with its path lit, and one tap on it sends the take', async () => {
    const rules = MATCH_TOYS.draughts.rulesFor({})!
    const g = rules.decode(DRAUGHTS_FORCED)
    await open(DraughtsDemo, 'draughts', {}, g, 1)
    expect(net.sends).toEqual([])
    expect(square(drName(10)).getAttribute('aria-label')).toMatch(/picked/)
    expect(square(drName(17)).getAttribute('aria-label')).toMatch(/can go here/)
    // the man it jumps is marked as the one it takes
    expect(square(overName(10, 17)).getAttribute('aria-label')).toMatch(/being taken/)
    // another man of the top side's, or an empty square, is no move at all
    expect(square(drName(1)).getAttribute('aria-label')).toMatch(/man$/)
    const empty = buttons().find((b) => /: empty$/.test(b.getAttribute('aria-label') ?? ''))!
    await press(square(drName(1)))
    await press(empty)
    expect(net.sends).toEqual([])
    expect(square(drName(10)).getAttribute('aria-label')).toMatch(/picked: the only move/)
    await press(square(drName(10)))
    wentOnTap(rules, [10, 17])
  })

  it('Draughts: a forced double take goes whole from the landing in the middle of it', async () => {
    const rules = MATCH_TOYS.draughts.rulesFor({})!
    await open(DraughtsDemo, 'draughts', {}, rules.decode(DRAUGHTS_FORCED_JUMPS))
    // 21 over a man to 14, over another to 7: both landings lit, both men marked
    expect(square(drName(21)).getAttribute('aria-label')).toMatch(/picked: the only move/)
    for (const at of [14, 7])
      expect(square(drName(at)).getAttribute('aria-label')).toMatch(/can go here/)
    for (const [a, b] of [
      [21, 14],
      [14, 7],
    ])
      expect(square(overName(a, b)).getAttribute('aria-label')).toMatch(/being taken/)
    await press(square(drName(14)))
    wentOnTap(rules, [21, 14, 7])
  })

  it('Draughts: Bo’s only move is not picked on Ann’s screen, and a tap there sends nothing', async () => {
    const rules = MATCH_TOYS.draughts.rulesFor({})!
    // the top side to take, and Ann plays the bottom, looking on
    await open(DraughtsDemo, 'draughts', {}, rules.decode(DRAUGHTS_FORCED), 0, { watching: true })
    expect(square(drName(10)).getAttribute('aria-label')).not.toMatch(/picked/)
    expect(screen.queryByText(/One move only/)).toBeNull()
    await press(square(drName(10)))
    await press(square(drName(17)))
    expect(net.sends).toEqual([])
  })

  it('Draughts: one tap on the last landing sends the take too', async () => {
    const rules = MATCH_TOYS.draughts.rulesFor({})!
    await open(DraughtsDemo, 'draughts', {}, rules.decode(DRAUGHTS_FORCED), 1)
    await press(square(drName(17)))
    wentOnTap(rules, [10, 17])
  })

  it('Chess alone: the same preselect against the computer, and the tap plays it', async () => {
    // a2a3 e7e6 f2f3 Qh4+: White's only move is g3 (found by searching four plies)
    net.chessReplies = ['e7e6', 'd8h4']
    location.hash = '#lab?demo=chess'
    render(<ChessDemo />)
    const reply = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, 200))
      })
    await press(square('a2'))
    await press(square('a3'))
    await reply()
    await press(square('f2'))
    await press(square('f3'))
    await reply()
    expect(square('h4').getAttribute('aria-label')).toMatch(/black queen/)
    expect(square('g2').getAttribute('aria-label')).toMatch(/picked: the only move/)
    expect(square('g3').getAttribute('aria-label')).toMatch(/can move here/)
    expect(screen.getByText(/One move only, picked for you/)).toBeTruthy()
    await press(square('g3'))
    expect(square('g3').getAttribute('aria-label')).toMatch(/white pawn/)
    expect(net.sends).toEqual([])
  })

  it('Draughts alone, two players: the same preselect, and the tap plays it', async () => {
    location.hash = '#lab?demo=draughts'
    render(<DraughtsDemo />)
    await press(screen.getByRole('button', { name: 'Two players' }))
    for (const [a, b] of DRAUGHTS_FORCED.moves) {
      await press(square(drName(a)))
      await press(square(drName(b)))
    }
    expect(square(drName(10)).getAttribute('aria-label')).toMatch(/picked/)
    expect(square(drName(17)).getAttribute('aria-label')).toMatch(/can go here/)
    await press(square(drName(10)))
    // the take is played on the board: the man is on 17 and the one it jumped is gone
    expect(square(drName(17)).getAttribute('aria-label')).not.toMatch(/: empty/)
    expect(square(drName(10)).getAttribute('aria-label')).toMatch(/: empty/)
    expect(net.sends).toEqual([])
  })

  it('Chess at a call’s table: the same preselect, and one tap sends it through the call', async () => {
    // Bo White, Ann Black: 1. e4 f5 2. Qh5+, and g6 is Ann's only move
    const t = callTable(chessRules, 'chess')
    t.by('bo', { t: 'sit', seat: 0 })
    t.by('ann', { t: 'sit', seat: 1 })
    t.by('bo', { t: 'move', move: 'e2e4' })
    t.by('ann', { t: 'move', move: 'f7f5' })
    t.by('bo', { t: 'move', move: 'd1h5' })
    location.hash = '#lab?demo=chess'
    render(<ChessDemo />)
    await press(screen.getByRole('button', { name: '👥 With the call' }))
    expect(square('g7').getAttribute('aria-label')).toMatch(/picked: the only move/)
    expect(net.acted).toEqual([])
    await press(square('g6'))
    expect(net.acted).toEqual([{ t: 'move', move: 'g7g6' }])
    expect(net.sends).toEqual([])
  })

  it('Draughts at a call’s table: the same preselect, and one tap sends the take through the call', async () => {
    // Bo the bottom, Ann the top: the fixture's five moves, and the take is Ann's only move
    const t = callTable(draughtsRules, 'draughts')
    t.by('bo', { t: 'sit', seat: 0 })
    t.by('ann', { t: 'sit', seat: 1 })
    DRAUGHTS_FORCED.moves.forEach((m, k) => t.by(k % 2 ? 'ann' : 'bo', { t: 'move', move: m }))
    location.hash = '#lab?demo=draughts'
    render(<DraughtsDemo />)
    await press(screen.getByRole('button', { name: '👥 With the call' }))
    expect(square(drName(10)).getAttribute('aria-label')).toMatch(/picked: the only move/)
    expect(net.acted).toEqual([])
    await press(square(drName(17)))
    expect(net.acted).toEqual([{ t: 'move', move: [10, 17] }])
    expect(net.sends).toEqual([])
  })
})

describe('the card toys already sent on the act, and still do, once', () => {
  it('Crazy eights: a card that goes, or the draw when none does, is one call', async () => {
    const rules = MATCH_TOYS.eights.rulesFor({})!
    let seed = 11
    const random = vi
      .spyOn(Math, 'random')
      .mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647)
    const server = rules.hidden!.accept(rules.fresh('versus'), undefined, 'versus')!
    random.mockRestore()
    const you = rules.turn(server) as Seat
    net.hidden = { hand: server.hands[you], drew: null }
    await open(EightsDemo, 'eights', {}, rules.decode(rules.encode(server)), you)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    const goes = within(screen.getByRole('group', { name: 'Your hand' }))
      .getAllByRole('button')
      .find((b) => !(b as HTMLButtonElement).disabled && !/eight/i.test(b.textContent ?? ''))
    await press(goes ?? screen.getByRole('button', { name: /^Draw one from the stock/ }))
    expect(net.sends).toHaveLength(1)
    expect(sendLeft()).toBe(false)
  })
})

/**
 * ⚠️ A PRESS THAT GOES AWAY UNDER THE FOCUS MUST LEAVE IT IN THE MATCH (Evan's bug (a), 10 Dec).
 * Every match toy draws MatchBar first and its board after it, and once a move has gone the board
 * is no longer the player's to press. So focusRescue.ts's "the next usable control, forward then
 * back" went back up the page into the bar and took its last control: "← Back to playing alone"
 * from 700 px, where the chat floats outside the toy, and at 375, where the chat sits in the bar,
 * the chat's field. The next Enter left the match, or the next move key was typed into the chat —
 * measured in Chromium for these seven toys and for Send (docs/2026-11-30-lab-send-on-tap.md).
 *
 * The rescue is mounted as GpuLab mounts it, round a `.lab-toy` wrapper and not round the page,
 * because which chat it can reach is the point: floating, the chat is portalled out of the toy.
 */
describe('a press that goes away under the focus leaves it in the match', () => {
  /** the toy inside the Lab's own wrapper, watched as GpuLab watches it */
  const inLab = (Toy: ComponentType) =>
    function Watched() {
      const stop = useRef<(() => void) | null>(null)
      const watch = useCallback((el: HTMLDivElement | null) => {
        stop.current?.()
        stop.current = el ? rescueFocus(el) : null
      }, [])
      return (
        <div className="lab-toy" ref={watch}>
          <Toy />
        </div>
      )
    }
  /** where the focus is, said the way the bug is: the page, the chat, the bar, its line, the toy */
  const where = () => {
    const at = document.activeElement as HTMLElement | null
    if (!at || at === document.body) return 'the page'
    if (at.closest('.lab-chat')) return `the chat: ${at.getAttribute('aria-label') ?? at.tagName}`
    if (at.matches('.match-bar .mc-line')) return `the line: ${at.textContent}`
    if (at.closest('.match-bar')) return `the bar: ${at.textContent}`
    if (!at.closest('.lab-toy')) return `outside the toy: ${at.tagName}`
    return `the toy: ${at.getAttribute('aria-label') ?? at.textContent}`
  }
  /** the phone's width, where the chat is in the bar rather than floating, for this case only */
  const narrow = () => {
    const w = window as unknown as { happyDOM: { setViewport: (v: object) => void } }
    w.happyDOM.setViewport({ width: 375, height: 812 })
    onTestFinished(() => w.happyDOM.setViewport({ width: 1024, height: 768 }))
    expect(matchMedia('(min-width: 700px)').matches).toBe(false)
  }

  const shadowbox = () => <ShadowboxDemo running setRunning={() => {}} onAdapter={() => {}} />
  const sixes = () =>
    MATCH_TOYS.yacht.rulesFor({})!.decode({
      log: [
        [1, 1, 2, 3, 4],
        [9, 0],
        [2, 2, 3, 4, 5],
        [9, 1],
        [6, 6, 1, 2, 3],
      ],
    })
  const tenThousand = () =>
    MATCH_TOYS.dice.rulesFor({})!.decode({
      log: [
        [5, 2, 2, 3, 4, 6],
        [0, 0, 0],
        [1, 2, 3, 4, 6],
      ],
    })
  const button = (name: string | RegExp) => screen.getByRole('button', { name })
  const sb = MATCH_TOYS.shadowbox.rulesFor({ rounds: 1 })!
  const boxOf = (stacks: [number, number, number][], show: [boolean, boolean, boolean]) => {
    const build = emptyBuild()
    for (const [x, z, h] of stacks) build[at(x, z)] = h
    return clueOf({ build, show: { front: show[0], side: show[1], top: show[2] } })
  }
  const boxA = boxOf(
    [
      [1, 1, 2],
      [3, 2, 1],
    ],
    [true, true, false],
  )
  const boxB = boxOf([[2, 0, 3]], [true, false, true])
  const rebuild = async (clue: typeof boxA) => {
    const target = standIn(clue)
    for (let i = 0; i < target.length; i++)
      for (let h = 0; h < target[i]; h++)
        await press(square(`Column ${(i % 5) + 1}, row ${Math.floor(i / 5) + 1} from the front`))
  }

  /**
   * each self-disabling press, staged by the toy's own rules: its name, where the focus should go,
   * and what to do before the press, returning the control pressed. Where it goes is in the toy
   * while anything there is left to press (Backgammon's look, Shadow box's own grid, which takes
   * its keys), else the status line, which says the move is on its way and where Enter does nothing
   */
  const PRESSES: [string, string, () => Promise<HTMLElement>][] = [
    [
      'Ten thousand: Keep and bank',
      'the line: Sending your move…',
      async () => {
        await open(inLab(DiceDemo), 'dice', {}, tenThousand())
        await press(button('Die showing 1'))
        return button(/^Keep and bank 150/)
      },
    ],
    [
      'Ten thousand: Keep and roll',
      'the line: Sending your move…',
      async () => {
        await open(inLab(DiceDemo), 'dice', {}, tenThousand())
        await press(button('Die showing 1'))
        return button(/^Keep and roll 4/)
      },
    ],
    [
      'Yacht: a box',
      'the line: Sending your move…',
      async () => {
        await open(inLab(YachtDemo), 'yacht', {}, sixes())
        return button('Score 12 in sixes')
      },
    ],
    [
      'Yacht: Roll again',
      'the line: Sending your move…',
      async () => {
        await open(inLab(YachtDemo), 'yacht', {}, sixes())
        await press(button('Die 1 showing 6'))
        return button(/Roll again/)
      },
    ],
    [
      'Shut the box: the tile that makes the total',
      'the line: Sending your move…',
      async () => {
        await open(
          inLab(ShutDemo),
          'shut',
          {},
          MATCH_TOYS.shut.rulesFor({})!.decode({ log: [[3, 4]] }),
        )
        await press(button('4: up'))
        return button('3: up')
      },
    ],
    [
      'Shut the box: Roll two',
      'the line: Sending your move…',
      async () => {
        const log = [
          [6, 3],
          [0, 256],
          [4, 4],
          [0, 128],
          [5, 2],
          [0, 64],
          [9, 2],
          [6, 5],
          [0, 38],
        ]
        await open(inLab(ShutDemo), 'shut', {}, MATCH_TOYS.shut.rulesFor({})!.decode({ log }))
        return button(/Roll two/)
      },
    ],
    [
      'Rock, paper, scissors: a hand',
      'the line: Sending your move…',
      async () => {
        const rules = MATCH_TOYS.rps.rulesFor({ firstTo: 3 })!
        const g = rules.decode({
          rounds: [
            [0, 1],
            [2, 2],
          ],
          sealed: false,
        })
        await open(inLab(RpsDemo), 'rps', { firstTo: 3 }, g)
        return button(/scissors/i)
      },
    ],
    [
      'Codebreaker: the guess that hides your code',
      'the line: Sending your move…',
      async () => {
        const g = MATCH_TOYS.codebreaker
          .rulesFor({})!
          .decode({ placed: [false, true], guesses: [] })
        await open(inLab(CodebreakerDemo), 'codebreaker', {}, g)
        for (const c of ['red', 'blue', 'green', 'yellow'])
          await press(button(new RegExp(`^${c} \\(key`)))
        return button('🔒 Hide my code and guess')
      },
    ],
    [
      'Codebreaker: a later guess',
      'the line: Sending your move…',
      async () => {
        net.hidden = [5, 4, 3, 2]
        const g = MATCH_TOYS.codebreaker.rulesFor({})!.decode({
          placed: [true, true],
          guesses: [
            [0, 0, 1, 1, 0, 1],
            [3, 3, 4, 4, 1, 0],
          ],
        })
        await open(inLab(CodebreakerDemo), 'codebreaker', {}, g)
        for (const c of ['violet', 'orange', 'green', 'red'])
          await press(button(new RegExp(`^${c} \\(key`)))
        return button(/^Guess \(2 of 10\)/)
      },
    ],
    [
      'Sea battle: a later shot',
      'the line: Sending your move…',
      async () => {
        const g = MATCH_TOYS.seabattle.rulesFor({})!.decode({
          placed: [true, true],
          shots: [
            [0, 1],
            [0, 1],
          ],
        })
        await open(inLab(SeaBattleDemo), 'seabattle', {}, g)
        return within(screen.getByRole('grid', { name: /^Their sea/ })).getByRole('button', {
          name: /^C3,/,
        })
      },
    ],
    [
      'Shadow box: a round that hides a box',
      'the toy: Shadow box',
      async () => {
        const g = sb.decode(
          sb.encode({ rounds: 1, boxes: [[], [null]], clues: [[], [boxA]], rebuilds: [[], []] }),
        )
        await open(inLab(shadowbox), 'shadowbox', { rounds: 1 }, g)
        await rebuild(boxA)
        return button('✔ Play round 1 and hide this box')
      },
    ],
    [
      'Shadow box: a round alone',
      'the toy: Shadow box',
      async () => {
        const g = sb.decode(
          sb.encode({
            rounds: 1,
            boxes: [[null], [null]],
            clues: [[boxB], [boxA]],
            rebuilds: [[standIn(boxA)], []],
          }),
        )
        await open(inLab(shadowbox), 'shadowbox', { rounds: 1 }, g, 1)
        await rebuild(boxB)
        return button('✔ Play round 1')
      },
    ],
    [
      'Send: Backgammon’s Play this turn',
      'the toy: Walnut',
      async () => {
        const rules = MATCH_TOYS.backgammon.rulesFor({})!
        await open(inLab(BackgammonDemo), 'backgammon', {}, rules.decode(BACKGAMMON_OPENING))
        for (const n of [13, 7, 8, 7]) await press(square(`Point ${n}`))
        return button('Play this turn')
      },
    ],
    [
      'Send: Send again, after a send that never arrived',
      'the line: Sending your move…',
      async () => {
        net.answer = () => Promise.reject(new MatchError('The move could not be sent.'))
        await open(inLab(YachtDemo), 'yacht', {}, sixes())
        await press(button('Score 12 in sixes'))
        await settle()
        net.answer = null
        net.sends = []
        return button('Send again')
      },
    ],
  ]

  describe.each([
    ['at 1440, the chat floating', false],
    ['at 375, the chat in the bar', true],
  ] as const)('%s', (_, phone) => {
    it.each(PRESSES)('%s', async (_name, goesTo, stage) => {
      net.chat = true
      if (phone) narrow()
      const pressed = await stage()
      const hash = location.hash
      expect(hash).toMatch(/&match=m1$/)
      // the chat is where this width puts it: in the bar on a phone, floating out of the toy
      expect(!!document.querySelector('.match-bar .lab-chat')).toBe(phone)
      // by the keys: Enter or Space clicks the focused button (a click or a tap focuses it too)
      pressed.focus()
      expect(document.activeElement).toBe(pressed)
      await press(pressed)
      await settle()
      // it went once, and the press is gone from under the focus: the case the rescue is for
      expect(net.sends).toHaveLength(1)
      expect(
        !pressed.isConnected ||
          (pressed as HTMLButtonElement).disabled ||
          pressed.getAttribute('aria-disabled') === 'true',
      ).toBe(true)
      const first = where()
      // and the same key again
      await press(document.activeElement!)
      await settle()
      expect({
        first,
        hash: location.hash,
        sends: net.sends.length,
        bar: !!document.querySelector('.match-bar'),
      }).toEqual({ first: goesTo, hash, sends: 1, bar: true })
    })
  })

  /**
   * ⚠️ AND WHEN THE TURN COMES BACK, THE FOCUS GOES BACK TO THE BOARD (Evan, 11 Dec, overturning
   * #541's default 2). The rest on the line is a wait. The answer to Yacht's Roll again gives the
   * turn straight back, a friend's move gives it back later, and the focus stayed on the line,
   * where the next Enter does nothing. Now a rest the rescue made goes to the board's first usable
   * control then; one the person made stays, and so does any rest on the other player's turn.
   */
  describe.each([
    ['at 1440, the chat floating', false],
    ['at 375, the chat in the bar', true],
  ] as const)('when the turn comes back, %s', (_, phone) => {
    /** the match one move on, as lab-move makes it: the move, then the dice for whoever is next */
    const next = (move: unknown, by: Seat) => {
      const v = net.view as MatchView
      const rules = MATCH_TOYS[v.demo].rulesFor(v.settings)!
      let k = 0
      const rand = () => [0.05, 0.25, 0.45, 0.65, 0.85][k++ % 5]
      const g = rules.roll!(rules.apply(rules.decode(v.state), move, by), rand)
      net.view = { ...v, seq: v.seq + 1, turn: rules.turn(g), state: rules.encode(g) }
      return structuredClone(net.view)
    }
    /** lab-move holds its answer to the next send until the case lets it land */
    const server = () => {
      let land = () => {}
      net.answer = () =>
        new Promise((ok) => {
          const v = net.view as MatchView
          const move = MATCH_TOYS[v.demo].rulesFor(v.settings)!.readMove(net.sends.at(-1)![2])
          land = () => ok(next(move, v.you))
        })
      return async () => {
        land()
        await settle()
      }
    }
    /** Bo's move, arriving by a look as the nudge or the watch brings it: an open box scored */
    const boScores = async () => {
      const v = net.view as MatchView
      const rules = MATCH_TOYS.yacht.rulesFor({})!
      const g = rules.decode(v.state)
      next({ box: CATS.find((k) => rules.legal(g, { box: k }, 1)) }, 1)
      await act(async () => {
        window.dispatchEvent(new Event('online'))
        await new Promise((r) => setTimeout(r, 0))
      })
      await settle()
    }
    /** Yacht a few turns in, the first die kept, and Roll again pressed by the keys */
    const rollAgain = async () => {
      net.chat = true
      if (phone) narrow()
      const land = server()
      await open(inLab(YachtDemo), 'yacht', {}, sixes())
      await press(button('Die 1 showing 6'))
      const roll = button(/Roll again/)
      roll.focus()
      await press(roll)
      await settle()
      expect(where()).toBe('the line: Sending your move…')
      return land
    }
    const chatField = () => document.querySelector<HTMLElement>('.lab-chat input')!

    it('the answer to Roll again gives it back, and the next Enter presses the board', async () => {
      const land = await rollAgain()
      await land()
      expect(screen.getByText('Your move.')).toBeTruthy()
      // the board's first usable control: the die kept, its fellows rolled again
      expect(where()).toBe('the toy: Die 1 showing 6, kept')
      await press(document.activeElement!)
      await settle()
      expect({ at: where(), sends: net.sends.length }).toEqual({
        at: 'the toy: Die 1 showing 6',
        sends: 1,
      })
    })

    it('a friend’s move gives it back; their turn before it leaves the rest alone', async () => {
      net.chat = true
      if (phone) narrow()
      const land = server()
      await open(inLab(YachtDemo), 'yacht', {}, sixes())
      const box = button('Score 12 in sixes')
      box.focus()
      await press(box)
      await settle()
      await land()
      // Bo's turn now, and the board is not Ann's to press: the rest stays
      expect(where()).toMatch(/^the line: Bo’s move/)
      await boScores()
      expect(where()).toMatch(/^the toy: Die 1 showing \d/)
    })

    it('not from the chat, when the person went there while the move was on its way', async () => {
      const land = await rollAgain()
      chatField().focus()
      await land()
      expect(where()).toBe('the chat: Chat with Bo: your line')
    })

    it('not from the line, when the person put the focus back on it themselves', async () => {
      const land = await rollAgain()
      chatField().focus()
      document.querySelector<HTMLElement>('.match-bar .mc-line')!.focus()
      await land()
      expect(where()).toBe('the line: Your move.')
    })

    it('not from the line, when the person clicked it after a click on nothing', async () => {
      const land = await rollAgain()
      const line = document.querySelector<HTMLElement>('.match-bar .mc-line')!
      // the click on nothing: the focus on the page, and no focusin to say so
      line.blur()
      await settle()
      line.focus()
      await land()
      expect(where()).toBe('the line: Your move.')
    })
  })
})
