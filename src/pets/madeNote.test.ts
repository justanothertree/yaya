import { describe, expect, it } from 'vitest'
import { keptNoteMs, madeNote, stampNext, type Note } from './madeNote'
import { gameFromHash, parkAsked, sectionOf } from '../nav/places'

/**
 * What the paint room says when a minion is saved.
 *
 * ⚠️ "FIND THEM IN 🐾 MINIONS" WAS A DIRECTION WITH NO DOOR IN IT. It was plain text in a note
 * that cleared itself after six seconds, so the place it named had to be walked to by hand —
 * Games, then Minions. The link is asked about by where it LANDS, through the same function the
 * games room opens with, rather than by the string it holds.
 */

/** the note as it reads, link and all */
const said = (n: Note) => n.text + (n.link?.label ?? '') + (n.then ?? '')

const clean = {
  made: 'Rex',
  petTrouble: null,
  pictureKept: true,
  pictureTrouble: null,
  onDisk: true,
} as const

describe('a minion that was kept', () => {
  it('says so in the words it always has', () => {
    expect(said(madeNote(clean))).toBe('Rex is yours — find them in 🐾 Minions.')
  })

  it('links to the Minions room, from a tab that landed anywhere', () => {
    const to = madeNote(clean).link?.to
    expect(to).toBeDefined()
    expect(sectionOf(to!)).toBe('games')
    for (const landed of ['', '#paint', '#games', '#paint?make=minion'])
      expect([landed, gameFromHash(landed, to!)]).toEqual([landed, 'minions'])
  })
})

describe('a minion that could not be kept', () => {
  /* ⚠️ the one failure whose fix is IN that room, so it gets the same door */
  it('links to the Minions room when the minions are full', () => {
    const n = madeNote({ ...clean, made: null, petTrouble: 'full' })
    expect(said(n)).toBe(
      'There is no room for another minion — delete one in 🐾 Minions to make space.',
    )
    expect(n.link && gameFromHash('#paint', n.link.to)).toBe('minions')
  })

  it('carries no link when the fix is in the drawing, not in the room', () => {
    for (const n of [
      madeNote({ ...clean, made: null, petTrouble: 'too-big' }),
      madeNote({ ...clean, made: null, petTrouble: 'empty' }),
    ])
      expect(n.link).toBeUndefined()
  })
})

describe('a minion kept while something else was not', () => {
  it('says what was lost and carries no link, so the sentence is the whole of it', () => {
    const refused = madeNote({ ...clean, pictureKept: false, pictureTrouble: 'too-big' })
    expect(said(refused)).toBe('Rex is yours, but the picture was not kept: it is too big.')
    expect(refused.link).toBeUndefined()
    const full = madeNote({ ...clean, pictureKept: false, pictureTrouble: 'full' })
    expect(said(full)).toBe('Rex is yours, but the picture was not kept: your gallery is full.')
    const noDisk = madeNote({ ...clean, onDisk: false })
    expect(said(noDisk)).toBe(
      'Rex is yours, but this browser is out of room — delete something, or they may not be here next time.',
    )
    expect(noDisk.link).toBeUndefined()
  })
})

/**
 * The door after the sentence: the park, with the minion just saved already chosen.
 *
 * ⚠️ THE SENTENCE IS NOT ASKED ABOUT AGAIN HERE — `said` above still reads it, door or no door,
 * which is the point: the door comes AFTER the full stop and changes none of the words. Where it
 * leads is asked the way the link's is, by where it LANDS: the game the games room would open,
 * and the name the park's gate would be handed.
 */
describe('the door to the park, after a minion kept cleanly', () => {
  const doorOf = (n: Note) => (n.next && 'to' in n.next ? n.next : null)

  it('is offered by name, after the sentence', () => {
    expect(doorOf(madeNote(clean))?.label).toBe('🌳 Walk them into the park')
  })

  it('lands on the park from a tab that landed anywhere, naming that minion and no map', () => {
    for (const made of ['Rex', 'Salt & Pepper', 'Señor 🐙']) {
      const to = doorOf(madeNote({ ...clean, made }))?.to
      expect(to).toBeDefined()
      expect(sectionOf(to!)).toBe('games')
      for (const landed of ['', '#paint', '#games', '#paint?make=minion', '#games?play=minions'])
        expect([made, landed, gameFromHash(landed, to!)]).toEqual([made, landed, 'park'])
      expect(parkAsked(to!)).toEqual({ walk: made, map: null })
    }
  })

  /* ⚠️ every other outcome is a sentence somebody has to read, and a door beside it is a way
     past it — the reason only the clean one walks back from an errand, too */
  it('is not offered on any outcome that is not clean', () => {
    const others = {
      'no room for another minion': madeNote({ ...clean, made: null, petTrouble: 'full' }),
      'too big for a minion': madeNote({ ...clean, made: null, petTrouble: 'too-big' }),
      'nothing on the page': madeNote({ ...clean, made: null, petTrouble: 'empty' }),
      'the picture was too big': madeNote({
        ...clean,
        pictureKept: false,
        pictureTrouble: 'too-big',
      }),
      'the gallery was full': madeNote({ ...clean, pictureKept: false, pictureTrouble: 'full' }),
      'this browser is out of room': madeNote({ ...clean, onDisk: false }),
    }
    for (const [what, n] of Object.entries(others))
      expect([what, n.next]).toEqual([what, undefined])
  })
})

describe('the door to the map maker, after a picture was kept', () => {
  it('names the picture that was kept, by its id', () => {
    expect(stampNext({ id: 'pic-7' }, true)).toEqual({
      label: '🗺 Stamp it on a map',
      stamp: 'pic-7',
    })
  })

  it('is not offered for a Keep that was refused, or one that did not reach the disk', () => {
    expect(stampNext(null, true)).toBeUndefined()
    expect(stampNext(null, false)).toBeUndefined()
    expect(stampNext({ id: 'pic-7' }, false)).toBeUndefined()
  })
})

/**
 * ⚠️ A BUTTON THAT IS GONE BEFORE IT CAN BE PRESSED. The Keep note was four seconds when it was
 * two words to read; "Stamp it on a map" is drawn from the same note, so four seconds was how
 * long the button existed. Evan asked for "7–8s" (24 Dec 2026), and that is the whole of what is
 * asked here: the range, in his words, rather than the number the code happens to hold.
 */
describe('how long the Keep note stays', () => {
  const withDoor = stampNext({ id: 'pic-7' }, true)

  it('is seven to eight seconds when it carries the door to the map maker', () => {
    expect(withDoor).toBeDefined()
    expect(keptNoteMs(withDoor)).toBeGreaterThanOrEqual(7000)
    expect(keptNoteMs(withDoor)).toBeLessThanOrEqual(8000)
  })

  it('is never shorter for a sentence somebody has to read and act on', () => {
    const warnings = [stampNext(null, true), stampNext({ id: 'pic-7' }, false)]
    for (const w of warnings) {
      expect(w).toBeUndefined()
      expect(keptNoteMs(w)).toBe(9000)
      expect(keptNoteMs(w)).toBeGreaterThanOrEqual(keptNoteMs(withDoor))
    }
  })
})
