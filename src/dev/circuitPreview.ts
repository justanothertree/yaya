/**
 * ── DEV-ONLY: the Circuit board, signed in, with no session ─────────────────────────────────────
 *
 * The grid half of recorded-once (OPEN-DECISIONS §19g) could not be reached in the Browser pane at
 * all: signed out, the Circuit runs on its local demo store, which has no sessions, no cell writer
 * and no refusals. So a cell that shows "12 from Chronicle sessions", a typed 20 stored as 8, and a
 * typed 10 refused had all shipped on unit tests and SQL alone.
 *
 * ⚠️ THE REAL ADAPTER, WITH A DOUBLE WHERE THE NETWORK WAS. `createSupabaseAdapter` runs unchanged
 * — the loads, `withSessions`, `cellChanges`, the cell writer and `CellRefused` — over a client that
 * answers from dev/chroniclePreview.ts. Replacing the adapter instead would have tested this file.
 *
 * ⚠️ ONE STORE WITH CHRONICLE'S PREVIEW. The people, the typed days and the sets are the ones the
 * Chronicle room reads, so a set counted at the counter lands in its cell, and a cell typed here is
 * the manual part a Gym goal adds. The server functions copied there are copied in their own words;
 * when the double and the room agree, that is still one source, not two (CLAUDE.md §2).
 *
 * Reached only through `connect.ts`, behind `import.meta.env.DEV && previewMember` and a dynamic
 * import, so the production bundle has no path to it. Grep `dist/` for `pv-friend` to check.
 *
 * NOT MODELLED, deliberately: the conversion (nobody in the double is converted, which is the only
 * state production can be in until a cutover), realtime for sets (§20b — there is none), admins.
 */
import { createSupabaseAdapter } from '../circuit/supabaseAdapter'
import type { CircuitAdapter } from '../circuit/adapter'
import { PREVIEW_GROUPS, PREVIEW_ME } from './previewMember'
import {
  pvCellSet,
  pvCircuitLogDrop,
  pvCircuitLogPut,
  pvCircuitLogs,
  pvCircuitPeople,
  pvGiveCircuit,
  pvSessionSums,
} from './chroniclePreview'

/** its own cache, so a real session on this origin never paints the preview's board */
const CACHE_KEY = 'circuit_preview_cache_v1'

type Row = Record<string, unknown>
type Answer = { data: unknown; error: { message: string; code: string } | null }
const ok = (data: unknown = null): Answer => ({ data, error: null })
const no = (message: string, code = 'P0001'): Answer => ({ data: null, error: { message, code } })

/**
 * Somebody else's person, linked to their own account: on a member's board it is read-only, and the
 * cell writer refuses it. ⚠️ THE PREVIEW HAS NO UID, so the grid's own `canEdit` lets you type into
 * it — which a signed-in board would not — and the refusal comes from the server's rule instead.
 */
const FRIEND = {
  id: 'pv-friend',
  name: 'Jordan',
  color: '#5aa0e6',
  goal: 60,
  exercises: [{ id: 'pv-fx-row', name: 'Row', unit: 'min', mult: 2, col: 0, row: 0 }],
  col_labels: ['Cardio'],
  owner_user_id: 'preview-jordan',
  visibility: 'members',
}

/** the grid's layout for YOUR people — the part of circuit_people Chronicle does not read */
const layout = new Map<string, { name: string; color: string; goal: number; cols: string[] }>([
  ['pv-person', { name: 'Preview You', color: '#e6a05a', goal: 100, cols: ['Gym', 'Other'] }],
])
const place = new Map<string, { mult: number; col: number; row: number }>()

function peopleRows(): Row[] {
  const mine = pvCircuitPeople().map((p) => {
    const l = layout.get(p.id) ?? { name: p.id, color: '#888', goal: 100, cols: ['Exercises'] }
    return {
      id: p.id,
      name: l.name,
      color: l.color,
      goal: l.goal,
      exercises: p.exercises.map((x, i) => ({
        id: x.id,
        name: x.name,
        unit: x.unit ?? 'reps',
        ...(place.get(x.id) ?? { mult: 1, col: i < 2 ? 0 : 1, row: i < 2 ? i : i - 2 }),
      })),
      col_labels: l.cols,
      owner_user_id: PREVIEW_ME.id,
      visibility: 'private',
    }
  })
  return [...mine, FRIEND]
}

function logRows(): Row[] {
  return pvCircuitLogs().map((g) => ({
    id: g.id,
    person_id: g.person,
    date: g.date,
    entries: g.entries,
    img: null,
    picture: g.picture ?? null,
  }))
}

