/**
 * Turns with exactly one legal move, as a match's state carries them, for the tests of
 * `forced.ts` and of the toys that send one on a single tap. Each was found by the toy's own rules
 * and checked by them again in forced.test.ts, so a fixture that stopped being forced fails there
 * first rather than quietly making a toy's test pass for some other reason.
 *
 * Imported by tests only: nothing in the app reaches it, so the bundle never carries it.
 */

/** Chess after 1. e4 f5 2. Qh5+: Black's only legal move is g7g6 */
export const CHESS_FORCED = { moves: ['e2e4', 'f7f5', 'd1h5'] }

/** Draughts: the top side's (seat 1's) only move is the take 10 to 17 */
export const DRAUGHTS_FORCED = {
  moves: [
    [21, 16],
    [9, 14],
    [24, 21],
    [14, 17],
    [21, 14],
  ],
}

/**
 * Draughts, seed 4 of a random game: the bottom side's (seat 0's) only move is the double take 21
 * to 14 to 7, over 17 and then 10 — a path with a landing in the middle, so "where it lands" is
 * two squares and a tap on either must send the whole of it
 */
export const DRAUGHTS_FORCED_JUMPS = {
  moves: [
    [20, 16],
    [9, 14],
    [16, 12],
    [14, 17],
    [21, 14],
    [10, 17],
    [22, 13],
    [8, 17],
    [25, 21],
    [7, 10],
  ],
}

/**
 * Backgammon, seed 5 of a random game: seat 0 (side 1) to play 6-4 with two checkers on the bar,
 * so the turn is -1 to 18 and -1 to 20, in either order, ending in the same place
 */
export const BACKGAMMON_FORCED = {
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

/**
 * Backgammon, seed 50 of a random game: seat 0 (side 1) to play 5-6 with nothing on the bar, and
 * one end to it, 23 to 18 (a hit) and 9 to 3, from two points: a forced turn played from the
 * points rather than the bar, so it is two checkers lit and every other point not
 */
export const BACKGAMMON_FORCED_POINTS = {
  open: [1, 4],
  turns: [
    [4, 1, 16, 20, 20, 21],
    [6, 4, 23, 17, 23, 19],
    [3, 6, 11, 17, 17, 20],
    [5, 2, -1, 22, 19, 14],
    [4, 5, 16, 20, 16, 21],
    [3, 4, 7, 4, 14, 10],
    [2, 3, 21, 23, 0, 3],
    [3, 3, 5, 2, 7, 4, 10, 7, 12, 9],
    [2, 3, 18, 20, 20, 23],
    [5, 5, 5, 0, 5, 0, 5, 0, 9, 4],
    [4, 1, -1, 3, 18, 19],
    [3, 5, 7, 4, 7, 2],
    [4, 5, 18, 22, 3, 8],
    [2, 3, -1, 22, 5, 2],
    [1, 5],
    [4, 4, 4, 0, 12, 8, 12, 8, 12, 8],
    [2, 4, -1, 1, -1, 3],
    [2, 6, 12, 10, 22, 16],
    [5, 6, 11, 16, 1, 7],
    [2, 6, -1, 22, 10, 4],
    [1, 2, 16, 17, 7, 9],
  ],
  dice: [5, 6],
}

/** Backgammon's opening, 6-1 for side 1: a roll with many ways to play it, so nothing is forced */
export const BACKGAMMON_OPENING = { open: [6, 1], turns: [], dice: null }
