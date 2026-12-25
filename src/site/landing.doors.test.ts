/**
 * Doors on the front page that said one thing and opened another.
 *
 * ⚠️ BOTH WERE PRESSED IN THE PAGE, SIGNED OUT, ON 24 Dec 2026, and neither is a thing a test can
 * press: where a door lands is decided by the rooms behind it, and those are not this page's. So
 * what is held here is the half the page owns, which is the address each door carries and the
 * words beside it.
 *
 * "Play now", under the write-up of Snake, opened the menu of games. Its address was the old
 * `#snake`, and the Snake tile just above it had already been given the one that works.
 *
 * "Decide what to watch" promised a list that was not there: "my list is already in there, and
 * what I thought of everything we have got through". The films and the pool came out of the public
 * board on purpose (they are the group's, src/circuit/publicSeed.ts), so the door opened on
 * "Nothing rated yet". What a visitor can do there is make a pool of their own and let it pick,
 * which works with no account, so that is what the tile says and where its door goes.
 */
import { describe, expect, it } from 'vitest'
import { projects } from '../sections/work'
import { TRY_THESE } from './tryThese'

describe('the two doors to Snake', () => {
  const tile = TRY_THESE.find((t) => t.live === 'snake')
  const writeUp = projects.find((p) => p.id === 'snake')

  it('are one address, the one that lands on the game and not on the menu of games', () => {
    expect(tile?.href).toBe('#games?play=snake')
    expect(writeUp?.links.map((l) => l.href)).toEqual([tile?.href])
  })

  it('and the write-up belongs to that tile, or the first test compares two strangers', () => {
    expect(tile?.project).toBe(writeUp?.id)
    expect(writeUp?.links[0].label).toBe('Play now')
  })
})

describe('the door to Ratings', () => {
  const tile = TRY_THESE.find((t) => t.live === 'ratings')

  it('opens the pool, which is what the tile is about, not the empty list of reviews', () => {
    expect(tile?.id).toBe('ratings')
    expect(tile?.href).toBe('#ratings?tab=watchlist')
  })

  it('promises nothing that is Evan’s to be found there, since a visitor is shown none of it', () => {
    expect(tile?.line).not.toMatch(/\bmy\b|\bI\b|already in there/)
    /* the room's own words for what a visitor can do in it */
    expect(tile?.line).toContain('let it choose')
  })
})
