// Tiny external store for The Circuit. React subscribes via useSyncExternalStore;
// mutations update local state optimistically, then persist through whatever adapter
// was supplied to init() — localStorage when signed out, Supabase + realtime when in.
//
// Every mutation is a reversible command (save/delete on one collection), so the
// store keeps a 30-step undo/redo history. Signing in or out resets it; a realtime
// change from somebody else does not — see adoptState for why.
import { CellRefused } from './cellRefused'
import { NotMoved } from './notMoved'
import { BoardNotLoaded, boardToShow } from './boardLoad'
import { isBare, stepDay } from './sessions'
import { useSyncExternalStore } from 'react'
import type { CircuitAdapter } from './adapter'
import { showToast } from './toast'
import { answered } from '../auth/answered'
import { isAuthDenial, peekPersistedUserId } from '../finance/auth'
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
import { emptyCircuitState } from './types'

export interface HistoryState {
  canUndo: boolean
  canRedo: boolean
}

export interface CircuitStore {
  init(adapter: CircuitAdapter): Promise<void>
  /** The same board, fetched fresh — see the implementation, and OPEN-DECISIONS §20b. */
  refresh(): Promise<void>
  getState(): CircuitState
  subscribe(listener: () => void): () => void
  getHistoryState(): HistoryState
  undo(): Promise<void>
  redo(): Promise<void>
  savePerson(p: Person): Promise<void>
  deletePerson(id: ID): Promise<void>
  /**
   * `shown` is the day as it was on screen when this was typed. Left out, it is the day as it is on
   * the board now; the grid says it, because a board can land between a keystroke and its save.
   */
  saveLog(log: DayLog, shown?: DayLog): Promise<void>
  deleteLog(id: ID, shown?: DayLog): Promise<void>
  saveMovie(m: Movie): Promise<void>
  deleteMovie(id: ID): Promise<void>
  /**
   * Put a title you added, and that is in no circuit, into one you are in.
   *
   * ⚠️ NOT LIKE THE REST OF THESE. It shows people something, so nothing on the board changes until the
   * server says it has moved. It throws NotMoved when it has not, for the dialog to say, and it is not
   * in the undo history: a title is not taken back out of a circuit.
   */
  moveMovie(id: ID, groupId: string): Promise<void>
  saveWatchlist(w: WatchlistItem): Promise<void>
  deleteWatchlist(id: ID): Promise<void>
  savePool(p: Pool): Promise<void>
  deletePool(id: ID): Promise<void>
  saveVote(v: PoolVote): Promise<void>
  deleteVote(id: ID): Promise<void>
  /**
   * Whether it landed. When it did not, the store has said why and taken it back off the board, so
   * there is nothing to hang a photo on and nothing more to say.
   */
  saveRating(r: Rating): Promise<boolean>
  deleteRating(id: ID): Promise<void>
  /** circuit_rating_picture has taken this, so the board has it. ⚠️ It writes nothing: that call did. */
  pictureHung(id: ID, picture: string | null): void
}

function upsert<T extends { id: ID }>(arr: T[], item: T): T[] {
  const i = arr.findIndex((x) => x.id === item.id)
  if (i === -1) return [...arr, item]
  const next = arr.slice()
  next[i] = item
  return next
}
const removeById = <T extends { id: ID }>(arr: T[], id: ID): T[] => arr.filter((x) => x.id !== id)
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

// ---- command model for undo/redo ------------------------------------------
type Coll = 'people' | 'logs' | 'movies' | 'watchlist' | 'pools' | 'votes' | 'ratings'
type Entity = Person | DayLog | Movie | WatchlistItem | Pool | PoolVote | Rating
type Op = { kind: 'save'; coll: Coll; item: Entity } | { kind: 'delete'; coll: Coll; id: ID }
interface HistEntry {
  do: Op
  undo: Op
}
const HISTORY_LIMIT = 30
const METHOD = {
  people: { save: 'savePerson', del: 'deletePerson' },
  logs: { save: 'saveLog', del: 'deleteLog' },
  movies: { save: 'saveMovie', del: 'deleteMovie' },
  watchlist: { save: 'saveWatchlist', del: 'deleteWatchlist' },
  pools: { save: 'savePool', del: 'deletePool' },
  votes: { save: 'saveVote', del: 'deleteVote' },
  ratings: { save: 'saveRating', del: 'deleteRating' },
} as const

