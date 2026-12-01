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
 * call's party channel is a wire to nowhere, since no case here is on a call.
 *
 * ⚠️ NO BOARD IS FRESH. Each view is a few moves in, made by the toy's own rules from the first
 * legal move each side has, so "the move that went" cannot be read off an opening position, and a
 * send at the wrong `seq` (every view is at 5) or for the wrong square fails.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MatchError, type MatchView } from '../lab/matches/cloud'
import { MatchSend } from '../lab/matches/MatchBar'
import type { LabMatch } from '../lab/matches/useLabMatch'
import { MATCH_TOYS } from '../lab/matches/games'
import type { Rules, Seat } from '../lab/social/room'
import { colOf, rowOf } from './draughts'
import { rescueFocus } from './focusRescue'
import { HOLES } from './halma'
import { PASS } from './goboard'
import { SWAP } from './hexRoom'
import { ArtilleryDemo } from './ArtilleryDemo'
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

const net = vi.hoisted(() => ({
  view: null as unknown,
  sends: [] as unknown[][],
  /** how lab-move answers the next send: never, unless a case says otherwise */
  answer: null as null | (() => Promise<unknown>),
}))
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
    ready: false,
    lines: [],
    send: () => {},
    busy: false,
    error: null,
    reload: () => {},
  }),
}))
vi.mock('../lab/matches/useSignedIn', () => ({ useSignedIn: () => true }))
vi.mock('../lab/matches/cloud', async (orig) => {
  const real = await orig<typeof import('../lab/matches/cloud')>()
  return {
    ...real,
    getMatch: async () => structuredClone(net.view),
    sendMove: (...a: unknown[]) => {
      net.sends.push(a)
      return net.answer ? net.answer() : new Promise(() => {})
    },
  }
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRules = Rules<any, any>
const SEQ = 5

/** a game a few moves in: each side plays the first of `cands` its rules allow, `plies` times */
function playedIn(rules: AnyRules, plies: number, cands: unknown[], g = rules.fresh('versus')) {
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

/** mount `Toy` on a match at seq 5, the viewer in seat `you` and to move */
async function open(
  Toy: ComponentType,
  demo: string,
  settings: Record<string, unknown>,
  g: unknown,
  you: Seat = 0,
) {
  const rules = MATCH_TOYS[demo].rulesFor(settings)!
  expect(rules.turn(g)).toBe(you)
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
    turn: you,
    turnSince: null,
    canClaim: false,
    result: null,
    rematchOf: null,
    updatedAt: '2026-11-30T00:00:00Z',
    state: rules.encode(g),
  } satisfies MatchView
  location.hash = `#lab?demo=${demo}&match=m1`
  render(<Toy />)
  await screen.findByText('Your move.')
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

/** what went to lab-move, read the way the server reads it */
const sent = (rules: AnyRules) =>
  net.sends.map(([id, at, m]) => [id, at, JSON.stringify(rules.readMove(m))])
const wire = (rules: AnyRules, m: unknown) => [['m1', SEQ, JSON.stringify(rules.readMove(m))]]
/** is there a Send of any kind to press: the corner after the board, or a button saying Send */
const sendLeft = () =>
  !!document.querySelector('.match-send') ||
  screen.queryAllByRole('button').some((b) => /^(Send|Take the shot)/.test(b.textContent ?? ''))
/** every button on the page, a board's own included (Go's and Chess's points are gridcells) */
const buttons = () => [...document.querySelectorAll('button')]
/** a board button, by the name the toy gives its square */
const square = (name: string) => {
  const b = buttons().find((x) => (x.getAttribute('aria-label') ?? '').split(':')[0] === name)
  if (!b) throw new Error(`no square named ${name}`)
  return b
}
const press = (el: Element) => act(() => void fireEvent.click(el))
const key = (el: Element, k: string) => act(() => void fireEvent.keyDown(el, { key: k }))

/** after the act: it went once, as this move, and nothing is left to send */
const wentOnTap = (rules: AnyRules, m: unknown) => {
  expect(sendLeft()).toBe(false)
  expect(sent(rules)).toEqual(wire(rules, m))
  expect(screen.getByText('Sending your move…')).toBeTruthy()
}

beforeEach(() => {
  net.view = null
  net.sends = []
  net.answer = null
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

    /**
     * ⚠️ THE MATCH CAN TAKE THE QUESTION AWAY WHILE KEEP PLAYING HOLDS THE FOCUS. The friend
     * resigns or claims the time, Keep playing goes, and "Pass" comes back disabled, so a hint
     * naming only Pass… found nothing usable and the rescue waited for it: measured on the first
     * version of this hint, the focus sat on the page (BODY) in happy-dom and in Chromium, with no
     * ring and Enter or Space doing nothing, while ↻ Rematch and Copy link were there to be had.
     */
    describe('the match ends while Keep playing has the focus', () => {
      /** the look that brings the end, as it brings a friend's move */
      const ends = async (how: 'resigned' | 'timeout') => {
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
        expect(
          screen.getByText(how === 'resigned' ? /Bo resigned/ : /Bo claimed the win/),
        ).toBeTruthy()
      }
      /** where the focus is, by name: BODY when it is on nothing */
      const focused = () => {
        const at = document.activeElement as HTMLElement | null
        return !at || at === document.body
          ? 'BODY'
          : (at.getAttribute('aria-label') ?? at.textContent)
      }
      /** a key can use it: an enabled button on the page, and not a point on a board that is over */
      const usable = () => {
        const at = document.activeElement as HTMLButtonElement | null
        return (
          !!at &&
          at !== document.body &&
          at.isConnected &&
          at.tagName === 'BUTTON' &&
          !at.disabled &&
          at.getAttribute('role') !== 'gridcell'
        )
      }
      /** Pass… pressed, from the keyboard (it held the focus) or not, and the question open */
      const asked = async (byKeys: boolean) => {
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

      it.each([
        ['resigns', 'resigned'],
        ['claims the win on time', 'timeout'],
      ] as const)(
        'after Enter on Pass… parked it there, Bo %s: the focus goes to a control',
        async (_, how) => {
          await asked(true)
          // the rescue moved the focus from Pass… to Keep playing, as the fix for two presses does
          expect(focused()).toBe('Keep playing')
          await ends(how)
          expect(screen.queryByRole('button', { name: 'Keep playing' })).toBeNull()
          expect(focused()).not.toBe('BODY')
          expect(usable()).toBe(true)
          expect(net.sends).toEqual([])
        },
      )

      it('Keep playing focused by hand, then Bo resigns: the focus goes to a control', async () => {
        await asked(false)
        screen.getByRole('button', { name: 'Keep playing' }).focus()
        expect(focused()).toBe('Keep playing')
        await ends('resigned')
        expect(focused()).not.toBe('BODY')
        expect(usable()).toBe(true)
        expect(net.sends).toEqual([])
      })
    })

    it('an ordinary pass hands the focus on to a control, as before: no hint that waits for nothing', async () => {
      const rules = MATCH_TOYS.go.rulesFor({})!
      await open(GoDemo, 'go', {}, rules.decode({ moves: [40, 41, 30, 31] }))
      const pass = screen.getByRole('button', { name: 'Pass' })
      pass.focus()
      await press(pass)
      wentOnTap(rules, PASS)
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0))
      })
      const at = document.activeElement as HTMLButtonElement | null
      expect(at && at !== document.body && at.isConnected && !at.disabled).toBe(true)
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

  it('Draughts: a take', async () => {
    const rules = MATCH_TOYS.draughts.rulesFor({})!
    // seat 1's one move is the take 10 to 17 (docs/2026-11-30-lab-send-on-tap.md)
    const g = rules.decode({
      moves: [
        [21, 16],
        [9, 14],
        [24, 21],
        [14, 17],
        [21, 14],
      ],
    })
    await open(DraughtsDemo, 'draughts', {}, g, 1)
    const name = (i: number) => `${'abcdefgh'[colOf(i)]}${8 - rowOf(i)}`
    await press(square(name(10)))
    expect(net.sends).toEqual([])
    await press(square(name(17)))
    wentOnTap(rules, [10, 17])
  })
})

describe('Fences: a step on the tap, a fence by touch on the second tap', () => {
  const settings = { size: 9 }
  /** each side steps forward once: seat 0 from e1 to e2, seat 1 from e9 to e8 */
  const twoSteps = (rules: AnyRules) =>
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
    const take = screen.getByRole('button', { name: 'Take the shot' })
    expect(screen.getByRole('button', { name: 'Aim again' })).toBeTruthy()
    await press(take)
    expect(net.sends).toHaveLength(1)
  })

  it('Artillery: Fire still proposes the shot until 3B', async () => {
    const rules = MATCH_TOYS.artillery.rulesFor({})!
    await open(ArtilleryDemo, 'artillery', {}, rules.fresh('versus'))
    await press(screen.getByRole('button', { name: /Fire/ }))
    expect(net.sends).toEqual([])
    expect(screen.getByRole('button', { name: 'Send move' })).toBeTruthy()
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

  it('is empty when nothing is chosen and nothing failed: a tap toy shows no bar at all', () => {
    const { container } = render(
      <MatchSend lm={kept({ hasPending: false, sendError: null, sending: true })} />,
    )
    expect(container.innerHTML).toBe('')
  })
})
