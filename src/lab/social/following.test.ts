import { afterEach, describe, expect, it, vi } from 'vitest'
import { follows } from './following'

/*
 * party.ts says where you are again whenever whom you follow changes (follows.subscribe →
 * announceHere), so the store's notifications ARE the cost: one `where` to everybody on the call
 * for each one. What a person can be charged for is a change of whom they follow, and nothing
 * else — a second press on the same friend, or a Stop when following nobody, must send nothing.
 */
describe('whom you follow (follows)', () => {
  it('tells the party once per change, and never for the same answer twice', () => {
    let told = 0
    const off = follows.subscribe(() => told++)
    follows.set(null)
    expect(told).toBe(0)
    follows.set('ann') // Follow Ann
    follows.set('ann') // pressed again, or a render saying the same
    expect([follows.get(), told]).toEqual(['ann', 1])
    follows.set('cy') // Follow Cy instead: one change
    follows.set(null) // Stop
    follows.set(null) // a pick when following nobody already
    expect([follows.get(), told]).toEqual([null, 3])
    off()
    follows.set('ann')
    expect(told).toBe(3)
    follows.set(null)
  })
})

/** a browser's localStorage, kept across a "reload" (a fresh import of the module) */
function storage(throws = false) {
  const kept = new Map<string, string>()
  const api = {
    getItem: (k: string) => {
      if (throws) throw new Error('private mode')
      return kept.get(k) ?? null
    },
    setItem: (k: string, v: string) => {
      if (throws) throw new Error('private mode')
      kept.set(k, String(v))
    },
    removeItem: (k: string) => void kept.delete(k),
  }
  vi.stubGlobal('localStorage', api)
  return kept
}
const fresh = async () => {
  vi.resetModules()
  return import('./following')
}
afterEach(() => {
  vi.unstubAllGlobals()
})

/*
 * Go without asking (Bring friends, 30 Nov 2026): a choice kept in this browser, off until ticked.
 * ⚠️ IT IS NEVER SAID TO ANYBODY: party.ts says where you are again on every notification of
 * `follows`, so a toggle that touched that store would put a `where` on the call for nothing.
 */
describe('Go without asking (followAuto)', () => {
  it('is off until ticked, and a tick survives a reload', async () => {
    const kept = storage()
    const first = await fresh()
    expect(first.followAuto.get()).toBe(false)
    first.followAuto.set(true)
    expect(first.followAuto.get()).toBe(true)
    expect([...kept]).toEqual([['lab_follow_auto_v1', '1']])
    const again = await fresh()
    expect(again.followAuto.get()).toBe(true)
    again.followAuto.set(false)
    expect((await fresh()).followAuto.get()).toBe(false)
  })
  it('in private mode it is kept for the visit', async () => {
    storage(true)
    const m = await fresh()
    expect(m.followAuto.get()).toBe(false)
    m.followAuto.set(true)
    expect(m.followAuto.get()).toBe(true)
  })
  it('a toggle tells its own listeners, and never the party (follows)', async () => {
    storage()
    const m = await fresh()
    let party = 0
    let mine = 0
    const offParty = m.follows.subscribe(() => party++)
    const offMine = m.followAuto.subscribe(() => mine++)
    m.followAuto.set(true)
    m.followAuto.set(true)
    m.followAuto.set(false)
    expect([party, mine]).toEqual([0, 2])
    offParty()
    offMine()
  })
})