/**
 * A rating as the board will have it once it is saved.
 *
 * ⚠️ A SAVE SAYS NOTHING ABOUT THE PHOTO, here or on the server: circuit_rating_picture is the only
 * thing that writes it. Painted as it was sent, a save took the photo off the board; an undo, a redo
 * and the replay below each put back the one there was when they were made.
 */
const withItsPhoto = (s: CircuitState, r: Rating): Rating => ({
  ...r,
  picture: s.ratings?.find((x) => x.id === r.id)?.picture,
})
function applyOpToState(s: CircuitState, op: Op): CircuitState {
  if (op.kind === 'save' && op.coll === 'ratings')
    op = { ...op, item: withItsPhoto(s, op.item as Rating) }
  /* ⚠️ `?? []`: pools and votes are optional on CircuitState so a board cached before they
     existed still deserialises, and a cached board is exactly what the first op lands on */
  const arr = (s[op.coll] ?? []) as Array<{ id: ID }>
  if (op.kind === 'delete') return { ...s, [op.coll]: removeById(arr, op.id) }
  let item: Entity = op.item
  if (op.coll === 'movies') {
    /* ⚠️ A SAVE OF A TITLE THAT IS THERE DOES NOT SAY WHICH CIRCUIT IT IS IN, here or on the server. An
       undo, a redo and the replay below each hold the title as it was, which can be before it moved */
    const there = s.movies.find((m) => m.id === item.id)
    if (there) item = { ...(item as Movie), groupId: there.groupId }
  }
  return { ...s, [op.coll]: upsert(arr, item) }
}
/**
 * The day on screen that a save or a clear is about to replace, and null when the board shows no
 * such day. Asked BEFORE it is painted, and only of a day: see CircuitAdapter.saveLog for why the
 * adapter has to be told.
 */
function dayShown(s: CircuitState, op: Op): DayLog | null | undefined {
  if (op.coll !== 'logs') return undefined
  const id = op.kind === 'save' ? (op.item as DayLog).id : op.id
  return s.logs.find((l) => l.id === id) ?? null
}
function persistOp(a: CircuitAdapter, op: Op, shown?: DayLog | null): Promise<void> {
  if (op.kind === 'save') {
    if (op.coll === 'logs') return a.saveLog(op.item as DayLog, shown)
    const fn = a[METHOD[op.coll].save] as (x: Entity) => Promise<void>
    return fn(op.item)
  }
  if (op.coll === 'logs') return a.deleteLog(op.id, shown)
  const fn = a[METHOD[op.coll].del] as (id: ID) => Promise<void>
  return fn(op.id)
}
/** collection + row, the identity a replayed op is keyed by */
function opKey(op: Op): string {
  return `${op.coll}:${op.kind === 'save' ? (op.item as { id: ID }).id : op.id}`
}

/** The inverse command, computed against the state *before* op is applied. */
function inverseOf(s: CircuitState, op: Op): Op {
  const arr = (s[op.coll] ?? []) as Array<{ id: ID }>
  const id = op.kind === 'save' ? (op.item as { id: ID }).id : op.id
  const prev = arr.find((x) => x.id === id)
  if (prev) return { kind: 'save', coll: op.coll, item: clone(prev) as Entity }
  return { kind: 'delete', coll: op.coll, id }
}

/**
 * One edit undone or redone, as the write to make now: `was` is the op that left things as that edit
 * has them, `to` the one that takes them the other way. Null when it cannot be, see stepDay.
 *
 * ⚠️ A DAY IS THE ONE ROW TWO ROOMS AND TWO DEVICES WRITE IN PARTS, so for a day it is the cells that
 * edit moved, put on the day as it is. Anything else is put back whole: see adoptState.
 */
