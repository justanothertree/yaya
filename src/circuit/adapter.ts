// Storage adapter contract. The store talks only to this interface, so swapping
// localStorage (today) for Supabase + realtime (later) is a one-file change.

import type {
  CircuitState,
  DayLog,
  Movie,
  Person,
  Pool,
  PoolVote,
  Rating,
  WatchlistItem,
  ID,
} from './types'

export interface CircuitAdapter {
  /** Load the full current state (once, on init). */
  load(): Promise<CircuitState>

  // ---- granular mutations (map cleanly to Supabase row upserts/deletes) ----
  savePerson(person: Person): Promise<void>
  deletePerson(id: ID): Promise<void>

  /**
   * `shown` is the day the grid was showing when this one was typed, or when it was cleared, and
   * null when it showed no such day. The store says it; a caller that does not know leaves it out.
   *
   * ⚠️ THE CELLS TYPED ARE THE ONES THAT DIFFER BETWEEN THE TWO. An adapter that saves a day cell by
   * cell sends those and no others. The grid's copy of a cell nobody typed in can be older than the
   * server's, and sent back it is a figure nobody typed, written over one somebody did.
   *
   * ⚠️ AND A DAY IS CLEARED ONLY WHILE IT IS STILL THAT DAY. Clearing removes the row, and with it
   * whatever has reached it that was not on screen, so an adapter with a server behind it has the
   * server ask.
   */
  saveLog(log: DayLog, shown?: DayLog | null): Promise<void>
  deleteLog(id: ID, shown?: DayLog | null): Promise<void>

  /**
   * A new title is added in `movie.groupId`. ⚠️ An edit of one that is there does not say where it goes:
   * the circuit on a device can be from before it moved. See moveMovie.
   */
  saveMovie(movie: Movie): Promise<void>
  deleteMovie(id: ID): Promise<void>
  /**
   * Put a title you added, and that is in no circuit, into one. ⚠️ It shows people something, so it
   * answers only once it is done, and throws NotMoved when it is not. Optional, because the signed-out
   * sandbox has no circuits to move one into.
   */
  moveMovie?(id: ID, groupId: string): Promise<void>

  saveWatchlist(item: WatchlistItem): Promise<void>
  deleteWatchlist(id: ID): Promise<void>

  savePool(pool: Pool): Promise<void>
  deletePool(id: ID): Promise<void>

  /** A vote is created and destroyed, never edited — save is an idempotent "I'm in". */
  saveVote(vote: PoolVote): Promise<void>
  deleteVote(id: ID): Promise<void>

  /** One person's rating of one film. Writing it can never touch anybody else's. */
  saveRating(rating: Rating): Promise<void>
  deleteRating(id: ID): Promise<void>

  /**
   * Subscribe to changes made elsewhere (other devices/people). The localStorage
   * adapter fires this on cross-tab `storage` events; the Supabase adapter will
   * wire it to realtime. Returns an unsubscribe fn.
   */
  subscribe(onExternalChange: (next: CircuitState) => void): () => void

  /**
   * The board fetched fresh, never from a cache — for the Circuit opening again (OPEN-DECISIONS
   * §20b). Optional, because the signed-out sandbox has nowhere else to fetch it from.
   */
  reload?(): Promise<CircuitState>
}
