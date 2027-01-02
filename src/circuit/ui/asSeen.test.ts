import { describe, expect, it } from 'vitest'
import type { Movie, MovieRating, MovieReview } from '../types'
import { asSeen, countRatings, gaveScore, HIDE_UNTIL_RATED, holdsBack, reviewOnly } from './asSeen'

/**
 * What of a title's ratings you are shown before you have given your own (Evan, 1 Jan 2027). Every
 * Ratings screen with this in it is in sections/Ratings.newMember.test.tsx.
 */
const ME = 'zed'
/* ⚠️ every part of a rating is something, and not what it would be left out: a part that is not in the
   fixture is a part nothing here would miss */
const full = (score: number | null): MovieRating & { review: MovieReview } => ({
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
  it('says who gave one, or left a review without, and nothing else of what they said', () => {
    const seen = asSeen(
      heat({ al: full(91), cy: full(0), di: full(null), ed: { score: null, icons: [] } }),
      ME,
    )
    expect(seen).toEqual({
      ...heat({}),
      ratings: {
        al: { score: null, scoreHidden: true },
        cy: { score: null, scoreHidden: true },
        di: { score: null, reviewHidden: true },
        ed: { score: null },
      },
    })
    expect(holdsBack(seen)).toBe(true)
  })

  /* ⚠️ any one part of it is somebody's own words, and a part this misses is one that is said not to be
     there when the title is removed */
  it('a review is anything they left, whichever part of it, and not one left blank', () => {
    const { icons, review, picture } = full(null)
    const parts: MovieRating[] = [
      { score: null, icons },
      { score: null, picture },
      ...Object.entries(review).map(([k, v]) => ({ score: null, review: { [k]: v } })),
    ]
    expect(parts).toHaveLength(8)
    for (const r of parts) {
      expect([r, reviewOnly(r)]).toEqual([r, true])
      expect(reviewOnly(asSeen(heat({ al: r }), ME).ratings.al)).toBe(true)
      /* and with a score it is a rating, which is counted as one and not as both */
      expect(countRatings(heat({ al: { ...r, score: 5 } }))).toEqual({ scores: 1, reviews: 0 })
    }
    for (const r of [
      undefined,
      null,
      { score: null },
      { score: null, icons: [], review: null, picture: null },
      { score: null, review: {} },
      { score: null, review: { note: ' ', tags: [], rec: null, sentiment: undefined } },
    ])
      expect([r, reviewOnly(r)]).toEqual([r, false])
  })

  it('counts who gave one as it did', () => {
    const title = heat({ al: full(91), cy: full(0), di: full(null) })
    const gave = (m: Movie) => ['al', 'cy', 'di', 'nobody'].map((id) => gaveScore(m.ratings[id]))
    expect(gave(title)).toEqual([true, true, false, false])
    expect(gave(asSeen(title, ME))).toEqual(gave(title))
    expect(countRatings(title)).toEqual({ scores: 2, reviews: 1 })
    expect(countRatings(asSeen(title, ME))).toEqual(countRatings(title))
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