function stepOp(s: CircuitState, was: Op, to: Op): Op | null {
  if (to.coll !== 'logs') return to
  const id = to.kind === 'save' ? to.item.id : to.id
  const dayOf = (op: Op) => (op.kind === 'save' ? (op.item as DayLog) : undefined)
  const now = s.logs.find((l) => l.id === id)
  const day = stepDay(now, dayOf(was), dayOf(to))
  if (!day) return null
  return isBare(day)
    ? { kind: 'delete', coll: 'logs', id }
    : { kind: 'save', coll: 'logs', item: day }
}

/**
 * Why a write did not land, in the one sentence there is room for.
 *
 * ⚠️ THE ROW-POLICY CASE HAS TO BE TESTED FIRST, because it shares SQLSTATE 42501 with a
 * genuine auth denial and isAuthDenial matches on that code. Checking auth first would tell
 * somebody their session had ended while they were perfectly signed in — which is worse than the
 * "check your connection" it replaced, because it sends them off to sign in again and again.
 *
 * ⚠️ AND A REFUSED ROW IS NOT THE USER'S FAULT, so the message does not ask them to do
 * anything. A policy that says no to a write the UI offered is a bug in the rules or in what the
 * page sent; nobody can fix it by retrying, and pretending otherwise is how somebody ends up
 * typing the same review five times. (See docs/2026-09-13-a-review-could-never-be-added.sql for
 * the one that prompted this: every new review had been refused for weeks.)
 */
function reasonFor(err: unknown): string {
  /* ⚠️ a cell the server refused for a reason it can name says that reason — see CellRefused */
  if (err instanceof CellRefused) return `Not saved — ${err.message}`
  /* a write made from a board that did not load — see boardLoad.ts */
  if (err instanceof BoardNotLoaded) return 'Not saved — the board didn’t load. Retry first.'
  const msg = String((err as { message?: unknown })?.message ?? '')
  if (/row-level security|violates row-level/i.test(msg))
    return 'Not saved — the database refused it. That is a bug here, not something you did.'
  if (isAuthDenial(err)) return 'Not saved — your session has ended. Sign in again.'
  return 'Not saved — check your connection'
}

