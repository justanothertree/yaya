/**
 * Who is seated in a live round on which toy, as this tab's table holds it — for a friend's
 * screen, the receiving side of livePlay (docs/2026-11-23-lab-live-tables.md, step 6). A seated
 * player's pointer is playing (Air hockey's paddle, Stackfall's piece), so their own tab stops
 * sending it (livePlay); but the cursor I already have of them lingers until the party gives up
 * on it, about 5 s measured, drawn over the game they are playing. My table knows who is seated,
 * so it is my table that stops drawing it, at once: PartyCursors asks here, and cursorPlace
 * hides a peer whose toy is mine and who sits in the round on it.
 *
 * Set by useLiveTable on every tab at the table, watchers included, from the call's round while
 * it is on, and cleared in the same effect's cleanup, never after an await or a timer. Nothing
 * sets it in production while no toy is listed live (tour.ts's LIVE_TOYS), so it is always empty
 * there and every cursor is drawn as it always was.
 *
 * ⚠️ HELD.TS'S SHAPE, WITH A SET OF IDS. Only the toy that set it can clear it, so a toy
 * unmounting late cannot clear a different toy's round. Like heldSeat and livePlay it tells toys
 * apart, not mounts of one toy: a late clear from a toy's old mount would clear its new mount's
 * round, which is why the clear belongs in the cleanup itself.
 */
type Seats = { readonly sub: string; readonly ids: ReadonlySet<string> }

let seats: Seats | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

export const liveSeats = {
  get: (): Seats | null => seats,
  /** whether `id` is seated in the live round on `toy` */
  has: (toy: string | null, id: string): boolean =>
    toy !== null && seats !== null && seats.sub === toy && seats.ids.has(id),
  set(sub: string, ids: readonly string[]) {
    if (
      seats &&
      seats.sub === sub &&
      seats.ids.size === ids.length &&
      ids.every((i) => seats!.ids.has(i))
    )
      return
    seats = { sub, ids: new Set(ids) }
    tell()
  },
  /** only the toy that set it can clear it */
  clear(sub: string) {
    if (seats?.sub !== sub) return
    seats = null
    tell()
  },
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  },
}
