// Signed-out public board data. The home-page demo seeds its local sandbox from this:
// a dummy "Example" persona to freely tinker with, plus everyone who opted their Circuit
// into the public board (visibility = 'public') fetched live via the anon RPC circuit_public().
//
// ⚠️ MOVIES AND WATCHLIST COME FROM THE RPC TOO. This used to say they "stay from the
// bundled Evan slice", and that stopped being true when the board started returning them — see
// `slice.movies ?? publicSeed.movies` below, where the bundle is the FALLBACK and not the source.
// The stale sentence cost real time: it is the reason a category that was missing from the RPC's
// result got chased into the bundled seed instead, which was never where it came from.
//
// ⚠️ SO WHAT THE RPC SELECTS IS WHAT THE DEMO SHOWS. If circuit_public() omits a column,
// every signed-out visitor sees the type's default for it however fresh the bundle is — which is
// why every review reads as a film there while the live table has games, food and drinks in it.
//
// Falls back to the bundled slice if there's no backend or the fetch fails, which is also what a
// visitor sees for the first paint before the round trip lands.
import type { CircuitState, DayLog, Movie, Person, WatchlistItem } from './types'
import { emptyCircuitState } from './types'
import { safeColor } from './catColors'
import { getSupabaseClient } from '../finance/client'
import { hasFinanceSupabaseEnv } from '../finance/env'
import { todayISO } from './dates'
import { publicSeed } from './publicSeed'

// An obviously-sample person so visitors have something of their own to play with.
const demoPerson: Person = {
  id: 'demo',
  name: 'Example',
  color: '#22cc78',
  goal: 100,
  colLabels: ['Body', 'Cardio'],
  exercises: [
    { id: 'd1', name: 'Pushups', unit: 'reps', mult: 1, cat: 'arms', col: 0, row: 0 },
    { id: 'd2', name: 'Squats', unit: 'reps', mult: 1, cat: 'legs', col: 0, row: 1 },
    { id: 'd3', name: 'Plank', unit: 'min', mult: 10, cat: 'core', col: 0, row: 2 },
    { id: 'd4', name: 'Run', unit: 'mi', mult: 32, cat: 'run', col: 1, row: 0 },
  ],
}
const demoLogs: DayLog[] = [
  {
    id: 'dl1',
    personId: 'demo',
    date: todayISO(),
    entries: [
      { eid: 'd1', val: 40 },
      { eid: 'd4', val: 2 },
    ],
  },
]

type PublicSlice = {
  people?: Person[]
  logs?: DayLog[]
  movies?: Movie[]
  watchlist?: WatchlistItem[]
}

/** The board bundled into the build — demo persona + the last-known public slice. Shown
 *  instantly so the page is never blank while the live board loads (Firefox's cross-site
 *  fetch can be slow), and used as the fallback when there's no backend / the fetch fails. */
export const bundledPublicBoard = (): CircuitState => ({
  ...emptyCircuitState(),
  people: [demoPerson, ...publicSeed.people],
  logs: [...demoLogs, ...publicSeed.logs],
  movies: publicSeed.movies,
  watchlist: publicSeed.watchlist,
})

/** Live public board: demo persona + opted-in public people/logs (+ movies). `live` is true
 *  only when the anon RPC actually returned data, so callers can avoid overwriting a good
 *  cached board with the bundled fallback on a transient/blocked fetch. */
export async function fetchPublicCircuit(): Promise<{ state: CircuitState; live: boolean }> {
  if (!hasFinanceSupabaseEnv()) return { state: bundledPublicBoard(), live: false }
  try {
    const { data, error } = await getSupabaseClient().rpc('circuit_public')
    if (error || !data) return { state: bundledPublicBoard(), live: false }
    const slice = data as PublicSlice
    return {
      state: {
        ...emptyCircuitState(),
        /**
         * ⚠️ CHECKED HERE TOO, NOT ONLY WHERE A MEMBER'S BOARD LOADS. `circuit_people.color` is
         * plain text the owner of a person can write anything into, and every place it is drawn
         * is a style. rowToPerson has let only a hex colour through since 22 Dec, but that is
         * the signed-in reader. This one hands circuit_public()'s rows to the same drawing code
         * for everybody who is signed OUT, which is the larger audience of the two.
         */
        people: [
          demoPerson,
          ...(slice.people ?? []).map((p) => ({ ...p, color: safeColor(p.color) })),
        ],
        logs: [...demoLogs, ...(slice.logs ?? [])],
        /**
         * ⚠️ BOTH SIDES OF THIS `??` ARE EMPTY NOW, AND THAT IS THE POINT RATHER THAN A BUG.
         * This comment used to say "ratings/votes filtered to public people", which was true of
         * the films and never true of the watchlist — that select had no filter at all. Both are
         * group data: a film title belongs to the group it was watched in, not to whoever rated
         * it, and `circuit_public()` now only serves groups where EVERY person is public. There
         * are none, so a signed-out visitor sees no film board.
         *
         * The fallback is empty too, deliberately: `publicSeed` used to bundle 74 of those films
         * and 110 pool titles into the build, shown on first paint and whenever this fetch
         * fails — so fixing only the server would have changed nothing a visitor ever saw.
         *
         * ⚠️ AND NOTE THE `??` CANNOT RESTORE THEM EITHER WAY: an empty array is not nullish, so
         * a live board that returns `[]` keeps `[]`. The seed is a fallback for a FAILED fetch,
         * not for an empty answer.
         */
        movies: slice.movies ?? publicSeed.movies,
        watchlist: slice.watchlist ?? publicSeed.watchlist,
      },
      live: true,
    }
  } catch {
    return { state: bundledPublicBoard(), live: false }
  }
}
