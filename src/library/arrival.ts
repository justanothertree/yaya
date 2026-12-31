/**
 * Whether this visit's sync has brought the account's library to this browser yet, and how it went.
 *
 * ⚠️ "NONE" AND "NOT YET" LOOK THE SAME IN THE STORES. Signed in on a new device, a member's
 * minions, songs and pictures arrive a moment after the page does (App starts the sync once the
 * session is confirmed), and until then every store is truthfully empty. A room that answers an
 * empty store with "make one first" would be saying it to somebody who has twelve.
 *
 * ⚠️ ITS OWN FILE, WITH NOTHING IMPORTED, so App can write it and a room can ask it without either
 * of them pulling in cloud.ts and the Supabase client behind it.
 */
export type Arrival =
  /** no sync has answered yet — which is also what a visit with nobody signed in says, for good */
  | 'waiting'
  /** the library of whoever is signed in has been read, and whatever it held is in the stores */
  | 'here'
  /** it was not read, so an empty store says nothing about the account */
  | 'failed'

/** how the visit's one sync went */
let answer: Arrival = 'waiting'
/** the account that sync is for: the first one signed in since the page loaded */
let syncedFor: string | null = null
/** somebody else is signed in now, whose library nothing on this page has asked for */
let another = false
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

export const libraryArrival = (): Arrival => (another ? 'failed' : answer)

export function subscribeArrival(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/**
 * App, saying who is signed in, every time it hears.
 *
 * ⚠️ ONE SYNC A PAGE LOAD, AND IT IS THE FIRST ACCOUNT'S (App's `startedSync`). On a shared
 * computer the next member to sign in on the same tab gets none, so the first one's 'here' said an
 * account holding twelve minions had been read and was empty. Theirs has not been read, and
 * 'failed' is the word for that: the page load that answers it is the one that reads it.
 */
export function noteLibraryAccount(uid: string): void {
  syncedFor ??= uid
  const other = uid !== syncedFor
  if (other === another) return
  another = other
  tell()
}

/**
 * App, saying how the sync went.
 *
 * ⚠️ THE FIRST ANSWER IS THE ANSWER, because App syncs once a page load and never asks again (see
 * `startedSync`). What can follow it is a throw from the watcher App starts next, and a library
 * that has arrived has not un-arrived because watching it failed.
 */
export function noteLibraryArrival(how: 'here' | 'failed'): void {
  if (answer !== 'waiting') return
  answer = how
  tell()
}
