import { LEVELS as CHESS_LEVELS } from '../../gpu/chess'
import { chessRules } from '../../gpu/chessRoom'
import { LEVELS as REVERSI_LEVELS, SIZES } from '../../gpu/reversi'
import { reversiRules } from '../../gpu/reversiRoom'
import { LEVELS as POOL_LEVELS } from '../../gpu/pool'
import { poolRules } from '../../gpu/poolRoom'
import { LEVELS as GOMOKU_LEVELS, SIZES as GOMOKU_SIZES } from '../../gpu/gomoku'
import { gomokuRules } from '../../gpu/gomokuRoom'
import { LEVELS as DRAUGHTS_LEVELS } from '../../gpu/draughts'
import { draughtsRules } from '../../gpu/draughtsRoom'
import { LEVELS as DOTS_LEVELS, SIZES as DOTS_SIZES } from '../../gpu/dots'
import { dotsRules } from '../../gpu/dotsRoom'
import { LEVELS as FOUR_LEVELS } from '../../gpu/fourrow'
import { fourRowMatchRules, readFourSettings } from '../../gpu/fourrowRoom'
import { LEVELS as MANCALA_LEVELS } from '../../gpu/mancala'
import { mancalaRules, readMancalaSettings } from '../../gpu/mancalaRoom'
import { LEVELS as MORRIS_LEVELS } from '../../gpu/morris'
import { morrisRules } from '../../gpu/morrisRoom'
import { LEVELS as HEX_LEVELS, SIZES as HEX_SIZES } from '../../gpu/hex'
import { hexRules, readHexSettings } from '../../gpu/hexRoom'
import { LEVELS as ULTIMATE_LEVELS } from '../../gpu/ultimate'
import { ultimateRules } from '../../gpu/ultimateRoom'
import { LEVELS as BREAKTHROUGH_LEVELS, SIZES as BREAKTHROUGH_SIZES } from '../../gpu/breakthrough'
import { breakthroughRules, readBreakthroughSize } from '../../gpu/breakthroughRoom'
import { LEVELS as FENCES_LEVELS, SIZES as FENCES_SIZES } from '../../gpu/fences'
import { fencesRules, readFencesSize } from '../../gpu/fencesRoom'
import { LEVELS as HALMA_LEVELS } from '../../gpu/halma'
import { halmaRules } from '../../gpu/halmaRoom'
import { LEVELS as GO_LEVELS } from '../../gpu/goboard'
import { goRules } from '../../gpu/goRoom'
import { LEVELS as FOX_LEVELS } from '../../gpu/fox'
import { foxMatchRules, foxSideOf, readFoxSide } from '../../gpu/foxRoom'
import { LEVELS as CUBE_LEVELS } from '../../gpu/cube'
import { cubeRules } from '../../gpu/cubeRoom'
import { LEVELS as ARTILLERY_LEVELS } from '../../gpu/artillery'
import { artilleryRules } from '../../gpu/artilleryRoom'
import { LEVELS as BOWLING_LEVELS } from '../../gpu/bowling'
import { bowlingRules } from '../../gpu/bowlingRoom'
import { LEVELS as CURLING_LEVELS } from '../../gpu/curling'
import { curlingMatchRules } from '../../gpu/curlingRoom'
import { LEVELS as PUTT_LEVELS } from '../../gpu/putt'
import { puttRules } from '../../gpu/puttRoom'
import { LEVELS as DARTS_LEVELS } from '../../gpu/darts'
import { dartsMatchRules } from '../../gpu/dartsRoom'
import { LEVELS as BACKGAMMON_LEVELS } from '../../gpu/backgammon'
import { backgammonRules } from '../../gpu/backgammonRoom'
import { LEVELS as SEA_LEVELS, SIZES as SEA_SIZES } from '../../gpu/seabattle'
import { readSeaSettings, seaRules } from '../../gpu/seabattleRoom'
import { LEVELS as DICE_LEVELS, diceRules } from '../../gpu/diceRoom'
import { LEVELS as YACHT_LEVELS } from '../../gpu/yacht'
import { yachtRules } from '../../gpu/yachtRoom'
import { LEVELS as SHUT_LEVELS } from '../../gpu/shut'
import { shutRules } from '../../gpu/shutRoom'
import { codeRules, readCodeSettings } from '../../gpu/codebreakerRoom'
import { boxRules, readBoxSettings } from '../../gpu/shadowboxRoom'
import { readRpsSettings, rpsRules } from '../../gpu/rpsRoom'
import { ginRules, readGinSettings } from '../../gpu/ginRoom'
import { cribRules } from '../../gpu/cribbageRoom'
import { dominoRules, readDominoSettings } from '../../gpu/dominoesRoom'
import { heartsRules, readHeartsSettings } from '../../gpu/heartsRoom'
import { readSpadesSettings, spadesRules } from '../../gpu/spadesRoom'
import { eightsRules, readEightsSettings } from '../../gpu/eightsRoom'
import { liarsRules, readLiarsSettings } from '../../gpu/liarsRoom'
import { holdemRules } from '../../gpu/holdemRoom'
import { duelRules, readDuelSettings } from '../../gpu/lampsDuel'
import { readTwentyOneSettings, twentyOneRules } from '../../gpu/twentyoneDuel'
import type { Mode, Rules, Seat } from '../social/room'
import { MATCH_NAMES } from './names'

