import { afterEach, describe, expect, it } from 'vitest'
import { livePlay } from './livePlay'

/**
 * The toy I am playing a live round on (livePlay.ts): what party.ts asks before it sends a pointer
 * or a tap over a toy. Shaped as held.ts is, for the reason held.ts gives: two toys mount and
 * unmount out of order when the Lab moves between them, so only the toy that set the store may
 * clear it.
 */
afterEach(() => {
  const sub = livePlay.get()
  if (sub !== null) livePlay.clear(sub)
})

/** every notification, as the toy the store held when it was told */
function heard() {
  const told: (string | null)[] = []
  const off = livePlay.subscribe(() => told.push(livePlay.get()))
  return { told, off }
}

describe('livePlay', () => {
  it('holds nothing until a toy says it is playing, then that toy', () => {
    expect(livePlay.get()).toBeNull()
    livePlay.set('stack')
    expect(livePlay.get()).toBe('stack')
  })

  it('5.10 a clear from another toy does nothing, and tells nobody', () => {
    livePlay.set('stack')
    const { told, off } = heard()
    // Light trails unmounting late, after Stackfall's round began
    livePlay.clear('trails')
    expect(livePlay.get()).toBe('stack')
    expect(told).toEqual([])
    off()
  })

  it('the toy that set it clears it, and says so once', () => {
    livePlay.set('stack')
    const { told, off } = heard()
    livePlay.clear('stack')
    livePlay.clear('stack')
    expect(livePlay.get()).toBeNull()
    expect(told).toEqual([null])
    off()
  })

  it('tells of a change only: the same toy twice is one notification, another toy is one more', () => {
    const { told, off } = heard()
    livePlay.set('stack')
    livePlay.set('stack')
    livePlay.set('hockey')
    expect(told).toEqual(['stack', 'hockey'])
    off()
  })

  it('stops telling a listener that has gone', () => {
    const { told, off } = heard()
    off()
    livePlay.set('stack')
    expect(told).toEqual([])
  })
})
