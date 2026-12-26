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
 *
 * ⚠️ AND A SECOND ONE, THE DAY AFTER, FOUND TWO MORE AND FIVE NOTES THAT COULD GO BACK UNSEEN. The
 * Lab's door, beside a toy you can play with, opened the Lab on whatever toy that browser had
 * last had open. The profile page's picture promised a button that is not there.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import packageJson from '../../package.json?raw'
import { currentToy } from '../lab/links'
import challengeSource from '../lab/matches/ProfileChallenge.tsx?raw'
import { PLACES } from '../nav/places'
import labSource from '../sections/labDemos.tsx?raw'
import profileSource from '../sections/Profile.tsx?raw'
import { projects, SKILL_NOTES } from '../sections/work'
import { LAB } from './showcase'
import { TileArt } from './TileArt'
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

describe('the door to the Lab', () => {
  it('opens on the toy beside it, by the name the Lab knows it by', () => {
    /* the Lab reads the address this way itself */
    const toy = currentToy(LAB.door.href)
    expect(toy).toBe('bubbles')
    const known = [...labSource.matchAll(/^ {4}id: '([\w-]+)',\n {4}name: '([^']+)'/gm)]
    /* the list was read: there are scores of them */
    expect(known.length).toBeGreaterThan(40)
    expect(known.find((m) => m[1] === toy)?.[2]).toBe('Bubbles')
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

  it('and so is the small line in the picture of one, word for word', () => {
    /* it said "add · message · call", and a call cannot be started from somebody's page */
    const picture = renderToStaticMarkup(createElement(TileArt, { kind: 'profile' }))
    const small = [...picture.matchAll(/class="hag-mini-sub">([^<]+)</g)].map((m) => m[1])
    expect(small.length).toBe(4)
    expect(new Set(small).size).toBe(1)
    const words = small[0].split(' · ')
    expect(words.length).toBe(3)
    /* each is the first word on a button there, whatever is in front of it and after it */
    const buttons = `${profileSource}\n${challengeSource}`
    for (const word of words) {
      const said = word[0].toUpperCase() + word.slice(1)
      expect(buttons, word).toMatch(new RegExp(`^\\s*(➕|💬|🎲) ${said}\\b`, 'mu'))
    }
  })
})

describe('what the skills say, where a note was found saying what was not so', () => {
  /* ⚠️ "THE READER CAN GO AND LOOK", as the notes' own comment has it. Seven of the sixteen were
     corrected on 24 and 25 Dec 2026, and these five could have gone back without a test noticing.
     (The other two are Canvas and Prettier, and landing.a11y.test.tsx holds those: neither may
     lean on another note, or on a page that is not there.) The wording is Evan's to change; what
     is held is the fact in each. */
  it('React turns most pages into windows, and not any page', () => {
    expect(SKILL_NOTES['React 19']).toContain('most pages')
  })

  it('TypeScript is not every file: the relay and the Lab’s graphics programs are not in it', () => {
    expect(SKILL_NOTES.TypeScript).toMatch(/^Nearly every file/)
  })

  it('Supabase holds no files', () => {
    expect(SKILL_NOTES.Supabase).not.toMatch(/storage|file/i)
  })

  it('a stroke is sent when it is finished, and not as it is drawn', () => {
    expect(SKILL_NOTES.Realtime).toContain('as they finish them')
  })

  it('one warning is enough to stop a push, because the lint script says so', () => {
    expect(SKILL_NOTES.ESLint).toContain('a single warning is enough to stop it')
    const { scripts } = JSON.parse(packageJson) as { scripts: Record<string, string> }
    expect(scripts.lint).toContain('--max-warnings 0')
  })
})
