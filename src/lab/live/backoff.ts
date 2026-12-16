/**
 * The game-server link's clock: how long a table waits for the relay to wake, and when it tries
 * again after losing it (docs/2026-11-23-lab-live-tables.md, step 5). Pure, and in milliseconds of
 * whatever clock the caller keeps (`performance.now()`), so backoff.test.ts can play a link's whole
 * life, flapping included, without a socket or a timer. The link that keeps the times and opens the
 * sockets is link.ts (step 6).
 *
 * Nothing here reads chairs.ts's `seq`. A seq can go back (a tab takes a table further into its
 * rounds at a lower seq), so it is never a clock; every time here is the caller's.
 *
 *
 * ⚠️ A COLD START IS SURVIVED: THE LINK GIVES UP AT 70 S, NOT BEFORE. The relay is on Render's
 * free plan and sleeps when idle; voiceSession.ts puts the wake at 30–50 s (its loadIce waits a
 * minute for the same wake), and the table says "up to a minute" while it counts.
 * So the first socket of the day may take that long to open, and a link that gave up at 30 s would
 * tell four friends the game server cannot be reached, every first game of the day.
 *
 * ⚠️ AND A LOST LINK TRIES AGAIN AT 1, 2, 4, 8, 15 AND 15 S, AND THEN THE ROUND IS LOST AT 60 S.
 * A blip is over in a moment, so the first try is soon; a relay that is not back by 15 s is not
 * coming back quickly, and a round paused for a minute is a round nobody is still waiting for.
 * Six tries in that minute, for a link that was up at least 15 s: the socket that was lost is one
 * of the minute's six (below), so a link up for less waits 30 s less its time up for its sixth,
 * and one lost the moment it opened tries five times (backoff.test.ts).
 *
 * ⚠️ AND NEVER MORE THAN SIX SOCKETS IN ANY MINUTE, COUNTING EVERY SOCKET THE LINK EVER OPENED.
 * The relay lets one address open 30 a minute (its connection gate), and past that refuses the
 * whole address for the rest of the minute — a household's other tabs, Snake and the park with
 * it. A link that came back and was lost again starts a new loss at 1 s, so a rule counting only
 * since the last loss lets a flapping relay drive one tab past its share: a socket a second for
 * as long as the flapping lasts. So the minute is any minute, and a try that would be the seventh
 * in one waits until the oldest of the six is a minute old. One account may hold four places
 * (labDoor.mjs's LAB.tabs), so its every link reconnecting at once opens at most 24 of the 30.
 */

/** the wait before each try after a loss, from the moment the last one failed */
export const DELAYS = [1000, 2000, 4000, 8000, 15_000] as const
/** how long a round waits for the game server to come back before it is lost */
export const LOST_MS = 60_000
/** the most sockets one link opens in any minute, its first included */
export const TRIES_A_MINUTE = 6
const MINUTE = 60_000
/** how long the first socket may take to open: a free relay's cold start, and some */
export const CONNECT_MS = 70_000
/** how long the link line says "Connecting…" before it counts the wake (liveWords' wakingWords) */
export const WAKING_MS = 3000

/**
 * When to open the next socket after losing the game server at `lostAt`, asked at `now` (the
 * moment the last try failed, or the loss itself), or null when the round is lost: the next try
 * would be at or after `lostAt + LOST_MS`.
 *
 * `tries` is when every socket this link has opened was opened, its first and every one before
 * this loss included; only the last minute of it matters.
 */
export function nextTry(tries: readonly number[], lostAt: number, now: number): number | null {
  /* ⚠️ AFTER the loss, strictly: a try always opens at least a second after it, so a socket at
     the loss's own clock reading is the one that was lost, and counting it cost the first try */
  const since = tries.filter((t) => t > lostAt).length
  const at = capAt(tries, now + DELAYS[Math.min(since, DELAYS.length - 1)])
  return at >= lostAt + LOST_MS ? null : at
}

/**
 * The first moment the minute's six lets a socket asked for at `at` open: `at` itself, or, when six
 * of `tries` are already inside the minute before it, the moment the sixth most recent of them is a
 * minute old. nextTry asks it of every try after a loss; the link (link.ts) asks it of every other
 * socket it opens, the first, a press and a reload included, so there is one rule and no way round
 * it.
 */
export function capAt(tries: readonly number[], at: number): number {
  // the sixth most recent socket: until it is a minute old, another would be a seventh
  const recent = tries.filter((t) => t > at - MINUTE).sort((a, b) => b - a)
  return recent.length >= TRIES_A_MINUTE ? Math.max(at, recent[TRIES_A_MINUTE - 1] + MINUTE) : at
}

/** what the link line says, `ms` after the link began to open */
export type LinkLine = 'connecting' | 'waking' | 'unreachable'

export const linkLine = (ms: number): LinkLine =>
  ms >= CONNECT_MS ? 'unreachable' : ms >= WAKING_MS ? 'waking' : 'connecting'
