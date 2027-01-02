// Phase-2 adapter: the Circuit synced through Supabase (members-only tables) + realtime.
// Same CircuitAdapter contract as localAdapter, so the UI is unchanged. Reuses the
// app's existing singleton Supabase client (Auth JWT + RLS).
import type { CircuitAdapter } from './adapter'
import type {
  CircuitState,
  DayLog,
  Movie,
  MovieReview,
  Person,
  Pool,
  PoolAudience,
  PoolVote,
  Rating,
  WatchlistItem,
  ID,
} from './types'
import { emptyCircuitState, ratingId, voteId } from './types'
import { getSupabaseClient, subscribeLogged } from '../finance/client'
import { peekPersistedUserId } from '../finance/auth'
import { CellRefused } from './cellRefused'
import { NotMoved } from './notMoved'
import {
  BoardNotLoaded,
  CONVERSION_DEPLOYED,
  failedReads,
  mayCache,
  mayWrite,
  type BoardRead,
  type CircuitWrite,
} from './boardLoad'
import { localISO } from './dates'
import { safeColor } from './catColors'
import {
  cellChanges,
  sessionsIn,
  TOTAL,
  typedCells,
  withCell,
  withConverted,
  withSessions,
  type CellChange,
  type SessionSum,
} from './sessions'

const TABLES = [
  'circuit_people',
  'circuit_logs',
  'circuit_movies',
  'circuit_watchlist',
  'pools',
  'pool_people',
  'pool_votes',
  'circuit_ratings',
] as const

// Last cloud snapshot, cached locally so a returning member's board paints instantly on
// mount instead of sitting empty (or flashing the demo) while the network load runs.
// The fresh board follows moments later through the same channel realtime updates use.
//
// ⚠️ IT SAYS WHOSE IT IS, AND IS NOBODY ELSE'S. Signing out wipes it only on a page where the Circuit or
// Ratings has been opened, which is where the listener is (connect.ts). On any other it stayed, and the
// next person to sign in here was shown this one's circuit until their own had loaded.
const CLOUD_CACHE_KEY = 'circuit_cloud_cache_v1'
function readCloudCache(key: string): CircuitState | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const { of, ...s } = JSON.parse(raw) as CircuitState & { of?: string | null }
    // a corrupt/outdated snapshot must never crash the board — validate the shape
    // the renderers rely on, else discard and load fresh
    const ok =
      of === peekPersistedUserId() &&
      Array.isArray(s.people) &&
      Array.isArray(s.logs) &&
      Array.isArray(s.movies) &&
      Array.isArray(s.watchlist) &&
      s.logs.every((l) => Array.isArray(l.entries))
    if (!ok) {
      localStorage.removeItem(key)
      return null
    }
    return s
  } catch {
    return null
  }
}
function writeCloudCache(key: string, s: CircuitState) {
  try {
    localStorage.setItem(key, JSON.stringify({ ...s, of: peekPersistedUserId() }))
  } catch {
    /* quota — the cache is an optimization, never required */
  }
}
/** Wipe the snapshot (called on sign-out so the next user/session starts clean). */
export function clearCloudCache() {
  try {
    localStorage.removeItem(CLOUD_CACHE_KEY)
  } catch {
    /* ignore */
  }
}

type PersonRow = {
  id: string
  name: string
  color: string | null
  goal: number | null
  exercises: Person['exercises']
  col_labels: string[]
  owner_user_id?: string | null
  visibility?: Person['visibility'] | null
}
type LogRow = {
  id: string
  person_id: string
  date: string
  entries: DayLog['entries']
  img: string | null
  /* optional on the row type because `select('*')` from a tab loaded before the migration will
     not have it, and reading undefined as null is the honest answer there */
  picture?: string | null
}
type MovieRow = {
  id: string
  title: string
  kind?: string | null
  date: string | null
  rt: string | null
  group_id?: string | null
  /* read, and never sent: a trigger stamps it on the way in and keeps it after */
  created_by?: string | null
}
type WlRow = {
  id: string
  title: string
  rt: string | null
  group_id?: string | null
  pool_id?: string | null
  kind?: string | null
}
type PoolRow = {
  id: string
  name: string
  audience: string
  owner_user_id?: string | null
}
type VoteRow = { item_id: string; user_id: string }
type RatingRow = {
  movie_id: string
  user_id: string
  score: number | null
  icons: string[] | null
  review: MovieReview | null
  /* optional for the same reason as LogRow.picture — a tab that loaded before the migration */
  picture?: string | null
}

const personToRow = (p: Person): PersonRow => ({
  id: p.id,
  name: p.name,
  color: p.color,
  goal: p.goal ?? 100,
  exercises: p.exercises,
  col_labels: p.colLabels,
  // Send the owner back unchanged so an owner's upsert passes the ownership INSERT check
  // under the Phase-C policies. It's loaded from the DB, and it cannot hand the board on:
  // ⚠️ NOT because of the policies, which this comment used to say. The INSERT check does
  // require yourself, but the UPDATE policy only asks whether you own the row NOW, so an owner's
  // own UPDATE could set it to anybody. The trigger circuit_people_owner_guard refuses any change
  // to it that is not an admin's (§19e); the same value sent back is not a change.
  owner_user_id: p.ownerUserId ?? null,
})
const rowToPerson = (r: PersonRow): Person => ({
  id: r.id,
  name: r.name,
  /* checked, not passed through: see safeColor */
  color: safeColor(r.color),
  goal: r.goal ?? 100,
  exercises: r.exercises ?? [],
  colLabels: r.col_labels ?? [],
  ownerUserId: r.owner_user_id ?? null,
  visibility: r.visibility ?? 'private',
})
// NB: personToRow omits visibility — it changes only through set_person_visibility, so a
// normal edit-save can never quietly revert someone's audience choice.
/* ⚠️ `picture` IS NOT SENT, for the same reason `personToRow` omits `visibility`: this sends an
   explicit value for every column it names, so naming a column the caller did not set is a
   delete. A photograph is attached through circuit_log_picture and nowhere else, so an ordinary
   day-save cannot quietly take it off. (CLAUDE.md §8 — the shape that cost three sittings' notes
   in chronicle.) */
