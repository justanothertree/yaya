import { describe, expect, it } from 'vitest'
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
