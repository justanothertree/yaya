import { describe, expect, it } from 'vitest'
import {
  afterLoad,
  extrasIn,
  fieldsOf,
  mayRateSave,
  whatSaveDoes,
  withSaved,
  type RateFields,
} from './rateSheet'

/**
 * The rating sheet over a board that did not load.
 *
 * ⚠️ THE STALE FORM IS THE BUG, NOT THE FLAG. A sheet opened while the board's ratings had failed
 * to load fills its form from nothing. Save was held while the board stayed unloaded — and the
 * moment a Retry inside the sheet succeeded, Save came back on over that blank form, which would
 * write it as the rating (or, looking empty, delete the rating). Found in review, 28 Nov 2026.
 */
describe('the rating sheet and a board that did not load', () => {
  const blank = { fromLoadedBoard: false, from: 'null', again: 0 }
  const real = { fromLoadedBoard: true, from: 'null', again: 0 }
  const saved = '{"score":80}'

  it('a form filled while the board was unloaded cannot save, even after a Retry loads the board', () => {
    expect(mayRateSave(blank, false)).toBe(false)
    expect(mayRateSave(blank, true)).toBe(false)
  })

  it('such a form is filled again from the loaded board the moment it loads — and only then', () => {
    expect(afterLoad(blank, true, saved)).toBeNull()
    const then = afterLoad(blank, false, saved)!
    expect(then).toEqual({ fromLoadedBoard: true, from: saved, again: 1 })
    expect(mayRateSave(then, false)).toBe(true)
  })

  /* ⚠️ or what somebody typed in the second before the board came was thrown away for nothing */
  it('and not when the board says what it was filled from: then it may save as it is', () => {
    const from = { ...blank, from: saved }
    expect(afterLoad(from, false, saved)).toEqual({ ...from, fromLoadedBoard: true })
  })

  it('a form filled from a loaded board saves, and stops while a later load has failed', () => {
    expect(mayRateSave(real, false)).toBe(true)
    expect(mayRateSave(real, true)).toBe(false)
  })

  it('a form filled from a loaded board is never filled again — what the person typed stays', () => {
    expect(afterLoad(real, false, saved)).toBeNull()
    expect(afterLoad(real, true, saved)).toBeNull()
  })
})

/** nothing given at all, and a rating with every part of it given */
const NONE: RateFields = {
  score: null,
  icons: [],
  sentiment: null,
  rewatch: null,
  rec: null,
  tips: [],
  tags: [],
  note: '',
  picture: null,
}
const ALL: RateFields = {
  score: 82,
  icons: ['fire', 'fire', 'fire', 'pop'],
  sentiment: 0,
  rewatch: 0,
  rec: 'n',
  tips: ['plot', 'babes'],
  tags: ['banger', 'my own'],
  note: 'twice in a week',
  picture: 'pic-1',
}

/* each extra on its own, at the value that looks most like nothing: 0 is an answer */
const ONE_EACH: [string, Partial<RateFields>][] = [
  ['a vibe', { icons: ['zzz'] }],
  ['a gut reaction', { sentiment: 0 }],
  ['again', { rewatch: 0 }],
  ['recommend', { rec: 'n' }],
  ['a tip', { tips: ['babes'] }],
  ['a tag', { tags: ['x'] }],
  ['a note', { note: 'x' }],
  ['a photo', { picture: 'pic-1' }],
]