const logToRow = (l: DayLog): LogRow => ({
  id: l.id,
  person_id: l.personId,
  date: l.date,
  entries: l.entries,
  img: l.img ?? null,
})
const rowToLog = (r: LogRow): DayLog => ({
  id: r.id,
  personId: r.person_id,
  date: typeof r.date === 'string' ? r.date.slice(0, 10) : r.date,
  entries: r.entries ?? [],
  img: r.img,
  picture: r.picture ?? null,
})
/** what an edit of a title sends: what can be edited. Its circuit is not, see `saveTitle` */
const titleCols = (m: Movie) => ({
  title: m.title,
  kind: m.kind ?? 'movie',
  date: m.date ?? null,
  rt: m.rt ?? null,
})
const movieToRow = (m: Movie): MovieRow => ({
  id: m.id,
  ...titleCols(m),
  // No circuit is a real answer: a just-me pick, seen by whoever made it (3 Nov 2026 — a trigger used
  // to fill one in, and no longer does)
  group_id: m.groupId ?? null,
})
const rowToMovie = (r: MovieRow): Movie => ({
  id: r.id,
  title: r.title,
  kind: r.kind ?? 'movie',
  date: r.date ?? undefined,
  rt: r.rt ?? undefined,
  /* ⚠️ EMPTY ON PURPOSE, and the rows are folded in where the board renders. The blob column
     still exists (dropping it is a later step, so a cached older tab keeps working) but reading
     it here would show every rating twice — once keyed by circuit_people.id from the blob and
     once keyed by account from circuit_ratings. */
  ratings: {},
  groupId: r.group_id ?? null,
  createdBy: r.created_by,
})
/* ⚠️ `votes` is NOT sent any more even though the column still exists. Votes are rows in
   pool_votes now (see docs/2026-09-05-pools-belong-to-friends.sql); writing the dead array
   back would be the one way to resurrect the clobbering bug that move was made to kill. */
const wlToRow = (w: WatchlistItem): WlRow => ({
  id: w.id,
  title: w.title,
  rt: w.rt ?? null,
  group_id: w.groupId ?? null,
  pool_id: w.poolId ?? null,
  kind: w.kind ?? 'movie',
})
const rowToWl = (r: WlRow): WatchlistItem => ({
  id: r.id,
  title: r.title,
  rt: r.rt ?? undefined,
  groupId: r.group_id ?? null,
  poolId: r.pool_id ?? null,
  kind: r.kind ?? 'movie',
})
const AUDIENCES: PoolAudience[] = ['just_me', 'friends', 'selected']
const poolToRow = (p: Pool): PoolRow => ({
  id: p.id,
  name: p.name,
  audience: p.audience,
  // sent back unchanged so the owner's own upsert passes the ownership WITH CHECK; the policy
  // forbids setting it to anybody else, so this cannot hand a pool to someone
  owner_user_id: p.ownerUserId ?? null,
})
const rowToPool = (r: PoolRow): Pool => ({
  id: r.id,
  name: r.name,
  /* an unrecognised audience must never fall open — anything the client does not understand
     is treated as the narrowest one it knows */
  audience: (AUDIENCES as string[]).includes(r.audience) ? (r.audience as PoolAudience) : 'just_me',
  ownerUserId: r.owner_user_id ?? null,
})
const rowToVote = (r: VoteRow): PoolVote => ({
  id: voteId(r.item_id, r.user_id),
  itemId: r.item_id,
  userId: r.user_id,
})
const rowToRating = (r: RatingRow): Rating => ({
  id: ratingId(r.movie_id, r.user_id),
  movieId: r.movie_id,
  userId: r.user_id,
  score: r.score,
  icons: r.icons ?? undefined,
  review: r.review ?? undefined,
  picture: r.picture ?? null,
})

/** Postgres's unique_violation: a row with that id is already there */
const DUPLICATE_KEY = '23505'
/** and its foreign_key_violation: what this row is about is not there */
const NO_SUCH_ROW = '23503'

/**
 * A write, or a thrown error — never a quiet nothing.
 *
 * ⚠️ EVERY WRITE IN THIS FILE IGNORED ITS RESULT, all thirteen of them. supabase-js does not
 * throw on a rejected write: it resolves with `{ data: null, error }`. So `await sb.from(...)
 * .upsert(...)` succeeds no matter what the server said — a row blocked by RLS, a constraint
 * violation, a dropped connection, all indistinguishable from a save.
 *
 * The store already knows what to do about a failure: runOp catches and calls persistFailed,
 * which tells the person their change did not stick. It could never fire, because nothing ever
 * rejected. Ratings stopped saving for a month and the app said nothing.
 */
async function must<T extends { error: { message: string } | null }>(
  q: PromiseLike<T>,
): Promise<T> {
  const res = await q
  if (res.error) throw new Error(res.error.message)
  return res
}

/**
 * ⚠️ `client` AND `cacheKey` EXIST FOR dev/circuitPreview.ts AND NOTHING ELSE. The preview stands a
 * double in for the network and runs everything else here unchanged — the loads, the merge, the cell
 * writer and its refusals — which is the point of it: a double that replaced this file would test
 * itself. The key keeps the preview's board out of the cache a real session paints from.
 *
 * `conversion` is for the tests: it asks the conversion's reader whatever CONVERSION_DEPLOYED says,
 * so the path production takes the day the draft is applied stays tested while it is not.
 */
