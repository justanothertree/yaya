import { KIND } from './notKept'

/**
 * What the sync called something else this visit, because the account already had a different thing
 * under that name — and what it left on the account when it was asked to delete it.
 *
 * ⚠️ IT HAPPENS LONG AFTER THE SAVE, so there is no button to answer beside. Somebody saves a minion
 * called Rex, the network comes back a minute later, and only then is it known that the account
 * holds another Rex. Theirs is left alone and this one becomes "Rex 2" — which nobody would
 * understand on finding it, so it is said, over whatever room they are in by then.
 *
 * ⚠️ PURE, AND APART FROM cloud.ts, for the reason notKept.ts gives: App and the rooms read this
 * without pulling the Supabase client in.
 */
export type Renamed = {
  kind: string
  from: string
  /** what it is called now, or null when it is the account's that was kept, and not deleted */
  to: string | null
  /** a minion took another name, and a drawing under its old one did not: it is another picture */
  drawingStays?: boolean
}

/** everything not put away, whoever's */
let kept: Renamed[] = []
/** and what of it is about the account signed in, or the last one that was */
let list: Renamed[] = []
let reader: string | null = null
/** whose account each is about */
const whose = new WeakMap<Renamed, string>()
const theirs = () =>
  reader === null ? kept : kept.filter((r) => (whose.get(r) ?? reader) === reader)
/** all of them this visit, put away or not: see nowCalledSince */
const all: Renamed[] = []
const listeners = new Set<(now: readonly Renamed[]) => void>()
const tell = (now: readonly Renamed[]) => listeners.forEach((l) => l(now))

/** Everything not yet put away. The same array until something changes. */
export const renamed = (): Renamed[] => list

/** `fn` is handed what has just happened, which is nothing when the list was put away. */
export const subscribeRenamed = (fn: (now: readonly Renamed[]) => void): (() => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function noteRenamed(items: readonly Renamed[], who?: string) {
  if (who) items.forEach((r) => whose.set(r, who))
  kept = [...kept, ...items]
  list = theirs()
  all.push(...items)
  tell(items)
}

/**
 * Somebody has signed in: what was said about a different account is not said to them, and is still there
 * when that one is back.
 *
 * ⚠️ ONLY THEN, and not on signing out, for the reason noteAccount has (notKept.ts): the same person
 * coming back has not read it yet. ⚠️ And the names stay in `all`, because what a room has open is still
 * called something else.
 */
export function renamedAccount(who: string) {
  if (reader === who) return
  reader = who
  const now = theirs()
  if (now.length === list.length && now.every((r, i) => r === list[i])) return
  list = now
  tell([])
}

export function putAwayRenamed() {
  if (!list.length) return
  kept = kept.filter((r) => !list.includes(r))
  list = []
  tell([])
}

/**
 * What somebody holding `name` should hold now: Paint's open picture, its unsaved draft.
 *
 * ⚠️ OR THE NEXT KEEP MAKES A THIRD. Paint offers the name it opened with, so a picture that became
 * "Rex 2" underneath it would be kept again as "Rex", step aside again, and be "Rex 3".
 *
 * ⚠️ A MINION COUNTS AS WELL AS A DRAWING, because the drawing it was made from may be gone, and Paint
 * is where it came from. Not when a drawing of that name is still here: that is nearly always what is
 * open, unless the Minions page opened a minion that only shares the name.
 */
export function nowCalled(now: readonly Renamed[], name: string): string {
  const same = (r: Renamed, was: string) => r.from.trim().toLowerCase() === was.trim().toLowerCase()
  const drawn = (r: Renamed) => r.kind === 'art' || (r.kind === 'pet' && !r.drawingStays)
  return now.reduce((was, r) => (r.to !== null && drawn(r) && same(r, was) ? r.to : was), name)
}

/** A place in this visit's renames, to hold beside a name that may be used a good while later. */
export const renamesSoFar = () => all.length

/** What was called `name` at that place, now. An Undo brings a name back, and so can an open box. */
export const nowCalledSince = (place: number, name: string) => nowCalled(all.slice(place), name)

/**
 * What a minion saved as `name` is called now. The one above is about pictures, and leaves some out.
 *
 * ⚠️ THE LAST ONE THAT WAS CALLED THAT. A second Rex in one visit is "Rex 3", and followed from the first
 * it was "Rex 2", which is the other creature.
 */
export function petNowCalled(name: string): string {
  const pets = all.filter((r) => r.kind === 'pet').map((r) => ({ ...r, drawingStays: false }))
  const said = (n: string) => n.trim().toLowerCase()
  const last = pets.map((r) => said(r.from)).lastIndexOf(said(name))
  return last < 0 ? name : nowCalled(pets.slice(last), name)
}

/**
 * One line for each, and one for the pair Save minion makes: a minion and its drawing are renamed
 * together, and are one thing to the person who saved them.
 */
export function renamedLines(items: readonly Renamed[]): string[] {
  const lines = new Map<string, { item: Renamed; kinds: string[] }>()
  for (const item of items) {
    const key = JSON.stringify([item.from, item.to])
    const kinds = [...(lines.get(key)?.kinds ?? []), KIND[item.kind] ?? item.kind]
    lines.set(key, { item, kinds: [...new Set(kinds)] })
  }
  return [...lines.values()].map(({ item: { from, to }, kinds }) => {
    const what = kinds.sort().reverse().join(' and ')
    const both = kinds.length > 1
    return to === null
      ? `Your account has a different ${what} called “${from}”. ${both ? 'They were' : 'It was'} kept, so you will see ${both ? 'them' : 'it'} here again.`
      : `Your account already has a different “${from}”, so the ${what} you saved here ${both ? 'are' : 'is'} now “${to}”.`
  })
}
