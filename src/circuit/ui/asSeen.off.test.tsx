// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { CircuitState, Rating } from '../types'

/**
 * The same two screens with HIDE_UNTIL_RATED made false, which is the one word to change if nobody likes
 * it. ⚠️ NOBODY HAD RUN THAT: a card said "Not rated yet" over a note that was there to read.
 */
const ME = 'zed'
vi.mock('./asSeen', async (real) => {
  const its = await real<typeof import('./asSeen')>()
  return {
    ...its,
    asSeen: (title: Parameters<typeof its.asSeen>[0], me: string) => its.asSeen(title, me, false),
  }
})
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => ME }))
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
const gave = (movieId: string, userId: string, over: Partial<Rating>): Rating => ({
  id: `${movieId}::${userId}`,
  movieId,
  userId,
  score: null,
  ...over,
})
const person = { color: '#888', exercises: [], colLabels: [], groupIds: ['g'] }
const state: CircuitState = {
  people: [
    { id: 'p-al', name: 'Al', ownerUserId: 'al', ...person },
    { id: 'p-cy', name: 'Cy', ownerUserId: 'cy', ...person },
  ],
  logs: [],
  watchlist: [],
  groups: [{ id: 'g', name: 'The Crew' }],
  groupsLoaded: true,
  movies: [
    { id: 'heat', title: 'Heat', kind: 'movie', ratings: {}, groupId: 'g' },
    { id: 'alien', title: 'Alien', kind: 'movie', ratings: {}, groupId: 'g' },
  ],
  ratings: [
    gave('heat', 'al', { score: 91, review: { note: 'the ending' } }),
    gave('heat', 'cy', { review: { note: 'no number for it' } }),
  ],
}
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state },
}))
const { Movies } = await import('./Movies')
const { MovieStats } = await import('./MovieStats')
afterEach(cleanup)

const page = () => document.body.textContent!
const WAITING = /Hidden|scores? (show|here)|showing now|no score/i

it('everything anybody gave is there to read, and nothing says that it is waiting', () => {
  render(<Movies myName="Zed" />)
  expect(page()).toContain('91')
  expect(page()).not.toMatch(WAITING)
  fireEvent.click(screen.getByRole('button', { name: /^Heat — see all/ }))
  const cards = screen.getByRole('dialog').textContent!.split('RATINGS')[1]
  expect(cards).toContain('the ending')
  expect(cards).toContain('no number for it')
  expect(cards).not.toContain('Rated')
  expect(screen.getByRole('dialog').textContent).toContain('1 person has rated it.')
  expect(screen.getByRole('dialog').textContent).not.toMatch(WAITING)
  /* your own card, and not Cy's, who said something */
  expect(cards.split('Not rated yet')).toHaveLength(2)
  expect(cards.indexOf('Not rated yet')).toBeLessThan(cards.indexOf('Al'))
})

it('and the numbers are everybody’s', () => {
  render(<MovieStats myName="Zed" />)
  expect(page()).toContain('Al91.0 · 1')
  expect(page()).not.toMatch(WAITING)
})

/* what stays, as the note over the switch says */
it('and what you have not rated is still offered, last in a sort by score and by name', () => {
  state.movies.push({ ...state.movies[1], id: 'zodiac', title: 'Zodiac' })
  state.movies.unshift({ ...state.movies[1], id: 'troy', title: 'Troy' })
  render(<Movies myName="Zed" />)
  const order = screen
    .getAllByRole('button', { name: /see all ratings$/ })
    .map((b) => b.textContent)
  expect(order).toEqual(['Heat', 'Alien', 'Troy', 'Zodiac'])
  expect(screen.getAllByRole('button', { name: /^Rate it: / })).toHaveLength(4)
})