export function createSupabaseAdapter(
  opts: {
    client?: ReturnType<typeof getSupabaseClient>
    cacheKey?: string
    conversion?: boolean
  } = {},
): CircuitAdapter {
  const sb = opts.client ?? getSupabaseClient()
  const cacheKey = opts.cacheKey ?? CLOUD_CACHE_KEY
  const conversion = opts.conversion ?? CONVERSION_DEPLOYED

  /**
   * The board as the server is known to hold it, by log id, with sessions in it — what is put back
   * on screen after a write fails, what a whole row is made from, and what says a day has sittings
   * on it. ⚠️ NOT what a typed cell is compared against: that is the day the grid was showing (see
   * `line`). Also which people are linked to an account, which decides how a day is saved.
   */
  let lastLogs = new Map<string, DayLog>()
  let linked = new Set<string>()
  /** the reviews and pools the server is known to hold, by id — what makes one new, see `addRow`. Of
      the reviews, every one it has held while this was open and that was not deleted here */
  const onServer = { circuit_movies: new Set<ID>(), pools: new Set<ID>() }
  /** whether a load has come back whole in this adapter — before one has, the kept board stands in */
  let loadedOnce = false
  /**
   * The reads the last load that COUNTED could not get; empty when it came back whole. One that
   * comes back behind a later whole board does not count (see `landed`): it neither sets this nor
   * clears it. The writes made from the board wait while this is not empty — see mayWrite.
   */
  let unloaded: BoardRead[] = []
  /**
   * ⚠️ A BOARD ASKED FOR EARLIER NEVER REPLACES ONE ASKED FOR LATER. Four things fetch the board —
   * the first load, the refresh behind a kept board, a friend's edit coming in, and `reload` — and
   * each used to land whenever it landed. On an invite link they overlap by construction: the room
   * opens on Circuits, the join is sent and the first load starts in the same beat, and the join's
   * own reload follows one round trip later. When the first load came back last it put back the
   * board from before the join, `circuit_person_groups` is not watched, and the card offered
   * ➕ Add me for a circuit you were on (found in review, 4 Dec 2026).
   *
   * So every fetch is numbered as it starts, and one that comes back behind a later one answers
   * with that later board. Its own rows reach nothing — not the screen, not the cache, and not
   * `unloaded`, so its own failure holds no write. Only a WHOLE board counts as landed: a later
   * load that failed says nothing about the newer state, and an earlier whole one is still better
   * than none.
   *
   * ⚠️ THAT ANSWER GOES TO THE SCREEN, SO THE TWO THINGS TIED TO THE SCREEN GO WITH IT. Handing the
   * later board back bare got both wrong (review, 10 Dec 2026):
   *   - A load asked AFTER that board may have failed since, and the bare board carried no mark. So
   *     "Couldn't load the board. Retry" came off the screen while `unloaded` still refused the
   *     write — "Retry first", with no Retry to press. It goes back marked while `unloaded` is not
   *     empty.
   *   - `lastLogs` holds this session's saves, and that board is from before them. So the screen
   *     went back and `lastLogs` did not, and a linked person's next autosave of that day sent the
   *     saved cell back to its old value as if it had been typed. The answer carries `lastLogs`'
   *     days instead of the board's own: they are that board's days with each save since made on
   *     them, so nothing saved leaves the screen and the two cannot part.
   *
   * ⚠️ NOT `remember(landed.board)`, WHICH LOOKS LIKE THE SAME FIX AND MOVES THE FAULT. It takes
   * `lastLogs` back to before the save, which is right only where the screen goes back too. The
   * store puts its last few seconds of writes back on top of a board that arrives by refresh or
   * from a friend's edit, so there the screen kept the saved cell while `lastLogs` lost it — and
   * the next cell typed on that day re-sent the saved one against figures the server had already
   * moved past, which it refuses: the new cell rolled back with "that day changed while you were
   * typing". A refusal rather than a wrong write, and still somebody's entry lost. (Both are from
   * when a save was compared against `lastLogs`. It is not since 24 Dec 2026, see `line`. What
   * the two parting would still do is take a saved number off the screen.)
   *
   * Everybody's saves are in `lastLogs`. Those of somebody nobody has claimed used not to be, so for
   * them this answer took a saved number off the screen, and the whole row sent next was made
   * without it (review, 25 Dec 2026).
   */
  let asked = 0
  let landed: { at: number; board: CircuitState } | null = null
  /**
   * ⚠️ A DAY WRITTEN HERE AFTER A BOARD WAS ASKED FOR IS NOT TAKEN BACK BY THAT BOARD. A fetch is
   * read at one moment and lands at another, and a cell saved in between is on the server and not
   * in it. That is the ordinary case: every cell write is echoed by realtime and the echo fetches
   * the board a beat later, so cells typed one after another each land inside the fetch the one
   * before set off.
   *
   * Taking such a board whole put `lastLogs` back to before the save. The next cell typed on that
   * day sent the saved one again, with the figures from before it, and the server refused: "that
   * day changed while you were typing", to one person typing down their own column (playtest,
   * 22 Dec 2026). A save sends only what was typed now (see `line`), so what this still keeps is
   * the screen: the saved number would leave it, and typed again over the blank it would be
   * refused.
   *
   * So a day is stamped, each time the server answers a write of it, with how many boards had been
   * asked for by then. A board with that number or a lower one was asked before the answer, and
   * the day stays as it was written here. A board asked after has the write, and the stamp goes:
   * this holds only what was written since the newest board to land was asked for.
   *
   * ⚠️ THE WHOLE DAY STAYS, NOT THE ONE CELL. What that board says about the day's other cells
   * waits for a board asked for after the answer: the write's own echo, unless the answer took
   * longer than the echo did, and then whichever comes next. A number typed over the older figure
   * meanwhile is refused by the server, never written wrong.
   *
   * ⚠️ A REVIEW OR A POOL ADDED OR DELETED HERE IS STAMPED TOO, for whether it is there, which is all
   * that is kept of one (`onServer`). Taken whole, a board read before an add forgets the new one,
   * and its next edit goes as an add first, for the server to refuse. One read before a delete makes
   * it known again, and undoing the delete goes as an edit of a row that is gone, which a member is
   * refused (see `addRow` and `saveTitle`).
   */
  const wroteAt = new Map<string, number>()
  /**
   * The titles moved into a circuit here, with how many boards had been asked for by then. A board asked
   * for before the move still has the title in none, and would take it back out on screen; one asked for
   * after it is believed, whatever it says. The same rule as `wroteAt`.
   */
  const movedTo = new Map<ID, { group: string; at: number }>()
  const placed = (movies: Movie[]): Movie[] =>
    movies.map((m) => {
      const to = movedTo.get(m.id)
      return to ? { ...m, groupId: to.group } : m
    })
  /** a day as the server holds it, now it has answered a write of it; null when it was cleared */
  function wrote(id: ID, day: DayLog | null) {
    if (day) lastLogs.set(id, day)
    else lastLogs.delete(id)
    wroteAt.set(id, asked)
  }
  /** whether a review or a pool is there, now the server has answered an add or a delete of it */
  function wroteItem(table: keyof typeof onServer, id: ID, there: boolean) {
    if (there) onServer[table].add(id)
    else onServer[table].delete(id)
    wroteAt.set(id, asked)
  }

  /**
   * What the write path asks: a board's days by log id, who is linked, and which reviews and pools
   * are there. `at` is the number the board was asked under, 0 for the board this device kept.
   * Answers with the board as it is now remembered (see `wroteAt`), which is the one to keep, and to
   * show with what is still out put on it (see `shown`).
   */
  function remember(s: CircuitState, at: number): CircuitState {
    linked = new Set(s.people.filter((p) => !!p.ownerUserId).map((p) => p.id))
    const days = new Map(s.logs.map((l) => [l.id, l]))
    const was = { ...onServer }
    /* ⚠️ A TITLE IS NEVER FORGOTTEN FOR NOT BEING ON A BOARD: that is somebody having deleted it, and
       taken for new it would be added again by the next edit of it here (see `saveTitle`) */
    onServer.circuit_movies = new Set([...was.circuit_movies, ...s.movies.map((m) => m.id)])
    for (const [id, to] of movedTo) if (to.at < at) movedTo.delete(id)
    onServer.pools = new Set((s.pools ?? []).map((p) => p.id))
    for (const [id, when] of wroteAt) {
      if (when < at) {
        wroteAt.delete(id)
        continue
      }
      /* written here since: as it was written, there or not, and gone when it was cleared */
      const day = lastLogs.get(id)
      if (day) days.set(id, day)
      else days.delete(id)
      for (const table of ['circuit_movies', 'pools'] as const) {
        if (was[table].has(id)) onServer[table].add(id)
        else onServer[table].delete(id)
      }
    }
    lastLogs = days
    return { ...s, logs: [...days.values()], movies: placed(s.movies) }
  }

  /**
   * What has been asked of a day and not yet answered, oldest first: its saves and its clears.
   *
   * ⚠️ A SAVE IS THE CELLS TYPED IN IT, NOT THE DAY. The grid sends the whole day as it shows it,
   * and it can be showing an older figure than the server holds for a cell nobody typed in: the
   * store puts a save back over every board for a few seconds, a save can wait here behind another,
   * and a board can bring news in between. Compared whole against what the server holds, the day
   * sent that older figure back with the current ones under it, and the server took it. What
   * another device had typed went to 0, and 8 typed under a sitting became 3 (review, 24 Dec 2026).
   * So a save is the cells that differ from the day the grid was SHOWING, which the store says.
   *
   * ⚠️ AND EACH GOES WITH THE FIGURES THE GRID WAS SHOWING UNDER IT, not the ones known here by the
   * time it is sent. The server takes a number only while what was seen under it is still true. A
   * board that lands while a save waits would bring the figures up to date behind the person's
   * back, and a number typed over 8 would be taken as typed over 13.
   *
   * ⚠️ ONE AT A TIME, IN THE ORDER THEY WERE ASKED. A cell typed twice is seen the second time over
   * the first, so the server must have the first by then; sent together it could take them in
   * either order and refuse one.
   *   - By log id. Another day, or another person, never waits.
   *   - One that fails does not fail the one behind it. Each is answered for itself.
   *   - Not for ever: see `answered`.
   *
   * ⚠️ A SAVE TYPED BEHIND ONE THAT IS STILL WAITING JOINS IT, and both callers get the one answer.
   * Its cells are added to the waiting ones, never put in their place: the grid may have stopped
   * showing those. So however long the server takes, a day has one write out and no two saves
   * waiting in a row. Not across a clear: what is typed after it goes behind it.
   *
   * ⚠️ AND THESE ARE ON EVERY BOARD THIS ANSWERS WITH, until they are answered — see `shown`.
   */
  type Typed = {
    /** the grid's day: whose it is, and which day */
    log: DayLog
    /** by exercise, in the order typed; each goes as it lands. An imported total can be one */
    cells: Map<string, CellChange>
  }
  type Asked = {
    /** null for a clear */
    typed: Typed | null
    /** its turn has come, so what is typed from here is another save */
    sent: boolean
    done: Promise<void>
  }
  const line = new Map<string, Asked[]>()
  /** One thing asked of a day: sent when what was asked before it has been answered. */
  function inLine(id: ID, typed: Typed | null, write: () => Promise<void>): Promise<void> {
    const ahead = line.get(id)?.at(-1)
    const mine: Asked = { typed, sent: false, done: Promise.resolve() }
    line.set(id, [...(line.get(id) ?? []), mine])
    const send = () => {
      mine.sent = true
      return write()
    }
    /* nothing out for this day: sent now, as it always was */
    mine.done = (ahead ? ahead.done.then(send, send) : send()).finally(() => {
      const left = (line.get(id) ?? []).filter((x) => x !== mine)
      if (left.length) line.set(id, left)
      else line.delete(id)
    })
    return mine.done
  }
  /** a day with nothing in it yet */
  const empty = ({ id, personId, date }: DayLog): DayLog => ({ id, personId, date, entries: [] })
  /** A day as it will be once everything asked of it has landed: what the grid is showing. */
  function asShown(id: ID): DayLog | undefined {
    let day = lastLogs.get(id)
    for (const { typed } of line.get(id) ?? []) {
      if (!typed) {
        day = undefined
        continue
      }
      for (const c of typed.cells.values()) {
        day = withCell(day ?? empty(typed.log), c.eid, c.total)
      }
    }
    /* a day that was never there and has nothing typed into it is still not there */
    return day && (day.entries.length || lastLogs.has(id)) ? day : undefined
  }
  /**
   * ⚠️ THE BOARD TO PUT ON SCREEN: what the server holds, with what is typed here and not yet
   * answered. The store keeps a save on screen for four seconds from when it was typed and then
   * stops, and it forgets it at once when another save of that day fails. A save still out or
   * waiting past either left the screen at the next board while it was still going to be sent.
   * Never what is kept for next visit: that is what the server has answered.
   */
  function shown(board: CircuitState): CircuitState {
    const logs = new Map(board.logs.map((l) => [l.id, l]))
    for (const id of line.keys()) {
      const day = asShown(id)
      if (day) logs.set(id, day)
      else logs.delete(id)
    }
    return { ...board, logs: [...logs.values()] }
  }

  /**
   * ⚠️ A WRITE THE SERVER DOES NOT ANSWER IS GIVEN UP ON. The day's later writes wait for it, and a
   * request on a stalled connection can sit for minutes with no error: every number typed into
   * that day after it would wait too, unsent, with nothing said. So it fails like any other write
   * that did not land, the room says so, and the next has its turn. Fifteen seconds, the wait a
   * page save gets (profile/pageWriterLive.ts).
   *
   * ⚠️ AND IT IS CALLED OFF, not only left behind. supabase-js can hold a request back while it
   * renews the session, and one nobody waits for any more would still go out when that ends. A
   * clear sent then would take the row with everything typed into it since.
   *
   * Whether the server had already taken it is NOT KNOWN, and nothing is remembered of it. If it
   * had, the next board says so, and a number typed again before then is refused.
   */
  const WRITE_WAIT_MS = 15_000
  function answered<T>(ask: (off: AbortSignal) => PromiseLike<T>): Promise<T> {
    const call = new AbortController()
    return new Promise<T>((yes, no) => {
      const giveUp = setTimeout(() => {
        call.abort()
        no(new Error('the server did not answer'))
      }, WRITE_WAIT_MS)
      const done = () => clearTimeout(giveUp)
      ask(call.signal).then(yes, no).then(done, done)
    })
  }

  /**
   * A save sent as the whole row: the day as it is known here at its turn, with the cells typed on it.
   *
   * ⚠️ NOT THE GRID'S COPY. The server takes a whole row whatever it holds, so nothing would say that
   * the copy was behind: a number typed since, and saved, was written over with a blank.
   *
   * `fresh` is a day that must not be there yet. If it is, this is refused.
   */
  async function saveRow({ log, cells }: Typed, fresh = false) {
    let day = lastLogs.get(log.id) ?? empty(log)
    for (const c of cells.values()) day = withCell(day, c.eid, c.total)
    const row = logToRow({ ...day, entries: typedCells(day) })
    const { error } = await answered((off) => {
      const table = sb.from('circuit_logs')
      return (fresh ? table.insert(row) : table.upsert(row)).abortSignal(off)
    })
    if (error) throw error.code === DUPLICATE_KEY ? dayChanged() : new Error(error.message)
    wrote(log.id, day)
  }
  /** The cells typed in one save of a linked person's day, sent when its turn has come. */
  async function saveCells(typed: Typed) {
    const { log, cells } = typed
    /* ⚠️ THE CELL WRITER KNOWS NOTHING OF AN IMPORTED TOTAL. One is put back by undoing a clear, when
       there is no row to write over. Asked of a day that has its row, this is refused */
    if (cells.has(TOTAL)) return saveRow(typed, true)
    try {
      for (const c of cells.values()) {
        const { error } = await answered((off) =>
          sb
            .rpc('circuit_cell_set', {
              p_person: log.personId,
              p_exercise: c.eid,
              p_day: log.date,
              p_total: c.total,
              p_seen_sessions: c.seenSessions,
              p_seen_manual: c.seenManual,
            })
            .abortSignal(off),
        )
        if (
          error &&
          /circuit_cell_set|PGRST202|42883/.test(`${error.code} ${error.message}`) &&
          !lastLogs.get(log.id)?.sessions?.length
        ) {
          return await saveRow(typed)
        }
        /* P0001 is the function's own refusal, in words. A dropped connection or a gateway's error
           has no such code and is not a reason to read out */
        if (error) {
          throw error.code === 'P0001' ? new CellRefused(error.message) : new Error(error.message)
        }
        /**
         * ⚠️ EACH CELL IS REMEMBERED AS IT LANDS, not once the whole save has: a save refused part
         * of the way has put the cells before the refusal on the server. Onto the day as it is
         * remembered NOW, which a board may have replaced while this was out. Its other cells, its
         * sessions and its photograph stay what the board said; the grid's copy is not asked.
         */
        wrote(log.id, withCell(lastLogs.get(log.id) ?? empty(log), c.eid, c.total))
        cells.delete(c.eid)
      }
    } catch (e) {
      /* ⚠️ what did not land is not under the save behind it. A cell typed again while this was out
         was seen over this one's total, and the server still holds what was under that */
      const behind = line.get(log.id)?.[1]?.typed
      for (const c of cells.values()) {
        const again = behind?.cells.get(c.eid)
        if (again) Object.assign(again, { seenSessions: c.seenSessions, seenManual: c.seenManual })
      }
      throw e
    }
  }
  /** what the server says of a cell typed over a figure it no longer holds, said of a whole day */
  const dayChanged = () => new CellRefused('that day changed while you were typing')

  /**
   * Add a review or a pool the server has never held: a plain INSERT. Answers whether it was new.
   *
   * ⚠️ AN UPSERT OF A NEW ROW ASKS A QUESTION A PLAIN INSERT DOES NOT, AND THE ANSWER WAS NO. It is
   * INSERT ... ON CONFLICT DO UPDATE, so Postgres holds the new row to the table's SELECT policy
   * too — and both of these asked a function that looks the row up in the very table it is not in
   * yet. A member who is not an admin was refused, "Not saved — the database refused it": every new
   * review from 3 Nov 2026 until a member said so in December. It had happened once before and been
   * fixed in the policy alone (docs/2026-09-13-a-review-could-never-be-added.sql); the policy was
   * then changed back for another reason, and nothing here could tell. The policies read the row
   * itself again since 27 Dec 2026. An insert needs only the INSERT policy, so this does not depend
   * on how the other one is written.
   *
   * ⚠️ A DUPLICATE KEY IS "IT IS ALREADY THERE", NOT A FAILURE. The board may simply not have
   * loaded it: an edit made from a kept board, a save whose answer was lost and is made again, a
   * redo. An edit is right for all of those, because the row exists by then.
   */
  async function addRow<R extends { id: ID }>(table: keyof typeof onServer, row: R) {
    const { error } = await answered((off) => sb.from(table).insert(row).abortSignal(off))
    if (error && error.code !== DUPLICATE_KEY) throw new Error(error.message)
    wroteItem(table, row.id, true)
    return !error
  }
  /**
   * Save a title: added when the server has never held it, and edited otherwise.
   *
   * ⚠️ AN EDIT IS AN UPDATE, AND SAYS NOTHING OF THE CIRCUIT. It went as the whole row, as an upsert,
   * and that did two things nobody asked for (1 Jan 2027):
   *   - The circuit went with it, as this device last heard it. A title moved since was put back out of
   *     its circuit, its ratings with it, by somebody changing "Movie" to "Game".
   *   - It made the row when there was none. So a title somebody had deleted came back as a new one,
   *     added by whoever still had it open.
   *
   * ⚠️ NO ROW BACK IS A NO, and the only word there will be of it: an update that reaches nothing is not
   * an error. The title is gone, or it is in a circuit you have left. It is said and the board is
   * fetched again. It is never added in its place: only undoing a delete made here does that, and that
   * title goes back into the circuit it was in.
   */
  async function saveTitle(m: Movie) {
    if (!onServer.circuit_movies.has(m.id) && (await addRow('circuit_movies', movieToRow(m))))
      return
    const { data, error } = await answered((off) =>
      sb.from('circuit_movies').update(titleCols(m)).eq('id', m.id).select('id').abortSignal(off),
    )
    if (error) throw new Error(error.message)
    if (!data?.length)
      throw new CellRefused('that title is gone, or isn’t yours to change any more')
  }
  /**
   * The last thing asked of each title and not yet answered: an add, an edit, a move or a delete. The
   * next waits for it, so a title taken back at once is taken back after it has been added, and a delete
   * undone at once is known to be gone by the time it is put back.
   *
   * ⚠️ AND A RATING WAITS FOR ITS TITLE. A title added and rated at once is two writes, and the server
   * takes a rating only on a title you can see: sent together, the rating was refused and the score
   * taken back off the screen, for being quick. A title that was not kept fails its ratings too, with
   * its own reason.
   */
  const titleOut = new Map<ID, Promise<void>>()
  /** the title is there to be rated, now `write` of it has been answered; or what stopped it */
  async function titleThere(id: ID, write: Promise<void> | undefined) {
    try {
      await write
    } catch (e) {
      /* an edit that failed is no reason not to rate it */
      if (!onServer.circuit_movies.has(id)) throw e
    }
  }
  /**
   * The last thing asked of each rating and not yet answered, by the rating's id. The next waits for it.
   *
   * ⚠️ SENT TOGETHER, THE ONE THAT STAYED WAS THE LAST TO LAND, NOT THE LAST ASKED. What a title held
   * back was let go in one moment, and a clear took longer over that than a save. Rated, cleared and
   * rated again, the clear went last: the server held nothing, under a score still on the screen,
   * and nothing was said (review, 1 Jan 2027). Two scores given quickly could cross the same way.
   *
   * One that fails does not fail the one behind it, and none waits for ever: see `answered`.
   */
  const ratingOut = new Map<ID, Promise<void>>()
  /** One thing asked of a title or a rating: sent when what was asked of it before is answered. */
  function inTurn(out: Map<ID, Promise<void>>, id: ID, write: () => Promise<void>): Promise<void> {
    const ahead = out.get(id)
    /* nothing out for it: sent now, as it always was */
    const mine = (ahead ? ahead.then(write, write) : write()).finally(() => {
      if (out.get(id) === mine) out.delete(id)
    })
    out.set(id, mine)
    return mine
  }
  /** a write made from the board, held while the last load failed */
  function mustBeLoaded(write: CircuitWrite) {
    if (!mayWrite(write, unloaded)) throw new BoardNotLoaded()
  }
  /** the answer to a load that failed: the last good board, marked — never a blank made of it */
  function notLoaded(failed: BoardRead[]): CircuitState {
    return { ...(readCloudCache(cacheKey) ?? emptyCircuitState()), loadFailed: failed }
  }

  async function loadAll(): Promise<CircuitState> {
    const at = ++asked
    const me = peekPersistedUserId()
    /**
     * ⚠️ CHRONICLE'S SESSIONS, ADDED INTO THE CELLS THEY BELONG TO. Four hundred days, the session
     * reader's own limit. ⚠️ A REFUSAL OF IT IS A FAILED LOAD, not "no sessions": it once was, for a
     * server without the grid draft, and production has not been one since the grid was applied —
     * see failedReads.
     */
    const today = new Date()
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 12)
    const since = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 399, 12)
    const sessionsCall = sb.rpc('circuit_session_sums', {
      p_from: localISO(since),
      p_to: localISO(tomorrow),
    })
    /* a converted person's typed cells. ⚠️ NOT ASKED while CONVERSION_DEPLOYED is off: production has
       no such function, and asking anyway was a 404 on every load, reopen and friend's edit. The
       empty answer is the one a missing reader gets — nobody is converted. See boardLoad.ts. */
    const manualCall = conversion
      ? sb.rpc('circuit_manual_sums', { p_from: localISO(since), p_to: localISO(tomorrow) })
      : Promise.resolve({ data: null, error: null })
    const [ppl, logs, movies, wl, pgroups, groups, pools, votes, ratings] = await Promise.all([
      sb.from('circuit_people').select('*'),
      sb.from('circuit_logs').select('*'),
      sb.from('circuit_movies').select('*'),
      sb.from('circuit_watchlist').select('*'),
      sb.from('circuit_person_groups').select('person_id, group_id'),
      sb.from('circuit_groups').select('id, name'),
      /* ⚠️ A missing table comes back as { data: null, error } rather than throwing. That once let
         a build ship before the pools migration and show "no pools yet"; the tables have long been
         there, and a refusal now is a failed load like any other (see failedReads). */
      sb.from('pools').select('id, name, audience, owner_user_id'),
      sb.from('pool_votes').select('item_id, user_id'),
      sb.from('circuit_ratings').select('movie_id, user_id, score, icons, review, picture'),
    ])
    const sessionRes = await sessionsCall
    const manualRes = await manualCall
    /* ⚠️ WHOEVER ASKED FOR THIS HAS SIGNED OUT, and somebody else may be in. It was kept on the device
       after the sign-out had wiped it, and painted for the next one to sign in there. It is no failure
       of theirs either, so it is nobody's board and says nothing */
    if (peekPersistedUserId() !== me) throw new Error('signed out while the board was on its way')
    /**
     * ⚠️ ASKED BEFORE ANY OF IT IS READ. Every `?? []` below turns a failure into "none", so a load
     * with a read missing goes no further: not shown, not cached, and `lastLogs` and `linked` stay
     * what the board on screen was made from. See boardLoad.ts.
     */
    const failed = failedReads({
      circuit_people: ppl,
      circuit_logs: logs,
      circuit_movies: movies,
      circuit_watchlist: wl,
      circuit_person_groups: pgroups,
      circuit_groups: groups,
      pools,
      pool_votes: votes,
      circuit_ratings: ratings,
      circuit_session_sums: sessionRes,
      circuit_manual_sums: manualRes,
    })
    /* behind a later whole board, and ABOVE `unloaded = failed` so this fetch's own failure is not
       kept — see `landed` */
    if (landed && landed.at > at) {
      /* that board as this session has saved it since: `lastLogs` is its days with each save made
         from them, so the days on screen are the days the next save is compared against */
      const later = shown({
        ...landed.board,
        logs: [...lastLogs.values()],
        movies: placed(landed.board.movies),
      })
      /* a load asked after that board has failed: the mark stays, so the screen and mustBeLoaded
         go on agreeing */
      return unloaded.length ? { ...later, loadFailed: unloaded } : later
    }
    unloaded = failed
    if (!mayCache(failed)) {
      console.error('[circuit] the board did not load:', failed.join(', '))
      return notLoaded(failed)
    }
    // which circuit(s) each person is shared into — lets the board scope to one circuit
    const byPerson: Record<string, string[]> = {}
    for (const r of (pgroups.data as { person_id: string; group_id: string }[] | null) ?? []) {
      ;(byPerson[r.person_id] ||= []).push(r.group_id)
    }
    const sums: SessionSum[] = Array.isArray(sessionRes.data)
      ? (sessionRes.data as Array<Record<string, unknown>>).map((r) => ({
          person: String(r.person),
          exercise: String(r.exercise),
          on: String(r.on),
          value: Number(r.value) || 0,
        }))
      : []
    const conv = (manualRes.data ?? null) as { converted?: unknown; manual?: unknown } | null
    const converted = new Set(Array.isArray(conv?.converted) ? conv.converted.map(String) : [])
    const typed: SessionSum[] = Array.isArray(conv?.manual)
      ? (conv.manual as Array<Record<string, unknown>>).map((r) => ({
          person: String(r.person),
          exercise: String(r.exercise),
          on: String(r.on),
          value: Number(r.value) || 0,
        }))
      : []
    const merged = withSessions(
      withConverted(((logs.data as LogRow[] | null) ?? []).map(rowToLog), converted, typed),
      sums,
    )
    const s: CircuitState = {
      people: ((ppl.data as PersonRow[] | null) ?? []).map((r) => ({
        ...rowToPerson(r),
        groupIds: byPerson[r.id] ?? [],
      })),
      logs: merged,
      movies: ((movies.data as MovieRow[] | null) ?? []).map(rowToMovie),
      watchlist: ((wl.data as WlRow[] | null) ?? []).map(rowToWl),
      groups: ((groups.data as { id: string; name: string }[] | null) ?? []).map((g) => ({
        id: g.id,
        name: g.name,
      })),
      /* ⚠️ the server has now answered, even if the answer was none — see CircuitState.groupsLoaded.
         The local adapter deliberately does not set this: the signed-out demo has no circuits to
         be in and nothing to offer somebody about it. */
      groupsLoaded: true,
      pools: ((pools.data as PoolRow[] | null) ?? []).map(rowToPool),
      votes: ((votes.data as VoteRow[] | null) ?? []).map(rowToVote),
      ratings: ((ratings.data as RatingRow[] | null) ?? []).map(rowToRating),
    }
    /* with the days written here since it was asked for kept as they were written — see `wroteAt` */
    const board = remember(s, at)
    landed = { at, board }
    loadedOnce = true
    /* the one place the board is kept for next visit, so the question above is asked of every copy */
    writeCloudCache(cacheKey, board)
    return shown(board)
  }

  // Note: no auto-seeding. The crew's data already lives in the cloud, and under the
  // ownership model (groups + per-person owner_user_id) a new/non-crew member must start
  // empty and create or join a circuit — never inherit someone else's slice.

  // set when the store subscribes; the background refresh delivers the fresh board
  // through the same path a realtime change would
  let emitExternal: ((s: CircuitState) => void) | null = null

  return {
    /**
     * ⚠️ A LOAD THAT FAILS RESOLVES, MARKED — IT DOES NOT THROW. A throw here sends connect.ts to its
     * fallback, which puts a signed-in member on the signed-out sandbox: Evan's demo board, with
     * whatever they log kept in this browser only. "Couldn't load the board. Retry" is the true
     * answer, and Retry is one tap.
     */
    async load() {
      const cached = readCloudCache(cacheKey)
      if (cached) {
        /* ⚠️ THE KEPT BOARD IS WHAT THE WRITE PATH ASKS UNTIL THE FRESH ONE LANDS. It is what is on
           screen, and it is the last load that came back whole. Without this, `lastLogs` and
           `linked` were empty for that beat: a linked person's day went out as a plain row and a
           day the screen showed holding sessions could be deleted. Only before the first fresh
           load — after it, `lastLogs` holds this session's own saves, which the cache does not. */
        if (!loadedOnce) remember(cached, 0)
        // serve the snapshot instantly; the fresh board lands like a realtime update
        void loadAll()
          .then((s) => emitExternal?.(s))
          .catch(() => undefined)
        /**
         * ⚠️ WITH THE DAYS AS THEY ARE REMEMBERED, NOT AS THEY WERE KEPT. The store asks for this
         * again after any write that failed, and paints it. The kept board is from the last one to
         * land, so a cell saved since was on the server and gone from the screen until the fresh
         * board arrived — and the next cell typed in that gap sent the missing one to the server as
         * a 0. And with what is still out on it: the write that failed may have a save waiting
         * behind it.
         */
        const board = { ...shown({ ...cached, logs: [...lastLogs.values()] }), kept: true as const }
        return unloaded.length ? { ...board, loadFailed: unloaded } : board
      }
      return loadAll()
    },
    /* ⚠️ NOT load(): that answers from the cache first, which would paint an older board over the
       one on screen before the fresh one arrived — the opposite of what reopening is for */
    async reload() {
      return loadAll()
    },
    async savePerson(p: Person) {
      await must(sb.from('circuit_people').upsert(personToRow(p)))
    },
    async deletePerson(id: ID) {
      await must(sb.from('circuit_people').delete().eq('id', id))
    },
    /**
     * ⚠️ A PERSON LINKED TO AN ACCOUNT IS SAVED A CELL AT A TIME, AS TOTALS, THROUGH THE SERVER.
     * Their cells can hold Chronicle sessions, so the row cannot simply be overwritten with what the
     * screen shows: `circuit_cell_set` stores the total minus the sessions, under the cell's lock,
     * and refuses a save made against figures that have since moved. Anybody else's day goes as the
     * whole row, as it always has: no sitting is ever counted for them. A server without the grid draft has no such
     * function, and that one case falls back to the whole row too — there are no sessions on such a
     * server to protect.
     *
     * ⚠️ ONLY THE CELLS TYPED — see `line`. `showing` is the day the grid had when this one was
     * typed, null when it had none. Not told, that is the day as this last answered it: what the
     * server holds, with what is still out.
     */
    async saveLog(l: DayLog, showing?: DayLog | null) {
      mustBeLoaded('saveLog')
      const byCell = linked.has(l.personId)
      const typed = cellChanges(showing === undefined ? asShown(l.id) : (showing ?? undefined), l)
      if (byCell && !typed.length) return
      const ahead = line.get(l.id)?.at(-1)
      if (ahead?.typed && !ahead.sent) {
        ahead.typed.log = l
        /* a cell it already holds goes with the newer number, over what it was first typed over */
        for (const c of typed) {
          const waiting = ahead.typed.cells.get(c.eid)
          ahead.typed.cells.set(c.eid, waiting ? { ...waiting, total: c.total } : c)
        }
        return ahead.done
      }
      const mine: Typed = { log: l, cells: new Map(typed.map((c) => [c.eid, c])) }
      return inLine(l.id, mine, () => (byCell ? saveCells(mine) : saveRow(mine)))
    },
    async deleteLog(id: ID, showing?: DayLog | null) {
      /* ⚠️ and the guards below ask the loaded board, so a board that did not load cannot answer them */
      mustBeLoaded('deleteLog')
      /* as it was when this was asked, not as it has become by its turn */
      const seen = showing === undefined ? asShown(id) : showing
      /* nothing on screen to clear: another device has cleared it already */
      if (!seen) return
      const cells = JSON.stringify(typedCells(seen))
      /* in the day's turn: sent ahead of a save still out, the server could take them in either
         order, and a day cleared last would end with the save in it. A save still waiting was made
         before this and keeps its place ahead of it; one typed after this goes behind it */
      return inLine(id, null, async () => {
        /* asked again: a load may have failed while this waited */
        mustBeLoaded('deleteLog')
        /* ⚠️ a day whose cells hold sessions is not the grid's to delete — the sessions are Chronicle's */
        const prev = lastLogs.get(id)
        const held = (prev?.sessions ?? []).filter((x) => x.val > 0)
        if (held.length) {
          const n = held.reduce((s, x) => s + sessionsIn(prev, x.eid), 0)
          throw new CellRefused(
            `sessions count ${n} on that day — lower them in Chronicle, in that day's log`,
          )
        }
        /**
         * ⚠️ AND A CLEAR TAKES THE WHOLE ROW, so only while the row is what was on screen. Blanking the
         * last number is a clear, and the grid can be a board behind: what another device had put on
         * the day went with it, with nothing said.
         *
         * ⚠️ THE SERVER IS ASKED, IN THE DELETE ITSELF. Asking `lastLogs` first covered only what
         * this device had been told (review, 25 Dec 2026). The row may hold nothing but what was seen,
         * in whatever order and whether or not all of it is still there. And no photograph: it is
         * not one of the numbers, and the day's comments go with the row.
         */
        const { data, error } = await answered((off) =>
          sb
            .from('circuit_logs')
            .delete()
            .eq('id', id)
            .containedBy('entries', cells)
            .is('picture', null)
            .select('id')
            .abortSignal(off),
        )
        if (error) throw new Error(error.message)
        if (!data?.length) throw dayChanged()
        wrote(id, null)
      })
    },
    async saveMovie(m: Movie) {
      return inTurn(titleOut, m.id, () => saveTitle(m))
    },
    /**
     * ⚠️ NO ROW BACK IS NOT AN ERROR HERE EITHER. You are sent a title you once rated in a circuit you
     * have left, and it is not yours to remove: the delete reached nothing, and it was taken off the
     * screen as if it had gone. So when nothing was reached the title is looked for.
     */
    async deleteMovie(id: ID) {
      return inTurn(titleOut, id, async () => {
        const title = () => sb.from('circuit_movies')
        const gone = await must(
          answered((off) => title().delete().eq('id', id).select('id').abortSignal(off)),
        )
        if (!gone.data?.length) {
          const still = await must(
            answered((off) => title().select('id').eq('id', id).abortSignal(off)),
          )
          if (still.data?.length)
            throw new CellRefused('only people in its circuit, or whoever added it, can remove it')
        }
        wroteItem('circuit_movies', id, false)
      })
    },
    /**
     * ⚠️ WHAT MAY MOVE IS ASKED IN THE UPDATE ITSELF: yours, and in no circuit. The policy alone would
     * let any member of a circuit take a title out of it, and what this device knows can be old. One
     * that is neither is no row, which is a no.
     *
     * ⚠️ AND THE ROW THAT COMES BACK IS WHAT SAYS IT MOVED. With the draft applied
     * (docs/2027-01-01-a-title-moves-once.DRAFT.sql) a move that is not allowed answers with the row as
     * it was, and no error.
     *
     * Anything but a yes is looked into once before it is called a no. The answer can have been lost
     * with the move made, and then pressing again finds a title in a circuit and no row to move: "It was
     * not moved", about one that had been.
     */
    async moveMovie(id: ID, groupId: string) {
      const me = peekPersistedUserId()
      if (!me) throw new NotMoved()
      return inTurn(titleOut, id, async () => {
        type Rows = { data: { group_id: string | null }[] | null; error: { code?: string } | null }
        /* no answer at all is an answer with no code, which is how supabase-js puts it too */
        const ask = (q: (off: AbortSignal) => PromiseLike<Rows>) =>
          answered(q).catch((): Rows => ({ data: null, error: { code: '' } }))
        const there = (r: Rows) => r.data?.[0]?.group_id === groupId
        const moved = await ask((off) =>
          sb
            .from('circuit_movies')
            .update({ group_id: groupId })
            .eq('id', id)
            .eq('created_by', me)
            .is('group_id', null)
            .select('id, group_id')
            .abortSignal(off),
        )
        if (!there(moved)) {
          const now = await ask((off) =>
            sb.from('circuit_movies').select('id, group_id').eq('id', id).abortSignal(off),
          )
          const answeredNo = !moved.error || !!moved.error.code
          if (!there(now)) throw new NotMoved(!!now.error && !answeredNo)
        }
        movedTo.set(id, { group: groupId, at: asked })
        /* and the board kept for next visit, which opens on it, as a write that fails does */
        const kept = readCloudCache(cacheKey)
        if (kept) writeCloudCache(cacheKey, { ...kept, movies: placed(kept.movies) })
      })
    },
    async saveWatchlist(w: WatchlistItem) {
      await must(sb.from('circuit_watchlist').upsert(wlToRow(w)))
    },
    async deleteWatchlist(id: ID) {
      await must(sb.from('circuit_watchlist').delete().eq('id', id))
    },
    async savePool(p: Pool) {
      const row = poolToRow(p)
      if (!onServer.pools.has(p.id) && (await addRow('pools', row))) return
      await must(sb.from('pools').upsert(row))
    },
    async deletePool(id: ID) {
      await must(sb.from('pools').delete().eq('id', id))
      wroteItem('pools', id, false)
    },
    /* ⚠️ ignoreDuplicates, not a plain insert. Tapping "I'm in" twice quickly, or a tap racing
       its own realtime echo, must be a no-op rather than a unique-violation toast telling
       somebody their vote did not save when it plainly did. */
    async saveVote(v: PoolVote) {
      await must(
        sb
          .from('pool_votes')
          .upsert({ item_id: v.itemId, user_id: v.userId }, { ignoreDuplicates: true }),
      )
    },
    async deleteVote(id: ID) {
      const [itemId, userId] = id.split('::')
      if (!itemId || !userId) return
      await must(sb.from('pool_votes').delete().eq('item_id', itemId).eq('user_id', userId))
    },
    /* ⚠️ upsert on the PAIR, which is what stops one person's save touching another's. The old
       path wrote the whole film row including everybody's ratings; this writes one row and
       cannot reach any other. */
    async saveRating(r: Rating) {
      mustBeLoaded('saveRating')
      /* asked now and not at its turn: a title refused while this waits is still its answer */
      const title = titleOut.get(r.movieId)
      return inTurn(ratingOut, ratingId(r.movieId, r.userId), async () => {
        await titleThere(r.movieId, title)
        const { error } = await answered((off) =>
          sb
            .from('circuit_ratings')
            .upsert(
              {
                movie_id: r.movieId,
                user_id: r.userId,
                score: r.score,
                icons: r.icons ?? null,
                review: r.review ?? null,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'movie_id,user_id' },
            )
            .abortSignal(off),
        )
        /* ⚠️ WHAT SOMEBODY ELSE DID MEANWHILE, and it was called "a bug here": the title was removed, or
           you are not in its circuit now. The policy and the key it hangs on each say it in their way */
        if (error && (error.code === NO_SUCH_ROW || /row-level security/i.test(error.message)))
          throw new CellRefused('that title is gone, or isn’t yours to rate any more')
        if (error) throw new Error(error.message)
      })
    },
    async deleteRating(id: ID) {
      mustBeLoaded('deleteRating')
      const [movieId, userId] = id.split('::')
      if (!movieId || !userId) return
      const title = titleOut.get(movieId)
      return inTurn(ratingOut, id, async () => {
        try {
          await titleThere(movieId, title)
        } catch {
          return /* a title that was not kept has no rating to clear */
        }
        await must(
          answered((off) =>
            sb
              .from('circuit_ratings')
              .delete()
              .eq('movie_id', movieId)
              .eq('user_id', userId)
              .abortSignal(off),
          ),
        )
      })
    },
    subscribe(onExternalChange) {
      emitExternal = onExternalChange
      const ch = sb.channel('circuit-sync', { config: { private: true } })
      /**
       * ⚠️ ONE REFETCH PER BURST, not one per row.
       *
       * A change to any of four tables means reloading all six, and a realtime event fires per
       * ROW — so four friends adding options to the pool at once, or one person pasting a day's
       * log, produced a full six-query board reload for each individual row, on every open
       * client. The store used to hide this behind a 2.5-second deaf window; now that boards land
       * promptly the burst is visible, so it is coalesced here, where it belongs. A change
       * queries once for whatever settled within a beat of it.
       *
       * ⚠️ Short on purpose. This delay is the floor on how quickly a friend's edit can appear,
       * and the point of the exercise is that it appears. 180ms is under the threshold where a
       * screen updating reads as a response to something rather than as a separate event.
       */
      const COALESCE_MS = 180
      let pending: ReturnType<typeof setTimeout> | null = null
      const refetch = () => {
        if (pending) return
        pending = setTimeout(() => {
          pending = null
          /* loadAll keeps the board for next mount itself, and only a whole one */
          void loadAll()
            .then(onExternalChange)
            .catch(() => undefined)
        }, COALESCE_MS)
      }
      for (const table of TABLES) {
        ch.on('postgres_changes', { event: '*', schema: 'public', table }, refetch)
      }
      subscribeLogged(ch, 'circuit-sync')
      return () => {
        emitExternal = null
        if (pending) clearTimeout(pending)
        pending = null
        void sb.removeChannel(ch)
      }
    },
  }
}
