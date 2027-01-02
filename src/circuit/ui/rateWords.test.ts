import { describe, expect, it } from 'vitest'
import { tipsFor, wordsFor } from './rateWords'
import { REC, REWATCH, TAG_PRESETS, TIPS } from './movieMeta'
import { REVIEW_KINDS } from '../reviewKinds'

/**
 * What the rating dialog asks, by category (Evan, 1 Jan 2027: a game was asked "Watch it again?").
 */
const KINDS = REVIEW_KINDS.map((k) => k.id)
const everyWord = (kind: string) => {
  const w = wordsFor(kind)
  return [w.again, ...w.answers, w.recommend, w.note, ...w.tags].join(' | ')
}

describe('the words for a category', () => {
  it('asks each one in its own verb', () => {
    const asks = Object.fromEntries(KINDS.map((k) => [k, wordsFor(k).again]))
    expect(asks).toEqual({
      movie: 'Watch it again?',
      tv: 'Watch it again?',
      game: 'Play it again?',
      music: 'Listen to it again?',
      food: 'Have it again?',
      drink: 'Have it again?',
      beer: 'Have it again?',
      restaurant: 'Go back?',
      other: 'Again?',
    })
  })

  it('recommends and prompts for a note in the same verb', () => {
    expect(wordsFor('tv').recommend).toBe('Recommend watching it?')
    expect(wordsFor('game').recommend).toBe('Recommend playing it?')
    expect(wordsFor('music').recommend).toBe('Recommend listening to it?')
    expect(wordsFor('beer').recommend).toBe('Recommend it?')
    expect(wordsFor('restaurant').recommend).toBe('Recommend going?')
    expect(wordsFor('other').recommend).toBe('Recommend it?')
    const notes = KINDS.map((k) => wordsFor(k).note)
    for (const n of notes) expect(n).toMatch(/^a line or two/)
    expect(wordsFor('game').note).not.toBe(wordsFor('movie').note)
  })

  it('never uses a film’s words for something you do not watch', () => {
    for (const k of KINDS.filter((k) => k !== 'movie' && k !== 'tv'))
      expect(everyWord(k), k).not.toMatch(/watch|film|movie|cinema|plot|spoiler|binge|episode/i)
    expect(everyWord('tv')).not.toMatch(/film|movie|cinema/i)
  })

  /* what is saved is the number: 0 is never and 3 is the most there is, whatever it is called */
  it('has four answers for the four saved numbers, never first', () => {
    expect(REWATCH.map((r) => r.v)).toEqual([0, 1, 2, 3])
    for (const k of KINDS) {
      const { answers } = wordsFor(k)
      expect(answers, k).toHaveLength(REWATCH.length)
      expect(answers[0], k).toMatch(/^(Never|Not)/)
      expect(answers[1], k).toBe('Maybe once')
      expect(answers[2], k).toBe('A few times')
    }
    expect([...wordsFor('movie').answers]).toEqual(REWATCH.map((r) => r.l))
    expect(REC.map((r) => r.v)).toEqual(['y', 'm', 'n'])
  })

  it('reads a category somebody typed: T.V is TV, and anything else is asked "again"', () => {
    for (const tv of ['T.V', 't.v.', 'TV show', 'tv']) expect(wordsFor(tv), tv).toBe(wordsFor('tv'))
    for (const own of ['hike', 'hot sauce', 'constructor', 'фильм', '📚'])
      expect(wordsFor(own), own).toBe(wordsFor('other'))
  })

  /* whatever the board counts as one of ours has its words: a shelf of "Beers" was asked "Again?" */
  it('reads a built-in by any name the board knows it by', () => {
    for (const k of REVIEW_KINDS)
      for (const name of [k.id, k.label, k.plural, k.plural.toUpperCase(), ` ${k.label} `])
        expect(wordsFor(name), name).toBe(wordsFor(k.id))
  })

  it('reads no category at all as a film, which is what it meant before there were any', () => {
    for (const none of [undefined, null, '', '  ']) expect(wordsFor(none)).toBe(wordsFor('movie'))
  })
})

describe('the suggested tags', () => {
  it('keeps the films’ list as it was', () => {
    expect(wordsFor('movie').tags).toBe(TAG_PRESETS)
  })

  it('gives every other category a short list of its own, with nothing twice', () => {
    const lists = KINDS.filter((k) => k !== 'movie').map((k) => wordsFor(k).tags)
    for (const tags of lists) {
      expect(tags.length).toBeGreaterThanOrEqual(6)
      expect(tags.length).toBeLessThanOrEqual(12)
      expect(new Set(tags).size).toBe(tags.length)
      /* a typed tag is saved in small letters, so a suggestion that was not would be a second one */
      for (const t of tags) expect(t).toBe(t.trim().toLowerCase())
    }
    expect(new Set(lists.map((t) => t.join())).size).toBe(lists.length)
  })
})

describe('tips of the cap', () => {
  const ids = (kind: string, saved: string[] = []) => tipsFor(kind, saved).map((t) => t.id)

  it('are for films and TV', () => {
    expect(ids('movie')).toEqual(['soundtrack', 'plot', 'cinema'])
    expect(ids('tv')).toEqual(['soundtrack', 'plot', 'cinema'])
    for (const k of ['game', 'music', 'food', 'beer', 'drink', 'restaurant', 'other', 'hike'])
      expect(ids(k), k).toEqual([])
  })

  it('no longer offer Babes, and show it to a rating that has it', () => {
    expect(ids('movie')).not.toContain('babes')
    expect(ids('movie', ['plot', 'babes'])).toEqual(['soundtrack', 'plot', 'cinema', 'babes'])
    /* the other screens still have to be able to say what a saved one is */
    expect(TIPS.map((t) => t.id)).toContain('babes')
  })

  /* a film given another category: its tips are still on it, so they have to be somewhere */
  it('show the ones already on something that is not a film', () => {
    expect(ids('game', ['plot'])).toEqual(['plot'])
  })
})