/**
 * The toys a match by turns can be played on, as the browser needs them: a name for the bell and
 * the list, the levels and sizes a challenge may ask for, and the toy's own `Rules` for a match's
 * settings — the same objects the call rooms play on and `lab-move` checks every move with.
 *
 * ⚠️ THREE LISTS MUST AGREE: this one, `GAMES` in supabase/functions/lab-move/core.ts (what the
 * server can play) and `lab_match_playable` in the matches migration (what may be challenged).
 * games.test.ts compares this one with the server's, settings and all, so a toy added to one and
 * not the other fails `npm run test` — the server's own test already compares it with the SQL.
 *
 * Kept apart from the server's list rather than imported from it, because that file is bundled
 * for Deno and re-deployed by hand: a change made here for the browser must never quietly become a
 * change to what is deployed.
 */
/**
 * What one move of a toy's turn is, in a match by turns: what `useLabMatch.play` does with it.
 *
 * - `tap`: the act that completes the move sends it — a point, a pit, the landing that finishes a
 *   path, the press that names it. The live call table already sends on that act; a second press
 *   for Send was a confirm protecting nothing.
 * - `confirm`: the move is chosen, shown, and waits for Send, with Undo beside it. Kept only where
 *   the confirm really protects something, and every one says what in `why`.
 * - `perform`: the move is performed live and sent the moment it is one, and never undone: by the
 *   time it is a move the player has watched it happen, and a take-back would let it be performed
 *   again until it came out well.
 *
 * ⚠️ REQUIRED, ON PURPOSE: `npm run typecheck` refuses a new toy without a row, and a confirm or a
 * performance without the reason for it.
 */
export type MatchTurn = { sends: 'tap' } | { sends: 'confirm' | 'perform'; why: string }

const TAP: MatchTurn = { sends: 'tap' }

export type MatchToy = {
  name: string
  /** what one move is, and so whether it goes on the act or waits for Send (MatchTurn) */
  turn: MatchTurn
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rulesFor: (settings: Record<string, unknown>) => Rules<any, any> | null
  /** what Together may ask the computer to play at, easiest first */
  levels: readonly string[]
  /** board sizes, where the toy has them */
  sizes?: readonly number[]
  /**
   * The settings a rematch is challenged on, by whoever asks for it (they become the challenger,
   * seat 0), where they are not simply the same again: Fox and geese swaps the sides.
   */
  rematch?: (m: {
    you: Seat
    mode: Mode
    settings: Record<string, unknown>
  }) => Record<string, unknown>
}

