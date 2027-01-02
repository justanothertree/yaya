import { describe, expect, it } from 'vitest'
import { kindOf, kindsPresent, REVIEW_KINDS } from './reviewKinds'
import { buildLibrary, libraryKinds } from './poolLibrary'

/**
 * Categories, built in and made up (Evan, 1 Jan 2027: a TV show one, "keeping custom ones like
 * "T.V" working").
 */
const shown = (id?: string | null) => {
  const k = kindOf(id)
  return `${k.emoji} ${k.label}`
}

describe('a TV show', () => {
  it('is a category of its own, next to Movie', () => {
    expect(REVIEW_KINDS.slice(0, 2).map((k) => `${k.id} ${k.emoji} ${k.plural}`)).toEqual([
      'movie 🎬 Movies',
      'tv 📺 TV shows',
    ])
  })

  /* somebody made up "tv" before there was one: two chips called TV, for one thing */
  it('is what "tv" is, however it was typed', () => {
    for (const typed of ['tv', 'TV', 'Tv', ' tv ', 'TV show', 'tv shows', 'Tv  Show'])
      expect([typed, kindOf(typed).id]).toEqual([typed, 'tv'])
    expect(kindsPresent(['TV', 'tv', 'Tv']).map((k) => k.id)).toEqual(REVIEW_KINDS.map((k) => k.id))
  })

  it('is one category in the pool’s library too, and one entry for one show', () => {
    const shows = ['TV', 'tv'].map((kind, i) => ({ id: `w${i}`, title: 'Severance', kind }))
    const all = buildLibrary({ people: [], logs: [], movies: [], watchlist: shows }, [shows[0]])
    expect(libraryKinds(all)).toEqual(['tv'])
    expect(all.map((e) => [e.title, e.suggested, e.inPool])).toEqual([['Severance', 2, true]])
  })

  /* and a show on the reviews board is the same show, whatever it was filed as there */
  it('nor two for one that has been reviewed', () => {
    const show = { id: 'w', title: 'Severance', kind: 'tv' }
    const movies = [{ id: 'm', title: 'Severance', kind: 'TV', rt: '96%', ratings: {} }]
    const all = buildLibrary({ people: [], logs: [], movies, watchlist: [show] }, [show])
    expect(all.map((e) => [e.title, e.kind, e.rt])).toEqual([['Severance', 'tv', '96%']])
  })
})

describe('a category somebody made up', () => {
  it('is its own, by the name they gave it', () => {
    for (const [typed, label] of [
      ['T.V.', 'T.V.'],
      ['T.V', 'T.V'],
      ['Book (Audio)', 'Book (Audio)'],
      ['hot sauce', 'Hot sauce'],
      ['TV movie', 'TV movie'],
    ])
      expect([kindOf(typed).id, shown(typed)]).toEqual([typed, `⭐ ${label}`])
  })

  it('is offered after the built-in ones, once', () => {
    const made = kindsPresent(['T.V.', 'movie', 'Book (Audio)', 'T.V.', '', 'tv'])
    expect(made.slice(REVIEW_KINDS.length).map((k) => k.id)).toEqual(['T.V.', 'Book (Audio)'])
  })

  it('and nothing said about it is a film', () => {
    expect([kindOf('').id, kindOf(null).id, kindOf(undefined).id]).toEqual([
      'movie',
      'movie',
      'movie',
    ])
  })
})