describe('a form, and a saved rating that turns out to have changed under it', () => {
  /* what another device saved meanwhile: every part of it something else */
  const SINCE: RateFields = {
    score: 64,
    icons: ['zzz'],
    sentiment: 3,
    rewatch: 2,
    rec: 'y',
    tips: ['fx'],
    tags: ['slow'],
    note: 'on second thoughts',
    picture: 'pic-2',
  }
  const parts = Object.keys(ALL) as (keyof RateFields)[]

  it('takes all of it when nothing was touched here', () => {
    expect(withSaved(ALL, ALL, SINCE)).toEqual(SINCE)
    expect(withSaved(NONE, NONE, SINCE)).toEqual(SINCE)
    expect(withSaved(ALL, ALL, NONE)).toEqual(NONE)
  })

  it('and takes none of it where it had not changed', () => {
    expect(withSaved(ALL, SINCE, ALL)).toEqual(SINCE)
    expect(withSaved(ALL, NONE, ALL)).toEqual(NONE)
    expect(withSaved(NONE, ALL, NONE)).toEqual(ALL)
  })

  /* the score given here over the one from before, with the note written on the phone */
  it('keeps each part that was filled in here, on its own, with the rest as it was saved', () => {
    for (const one of parts) {
      const mine = { ...NONE, [one]: ALL[one] }
      const both = one === 'tips' || one === 'tags' || one === 'icons'
      const kept = both ? [...(SINCE[one] as string[]), ...(ALL[one] as string[])] : ALL[one]
      expect(withSaved(NONE, mine, SINCE), one).toEqual({ ...SINCE, [one]: kept })
    }
  })

  /* ⚠️ what was taken off here was the old one, and nobody here has seen the new */
  it('takes nothing off that this form never showed', () => {
    for (const one of parts) {
      const cleared = { ...ALL, [one]: NONE[one] }
      expect(withSaved(ALL, cleared, SINCE)[one], one).toEqual(SINCE[one])
    }
  })

  /* a space, or a line break left behind by clearing it: the box looks empty, and is saved as empty */
  it('takes a note with nothing in it for no note', () => {
    for (const blank of [' ', '\n', ' \n ']) {
      expect(withSaved(NONE, { ...NONE, note: blank }, SINCE).note).toBe(SINCE.note)
      expect(withSaved(ALL, { ...ALL, note: blank }, SINCE).note).toBe(SINCE.note)
      /* and leaves it there where there is nothing to put in */
      expect(withSaved(ALL, { ...ALL, note: blank }, ALL).note).toBe(blank)
    }
  })

  it('takes tags and tips one at a time', () => {
    const was = { ...NONE, tags: ['a', 'b'] }
    const now = { ...NONE, tags: ['b', 'mine'] }
    expect(withSaved(was, now, { ...NONE, tags: ['a', 'b', 'theirs'] }).tags).toEqual([
      'b',
      'theirs',
      'mine',
    ])
  })

  /* one tap on a vibe here wiped the two that were put on with the phone */
  it('and vibes too, each with how many of it there are', () => {
    const vibes = (was: string[], now: string[], saved: string[]) =>
      withSaved({ ...NONE, icons: was }, { ...NONE, icons: now }, { ...NONE, icons: saved }).icons
    expect(vibes([], ['fire'], ['pop', 'pop'])).toEqual(['pop', 'pop', 'fire'])
    expect(vibes(['fire'], ['fire', 'zzz'], ['pop', 'pop'])).toEqual(['pop', 'pop', 'zzz'])
    /* taken off here, and another put on there: neither is undone */
    expect(vibes(['fire', 'pop'], ['pop'], ['fire', 'pop', 'zzz'])).toEqual(['pop', 'zzz'])
    /* taken off here, and stacked higher there: what was taken off was one, and nobody here saw three */
    expect(vibes(['fire'], [], ['fire', 'fire', 'fire'])).toEqual(['fire', 'fire', 'fire'])
    expect(vibes(['fire'], [], ['pop', 'fire'])).toEqual(['pop'])
    /* stacked higher here, and lower */
    expect(vibes(['pop'], ['pop', 'pop', 'pop'], ['pop', 'zzz'])).toEqual([
      'pop',
      'zzz',
      'pop',
      'pop',
    ])
    expect(vibes(['pop', 'pop', 'pop'], ['pop'], ['pop', 'pop', 'pop', 'zzz'])).toEqual([
      'pop',
      'zzz',
    ])
  })
})

describe('the fields of a rating', () => {
  it('are every part of it', () => {
    const { score, icons, picture, ...review } = ALL
    expect(fieldsOf({ score, icons, picture, review })).toEqual(ALL)
  })

  it('and are all empty for one that is not there, or has nothing in it', () => {
    expect(fieldsOf(undefined)).toEqual(NONE)
    expect(fieldsOf({ score: null, review: null })).toEqual(NONE)
  })
})

describe('how many extras a rating has', () => {
  it('counts each thing once, and a stacked vibe is one thing', () => {
    expect(extrasIn(NONE)).toBe(0)
    /* two vibes, gut, again, recommend, two tips, two tags, a note, a photo */
    expect(extrasIn(ALL)).toBe(11)
  })

  it('sees every kind of extra on its own, and the score is not one', () => {
    for (const [what, one] of ONE_EACH) expect(extrasIn({ ...NONE, ...one }), what).toBe(1)
    expect(extrasIn({ ...NONE, score: 0 })).toBe(0)
    expect(extrasIn({ ...NONE, note: '   ' })).toBe(0)
  })
})

describe('what Save does', () => {
  it('saves a score, and 0 is one', () => {
    expect(whatSaveDoes({ ...NONE, score: 82 }, false)).toBe('saves')
    expect(whatSaveDoes({ ...NONE, score: 0 }, true)).toBe('saves')
  })

  it('saves any extra without a score', () => {
    for (const [what, one] of ONE_EACH)
      for (const had of [true, false])
        expect(whatSaveDoes({ ...NONE, ...one }, had), what).toBe('saves with no score')
  })

  it('takes the rating away when nothing is left in it, and does nothing when there was none', () => {
    expect(whatSaveDoes(NONE, true)).toBe('removes')
    expect(whatSaveDoes({ ...NONE, note: '  ' }, true)).toBe('removes')
    expect(whatSaveDoes(NONE, false)).toBe('nothing')
  })
})