export const MATCH_TOYS: Record<string, MatchToy> = {
  reversi: {
    name: MATCH_NAMES.reversi,
    turn: TAP,
    rulesFor: (s) => {
      const size = s.size ?? 8
      return (SIZES as readonly unknown[]).includes(size) ? reversiRules(size as number) : null
    },
    levels: REVERSI_LEVELS,
    sizes: SIZES,
  },
  chess: {
    name: MATCH_NAMES.chess,
    // the square that completes the move, or the press in the promotion picker
    turn: TAP,
    rulesFor: () => chessRules,
    levels: CHESS_LEVELS,
  },
  pool: {
    name: MATCH_NAMES.pool,
    turn: {
      sends: 'confirm',
      why: 'a drag of about 3 px takes the shot, on a table that does not scroll, and one shot can lose the match (the 8 potted early, or a scratch on it): Take the shot / Aim again stays, for good',
    },
    rulesFor: () => poolRules,
    levels: POOL_LEVELS,
  },
  gomoku: {
    name: MATCH_NAMES.gomoku,
    turn: TAP,
    rulesFor: (s) => {
      const size = s.size ?? 13
      return (GOMOKU_SIZES as readonly unknown[]).includes(size)
        ? gomokuRules(size as number)
        : null
    },
    levels: GOMOKU_LEVELS,
    sizes: GOMOKU_SIZES,
  },
  draughts: {
    name: MATCH_NAMES.draughts,
    // the landing that makes the path whole
    turn: TAP,
    rulesFor: () => draughtsRules,
    levels: DRAUGHTS_LEVELS,
  },
  dots: {
    name: MATCH_NAMES.dots,
    turn: TAP,
    rulesFor: (s) => {
      const size = s.size ?? 4
      return (DOTS_SIZES as readonly unknown[]).includes(size) ? dotsRules(size as number) : null
    },
    levels: DOTS_LEVELS,
    sizes: DOTS_SIZES,
  },
  fourrow: {
    name: MATCH_NAMES.fourrow,
    turn: TAP,
    rulesFor: (s) => {
      const read = readFourSettings(s)
      return read ? fourRowMatchRules(...read) : null
    },
    levels: FOUR_LEVELS,
  },
  mancala: {
    name: MATCH_NAMES.mancala,
    turn: TAP,
    rulesFor: (s) => {
      const read = readMancalaSettings(s)
      return read ? mancalaRules(read) : null
    },
    levels: MANCALA_LEVELS,
  },
  morris: {
    name: MATCH_NAMES.morris,
    // the point, or after a mill the man taken
    turn: TAP,
    rulesFor: () => morrisRules,
    levels: MORRIS_LEVELS,
  },
  hex: {
    name: MATCH_NAMES.hex,
    // a cell, or the Swap press
    turn: TAP,
    rulesFor: (s) => {
      const read = readHexSettings(s)
      return read ? hexRules(...read) : null
    },
    levels: HEX_LEVELS,
    sizes: HEX_SIZES,
  },
  ultimate: {
    name: MATCH_NAMES.ultimate,
    turn: TAP,
    rulesFor: () => ultimateRules,
    levels: ULTIMATE_LEVELS,
  },
  breakthrough: {
    name: MATCH_NAMES.breakthrough,
    turn: TAP,
    rulesFor: (s) => {
      const size = readBreakthroughSize(s)
      return size === null ? null : breakthroughRules(size)
    },
    levels: BREAKTHROUGH_LEVELS,
    sizes: BREAKTHROUGH_SIZES,
  },
  fences: {
    name: MATCH_NAMES.fences,
    // a step on the lit square; a fence by touch is still aimed, then tapped again to put down
    turn: TAP,
    rulesFor: (s) => {
      const size = readFencesSize(s)
      return size === null ? null : fencesRules(size)
    },
    levels: FENCES_LEVELS,
    sizes: FENCES_SIZES,
  },
  halma: { name: MATCH_NAMES.halma, turn: TAP, rulesFor: () => halmaRules, levels: HALMA_LEVELS },
  go: {
    name: MATCH_NAMES.go,
    // a point or a pass; the pass that ends the game asks once, in place (GoDemo)
    turn: TAP,
    rulesFor: () => goRules,
    levels: GO_LEVELS,
  },
  fox: {
    name: MATCH_NAMES.fox,
    turn: TAP,
    rulesFor: (s) => {
      const side = readFoxSide(s)
      return side ? foxMatchRules(side) : null
    },
    levels: FOX_LEVELS,
    // whoever asks for the rematch plays the side they did not play this time
    rematch: ({ you, mode, settings }) => {
      const mine = mode === 'versus' ? foxSideOf(settings, you) : null
      return mine ? { ...settings, side: mine === 'geese' ? 'fox' : 'geese' } : settings
    },
  },
  cube: { name: MATCH_NAMES.cube, turn: TAP, rulesFor: () => cubeRules, levels: CUBE_LEVELS },
  artillery: {
    name: MATCH_NAMES.artillery,
    turn: {
      sends: 'confirm',
      why: 'until 3B: 💥 Fire already names the whole shot, and 3B makes it send on the press',
    },
    rulesFor: () => artilleryRules,
    levels: ARTILLERY_LEVELS,
  },
  bowling: {
    name: MATCH_NAMES.bowling,
    turn: {
      sends: 'confirm',
      why: 'until 3B, which makes it a performance sent on release: Undo here lets a ball the line said would stray be bowled again on a fresh needle',
    },
    rulesFor: () => bowlingRules,
    levels: BOWLING_LEVELS,
  },
  curling: {
    name: MATCH_NAMES.curling,
    turn: {
      sends: 'perform',
      why: 'a throw is swept live while it slides and sent when its stone comes to rest: a take-back would let it be thrown again until it lay well',
    },
    rulesFor: () => curlingMatchRules,
    levels: CURLING_LEVELS,
  },
  putt: {
    name: MATCH_NAMES.putt,
    turn: {
      sends: 'confirm',
      why: 'until 3B, which makes it a performance sent on release, as the call table already does',
    },
    rulesFor: () => puttRules,
    levels: PUTT_LEVELS,
  },
  darts: {
    name: MATCH_NAMES.darts,
    turn: {
      sends: 'perform',
      why: 'a dart is thrown live and sent where it lands: a take-back would let it be thrown again until it scored well',
    },
    rulesFor: () => dartsMatchRules,
    levels: DARTS_LEVELS,
  },
  backgammon: {
    name: MATCH_NAMES.backgammon,
    turn: {
      sends: 'confirm',
      why: 'a turn is two to four steps built from four to eight taps on points 24 px wide, with steps taken back on the way: Play this turn sends the whole of it, for good. Only a roll with one way to play goes on its tap (`only`, wired in 3B)',
    },
    rulesFor: () => backgammonRules,
    levels: BACKGAMMON_LEVELS,
  },
  seabattle: {
    name: MATCH_NAMES.seabattle,
    turn: {
      sends: 'confirm',
      why: 'the first shot also fixes your fleet for the game, so it keeps its confirm for good; 3B sends every later shot on the tap',
    },
    rulesFor: (s) => {
      const set = readSeaSettings(s)
      return set === null ? null : seaRules(set)
    },
    levels: SEA_LEVELS,
    sizes: SEA_SIZES,
  },
  dice: {
    name: MATCH_NAMES.dice,
    turn: {
      sends: 'confirm',
      why: 'until 3B: Keep and roll and Keep and bank already name the move, and 3B sends them on the press',
    },
    rulesFor: () => diceRules,
    levels: DICE_LEVELS,
  },
  yacht: {
    name: MATCH_NAMES.yacht,
    turn: {
      sends: 'confirm',
      why: 'until 3B: Roll again and each score box name the move, and 3B sends them on the press, with a box that would score 0 asking once in place',
    },
    rulesFor: () => yachtRules,
    levels: YACHT_LEVELS,
  },
  shut: {
    name: MATCH_NAMES.shut,
    turn: {
      sends: 'confirm',
      why: 'until 3B: Roll two, Roll one and the tile that completes the total name the move, and 3B sends them on the press',
    },
    rulesFor: () => shutRules,
    levels: SHUT_LEVELS,
  },
  codebreaker: {
    name: MATCH_NAMES.codebreaker,
    turn: {
      sends: 'confirm',
      why: 'until 3B: Guess names the move, and on the turn that also hides your code 3B labels the press for that before it sends on it',
    },
    rulesFor: (s) => {
      const rules = readCodeSettings(s)
      return rules === null ? null : codeRules(rules)
    },
    levels: ['easy', 'fair', 'hard'],
  },
  shadowbox: {
    name: MATCH_NAMES.shadowbox,
    turn: {
      sends: 'confirm',
      why: 'until 3B: Play round names the move, and on a round that also hides a box 3B labels the press for that before it sends on it',
    },
    rulesFor: (s) => {
      const set = readBoxSettings(s)
      return set === null ? null : boxRules(set.rounds)
    },
    levels: ['easy', 'fair', 'hard'],
  },
  rps: {
    name: MATCH_NAMES.rps,
    turn: {
      sends: 'confirm',
      why: 'until 3B: a hand names the move, and 3B sends it on the press',
    },
    rulesFor: (s) => {
      const set = readRpsSettings(s)
      return set === null ? null : rpsRules(set.firstTo)
    },
    levels: ['easy', 'fair', 'hard'],
  },
  gin: {
    name: MATCH_NAMES.gin,
    turn: TAP,
    rulesFor: (s) => {
      const set = readGinSettings(s)
      return set === null ? null : ginRules(set.target)
    },
    levels: ['easy', 'fair', 'hard'],
  },
  cribbage: {
    name: MATCH_NAMES.cribbage,
    turn: TAP,
    rulesFor: () => cribRules,
    levels: ['easy', 'fair', 'hard'],
  },
  dominoes: {
    name: MATCH_NAMES.dominoes,
    turn: TAP,
    rulesFor: (s) => {
      const set = readDominoSettings(s)
      return set === null ? null : dominoRules(set.target)
    },
    levels: ['easy', 'fair', 'hard'],
  },
  hearts: {
    name: MATCH_NAMES.hearts,
    turn: TAP,
    rulesFor: (s) => {
      const set = readHeartsSettings(s)
      return set === null ? null : heartsRules(set.end, set.level)
    },
    // versus alone: the computers fill the table at the level the toy is set to, not a side to beat
    levels: [],
  },
  spades: {
    name: MATCH_NAMES.spades,
    turn: TAP,
    rulesFor: (s) => {
      const set = readSpadesSettings(s)
      return set === null ? null : spadesRules(set.target, set.level)
    },
    levels: ['easy', 'fair', 'hard'],
  },
  eights: {
    name: MATCH_NAMES.eights,
    turn: TAP,
    rulesFor: (s) => {
      const set = readEightsSettings(s)
      return set === null ? null : eightsRules(set.target)
    },
    levels: ['easy', 'fair', 'hard'],
  },
  liars: {
    name: MATCH_NAMES.liars,
    turn: TAP,
    rulesFor: (s) => {
      const set = readLiarsSettings(s)
      return set === null ? null : liarsRules(set.wild)
    },
    levels: ['easy', 'fair', 'hard'],
  },
  poker: {
    name: MATCH_NAMES.poker,
    turn: TAP,
    rulesFor: () => holdemRules,
    levels: ['easy', 'fair', 'hard'],
  },
  lamps: {
    name: MATCH_NAMES.lamps,
    turn: TAP,
    rulesFor: (s) => {
      const set = readDuelSettings(s)
      return set === null ? null : duelRules(set.size, set.pattern)
    },
    // a duel: no computer, so no Together
    levels: [],
  },
  twentyone: {
    name: MATCH_NAMES.twentyone,
    turn: TAP,
    rulesFor: (s) => {
      const set = readTwentyOneSettings(s)
      return set === null ? null : twentyOneRules(set.rounds)
    },
    levels: ['easy', 'fair', 'hard'],
  },
}

export const matchToy = (demo: string): MatchToy | null =>
  Object.hasOwn(MATCH_TOYS, demo) ? MATCH_TOYS[demo] : null
