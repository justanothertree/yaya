/**
 * The toy I am playing a live round on, if any — what party.ts asks before it sends my pointer or
 * a tap over a toy (docs/2026-11-23-lab-live-tables.md, step 5). At a live table the pointer is
 * playing: Air hockey's paddle, Stackfall's piece. The game already shows every friend where it
 * is, through the relay, so the party's copy would be the same movement again, as Realtime
 * messages each friend is metered for, and a cursor drawn over the game on their screens.
 *
 * The table sets it while I am seated and the round is on, and clears it when either stops (step
 * 6). Nothing sets it yet, so in production it is always null and the party sends what it always
 * has.
 *
 * ⚠️ HELD.TS'S SHAPE, AND APART FROM IT. heldSeat is "a seat in an unfinished game", which the
 * tour's Follow reads and a round between two starts still has; this is "playing right now", which
 * a watcher never is and a seated player stops being the moment the round ends. Two lifetimes, so
 * two stores, and neither has to know the other exists. As with heldSeat, only the toy that set it
 * can clear it, so a toy unmounting late cannot clear its successor's round.
 */
let playing: string | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

export const livePlay = {
  get: (): string | null => playing,
  set(sub: string) {
    if (playing === sub) return
    playing = sub
    tell()
  },
  /** only the toy that set it can clear it */
  clear(sub: string) {
    if (playing !== sub) return
    playing = null
    tell()
  },
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  },
}
