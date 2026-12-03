/**
 * How friends on a call can play each Lab toy together: the Lab's one registry of it. Evan,
 * 29 Nov 2026: "Tours and following on a call skip toys with nothing shared. Add one registry
 * marking each toy's shared level (live state, turns, ghosts, or none), and only route to shared
 * ones." Read by tour.ts (ROOM_TOYS, GHOST_TOYS, and `routable`, which the bus's dice, 🎲 Surprise
 * us and Follow ask) and by busWords.ts (what a face and a stop say).
 *
 * - live: the toy opens a call table (useLabRoom) — friends on the call play one game, live.
 * - turns: a match by turns can be played on it (matches/games.ts) — 🎲 Challenge a friend.
 * - ghosts: each friend's best run this call rides beside yours (useCallGhosts) — Bike trials,
 *   since 3 Dec 2026 (docs/2026-12-01-lab-trials-ghosts.md).
 *
 * ⚠️ A TOY HAS A SET OF WAYS, NOT ONE LEVEL. Each way has its own users — live feeds the table,
 * the bus's sends and its stars; turns feeds Challenge — and 22 toys have two. A single level
 * would hide Chess's turns behind its table, and a drift test of one level can only say "at least
 * this", which cannot notice a toy losing a way. `levelOf` is the single label, best first, for
 * when one is wanted.
 *
 * ⚠️ 'none' IS THE ABSENCE OF AN ENTRY. A new toy that shares nothing is correctly 'none' without
 * anybody writing it down; a new toy that does share fails ways.test.ts until it is listed here.
 *
 * ⚠️ WRITTEN OUT BY HAND, AND HELD TO THE CODE BY ways.test.ts. Each way is a fact another file
 * already states — a toy's source calls useLabRoom; games.ts lists its match — but games.ts imports
 * every match's rules module, and this file imports nothing, so tour.ts and busWords.ts can ask it
 * without loading a single game. The test reads the sources and MATCH_TOYS, so the list cannot
 * drift from them in either direction.
 *
 * ⚠️ THIS CHOOSES, IT NEVER REFUSES. Only what this build itself sends — a roll, a Surprise, a
 * follow — asks it. What arrives off the call is read by NEVER_A_STOP alone (bus.ts's facesFit and
 * readState), because an older build on the same call still rolls toys nobody shares, and refusing
 * its states would stall the bus on every newer screen.
 */

export type Way = 'live' | 'turns' | 'ghosts'
export type Level = Way | 'none'

/** best first: live, then turns, then ghosts */
const WAYS: Readonly<Record<string, readonly Way[]>> = {
  artillery: ['live', 'turns'],
  backgammon: ['turns'],
  bowling: ['live', 'turns'],
  breakthrough: ['live', 'turns'],
  chess: ['live', 'turns'],
  codebreaker: ['turns'],
  cribbage: ['turns'],
  cube: ['live', 'turns'],
  curling: ['live', 'turns'],
  darts: ['live', 'turns'],
  dice: ['turns'],
  dominoes: ['turns'],
  dots: ['live', 'turns'],
  draughts: ['live', 'turns'],
  eights: ['turns'],
  fences: ['live', 'turns'],
  fourrow: ['live', 'turns'],
  fox: ['live', 'turns'],
  gin: ['turns'],
  go: ['live', 'turns'],
  gomoku: ['live', 'turns'],
  halma: ['live', 'turns'],
  hearts: ['turns'],
  hex: ['live', 'turns'],
  lamps: ['live', 'turns'],
  liars: ['turns'],
  mancala: ['live', 'turns'],
  morris: ['live', 'turns'],
  poker: ['turns'],
  pool: ['turns'],
  putt: ['live', 'turns'],
  reversi: ['live', 'turns'],
  rps: ['turns'],
  seabattle: ['turns'],
  shadowbox: ['turns'],
  shut: ['turns'],
  spades: ['turns'],
  trials: ['ghosts'],
  twentyone: ['turns'],
  ultimate: ['live', 'turns'],
  yacht: ['turns'],
}

/** every way friends on a call can play this toy together, best first; none is [] */
export const waysOf = (toy: string): readonly Way[] => (Object.hasOwn(WAYS, toy) ? WAYS[toy] : [])
/** the toy's one label: its best way, or 'none' */
export const levelOf = (toy: string): Level => waysOf(toy)[0] ?? 'none'
/** whether friends on a call can play this toy together in any way */
export const playedTogether = (toy: string) => waysOf(toy).length > 0
/** every toy shared this way */
export const toysWith = (way: Way): string[] =>
  Object.keys(WAYS).filter((t) => WAYS[t].includes(way))
