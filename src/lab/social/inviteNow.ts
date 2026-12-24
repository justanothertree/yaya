import type { Invite } from './tour'

/**
 * A follow's invite as this browser shows it now (Bring friends, 30 Nov 2026), and the one way to
 * press it: a store in held.ts's shape, like busNow, so the line above the toy (BusPanel's BusLine,
 * through useAboveLine) can draw it without re-rendering the Lab round it.
 *
 * useFollow writes it, and only one Lab at a time: the first to write holds it, and a second Lab
 * mounted at once is kept waiting, its latest kept, until the first lets go — the owner token
 * useBus keeps for the bus, for the same reason (two Labs writing one line would each overwrite the
 * other's). Nothing here is sent or stored.
 */
export type InviteNow = {
  invite: Invite | null
  /** you are following now: the invite wins the slot over the bus line (useAboveLine) */
  following: boolean
  join: (i: Invite) => void
}

const IDLE: InviteNow = { invite: null, following: false, join: () => {} }
let now: InviteNow = IDLE
let owner: object | null = null
/** what each waiting Lab last wanted shown, in the order they asked */
const waiting = new Map<object, InviteNow>()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

export const inviteNow = {
  get: (): InviteNow => now,
  set(token: object, next: InviteNow) {
    if (owner !== null && owner !== token) {
      waiting.set(token, next)
      return
    }
    owner = token
    if (next.invite === now.invite && next.following === now.following && next.join === now.join)
      return
    now = next
    tell()
  },
  /** a Lab unmounting: the next one waiting takes the line with what it last asked for */
  release(token: object) {
    waiting.delete(token)
    if (owner !== token) return
    owner = null
    now = IDLE
    const [first] = waiting
    if (first) {
      waiting.delete(first[0])
      owner = first[0]
      now = first[1]
    }
    tell()
  },
  /** press the invite, as whichever Lab drew it */
  join: (i: Invite) => now.join(i),
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  },
}
