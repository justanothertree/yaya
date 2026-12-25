import type { Point } from './types'

/**
 * Which of the game's keys a key press is.
 *
 * Pure, so every key can be asked about without a board. The handler in manager.tsx used to
 * spell the same list out three times: once to decide whether to take the key, once to turn it
 * into a step, once to name it for the relay.
 */
export type Steer = 'up' | 'down' | 'left' | 'right'
export type GameKey = Steer | 'pause'

/**
 * ⚠️ LETTERS BY `key`, SPACE BY EITHER. WASD is read by the letter typed, in either case, as it
 * always was: reading `code` instead would move the steering keys on every layout that is not
 * QWERTY. Space has no layout to respect, so its physical key counts too, along with the
 * `'Spacebar'` older browsers send; the handler only knew `' '`.
 */
export function readGameKey(e: { key: string; code?: string }): GameKey | null {
  switch (e.key) {
    case 'ArrowUp':
    case 'w':
    case 'W':
      return 'up'
    case 'ArrowDown':
    case 's':
    case 'S':
      return 'down'
    case 'ArrowLeft':
    case 'a':
    case 'A':
      return 'left'
    case 'ArrowRight':
    case 'd':
    case 'D':
      return 'right'
    case ' ':
    case 'Spacebar':
      return 'pause'
  }
  return e.code === 'Space' ? 'pause' : null
}

/** One cell that way. The board's y runs down the screen, so up is −1. */
export const STEP: Record<Steer, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}

/** What the relay calls each direction, whichever key asked for it. */
export const WIRE_KEY = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
} as const satisfies Record<Steer, string>