/** the reviews and their ratings. Nothing else here reads them, so they are this file's to keep */
const reviews: Record<string, Map<string, Row>> = {
  circuit_movies: new Map(),
  circuit_ratings: new Map(),
}
const keyOf = (row: Row) => String(row.id ?? `${String(row.movie_id)}::${String(row.user_id)}`)
/** a title as it is now; its ratings go with it when it goes */
function putReview(table: string, key: string, row: Row | null) {
  if (row) reviews[table].set(key, row)
  else reviews[table].delete(key)
  if (!row && table === 'circuit_movies')
    for (const [k, r] of reviews.circuit_ratings)
      if (r.movie_id === key) reviews.circuit_ratings.delete(k)
  echo()
}

function select(table: string): Row[] {
  switch (table) {
    case 'circuit_movies':
    case 'circuit_ratings':
      return [...reviews[table].values()].map((r) => ({ ...r }))
    case 'circuit_people':
      return peopleRows()
    case 'circuit_logs':
      return logRows()
    case 'circuit_person_groups':
      return [
        { person_id: 'pv-person', group_id: PREVIEW_GROUPS[0].id },
        { person_id: FRIEND.id, group_id: PREVIEW_GROUPS[0].id },
      ]
    case 'circuit_groups':
      return PREVIEW_GROUPS.map((g) => ({ ...g }))
    default:
      return []
  }
}

/** what a write to a watched table does: tells the board, a beat later, the way realtime would */
const handlers = new Set<() => void>()
const echo = () => setTimeout(() => handlers.forEach((h) => h()), 30)

/**
 * ⚠️ A SERVER TAKES TIME TO ANSWER, AND THIS DOUBLE TOOK NONE. Every answer came back in the tick
 * it was asked, so two orderings the live site has could not happen here: a board read before a
 * save and landing after it, and a save still out when the next one starts. Both refused cells
 * typed one after another (circuit/rapidEntry.test.ts), and the pane showed neither.
 *
 * Off unless asked for, in milliseconds:
 *   localStorage.circuit_preview_lag = '{"read":1500,"write":900}'
 * A read is answered with what the double held WHEN IT WAS ASKED, that much later. A write is made
 * when it is asked and ANSWERED that much later, and its echo goes out as it always did. The key
 * is read on every call, so it can be changed without a reload.
 */
const LAG_KEY = 'circuit_preview_lag'
function lag(kind: 'read' | 'write'): number {
  try {
    const set: unknown = JSON.parse(localStorage.getItem(LAG_KEY) ?? 'null')
    const ms = Number((set as Record<string, unknown> | null)?.[kind])
    return ms > 0 && Number.isFinite(ms) ? ms : 0
  } catch {
    return 0
  }
}
/**
 * An answer already made, handed over once the lag asked for has passed. It can be called off, as a
 * supabase-js request can, and that changes nothing here: the write was made when it was asked, so
 * a lag past the adapter's own wait is a server that took the write and whose answer never came.
 */
function later<T>(kind: 'read' | 'write', answer: T) {
  const ms = lag(kind)
  const said = ms
    ? new Promise<T>((done) => setTimeout(() => done(answer), ms))
    : Promise.resolve(answer)
  return Object.assign(said, { abortSignal: () => said })
}

function upsert(table: string, row: Row): Answer {
  if (table === 'circuit_logs') {
    const refused = pvCircuitLogPut({
      id: String(row.id),
      person: String(row.person_id),
      date: String(row.date),
      entries: (row.entries as Array<{ eid: string; val: number }>) ?? [],
    })
    if (refused) return no(refused.why)
    echo()
    return ok()
  }
  if (table === 'circuit_people') {
    const id = String(row.id)
    if (!pvCircuitPeople().some((p) => p.id === id)) {
      return no('new row violates row-level security policy for table "circuit_people"')
    }
    const ex = (row.exercises as Array<Record<string, unknown>>) ?? []
    for (const x of ex) {
      place.set(String(x.id), {
        mult: Number(x.mult) || 1,
        col: Number(x.col) || 0,
        row: Number(x.row) || 0,
      })
    }
    layout.set(id, {
      name: String(row.name),
      color: String(row.color ?? '#888'),
      goal: Number(row.goal) || 100,
      cols: (row.col_labels as string[]) ?? [],
    })
    /* ⚠️ the exercise list is the part Chronicle reads, so it goes back into the shared store */
    pvGiveCircuit(
      id,
      ex.map((x) => ({ id: String(x.id), name: String(x.name ?? ''), unit: String(x.unit ?? '') })),
    )
    echo()
    return ok()
  }
  if (reviews[table]) {
    const was = reviews[table].get(keyOf(row)) ?? { created_by: PREVIEW_ME.id }
    putReview(table, keyOf(row), { ...was, ...row })
    return ok()
  }
  /* pools and votes have nothing to do with the grid; accepted and forgotten */
  return ok()
}

