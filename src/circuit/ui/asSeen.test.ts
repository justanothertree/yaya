import { describe, expect, it } from 'vitest'
import type { Movie, MovieRating } from '../types'
import { asSeen, gaveScore, HIDE_UNTIL_RATED, holdsBack } from './asSeen'

/**
 * What of a title's ratings you are shown before you have given your own (Evan, 1 Jan 2027). Every
 * Ratings screen with this in it is in sections/Ratings.newMember.test.tsx.
 */
const ME = 'zed'
/* ⚠️ every part of a rating is something, and not what it would be left out: a part that is not in the
   fixture is a part nothing here would miss */
const full = (score: number | null): MovieRating => ({
  score,
  icons: ['fire', 'fire'],
  review: {
    sentiment: 0,
    rewatch: 3,
    rec: 'n',
    tips: ['plot'],
    tags: ['slow'],
    note: 'the ending',
  },
  picture: 'pic-1',
})
const heat = (ratings: Movie['ratings']): Movie => ({
  id: 'heat',
  title: 'Heat',
  kind: 'movie',
  date: '2026-11-02',
  rt: '83%',
  groupId: 'g-crew',
  createdBy: ME,
  ratings,
})

it('is on', () => expect(HIDE_UNTIL_RATED).toBe(true))

describe('a title you have given no score', () => {
  it('says who gave one, and nothing else of what they said', () => {
    const seen = asSeen(heat({ al: full(91), cy: full(0), di: full(null) }), ME)
    expect(seen).toEqual({
      ...heat({}),
      ratings: {
        al: { score: null, scoreHidden: true },
        cy: { score: null, scoreHidden: true },
        di: { score: null },
      },
    })
    expect(holdsBack(seen)).toBe(true)
  })

  it('counts who gave one as it did', () => {
    const title = heat({ al: full(91), cy: full(0), di: full(null) })
    const gave = (m: Movie) => ['al', 'cy', 'di', 'nobody'].map((id) => gaveScore(m.ratings[id]))
    expect(gave(title)).toEqual([true, true, false, false])
    expect(gave(asSeen(title, ME))).toEqual(gave(title))
  })

  it('has your own note in it, and a note is not a score', () => {
    const mine = full(null)
    const seen = asSeen(heat({ [ME]: mine, al: full(91) }), ME)
    expect(seen.ratings[ME]).toBe(mine)
    expect(seen.ratings.al).toEqual({ score: null, scoreHidden: true })
  })

  it('holds nothing back when nobody has given one', () => {
    expect(holdsBack(asSeen(heat({}), ME))).toBe(false)
    expect(holdsBack(asSeen(heat({ di: full(null) }), ME))).toBe(false)
  })

  it('and the one it was made from is as it was', () => {
    const title = heat({ al: full(91) })
    asSeen(title, ME)
    expect(title).toEqual(heat({ al: full(91) }))
  })
})

describe('a title is shown whole', () => {
  const title = heat({ [ME]: { score: 0 }, al: full(91) })
  it('once you have given it a score, and 0 is one', () => expect(asSeen(title, ME)).toBe(title))
  it('and with the rule off', () => {
    const unrated = heat({ al: full(91) })
    expect(asSeen(unrated, ME, false)).toBe(unrated)
  })
})
