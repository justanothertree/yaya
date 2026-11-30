import { loadKept, writeKept } from '../../gpu/stored'

/**
 * Whom you follow on the Lab (TourStrip's Follow), or null — a store in held.ts's shape, so the
 * party can read it when it says where you are (party.ts's announceHere, through gate.ts's
 * labWhere) and say it again the moment it changes.
 *
 * ⚠️ ONLY YOUR OWN PRESS SETS IT. Follow and Stop, a toy you pick yourself (GpuLab's pick, a link),
 * the follow ending in words (useFollow), and the Lab unmounting. Nothing anybody else sends can,
 * and the one you follow gets no control over it: they are told, and that is all (tour.ts).
 *
 * Kept in this module rather than in GpuLab's state because the party lives in the site's main
 * bundle and the Lab does not; nothing here is stored or sent by itself.
 */
let following: string | null = null
const listeners = new Set<() => void>()

export const follows = {
  get: (): string | null => following,
  set(id: string | null) {
    if (following === id) return
    following = id
    listeners.forEach((l) => l())
  },
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  },
}

/**
 * Go without asking (Bring friends, 30 Nov 2026): a follow moves you even while you are playing,
 * and goes once a game you were held in is over — never out of a seat or a match, which stay one
 * tap (tour.ts's followStep, `auto`). A choice kept in this browser, off until ticked.
 *
 * ⚠️ IT IS NEVER SAID TO ANYBODY. party.ts says where you are again on every notification of
 * `follows`, so this keeps its own listeners and never touches that store: a toggle costs nothing
 * on the call. And it moves nobody by itself: it is read only while you follow somebody, and a
 * follow still takes a press on each visit to the Lab.
 */
const AUTO_KEY = 'lab_follow_auto_v1'
let auto: boolean | null = null
const autoListeners = new Set<() => void>()

export const followAuto = {
  get: (): boolean => (auto ??= loadKept(AUTO_KEY, (t) => t === '1')),
  set(on: boolean) {
    if (followAuto.get() === on) return
    auto = on
    /* through writeKept, as every Lab write is (resultWatch.test.ts) */
    try {
      writeKept(AUTO_KEY, on ? '1' : '0')
    } catch {
      /* private mode: kept for this visit */
    }
    autoListeners.forEach((l) => l())
  },
  subscribe(fn: () => void) {
    autoListeners.add(fn)
    return () => {
      autoListeners.delete(fn)
    }
  },
}
