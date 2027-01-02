// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie } from '../types'

/**
 * What the rating sheet says to a screen reader (the 22 Dec 2026 client audit).
 *
 * Every choice in the sheet is a chip whose on/off was a fill colour and nothing else, and the
 * score's two controls had no name: the slider was "slider, 0" and the box was "–", its
 * placeholder. Asked here by role and name, which is how they are heard.
 */

/* Bo loved it and tagged it twice — nothing in this rating is at its default */
const DUNE: Movie = {
  id: 'dune',
  title: 'Dune',
  kind: 'movie',
  ratings: {
    bo: {
      score: 80,
      review: { sentiment: 4, rewatch: 2, rec: 'y', tips: ['plot'], tags: ['banger', 'sci-fi'] },
    },
  },
}
const state: CircuitState = { people: [], logs: [], watchlist: [], movies: [DUNE], ratings: [] }

vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state },
}))
/* signed out, so the Photo section — the one part that needs an account — is not drawn */
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => null }))
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../picture', () => ({ setRatingPicture: async () => {} }))
const { MovieRate } = await import('./MovieRate')

afterEach(cleanup)

/* the choices are behind "Add more" since 1 Jan 2027, shut at first, and shut they are not heard */
const sheet = () => {
  render(<MovieRate movie={DUNE} personId="bo" personName="Bo" color="#c33" onClose={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: /^Add more/ }))
}
/** the chips that say they are on, by what is written on them */
const pressed = () =>
  screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent?.replace(/^\S+ /, ''))

describe('the rating sheet, heard', () => {
  it('says which choice in each group is already on', () => {
    sheet()
    expect(pressed()).toEqual(['Loved it', 'A few times', 'Yes', 'Plot', 'banger', 'sci-fi'])
    /* and the rest say they are off, rather than saying nothing */
    expect(screen.getByRole('button', { name: /Liked it/, pressed: false })).toBeTruthy()
  })

  it('says a pressed choice is cleared when it is pressed again', () => {
    sheet()
    fireEvent.click(screen.getByRole('button', { name: /Loved it/, pressed: true }))
    expect(screen.getByRole('button', { name: /Loved it/, pressed: false })).toBeTruthy()
  })

  it('says one choice takes over from another in a pick-one group', () => {
    sheet()
    fireEvent.click(screen.getByRole('button', { name: /Liked it/ }))
    expect(screen.getByRole('button', { name: /Liked it/, pressed: true })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Loved it/, pressed: false })).toBeTruthy()
  })

  it('says a tag is added beside the ones already on', () => {
    sheet()
    fireEvent.click(screen.getByRole('button', { name: 'comedy', pressed: false }))
    expect(pressed().slice(-3)).toEqual(['banger', 'comedy', 'sci-fi'])
  })

  it('names the score slider and the score box', () => {
    sheet()
    expect(screen.getByRole('slider', { name: 'Score out of 100' })).toBeTruthy()
    expect(screen.getByRole('spinbutton', { name: 'Score out of 100' })).toBeTruthy()
  })
})
