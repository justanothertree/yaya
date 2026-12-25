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
 *
 * ⚠️ AND A REVIEW FOUND THREE MORE THE SAME DAY, by going through the doors and reading what was
 * there. The new line for that tile went on to "then rate what you watched", which a visitor
 * cannot do. The Circuit's write-up sent people to it for films, which have a room of their own.
 * And the line over all of them called each one live, when three are pictures.
 */
import { describe, expect, it } from 'vitest'
import { PLACES } from '../nav/places'
import { projects } from '../sections/work'
import { DEMOS_LEAD, TRY_THESE } from './tryThese'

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

  it('stops at the pick: with no account there is nowhere to put a score', () => {
    expect(tile?.line).not.toMatch(/\brat(e|ed|ing)\b/i)
  })
})

describe('the write-up of the Circuit', () => {
  it('says which room the films are in, every time it speaks of them: they are not in this one', () => {
    const circuit = projects.find((p) => p.id === 'circuit')!
    const room = PLACES.find((p) => p.id === 'ratings')!.label
    const films = [...circuit.blurb, ...circuit.highlights]
      .flatMap((text) => text.split(/(?<=[.!?])\s+/))
      .filter((sentence) => /movie|film/i.test(sentence))
    expect(films.length).toBe(2)
    for (const sentence of films) expect(sentence).toContain(room)
  })
})

describe('the line over all of them', () => {
  /** what is drawn by TileArt: a picture, with nothing in it to press */
  const pictures = TRY_THESE.filter(
    (t) => !t.members && ['profile', 'circuit', 'ratings'].includes(t.live ?? ''),
  )

  it('does not tell people to have a go at every one, while some of them are pictures', () => {
    expect(pictures.length).toBe(3)
    expect(DEMOS_LEAD).toContain('Some you can play with')
    expect(DEMOS_LEAD).not.toMatch(/\blive\b|have a go/i)
  })
})

describe('what the profile tile says you can do from somebody’s page', () => {
  it('is what the buttons there do: a call is joined and not started, and nobody draws there', () => {
    const tile = TRY_THESE.find((t) => t.live === 'profile')
    for (const said of [tile?.line, tile?.lineStill]) {
      expect(said).toContain('add them, message them, join their call or challenge them to a game')
      expect(said).not.toMatch(/call them|draw and|or draw/)
    }
  })
})
