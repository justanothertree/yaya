// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie, Person } from '../types'

/**
 * A review's detail with a keyboard (the 22 Dec 2026 client audit).
 *
 * Two things here could only be pressed with a pointer — a rating's photograph, a bare
 * <img onClick>, and the rater's name, a <span onClick> — and the rating sheet that Edit opens
 * over this dialog shared its keys with it: Escape closed both and Tab was pulled to the sheet's
 * ✕ every time. The last two cases are that stack, driven through the real dialogs.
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

/* handed in merged, the way the board hands it: Bo's photo has no alt typed, Al's has one */
const DUNE: Movie = {
  id: 'dune',
  title: 'Dune',
  kind: 'movie',
  ratings: {
    [ME]: { score: 80, review: { sentiment: 4 }, picture: 'pic-bo' },
    'acct-al': { score: 70, picture: 'pic-al' },
  },
}
const state: CircuitState = {
  people: [person('p-bo', 'Bo', ME), person('p-al', 'Al', 'acct-al')],
  logs: [],
  watchlist: [],
  movies: [DUNE],
  ratings: [],
}
const PICTURES: Record<string, { thumbUrl: string; url: string; alt: string | null }> = {
  'pic-bo': { thumbUrl: 'bo-thumb.jpg', url: 'bo-full.jpg', alt: null },
  'pic-al': { thumbUrl: 'al-thumb.jpg', url: 'al-full.jpg', alt: 'the poster' },
}

const openPhoto = vi.fn()
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state },
}))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => ME }))
vi.mock('../../pictures/seen', () => ({
  useSeenPicture: (id?: string | null) => (id ? (PICTURES[id] ?? null) : null),
}))
/* the viewer is its own component with its own tests; what this dialog owes it is the ask */
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: openPhoto, viewer: null }),
}))
vi.mock('../../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../picture', () => ({ setRatingPicture: async () => {} }))
const { MovieDetail } = await import('./MovieDetail')

/**
 * A control found by its name AND proved to be a real <button>. The role alone is not the
 * keyboard: a span with role="button" answers getByRole and a click, and takes neither the
 * focus nor Enter nor Space — which is exactly the element these were before.
 */
const realButton = (name: string | RegExp) => {
  const b = screen.getByRole('button', { name })
  expect(b.tagName).toBe('BUTTON')
  expect((b as HTMLButtonElement).disabled).toBe(false)
  return b
}

const closeDetail = vi.fn()
beforeEach(() => {
  openPhoto.mockClear()
  closeDetail.mockClear()
})
afterEach(cleanup)

describe("a review's detail with a keyboard", () => {
  it("a rating's photo is a button, and pressing it asks for the full-size one", () => {
    render(<MovieDetail movie={DUNE} onClose={closeDetail} />)
    fireEvent.click(realButton("Open the photo: Bo's photo"))
    expect(openPhoto).toHaveBeenCalledWith('bo-full.jpg', null)
    fireEvent.click(realButton('Open the photo: the poster'))
    expect(openPhoto).toHaveBeenLastCalledWith('al-full.jpg', 'the poster')
  })

  it("a rater's name is a button, and pressing it opens their stats", () => {
    render(<MovieDetail movie={DUNE} onClose={closeDetail} />)
    const name = realButton('Al — rating stats')
    /* the class index.css sizes for a thumb */
    expect(name.classList.contains('cz-rater-name')).toBe(true)
    fireEvent.click(name)
    expect(screen.getByRole('dialog', { name: 'Al' })).toBeTruthy()
  })

  it('Escape in the rating sheet closes the sheet and leaves the review open', () => {
    render(<MovieDetail movie={DUNE} onClose={closeDetail} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit your rating, 80 now' }))
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Escape' })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByRole('dialog', { name: /Dune/ })).toBeTruthy()
    expect(closeDetail).not.toHaveBeenCalled()
    /* and the next Escape is the review's own */
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit your rating, 80 now' }), {
      key: 'Escape',
    })
    expect(closeDetail).toHaveBeenCalledTimes(1)
  })

  it('Tab from the score in the rating sheet moves on instead of jumping to its ✕', () => {
    render(<MovieDetail movie={DUNE} onClose={closeDetail} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit your rating, 80 now' }))
    const score = screen.getByRole('slider')
    score.focus()
    /* true = nobody prevented it, so the browser takes focus to the next control by itself */
    expect(fireEvent.keyDown(score, { key: 'Tab' })).toBe(true)
    expect(document.activeElement).toBe(score)
  })
})
