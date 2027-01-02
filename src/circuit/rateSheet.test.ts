import { describe, expect, it } from 'vitest'
import { extrasIn, mayRateSave, mustReseed, whatSaveDoes, type RateFields } from './rateSheet'

/**
 * The rating sheet over a board that did not load.
 *
 * ⚠️ THE STALE FORM IS THE BUG, NOT THE FLAG. A sheet opened while the board's ratings had failed
 * to load fills its form from nothing. Save was held while the board stayed unloaded — and the
 * moment a Retry inside the sheet succeeded, Save came back on over that blank form, which would
 * write it as the rating (or, looking empty, delete the rating). Found in review, 28 Nov 2026.
 */
describe('the rating sheet and a board that did not load', () => {
  const blank = { fromLoadedBoard: false }
  const real = { fromLoadedBoard: true }

  it('a form filled while the board was unloaded cannot save, even after a Retry loads the board', () => {
    expect(mayRateSave(blank, false)).toBe(false)
    expect(mayRateSave(blank, true)).toBe(false)
  })

  it('such a form is filled again from the loaded board the moment it loads — and only then', () => {
    expect(mustReseed(blank, false)).toBe(true)
    expect(mustReseed(blank, true)).toBe(false)
  })

  it('a form filled from a loaded board saves, and stops while a later load has failed', () => {
    expect(mayRateSave(real, false)).toBe(true)
    expect(mayRateSave(real, true)).toBe(false)
  })

  it('a form filled from a loaded board is never filled again — what the person typed stays', () => {
    expect(mustReseed(real, false)).toBe(false)
    expect(mustReseed(real, true)).toBe(false)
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
