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
 *
 * ⚠️ AN ANSWER IS KEPT UNTIL SOMETHING SAYS IT CHANGED, OR IT MAY HAVE — not for the page's life.
 * A different account signing in or out (`watchSession` below), or a circle saved on Account IN
 * THIS PAGE (`rosterChanged`, at the bottom), forgets it and the open choosers ask again. A circle
 * saved anywhere else — another tab, the phone — cannot say so here, so the page coming back, or
 * another chooser opening, asks again quietly once the answer is older than `FRESH_FOR_MS`
 * (`watchReturn`), and no circle can be copied while that question is out (`checking`). What that
 * still misses, plainly: a trip elsewhere to edit a circle that leaves and comes back inside
 * `FRESH_FOR_MS` of this page's last answer; and a page that never loses focus while another
 * device edits — the desktop left in front while the phone takes somebody out of a circle. Each
 * can still copy the old circle.
 * A friendship accepted or ended on a profile or in Chat's people list calls nothing — those
 * writes live in two places — so it is caught only by that same age rule, and that staleness is
 * the lesser one: an ex-friend still offered is a name the server drops from the list, where a
 * stale circle's copy is a grant it keeps.
 */
/**
 * ⚠️ `checking`: AN ANSWER STILL DRAWN WHILE IT IS ASKED AGAIN, which is the one moment its
 * circles must not be copied. The re-read is quiet so the choosers do not flash "Loading…" at
 * every return — but a chooser opened onto an old answer, or a press in the round trip after
 * coming back, otherwise filled from exactly the circle the question was asked to replace, and
 * the server keeps any accepted friend on a Certain list (found in review). The friends' names
 * stay pressable: a name is the member's own choice, where a circle is a copy of a list that may
 * have changed.
 */
type Snapshot = Reading<Roster> & { retrying: boolean; checking?: boolean }
let snapshot: Snapshot = { state: 'loading', retrying: false }
let asking = false
const listeners = new Set<() => void>()

/**
 * How old an answer may be and still be drawn without asking again, when the page comes back or
 * another chooser opens.
 *
 * ⚠️ FIVE SECONDS, NOT THIRTY, because of what it has to be shorter than. The edit this exists to
 * catch is the natural one: a chooser shows "Nearest (2)", the member remembers somebody should
 * not be in it, switches to the tab with Account open, takes them out and switches back. That is
 * a matter of seconds — an estimate, not a measurement — and comfortably inside half a minute, so
 * thirty would have let exactly that press copy the old circle. What it has to be longer than is
 * one return's burst of events (focus and visibilitychange arrive together) and a page of choosers
 * mounting at once; `asking` already makes those one question while it is out, and this keeps a
 * second event just after the answer lands from asking again. One read of two small RPCs per
 * return at most, and only while something that draws the roster is open: a chooser, or the
 * profile's Seen-by friend picker (Profile.tsx, SeenAsWho).
 */
const FRESH_FOR_MS = 5_000
/** when the answer drawn now arrived, by `Date.now()` */
let answeredAt = 0
const old = () => Date.now() - answeredAt >= FRESH_FOR_MS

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
    forget(!!uid)
  })
}

/**
 * ⚠️ AND READ AGAIN WHEN THE PAGE COMES BACK, because `rosterChanged` reaches only this page's copy
 * of the module. A circle edited in another tab, or on the phone while this tab sat open on the
 * desktop, said nothing here, and the old circle was kept for the page's life — so pressing it put
 * back somebody the member had just taken out, where the server keeps them as a grant (found in
 * review). Coming back is when an edit made elsewhere can have happened, so that is when this asks.
 *
 * QUIETLY: the answer stays drawn until the new one lands, rather than every chooser on the page
 * flashing "Loading your friends…" at each tab switch. It is `ask()` itself, so there is still one
 * question in flight at most, and `generation` still decides: an account change or a circle saved
 * here while it is out throws its answer away for the newer one.
 *
 * ⚠️ BUT A READ AGAIN THAT FAILS IS SAID, NOT PAPERED OVER WITH THE OLD ANSWER. Only an answer is
 * kept, and this one was asked again because it was too old to copy a circle from; keeping it
 * after the question failed would go on drawing exactly the circle the question was for. So it is
 * published like any failed read — the chooser says it couldn't load, with Retry.
 *
 * Only while something is listening: with nothing drawing the roster there is nothing to redraw,
 * and the next thing to draw it finds an old answer and asks for itself (`subscribe`). Registered on first use, like
 * `watchSession`, so this file still has no side effect at module scope for rollup to keep.
 */