export function createCircuitStore(): CircuitStore {
  let state: CircuitState = emptyCircuitState()
  let adapter: CircuitAdapter | null = null
  let unsub: (() => void) | null = null
  const listeners = new Set<() => void>()
  const undoStack: HistEntry[] = []
  const redoStack: HistEntry[] = []
  let histSnap: HistoryState = { canUndo: false, canRedo: false }
  /**
   * Our own recent writes, replayed on top of any snapshot that arrives while they might still
   * be in flight.
   *
   * ⚠️ THIS REPLACED A 2.5-SECOND DEAF WINDOW, and the window had a hole in it. Realtime hands
   * us a whole fresh board on any change — including the echo of our own write — and applying
   * one mid-edit reverted the optimistic change we had just painted. The fix was to ignore
   * incoming boards for 2.5s after any local write and reconcile once things went quiet. But
   * "quiet" was measured from OUR writing, and the reconcile was scheduled once rather than
   * rescheduled: keep adding things for ten seconds and a friend's change that arrived in the
   * middle was not deferred, it was DROPPED, until the next unrelated event happened to bring
   * it in. Two people adding options at the same time is the one moment the pool exists for,
   * and it was the one moment each of them went blind to the other.
   *
   * Replaying is both simpler and more correct than deferring. A save we have not confirmed is
   * re-applied over the snapshot; a delete is re-removed. If the snapshot already contains our
   * write the replay changes nothing, and if it was queried before our write committed — the
   * real race, and the reason this outlives the promise resolving — it stops the row flickering
   * out and back. After a few seconds the server is simply right and we stop arguing with it.
   */
  const recent = new Map<string, { op: Op; at: number; out: boolean }>()
  const RECENT_MS = 4000
  /**
   * ⚠️ AND A TITLE OR A RATING WITH NO ANSWER YET IS NOT "AFTER A FEW SECONDS". On a slow phone an add
   * took longer than that, a board landed without it, and the title just added went off the screen until
   * the next one. So those two stay while they are out, and the few seconds start with the answer. Only
   * those two: the adapter gives up on one after fifteen seconds, and the rest can wait for ever.
   */
  const held = ({ op, out }: { op: Op; out: boolean }) =>
    out && (op.coll === 'movies' || op.coll === 'ratings')
  /** how many refreshes have been sent, which of them is on screen, and who waits for which */
  let asked = 0
  let shown = 0
  const waiting = new Map<number, () => void>()
  /** the refresh that is out, or has been for too long to wait for, and the one to run after it */
  let refreshing: Promise<void> | null = null
  let queued: Promise<void> | null = null

  const emit = () => listeners.forEach((l) => l())
  const refreshHist = () => {
    const cu = undoStack.length > 0
    const cr = redoStack.length > 0
    if (cu !== histSnap.canUndo || cr !== histSnap.canRedo) histSnap = { canUndo: cu, canRedo: cr }
  }
  const need = (): CircuitAdapter => {
    if (!adapter) throw new Error('circuit store not initialized')
    return adapter
  }
  /**
   * ⚠️ A WRITE THAT FAILED USED TO LOOK EXACTLY LIKE ONE THAT WORKED.
   *
   * State is applied optimistically and was never rolled back, the rejection went to the
   * console, and the promise resolved successfully — so a member logging their day offline,
   * or after their token expired, saw the entry appear, the undo stack advance, and no
   * error. It was gone on the next reload with nothing to explain it.
   *
   * Same shape as the mark_activity_seen bug already fixed in useNotifications ("do not let
   * the bell claim it cleared"). Reloading discards the edit, which is the point: what is on
   * screen should be what actually exists. Saying so is the part that was missing.
   */
  const persistFailed = (what: string, err: unknown) => {
    console.error(`[circuit] ${what} failed`, err)
    /**
     * ⚠️ "CHECK YOUR CONNECTION" WAS A GUESS, and for the commonest cause it was the wrong
     * guess pointing at the wrong fix. A write refused because the session has expired looks
     * nothing like a flaky network from the database's side — Postgres returns 42501, PostgREST
     * turns that into PGRST301, and the message is the literal "permission denied for ..." — but
     * both arrived here as one sentence telling somebody to check a connection that was fine.
     * They reload, the session is still dead, it fails again, and nothing on screen ever says the
     * word "sign in".
     *
     * isAuthDenial already knew the difference; Investments has used it for exactly this since
     * the dead-session work. The Circuit simply never asked.
     */
    showToast(reasonFor(err))
    const a = adapter
    if (a)
      void a
        .load()
        .then((next) => {
          /* somebody else's, when they have signed in since */
          if (adapter === a) replaceState(next)
        })
        .catch(() => undefined)
  }
  const clearHistory = () => {
    undoStack.length = 0
    redoStack.length = 0
    refreshHist()
  }
  /** A different board entirely — a sign-in, a sign-out, or a write we had to take back. */
  const replaceState = (next: CircuitState) => {
    state = next
    clearHistory()
    emit()
  }
  /**
   * A newer version of the SAME board, from realtime. Undo survives it.
   *
   * ⚠️ THIS USED TO CLEAR THE HISTORY, on the reasoning that the base had shifted underneath us.
   * That was safe only while realtime was being ignored for 2.5s after every local write: once
   * boards land promptly, YOUR OWN WRITE ECHOES BACK as a change like any other, so clearing
   * here would empty the undo stack a moment after every single edit — undo would be permanently
   * greyed out on a board with more than one person on it, and nobody would ever learn why.
   *
   * Keeping it is coherent rather than merely convenient. Each entry is a whole-row save of what
   * that row looked like before, so applying it to a newer board restores that row and touches
   * nothing else. Where it collides with somebody else's edit to the same row, the loser is the
   * earlier write — which is the rule this whole store already runs on (see the same argument in
   * party/transport.ts). A stale undo is survivable; an undo button that quietly stops working
   * is not. ⚠️ NOT A DAY'S NUMBERS: a stale one there took sittings and another device's typing with
   * it, so for a day an entry is the cells it moved (stepOp).
   */
  /* ⚠️ through boardToShow: a load that FAILED keeps the board on screen and only marks it, so a
     blip never trades somebody's board for a blank (see boardLoad.ts) */
  const adoptState = (next: CircuitState) => {
    state = boardToShow(state, next)
    emit()
  }
  /** An incoming board, with our own too-recent writes put back on top. See `recent`. */
  const withRecent = (next: CircuitState): CircuitState => {
    const now = Date.now()
    let out = next
    // insertion order, so several edits to the same board replay in the order they were made
    for (const [key, entry] of recent) {
      if (!held(entry) && now - entry.at > RECENT_MS) {
        recent.delete(key)
        continue
      }
      out = applyOpToState(out, entry.op)
    }
    return out
  }
  /**
   * Apply an op locally, remember it briefly, and persist it.
   *
   * ⚠️ A FAILED WRITE IS FORGOTTEN IMMEDIATELY, before persistFailed reloads. Replaying it over
   * the board we are about to fetch would paint the edit back on — the precise illusion that
   * reload exists to dispel.
   */
  const runOp = (op: Op, what: string, shown?: DayLog | null): Promise<boolean> => {
    const key = opKey(op)
    const mine = { op, at: Date.now(), out: true }
    recent.set(key, mine)
    return persistOp(need(), op, shown).then(
      () => {
        if (held(mine)) mine.at = Date.now()
        mine.out = false
        return true
      },
      (err) => {
        /* and not a later write of the same thing, which may land */
        if (recent.get(key) === mine) recent.delete(key)
        persistFailed(what, err)
        return false
      },
    )
  }
  /**
   * The title a step would delete from under somebody else's rating of it, or null.
   *
   * ⚠️ UNDO HAS NO QUESTION IN FRONT OF IT. ✕ says what goes with a title; taking back "I added Fargo" is
   * the same delete, a rating goes with its title, and it was somebody else's writing that went. Signed
   * out there is nobody else's: the demo's undo is as it was.
   */
  const ratedByOthers = (op: Op): Movie | null => {
    const me = peekPersistedUserId()
    if (!me || op.kind !== 'delete' || op.coll !== 'movies') return null
    if (!state.ratings?.some((r) => r.movieId === op.id && r.userId !== me)) return null
    return state.movies.find((m) => m.id === op.id) ?? null
  }
  /** What most writes are: if it did not land that has been said, and nobody asks. */
  const dispatch = (op: Op, record: boolean, shown?: DayLog | null): Promise<void> =>
    sendOp(op, record, shown).then(() => undefined)
  /** The same, answering whether it landed. */
  const sendOp = (op: Op, record: boolean, shown = dayShown(state, op)): Promise<boolean> => {
    const inv = inverseOf(state, op)
    state = applyOpToState(state, op)
    if (record) {
      undoStack.push({ do: op, undo: inv })
      if (undoStack.length > HISTORY_LIMIT) undoStack.shift()
      redoStack.length = 0
    }
    refreshHist()
    emit()
    return runOp(op, 'save', shown)
  }
  /** One entry taken back or put again, and kept for the other button. */
  const step = (entry: HistEntry, was: Op, to: Op, onto: HistEntry[], what: 'undo' | 'redo') => {
    const op = stepOp(state, was, to)
    const rated = op && ratedByOthers(op)
    if (!op || rated) {
      /* the entry goes: it is about a number, or a title, that is not as it was any more */
      refreshHist()
      emit()
      showToast(
        `Not ${what === 'undo' ? 'undone' : 'redone'} — ` +
          (rated ? `somebody else has rated “${rated.title}”` : 'that day has changed since'),
      )
      return Promise.resolve()
    }
    const shown = dayShown(state, op)
    state = applyOpToState(state, op)
    onto.push(entry)
    refreshHist()
    emit()
    return runOp(op, what, shown).then(() => undefined)
  }

  const store: CircuitStore = {
    async init(a) {
      if (adapter === a) return
      if (unsub) {
        unsub()
        unsub = null
      }
      adapter = a
      recent.clear()
      /* ⚠️ WITH WHAT WAS TYPED WHILE IT WAS OUT PUT BACK ON TOP. The first load can be the last to
         land: on an invite link the join's refresh brings a board first, and a cell can be typed
         on it. A save still on its way when this arrived was wiped off the screen and then
         succeeded — and the next cell typed on that day sent the wiped one back to its old value
         as if that had been typed (review, 10 Dec 2026). `recent` was cleared a line above, so
         all it can hold here is writes made on THIS adapter since. */
      const first = await a.load()
      /* ⚠️ AND NOT ONCE ANOTHER HAS TAKEN OVER, here and below. Somebody signed out, or somebody else
         signed in, while this was on its way: it was painted over theirs, and then listened to */
      if (adapter !== a) return
      replaceState(withRecent(first))
      // Every board from elsewhere lands straight away — including the echo of our own write,
      // which is why `recent` exists to put the last few seconds of our edits back on top.
      unsub = a.subscribe((external) => {
        if (adapter === a) adoptState(withRecent(external))
      })
    },
    /**
     * ⚠️ THE CIRCUIT OPENING AGAIN FETCHES THE BOARD AGAIN (OPEN-DECISIONS §20b, Evan's answer of
     * 9 Nov: "reload the board when the Circuit opens again, no realtime"). Realtime covers the
     * Circuit's own tables and nothing tells the board about Chronicle's sets — so a cell's "change
     * them there" sent somebody to Chronicle, they took a set back, came back to the same tab, and
     * the cell still showed the old total. Measured in the preview: typing then was refused, "that
     * day changed while you were typing — it is now 0", which is correct and reads like a fault.
     *
     * It lands the way a realtime board does — adopted, our last few seconds of writes replayed on
     * top, undo kept — because it IS the same board, newer. One at a time; a failure leaves the
     * board on screen as it was, which is what it was before this existed.
     *
     * ⚠️ ONE AT A TIME, AND A CALL WHILE ONE IS OUT RUNS AGAIN AFTER IT — it used to return at once.
     * The one in flight was asked before whatever the new caller just did, so dropping the call
     * dropped the very change it was made for: a circuit joined while the Circuit was refreshing
     * was not on the board (found 4 Dec 2026). Every caller in that window shares the one run
     * after, so a burst still costs two fetches, and each caller's promise settles once a board that
     * includes the moment it asked has come, or the one it asked for has failed.
     *
     * ⚠️ THIS ORDERS refresh() AGAINST refresh() AND NOTHING ELSE. The room's first load, the
     * refresh behind a kept board and a friend's edit all fetch the board too, outside this queue —
     * so it is the ADAPTER that keeps a board asked for earlier from landing over one asked for
     * later (`landed` in supabaseAdapter.ts), which on an invite link is the case that matters.
     */
    refresh: function refresh(): Promise<void> {
      if (!adapter?.reload) return Promise.resolve()
      if (refreshing) {
        queued ??= refreshing.then(() => {
          queued = null
          return refresh()
        })
        return queued
      }
      const a = adapter
      const reload = a.reload!
      const mine = ++asked
      const told = new Promise<void>((done) => waiting.set(mine, done))
      const answer = (async () => {
        let whole = false
        try {
          const next = await reload()
          /* not over the answer to one asked for since, when it comes after it */
          if (adapter === a && mine > shown) {
            shown = mine
            whole = !next.loadFailed?.length
            adoptState(withRecent(next))
          } else if (adapter === a && !next.loadFailed?.length && state.loadFailed?.length) {
            /* ⚠️ NOR OVER ONE THAT FAILED, which has the board from before with a mark on it, and the mark
               is what keeps Save and Add me shut. This one is whole, and from before whatever the later
               was asked for: a join, or a rating. But the line is back, so ask for the board again */
            void refresh()
          }
        } catch {
          /* the board on screen stays; the next change or reload brings the rest */
        }
        for (const [n, done] of waiting)
          if (n === mine || (whole && n < mine)) {
            waiting.delete(n)
            done()
          }
      })()
      /* ⚠️ THE NEXT ONE DOES NOT WAIT FOR EVER, AND WHOEVER ASKED DOES. On a line that had stalled, whatever
         was asked for next waited behind one that was not coming, so Retry sent nothing. But to say
         "answered" when it was not is worse: a circuit just joined offered Add me beside the claim the join
         had filed (review, 2 Jan 2027). A button that is waiting has its own limit, where it is drawn. */
      refreshing = answered(answer)
        .catch(() => undefined)
        .finally(() => {
          refreshing = null
        })
      return told
    },
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getHistoryState: () => histSnap,
    undo() {
      const e = undoStack.pop()
      return e ? step(e, e.do, e.undo, redoStack, 'undo') : Promise.resolve()
    },
    redo() {
      const e = redoStack.pop()
      return e ? step(e, e.undo, e.do, undoStack, 'redo') : Promise.resolve()
    },
    savePerson: (p) => dispatch({ kind: 'save', coll: 'people', item: p }, true),
    deletePerson: (id) => dispatch({ kind: 'delete', coll: 'people', id }, true),
    saveLog: (log, shown) => dispatch({ kind: 'save', coll: 'logs', item: log }, true, shown),
    deleteLog: (id, shown) => dispatch({ kind: 'delete', coll: 'logs', id }, true, shown),
    saveMovie: (m) => dispatch({ kind: 'save', coll: 'movies', item: m }, true),
    deleteMovie: (id) => dispatch({ kind: 'delete', coll: 'movies', id }, true),
    async moveMovie(id, groupId) {
      const a = need()
      /* today the database would take one into a circuit you are not in, so it is asked here */
      if (!a.moveMovie || !state.groups?.some((g) => g.id === groupId)) throw new NotMoved()
      try {
        await a.moveMovie(id, groupId)
      } catch (e) {
        /* this board may be what is behind: the title is in a circuit already, or gone */
        void store.refresh()
        throw e
      }
      if (adapter !== a) return
      const moved = <T extends Op>(op: T): T =>
        op.kind === 'save' && op.coll === 'movies' && op.item.id === id
          ? { ...op, item: { ...op.item, groupId } }
          : op
      /* and wherever the title is kept to be put back from: undone and redone, or deleted and brought
         back, it goes in again as a new one and has to say where */
      for (const e of [...undoStack, ...redoStack]) {
        e.do = moved(e.do)
        e.undo = moved(e.undo)
      }
      for (const r of recent.values()) r.op = moved(r.op)
      state = { ...state, movies: state.movies.map((m) => (m.id === id ? { ...m, groupId } : m)) }
      emit()
    },
    saveWatchlist: (w) => dispatch({ kind: 'save', coll: 'watchlist', item: w }, true),
    deleteWatchlist: (id) => dispatch({ kind: 'delete', coll: 'watchlist', id }, true),
    savePool: (p) => dispatch({ kind: 'save', coll: 'pools', item: p }, true),
    deletePool: (id) => dispatch({ kind: 'delete', coll: 'pools', id }, true),
    /* ⚠️ NOT recorded for undo. Ctrl+Z on the fitness board taking back somebody's vote in a
       pool three screens away is not an undo, it is a surprise — and a vote is one tap to
       reverse in the place it was cast. */
    saveVote: (v) => dispatch({ kind: 'save', coll: 'votes', item: v }, false),
    deleteVote: (id) => dispatch({ kind: 'delete', coll: 'votes', id }, false),
    pictureHung(id, picture) {
      state = {
        ...state,
        ratings: state.ratings?.map((r) => (r.id === id ? { ...r, picture } : r)),
      }
      emit()
    },
    /* ⚠️ recorded for undo, unlike a vote: a rating is written work — a note, tags, a score —
       and taking one back by accident should be recoverable the way any other edit is */
    saveRating: (r) => sendOp({ kind: 'save', coll: 'ratings', item: r }, true),
    deleteRating: (id) => dispatch({ kind: 'delete', coll: 'ratings', id }, true),
  }
  return store
}

/** App-wide singleton. Call connectCircuit() (see connect.ts) to wire an adapter. */
export const circuitStore = createCircuitStore()

/** React hook: re-renders on any Circuit state change. */
export function useCircuit(): CircuitState {
  return useSyncExternalStore(circuitStore.subscribe, circuitStore.getState)
}

/** React hook: undo/redo availability. */
export function useCircuitHistory(): HistoryState {
  return useSyncExternalStore(circuitStore.subscribe, circuitStore.getHistoryState)
}
