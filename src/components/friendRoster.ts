import { useSyncExternalStore } from 'react'
import { getSupabaseClient } from '../finance/client'
import { onAuthStateChange } from '../finance/auth'
import { previewMember } from '../dev/previewMember'
import { read, settled, type Read } from '../lib/read'
import type { Reading } from '../lib/useRead'

/**
 * Who you may put on a Certain list, and the circles that fill one in.
 *
 * ⚠️ ITS OWN MODULE SO `CertainChooser.tsx` ONLY EXPORTS COMPONENTS — the same reason
 * `visibilityLabels.ts` sits beside `VisibilityPicker.tsx` rather than inside it. Mixing a hook
 * in with components breaks fast refresh, and eslint says so as an error rather than a warning.
 *
 * ⚠️ ONE CACHE, ONE DEFINITION OF "FRIEND". Two things ask this question — the chooser, and the
 * profile's "view as" row, which has to offer a friend to look through the eyes of — and two
 * fetches of the same answer are two things that can disagree. The accepted filter in particular
 * belongs here: `list_friends` returns pending requests in both directions, and the server drops
 * a name that is not an accepted friend, so offering one would be a control that appears to work
 * and silently does nothing.
 */
export type Friend = { username: string; name: string; status: string }
export type Circle = { id: string; name: string; members: { username: string; name: string }[] }
export type Roster = { friends: Friend[]; circles: Circle[] }

/**
 * Stand-ins, so every surface that uses this can be inspected in the workbench.
 *
 * ⚠️ A FUNCTION, NOT A CONST, AND NOT EXPORTED — the bundle reason written up at length in
 * previewMember.ts and repeated in CirclesCard.tsx. A statement-level call at module scope is a
 * side effect rollup cannot prove pure, so it keeps the whole file; and an `export const`
 * reachable from a lazily-loaded chunk ships whatever it holds however many
 * `import.meta.env.DEV` guards surround its readers.
 *
 * ⚠️ AND IT IS A SECOND COPY OF `CirclesCard`'s FIXTURE, deliberately. Sharing one would mean
 * exporting it from somewhere both files can import, which is exactly the shape that shipped
 * 2.78 kB of invented fixture to real users once already. Duplication inside the fold is the
 * cheaper mistake. Every name is invented: this file is committed to a public repo.
 */
function previewRoster(): Roster {
  return {
    friends: [
      { username: 'quill', name: 'Quill', status: 'accepted' },
      { username: 'marlow', name: 'Marlow', status: 'accepted' },
      { username: 'bramble', name: 'Bramble', status: 'accepted' },
    ],
    circles: [
      {
        id: 'pv-circle-near',
        name: 'Nearest',
        members: [{ username: 'quill', name: 'Quill' }],
      },
    ],
  }
}

/**
 * Both reads or neither. Each list is `[]` on the server when there is nothing in it — a table
 * function and a `coalesce(…, '[]')` — so a null here never came from an answer.
 */
async function fetchRoster(): Promise<Read<Roster>> {
  const sb = getSupabaseClient()
  const [f, c] = await Promise.all([
    read<Friend[]>(sb.rpc('list_friends')),
    read<Circle[]>(sb.rpc('my_visibility_circles')),
  ])
  if (!f.ok) return f
  /* ⚠️ THE CIRCLES TOO: a roster drawn without them drops "Fill from a circle" with no word */
  if (!c.ok) return c
  /* accepted only — see the header */
  return {
    ok: true,
    data: { friends: f.data.filter((x) => x.status === 'accepted'), circles: c.data },
  }
}

/**
 * ⚠️ CACHED AT MODULE LEVEL BECAUSE THE BLOCK EDITOR MOUNTS ONE CHOOSER PER BLOCK. Twenty blocks
 * on a page would be twenty `list_friends` round trips for one answer that is the same every
 * time. Plain `let`s with no call at module scope, so this file holds no side effect for rollup
 * to keep — the same shape `useMyCeiling` uses, for the same reason.
 *
 * ⚠️ AND ONLY AN ANSWER IS KEPT. This used to turn a failed `list_friends` into `friends: []` and
 * cache THAT until a reload, so every chooser on the site said "You haven’t added any friends
 * yet, so this is the same as Only me" about items whose list does let friends see them, and the
 * profile's "Seen by" offered nobody to look through the eyes of (Supabase failure audit,
 * friendRoster.ts:66). A failure is published as one, and the next chooser to open asks again.
 *
 * ⚠️ ONE STORE THAT EVERY CHOOSER LISTENS TO, rather than a copy in each, because a Retry is one
 * question: pressed on one block's chooser, it answers all twenty.
 */
type Snapshot = Reading<Roster> & { retrying: boolean }
let snapshot: Snapshot = { state: 'loading', retrying: false }
let asking = false
const listeners = new Set<() => void>()

/**
 * ⚠️ THE ROSTER BELONGS TO THE ACCOUNT THAT READ IT. The page outlives a session — signing out
 * does not reload, and neither does signing in as somebody else — so a module-level answer kept
 * for "the page's life" is kept across accounts: the next member's Certain chooser offered the
 * last member's friends, and a list saved from it would name people who are not theirs. So the
 * store listens to the session, and when the account changes it forgets the answer and any
 * question still in flight (`generation`), and asks again for whoever is signed in now.
 *
 * Only an explicit SIGNED_OUT or a different user counts: the auth library also emits a null
 * session mid-refresh, and reacting to that would throw away a good answer (see connect.ts).
 * Subscribed on first use rather than at module scope, so this file still has no side effect for
 * rollup to keep.
 */
let generation = 0
let owner: string | null | undefined
let watching = false

function watchSession() {
  if (watching) return
  watching = true
  onAuthStateChange((event, session) => {
    if (!session?.user && event !== 'SIGNED_OUT') return
    const uid = session?.user?.id ?? null
    if (owner === undefined || uid === owner) {
      owner = uid
      return
    }
    owner = uid
    generation++
    asking = false
    publish({ state: 'loading', retrying: false })
    if (uid && listeners.size) ask()
  })
}

function publish(next: Snapshot) {
  snapshot = next
  for (const hear of listeners) hear()
}

function ask() {
  if (asking) return
  asking = true
  const mine = generation
  /* settled: getting the client throws with no Supabase configured, which is a failed read too */
  void settled(fetchRoster()).then((r) => {
    /* asked for an account that is no longer signed in: its answer is somebody else's */
    if (mine !== generation) return
    asking = false
    publish(
      r.ok ? { state: 'ok', data: r.data, retrying: false } : { state: 'failed', retrying: false },
    )
  })
}

function subscribe(hear: () => void) {
  listeners.add(hear)
  /* nothing to ask in the workbench, and nothing to ask again once there is an answer */
  if (!previewMember) {
    watchSession()
    if (snapshot.state !== 'ok') ask()
  }
  return () => {
    listeners.delete(hear)
  }
}

function retry() {
  if (snapshot.state !== 'failed' || snapshot.retrying) return
  publish({ state: 'failed', retrying: true })
  ask()
}

const current = () => snapshot
let preview: Snapshot | undefined

/**
 * Loading, your friends, or a failure with Retry — the same shape `useRead` gives a screen, so a
 * failure has to be drawn as one: `data` is undefined unless the state is `ok`.
 */
export function useFriendRoster(): Reading<Roster> & { retry: () => void; retrying: boolean } {
  const s = useSyncExternalStore(subscribe, current)
  if (previewMember) {
    preview ??= { state: 'ok', data: previewRoster(), retrying: false }
    return { ...preview, retry }
  }
  return { ...s, retry }
}
