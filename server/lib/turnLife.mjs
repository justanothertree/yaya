/**
 * How many whole seconds TURN credentials minted at `mintedAt` (ms) with a `ttl` (seconds) have
 * left at `now` (ms) — never negative.
 *
 * /ice sends it as `expiresIn` so a client that later cannot refresh knows when what it holds
 * stops working. ⚠️ A DURATION, NOT A TIME: the client adds it to its own clock, so a relay and a
 * browser that disagree about the time cannot disagree about this. Without it the client kept
 * dead credentials through a failed refresh and said "relay ready" (found in review).
 */
export function turnSecondsLeft(mintedAt, ttl, now) {
  return Math.max(0, Math.floor(ttl - (now - mintedAt) / 1000))
}
