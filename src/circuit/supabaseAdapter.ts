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
import { CellRefused } from './cellRefused'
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
import { cellChanges, sessionsIn, withConverted, withSessions, type SessionSum } from './sessions'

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
const CLOUD_CACHE_KEY = 'circuit_cloud_cache_v1'
function readCloudCache(key: string): CircuitState | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const s = JSON.parse(raw) as CircuitState
    // a corrupt/outdated snapshot must never crash the board — validate the shape
    // the renderers rely on, else discard and load fresh
    const ok =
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
    localStorage.setItem(key, JSON.stringify(s))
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
const movieToRow = (m: Movie): MovieRow => ({
  id: m.id,
  title: m.title,
  kind: m.kind ?? 'movie',
  date: m.date ?? null,
  rt: m.rt ?? null,
  // an existing film's circuit goes back as it was. No circuit is a real answer: a just-me pick,
  // seen by whoever made it (3 Nov 2026 — a trigger used to fill one in, and no longer does)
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
   * The board as last loaded, by log id, with sessions in it — what a save compares against to say
   * which cells moved and what the screen saw under them. Also which people are linked to an
   * account, which decides how a day is saved.
   */
  let lastLogs = new Map<string, DayLog>()
  let linked = new Set<string>()
  /** the reviews and pools the server is known to hold, by id — what makes one new, see saveNew */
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
   * typing". A refusal rather than a wrong write, and still somebody's entry lost.
   *
   * ⚠️ ONLY A LINKED PERSON'S SAVES ARE IN `lastLogs`. Anybody else's day is written as the whole
   * row the screen shows and is not kept here, so for them this answer is the later board as it
   * landed — as it was before any of this, and as an older board landing has always been.
   */
  let asked = 0
  let landed: { at: number; board: CircuitState } | null = null

  /** what the write path compares against: the board on screen, by log id, and who is linked */
  function remember(s: CircuitState) {
    lastLogs = new Map(s.logs.map((l) => [l.id, l]))
    linked = new Set(s.people.filter((p) => !!p.ownerUserId).map((p) => p.id))
    onServer.circuit_movies = new Set(s.movies.map((m) => m.id))
    onServer.pools = new Set((s.pools ?? []).map((p) => p.id))
  }
  /**
   * Save a review or a pool: a row the server has never held goes as an INSERT, any other as the
   * upsert it always was.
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
   * redo. The upsert it used to be is right for all of those, because the row exists by then.
   */
  async function saveNew<R extends { id: ID }>(table: keyof typeof onServer, row: R) {
    if (!onServer[table].has(row.id)) {
      const { error } = await sb.from(table).insert(row)
      if (error && error.code !== DUPLICATE_KEY) throw new Error(error.message)
      onServer[table].add(row.id)
      if (!error) return
    }
    await must(sb.from(table).upsert(row))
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
      const later: CircuitState = { ...landed.board, logs: [...lastLogs.values()] }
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
    landed = { at, board: s }
    remember(s)
    loadedOnce = true
    /* the one place the board is kept for next visit, so the question above is asked of every copy */
    writeCloudCache(cacheKey, s)
    return s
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
        /* ⚠️ THE KEPT BOARD IS WHAT THE WRITE PATH COMPARES AGAINST UNTIL THE FRESH ONE LANDS. It is
           what is on screen, and it is the last load that came back whole. Without this, `lastLogs`
           and `linked` were empty for that beat: a linked person's day went out as a plain row and
           a day the screen showed holding sessions could be deleted. Only before the first fresh
           load — after it, `lastLogs` holds this session's own saves, which the cache does not. */
        if (!loadedOnce) remember(cached)
        // serve the snapshot instantly; the fresh board lands like a realtime update
        void loadAll()
          .then((s) => emitExternal?.(s))
          .catch(() => undefined)
        return unloaded.length ? { ...cached, loadFailed: unloaded } : cached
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
     * and refuses a save made against figures that have since moved. Anybody else's day is saved as
     * it always was. A server without the grid draft has no such function, and that one case falls
     * back to the old write — there are no sessions on such a server to protect.
     */
    async saveLog(l: DayLog) {
      mustBeLoaded('saveLog')
      if (!linked.has(l.personId)) {
        await must(sb.from('circuit_logs').upsert(logToRow(l)))
        return
      }
      const prev = lastLogs.get(l.id)
      for (const c of cellChanges(prev, l)) {
        const { error } = await sb.rpc('circuit_cell_set', {
          p_person: l.personId,
          p_exercise: c.eid,
          p_day: l.date,
          p_total: c.total,
          p_seen_sessions: c.seenSessions,
          p_seen_manual: c.seenManual,
        })
        if (
          error &&
          /circuit_cell_set|PGRST202|42883/.test(`${error.code} ${error.message}`) &&
          !prev?.sessions?.length
        ) {
          await must(sb.from('circuit_logs').upsert(logToRow({ ...l, sessions: undefined })))
          return
        }
        if (error) throw new CellRefused(error.message)
      }
      /* the sessions stay what they were until the board reloads; the grid's copy has none */
      lastLogs.set(l.id, { ...l, sessions: prev?.sessions })
    },
    async deleteLog(id: ID) {
      /* ⚠️ and the guard below asks the loaded board, so a board that did not load cannot answer it */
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
      await must(sb.from('circuit_logs').delete().eq('id', id))
    },
    async saveMovie(m: Movie) {
      await saveNew('circuit_movies', movieToRow(m))
    },
    async deleteMovie(id: ID) {
      await must(sb.from('circuit_movies').delete().eq('id', id))
      onServer.circuit_movies.delete(id)
    },
    async saveWatchlist(w: WatchlistItem) {
      await must(sb.from('circuit_watchlist').upsert(wlToRow(w)))
    },
    async deleteWatchlist(id: ID) {
      await must(sb.from('circuit_watchlist').delete().eq('id', id))
    },
    async savePool(p: Pool) {
      await saveNew('pools', poolToRow(p))
    },
    async deletePool(id: ID) {
      await must(sb.from('pools').delete().eq('id', id))
      onServer.pools.delete(id)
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
      await must(
        sb.from('circuit_ratings').upsert(
          {
            movie_id: r.movieId,
            user_id: r.userId,
            score: r.score,
            icons: r.icons ?? null,
            review: r.review ?? null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'movie_id,user_id' },
        ),
      )
    },
    async deleteRating(id: ID) {
      mustBeLoaded('deleteRating')
      const [movieId, userId] = id.split('::')
      if (!movieId || !userId) return
      await must(sb.from('circuit_ratings').delete().eq('movie_id', movieId).eq('user_id', userId))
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
