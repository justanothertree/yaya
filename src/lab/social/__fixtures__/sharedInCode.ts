/**
 * How each Lab toy is shared, as the CODE says it — read from every toy's source and the Lab's
 * registry, never from ways.ts. Tests only: it holds every toy module's source as text.
 *
 * It is the other side of every check on ways.ts and on what is routed by it (tours, the bus's dice,
 * Follow): a test that took its "shared" from `playedTogether` would ask the registry whether the
 * registry is right, and agree with it whatever it said (CLAUDE.md §2, "a test built from the same
 * sum as the code confirms the mistake"). Moved here from tour.test.ts, whose ROOM_TOYS check was
 * the first to read the sources, so that every suite asks the same reading.
 */
import { MATCH_TOYS } from '../../matches/games'

const sources = import.meta.glob('../../../gpu/*Demo.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const registry = Object.values(
  import.meta.glob('../../../sections/labDemos.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)[0] as string

/* import { FourRowDemo } from '../gpu/FourRowDemo' … { id: 'fourrow', … Demo: FourRowDemo } */
const fileOf = new Map<string, string>()
for (const m of registry.matchAll(/import \{ (\w+) \} from '\.\.\/gpu\/(\w+)'/g))
  fileOf.set(m[1], m[2])
const idOf = new Map<string, string>()
for (const m of registry.matchAll(/id: '([a-z0-9-]+)',[\s\S]*?Demo: (\w+),/g)) idOf.set(m[2], m[1])

/** every toy the Lab's registry lists, in its order (catalog.test.ts holds META to the same list) */
export const LAB_IDS: readonly string[] = [...registry.matchAll(/^ {4}id: '([a-z0-9-]+)',$/gm)].map(
  (m) => m[1],
)

/**
 * The calls that make each way a toy is shared, as the code spells them. A toy is live when its
 * source opens a call table. ⚠️ A live table (the relay's, useLiveTable) is LIVE_TABLE_CALLS below,
 * and does not join this list yet: whether a toy at one also counts as ways.ts's `live` is step 7's
 * question, asked when there is a toy at one to route (docs/2026-11-23-lab-live-tables.md, step 6).
 */
export const LIVE_CALLS: readonly string[] = ['useLabRoom(']
/**
 * A toy plays at a live table when its source calls the table's hook. tour.ts's LIVE_TOYS is held
 * to exactly these by the census in ways.test.ts; it is empty while no toy does.
 */
export const LIVE_TABLE_CALLS: readonly string[] = ['useLiveTable(']
/**
 * A toy shares ghosts when its source mounts a call's ghosts (lab/social/useCallGhosts.ts): Bike
 * trials, since 3 Dec 2026. Time trial's ghost is your own best lap, kept on your machine, and is
 * not this.
 */
export const GHOST_CALLS: readonly string[] = ['useCallGhosts(']

/**
 * The Lab toys whose module source contains one of `calls`, sorted — and the toy files that do but
 * that the registry does not name, which a caller should expect to be none. `files` is the paths,
 * from the repository, of the toy modules it counted: everything the census accounts for, so that a
 * caller anywhere else in the site can be asked about (ways.test.ts's reach).
 */
export function callersOf(calls: readonly string[]): {
  ids: string[]
  unnamed: string[]
  files: string[]
} {
  const ids = new Set<string>()
  const unnamed: string[] = []
  const files: string[] = []
  for (const [path, src] of Object.entries(sources)) {
    if (!calls.some((c) => src.includes(c))) continue
    const file = path.split('/').pop()!.replace('.tsx', '')
    const demo = [...fileOf].find(([, f]) => f === file)?.[0]
    const id = demo && idOf.get(demo)
    if (id) {
      ids.add(id)
      files.push(new URL(path, 'file:///src/lab/social/__fixtures__/').pathname.slice(1))
    } else unnamed.push(file)
  }
  return { ids: [...ids].sort(), unnamed, files: files.sort() }
}

/** the toys with a call table */
export const LIVE_IN_CODE: ReadonlySet<string> = new Set(callersOf(LIVE_CALLS).ids)
/** the toys at a live table */
export const LIVE_TABLE_IN_CODE: ReadonlySet<string> = new Set(callersOf(LIVE_TABLE_CALLS).ids)
/** the toys a match by turns can be played on (games.ts, which games.test.ts ties to the server) */
export const TURNS_IN_CODE: ReadonlySet<string> = new Set(Object.keys(MATCH_TOYS))
/** the toys whose source sends a ghost to the call */
export const GHOSTS_IN_CODE: ReadonlySet<string> = new Set(callersOf(GHOST_CALLS).ids)
/** every toy friends on a call can play together, in any way */
export const SHARED_IN_CODE: ReadonlySet<string> = new Set([
  ...LIVE_IN_CODE,
  ...TURNS_IN_CODE,
  ...GHOSTS_IN_CODE,
])
