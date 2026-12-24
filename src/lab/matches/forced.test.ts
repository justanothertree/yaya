/**
 * forced.ts, asked about turns whose answer can be checked by hand: a box of tiles and a total, a
 * chess position everybody knows, and the fixtures the toys' own tests send a forced move from.
 *
 * ⚠️ THE ANSWERS ARE WRITTEN FROM THE GAME, NOT FROM THE CODE. "All tiles up, 3 to shut" has two
 * ways — the 3, or the 1 and the 2 — whatever `ways` says; Qh5+ after 1. e4 f5 leaves Black g6 and
 * nothing else, because f7 is on the queen's diagonal. And zero ways is not one: a box that cannot
 * make 12 from a 1 and a 2 is a turn that is over, not a move to send.
 */
import { describe, expect, it } from 'vitest'
import { BAR, startPos, type Pos } from '../../gpu/backgammon'
import { backgammonRules } from '../../gpu/backgammonRoom'
import { moves as chessMoves } from '../../gpu/chess'
import { chessRules, uci } from '../../gpu/chessRoom'
import { moves as draughtsMoves } from '../../gpu/draughts'
import { draughtsRules } from '../../gpu/draughtsRoom'
import { onlyCombo, onlyEnd, onlyOne } from './forced'
import {
  BACKGAMMON_FORCED,
  BACKGAMMON_FORCED_POINTS,
  BACKGAMMON_OPENING,
  CHESS_FORCED,
  DRAUGHTS_FORCED,
  DRAUGHTS_FORCED_JUMPS,
} from './forcedFixtures'

describe('onlyOne', () => {
  it('is the one move of a turn that has one', () => {
    expect(onlyOne(['g7g6'])).toBe('g7g6')
  })
  it('is null for no moves: zero is not one', () => {
    expect(onlyOne([])).toBeNull()
  })
  it('is null for two moves, never the first of them', () => {
    expect(onlyOne(['a', 'b'])).toBeNull()
  })
})

describe('onlyCombo (Shut the box)', () => {
  const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9]
  it('all nine up, 2 to shut: the 2 alone (1 and 1 is not two tiles)', () => {
    expect(onlyCombo(ALL, 2)).toEqual([2])
  })
  it('all nine up, 3 to shut: the 3, or the 1 and the 2 — a choice, so null', () => {
    expect(onlyCombo(ALL, 3)).toBeNull()
  })
  it('the 4 and the 5 up, 9 to shut: both of them', () => {
    expect(onlyCombo([4, 5], 9)).toEqual([4, 5])
  })
  it('the 1 and the 2 up, 12 to shut: no way at all, so null', () => {
    expect(onlyCombo([1, 2], 12)).toBeNull()
  })
  it('the order the tiles are named in does not matter, and the answer is in the box’s order', () => {
    expect(onlyCombo([9, 5, 4], 9)).toBeNull()
    expect(onlyCombo([7, 3, 1], 10)).toEqual([3, 7])
  })
})

describe('onlyEnd (Backgammon)', () => {
  it('the seed-5 roll: 6-4 with two on the bar has one way to end, both checkers in', () => {
    const g = backgammonRules.decode(BACKGAMMON_FORCED)!
    expect(g.turn).toBe(1)
    expect(g.dice).toEqual([6, 4])
    expect(g.pos.bar[1]).toBe(2)
    const play = onlyEnd(g.pos, 1, g.dice!)!
    expect(play).not.toBeNull()
    // side 1 enters on 24 - die: the 6 to point index 18, the 4 to index 20
    expect(play.steps.map((s) => [s.from, s.to]).sort()).toEqual([
      [BAR, 18],
      [BAR, 20],
    ])
    // and it is a turn the server takes, in either order
    expect(
      backgammonRules.legal(
        g,
        [
          [BAR, 18],
          [BAR, 20],
        ],
        0,
      ),
    ).toBe(true)
    expect(
      backgammonRules.legal(
        g,
        [
          [BAR, 20],
          [BAR, 18],
        ],
        0,
      ),
    ).toBe(true)
  })
  it('an opening 6-1 has many ways to play: null', () => {
    const g = backgammonRules.decode(BACKGAMMON_OPENING)!
    expect(g.dice).toEqual([6, 1])
    expect(onlyEnd(g.pos, 1, [6, 1])).toBeNull()
  })
  it('a roll that cannot move at all is not forced: the server passes it, there is nothing to tap', () => {
    // side 1 on the bar against a closed board: every entry point (18 to 23) held by two of side 2
    const p: Pos = startPos()
    const board = Array(24).fill(0)
    for (let i = 18; i < 24; i++) board[i] = -2
    board[5] = 14
    const closed: Pos = { ...p, board, bar: [0, 1, 3], off: [0, 0, 0] }
    expect(onlyEnd(closed, 1, [3, 5])).toBeNull()
  })
})

describe('the fixtures the toys send a forced move from', () => {
  it('Chess after 1. e4 f5 2. Qh5+: Black’s only move is g7g6', () => {
    const g = chessRules.decode(CHESS_FORCED)!
    const pos = g.turns[g.turns.length - 1].pos
    expect(pos.turn).toBe('b')
    expect(chessMoves(pos).map(uci)).toEqual(['g7g6'])
    expect(uci(onlyOne(chessMoves(pos))!)).toBe('g7g6')
  })
  it('Chess from the start has twenty moves: nothing forced', () => {
    const g = chessRules.decode({ moves: [] })!
    expect(onlyOne(chessMoves(g.turns[0].pos))).toBeNull()
  })
  it('Draughts: the top side’s only move is the take from 10 to 17', () => {
    const g = draughtsRules.decode(DRAUGHTS_FORCED)!
    expect(g.g.turn).toBe(2)
    expect(draughtsMoves(g.g).map((m) => m.path)).toEqual([[10, 17]])
    expect(onlyOne(draughtsMoves(g.g))!.taken).toHaveLength(1)
  })
  it('Draughts: the bottom side’s only move is the double take 21 to 14 to 7', () => {
    const g = draughtsRules.decode(DRAUGHTS_FORCED_JUMPS)!
    expect(g.g.turn).toBe(1)
    expect(draughtsMoves(g.g).map((m) => m.path)).toEqual([[21, 14, 7]])
    // two men taken, one for each jump
    expect(onlyOne(draughtsMoves(g.g))!.taken).toHaveLength(2)
  })
  it('Backgammon, seed 50: a 5-6 with one end, played from two points and not the bar', () => {
    const g = backgammonRules.decode(BACKGAMMON_FORCED_POINTS)!
    expect(g.turn).toBe(1)
    expect(g.dice).toEqual([5, 6])
    expect(g.pos.bar[1]).toBe(0)
    const play = onlyEnd(g.pos, 1, g.dice!)!
    // Point 23 to Point 18, and Point 9 to Point 3, as the player counts them
    expect(play.steps.map((s) => [s.from, s.to]).sort((a, b) => a[0] - b[0])).toEqual([
      [8, 2],
      [22, 17],
    ])
    expect(
      backgammonRules.legal(
        g,
        [
          [22, 17],
          [8, 2],
        ],
        0,
      ),
    ).toBe(true)
  })
})