let watchingReturn = false

function watchReturn() {
  if (watchingReturn) return
  watchingReturn = true
  const back = () => {
    if (document.visibilityState !== 'visible') return
    if (listeners.size && snapshot.state === 'ok' && old()) ask()
  }
  window.addEventListener('focus', back)
  document.addEventListener('visibilitychange', back)
}

/**
 * Drop the answer and any question still in flight — its answer is about a roster that no longer
 * exists — and, if `again` and a chooser is open, ask now. With none open, the next one to open
 * finds no answer and asks for itself.
 */
function forget(again: boolean) {
  generation++
  asking = false
  publish({ state: 'loading', retrying: false })
  if (again && listeners.size) ask()
}

function publish(next: Snapshot) {
  snapshot = next
  for (const hear of listeners) hear()
}

function ask() {
  if (asking) return
  asking = true
  const mine = generation
  /* an answer being asked again is drawn, and not copied from, until the new one lands */
  if (snapshot.state === 'ok') publish({ ...snapshot, checking: true })
  /* settled: getting the client throws with no Supabase configured, which is a failed read too */
  void settled(fetchRoster()).then((r) => {
    /* asked before `forget`: for an account no longer signed in, or about circles since edited */
    if (mine !== generation) return
    asking = false
    if (r.ok) answeredAt = Date.now()
    publish(
      r.ok ? { state: 'ok', data: r.data, retrying: false } : { state: 'failed', retrying: false },
    )
  })
}

function subscribe(hear: () => void) {
  listeners.add(hear)
  /* nothing to ask in the workbench, and nothing to ask again while the answer is younger than
     `FRESH_FOR_MS` — `forget` is what ends one, and an older one is asked again quietly, still
     drawn until the new one lands (`watchReturn`) */
  if (!previewMember) {
    watchSession()
    watchReturn()
    if (snapshot.state !== 'ok' || old()) ask()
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
export function useFriendRoster(): Reading<Roster> & {
  retry: () => void
  retrying: boolean
  /** an answer drawn while it is asked again — no circle is copied from it (see `Snapshot`) */
  checking?: boolean
} {
  const s = useSyncExternalStore(subscribe, current)
  if (previewMember) {
    preview ??= { state: 'ok', data: previewRoster(), retrying: false }
    return { ...preview, retry }
  }
  return { ...s, retry }
}

/**
 * Your friends or your circles just changed: forget the answer and ask again.
 *
 * ⚠️ A CIRCLE IS COPIED WHEN IT IS PRESSED, so the copy has to be of the circle as it is NOW. The
 * answer used to be dropped only when the account changed, so taking somebody out of "Nearest" on
 * Account and then pressing Nearest in a chooser — same page, same member — filled the list from
 * the circle as it was before the edit. The server keeps any accepted friend on a Certain list, so
 * that put back somebody the member had just taken out, as a real grant. CirclesCard calls this
 * after every write that SAVED; a refused one changed nothing, so nothing is forgotten.
 *
 * ⚠️ IT REACHES THIS PAGE AND NO OTHER. A circle saved in another tab or on another device never
 * calls it here; `watchReturn` covers that case by reading again when the page comes back, and not
 * completely — see the header above `snapshot` for what can still copy the old circle.
 *
 * Nothing in the workbench: its roster is the stand-in above, and there is no server to ask.
 */
export function rosterChanged() {
  if (previewMember) return
  forget(true)
}