function rpc(name: string, args: Record<string, unknown>): Answer {
  const from = String(args.p_from ?? '')
  const to = String(args.p_to ?? '')
  switch (name) {
    case 'circuit_session_sums':
      return ok(pvSessionSums(from, to))
    /* asked only once CONVERSION_DEPLOYED is on (boardLoad.ts); production has no such function */
    case 'circuit_manual_sums':
      return ok({ converted: [], manual: [] })
    case 'circuit_cell_set': {
      const got = pvCellSet(
        String(args.p_person),
        String(args.p_exercise),
        String(args.p_day),
        Number(args.p_total),
        Number(args.p_seen_sessions),
        Number(args.p_seen_manual),
      )
      if ('why' in got) return no(got.why)
      echo()
      return ok(got)
    }
    default:
      return no(`Could not find the function public.${name} in the schema cache`)
  }
}

/** `@>` between two jsonb lists of cells: everything in `b` is somewhere in `a`, in any order */
const holdsAll = (a: Row[], b: Row[]) =>
  b.every((want) => a.some((has) => Object.entries(want).every(([k, v]) => has[k] === v)))

/**
 * A row, or nothing when its key is there already. A new review or pool comes this way too
 * (supabaseAdapter's addRow), and a pool is never there already: upsert forgets it.
 */
function insert(table: string, row: Row): Answer {
  const there =
    table === 'circuit_logs'
      ? pvCircuitLogs().some((g) => g.id === row.id)
      : reviews[table]?.has(keyOf(row))
  if (there) return no(`duplicate key value violates unique constraint "${table}_pkey"`, '23505')
  return upsert(table, row)
}

const dropping = (table: string, r: Row) => {
  if (table === 'circuit_logs') {
    pvCircuitLogDrop(String(r.id))
    echo()
  } else putReview(table, keyOf(r), null)
  return { id: r.id }
}
const editing = (cols: Row) => (table: string, r: Row) => {
  const now = { ...r, ...cols }
  putReview(table, keyOf(r), now)
  return now
}

/**
 * A thenable that runs once awaited, and can be narrowed first — PostgREST's shape. ⚠️ EVERY
 * CONDITION IS ASKED OF THE ROW, and one that matches nothing is no error: it answers with no rows.
 * A double that took the row on its id alone would show a day being cleared that the server keeps,
 * and an edit of a title that is not there.
 */
function narrowed(table: string, each: (table: string, r: Row) => Row) {
  const where: Array<(r: Row) => boolean> = []
  const run = (): Answer => {
    if ((table !== 'circuit_logs' && !reviews[table]) || !where.length) return ok([])
    const hit = select(table).filter((r) => where.every((asks) => asks(r)))
    return ok(hit.map((r) => each(table, r)))
  }
  const q = {
    eq(col: string, v: string) {
      where.push((r) => r[col] === v)
      return q
    },
    containedBy(col: string, v: string) {
      where.push((r) => holdsAll(JSON.parse(v) as Row[], r[col] as Row[]))
      return q
    },
    is(col: string, v: null) {
      where.push((r) => (r[col] ?? null) === v)
      return q
    },
    select: () => q,
    abortSignal: () => q,
    then<T>(res: (a: Answer) => T, rej?: (e: unknown) => T) {
      return later('write', run()).then(res, rej)
    },
  }
  return q
}

const client = {
  from(table: string) {
    return {
      select: () => later('read', ok(select(table))),
      upsert: (row: Row) => later('write', upsert(table, row)),
      insert: (row: Row) => later('write', insert(table, row)),
      update: (cols: Row) => narrowed(table, editing(cols)),
      delete: () => narrowed(table, dropping),
    }
  },
  /* the cell writer is the one function here that writes */
  rpc: (name: string, args: Record<string, unknown> = {}) =>
    later(name === 'circuit_cell_set' ? 'write' : 'read', rpc(name, args)),
  channel() {
    const ch = {
      on(_kind: string, _filter: unknown, cb: () => void) {
        handlers.add(cb)
        return ch
      },
      subscribe(cb?: (status: string) => void) {
        cb?.('SUBSCRIBED')
        return ch
      },
    }
    return ch
  },
  removeChannel: () => {
    handlers.clear()
    return Promise.resolve('ok')
  },
}

type Client = NonNullable<NonNullable<Parameters<typeof createSupabaseAdapter>[0]>['client']>

/**
 * The adapter the Circuit gets in the preview. ⚠️ ITS CACHE IS CLEARED ON THE WAY IN, because the
 * store behind it is built fresh on every page load and the cache is not: a board painted from the
 * previous page would show cells this page's store has never held — and a check read straight
 * after a reload would be reading the cache, not the double.
 */
export function createPreviewCircuitAdapter(): CircuitAdapter {
  try {
    localStorage.removeItem(CACHE_KEY)
  } catch {
    /* the cache is an optimisation; without it the board loads from the double */
  }
  return createSupabaseAdapter({ client: client as unknown as Client, cacheKey: CACHE_KEY })
}
