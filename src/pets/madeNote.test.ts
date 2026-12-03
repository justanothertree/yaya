import { describe, expect, it } from 'vitest'
import { madeNote, type Note } from './madeNote'
import { gameFromHash, sectionOf } from '../nav/places'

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
