import { plays, type Play, type Pos, type Who } from '../../gpu/backgammon'
import { tilesOf, ways } from '../../gpu/shut'

/**
 * A turn with exactly one move, asked of the toy's own rules: Chess and Draughts through
 * `onlyOne` of their move lists, Backgammon by the end positions a roll allows, Shut the box by
 * the tiles that make the total. Pure, and the browser's alone: `lab-move` never imports this, so
 * the server checks every move exactly as it did (`core.test.ts`'s `--check`).
 *
 * ⚠️ EXACTLY ONE, NEVER "AT MOST ONE". A turn with no move is not forced, it is a pass the server
 * plays itself (backgammonRoom's `roll`), and two ways are a choice however alike they look. So
 * every answer is the one move or null — never the first of several, and never an empty move.
 *
 * ⚠️ A FORCED MOVE IS NEVER PLAYED FOR THE PLAYER. These say what the move is, so a toy can show
 * it ready (the piece picked, its path lit) and send it on the player's own tap of it; nothing
 * calls them to move. How often each comes up was measured once, with a date, in
 * docs/2026-11-30-lab-send-on-tap.md §2.
 */

/** the one thing in a list of a turn's moves, or null when there are none or several */
export const onlyOne = <T>(xs: readonly T[]): T | null => (xs.length === 1 ? xs[0] : null)

/**
 * Backgammon: the one whole turn a roll allows, when every legal way of playing it ends in the
 * same position — two checkers in from the bar in either order, say. `plays` already keeps one
 * play per end position, each the board after its steps; a roll that cannot move at all is not
 * forced (the server passes it), so its single empty play is not an answer.
 */
export function onlyEnd(pos: Pos, who: Who, dice: [number, number]): Play | null {
  const one = onlyOne(plays(pos, who, dice))
  return one && one.steps.length ? one : null
}

/**
 * Shut the box: the tiles that make `total` from the ones still `up`, when there is exactly one
 * set of them — ascending, as they sit in the box; null when several sets or none can.
 */
export function onlyCombo(up: Iterable<number>, total: number): number[] | null {
  let mask = 0
  for (const tile of up) mask |= 1 << (tile - 1)
  const one = onlyOne(ways(mask, total))
  return one === null ? null : tilesOf(one)
}
