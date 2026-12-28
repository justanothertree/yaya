// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Person } from '../types'

/**
 * The Reviews board with a keyboard (the 22 Dec 2026 client audit).
 *
 * The title was a <span onClick> and your own score a <td onClick>, and those were the only ways
 * into a review's detail and into rating it — so neither could be done without a pointer. Sorting
 * by one person's ratings was a third span. Each is asked for here as a BUTTON, by the name a
 * screen reader gets, and then pressed.
 */

const ME = 'acct-bo'
const person = (id: string, name: string, ownerUserId: string): Person => ({
  id,
  name,
  color: '#c33',
  exercises: [],
  colLabels: [],
  ownerUserId,
})

/* Bo is signed in and has not rated Alien. Avg puts Heat first; Al's own scores put Dune first. */
const board = (): CircuitState => ({
  people: [person('p-bo', 'Bo', ME), person('p-al', 'Al', 'acct-al')],
  logs: [],
  watchlist: [],
  movies: [
    { id: 'dune', title: 'Dune', kind: 'movie', ratings: {} },
    { id: 'heat', title: 'Heat', kind: 'movie', ratings: {} },
    { id: 'alien', title: 'Alien', kind: 'movie', ratings: {} },
  ],
  ratings: [
    { id: 'dune::acct-al', movieId: 'dune', userId: 'acct-al', score: 95 },
    { id: 'dune::acct-bo', movieId: 'dune', userId: ME, score: 10 },
    { id: 'heat::acct-al', movieId: 'heat', userId: 'acct-al', score: 60 },
    { id: 'heat::acct-bo', movieId: 'heat', userId: ME, score: 88 },
    { id: 'alien::acct-al', movieId: 'alien', userId: 'acct-al', score: 50 },
  ],
})

let state: CircuitState = board()
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state },
}))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => ME }))
/* the rating sheet's photograph: none of it is reached here, and all of it wants an account */
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../picture', () => ({ setRatingPicture: async () => {} }))
const { Movies } = await import('./Movies')

beforeEach(() => {
  state = board()
  localStorage.clear()
})
afterEach(cleanup)

/**
 * A control found by its name AND proved to be a real <button>. The role alone is not the
 * keyboard: a span with role="button" answers getByRole and a click, and takes neither the
 * focus nor Enter nor Space — which is exactly the element these were before.
 */
const realButton = (name: string | RegExp, pressed?: boolean) => {
  const b = screen.getByRole('button', pressed === undefined ? { name } : { name, pressed })
  expect(b.tagName).toBe('BUTTON')
  expect((b as HTMLButtonElement).disabled).toBe(false)
  return b
}

/** the titles down the board, top to bottom */
const order = () =>
  screen.getAllByRole('button', { name: /see all ratings$/ }).map((b) => b.textContent)

describe('the Reviews board with a keyboard', () => {
  it("a title is a button, and pressing it opens everybody's ratings", () => {
    render(<Movies />)
    const title = realButton('Dune — see all ratings')
    /* the class index.css sizes for a thumb: a short title is otherwise as small as its word */
    expect(title.classList.contains('cz-review-title')).toBe(true)
    fireEvent.click(title)
    expect(screen.getByRole('dialog', { name: /Dune/ })).toBeTruthy()
  })

  it('your own score is a button, and pressing it opens your rating sheet', () => {
    render(<Movies />)
    /* the name says the score, because the label stands in for the number drawn in the button */
    realButton('Rate Heat as Bo, 88 now')
    fireEvent.click(realButton('Rate Alien as Bo'))
    expect(screen.getByRole('dialog', { name: 'Bo · Alien' })).toBeTruthy()
  })

  it('a press anywhere in your own score cell still opens the sheet', () => {
    render(<Movies />)
    const cell = screen.getByRole('button', { name: 'Rate Alien as Bo' }).closest('td')!
    fireEvent.click(cell)
    expect(screen.getByRole('dialog', { name: 'Bo · Alien' })).toBeTruthy()
  })

  it("somebody else's score is not offered as yours to rate", () => {
    render(<Movies />)
    expect(screen.queryByRole('button', { name: /as Al/ })).toBeNull()
    /* and a press on it opens nothing */
    fireEvent.click(screen.getAllByTitle("Al's rating")[0])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it("a person's column sorts from a button, which says when it is the sort", () => {
    render(<Movies />)
    expect(order()).toEqual(['Heat', 'Dune', 'Alien'])
    const byAl = realButton('Al', false)
    expect(byAl.title).toBe("Sort by Al's ratings")
    /* the class it borrows is nowrap; a two-word name has to break as the old span did */
    expect(byAl.style.whiteSpace).toBe('normal')
    fireEvent.click(byAl)
    expect(order()).toEqual(['Dune', 'Heat', 'Alien'])
    expect(screen.getByRole('button', { name: 'Al ↓', pressed: true })).toBe(byAl)
  })
})
