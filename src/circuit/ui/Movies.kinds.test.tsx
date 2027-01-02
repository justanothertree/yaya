// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie } from '../types'

/**
 * The reviews board and a title's dialog with TV shows on them, filed by hand before there was a
 * category for them and after (1 Jan 2027).
 */
const ME = 'acct-bo'
const title = (id: string, name: string, kind: string, rt?: string): Movie => ({
  id,
  title: name,
  kind,
  rt,
  date: '2026-11-02',
  ratings: {},
  groupId: null,
  createdBy: ME,
})
let state: CircuitState
const saveMovie = vi.fn<(m: Movie) => Promise<void>>(async () => undefined)
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state, saveMovie: (m: Movie) => saveMovie(m) },
}))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => ME }))
vi.mock('../../finance/client', () => ({ getSupabaseClientOrNull: () => null }))
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../picture', () => ({ setRatingPicture: async () => {} }))
const { Movies } = await import('./Movies')

const show = (movies: Movie[]) => {
  state = { people: [], logs: [], watchlist: [], movies, ratings: [], groups: [] }
  return render(<Movies myName="Bo" />)
}
beforeEach(() => {
  saveMovie.mockClear()
  localStorage.clear()
})
afterEach(cleanup)

const titles = () =>
  screen.getAllByRole('button', { name: /see all ratings/ }).map((b) => b.textContent)
const filters = () =>
  screen
    .getAllByRole('button')
    .filter((b) => b.classList.contains('cz-chip'))
    .map((b) => b.textContent)
const heads = () => screen.getAllByRole('columnheader').map((h) => h.textContent)

describe('TV shows on the board', () => {
  it('are one category, whichever way "tv" was typed, and one made up is still its own', () => {
    show([
      title('a', 'Severance', 'tv', '96%'),
      title('b', 'Andor', 'TV', '95%'),
      title('c', 'The Wire', 'T.V.'),
    ])
    expect(filters()).toEqual(['All 3', '📺 TV shows 2', '⭐ T.V. 1'])
    fireEvent.click(screen.getByRole('button', { name: '📺 TV shows 2' }))
    /* by title, as what you have not rated is */
    expect(titles()).toEqual(['📺Andor', '📺Severance'])
    fireEvent.click(screen.getByRole('button', { name: '⭐ T.V. 1' }))
    expect(titles()).toEqual(['⭐The Wire'])
  })

  it('have their Rotten Tomatoes score on it, as films do, and a game has none', () => {
    show([title('a', 'Severance', 'tv', '96%')])
    expect(heads()).toEqual(['#', 'TV show', 'Bo📊', 'Avg', 'RT%'])
    expect(screen.getByRole('button', { name: 'RT%' })).toBeTruthy()
    cleanup()
    show([title('g', 'Hades', 'game')])
    expect(heads()).toEqual(['#', 'Game', 'Bo📊', 'Avg'])
    expect(screen.queryByRole('button', { name: 'RT%' })).toBeNull()
  })

  /* ⚠️ "Nothing rated yet" over a board with a title on it, and no chip to take the filter off */
  it('are all there again when the last of what was being shown goes', () => {
    const both = [title('a', 'Andor', 'tv'), title('p', 'Pho', 'food')]
    const { rerender } = show(both)
    fireEvent.click(screen.getByRole('button', { name: '🍔 Food 1' }))
    expect(titles()).toEqual(['🍔Pho'])
    state = { ...state, movies: [both[0]] }
    rerender(<Movies myName="Bo" />)
    expect(titles()).toEqual(['Andor'])
    /* and one of that kind coming back does not put the filter back on */
    state = { ...state, movies: both }
    rerender(<Movies myName="Bo" />)
    expect(titles()).toHaveLength(2)
  })

  /* the list of categories had no "TV" in it to be on, so it stood at the first one: Movie */
  it('say so in their own dialog, and can be made something else', () => {
    show([title('b', 'Andor', 'TV', '95%')])
    fireEvent.click(screen.getByRole('button', { name: /^Andor — see/ }))
    const dialog = screen.getByRole('dialog', { name: /Andor/ })
    const kind = within(dialog).getByRole('combobox') as HTMLSelectElement
    expect(kind.value).toBe('tv')
    expect([...kind.options].filter((o) => /tv/i.test(o.textContent!))).toHaveLength(1)
    fireEvent.change(kind, { target: { value: 'game' } })
    expect(saveMovie.mock.calls.map(([m]) => [m.title, m.kind])).toEqual([['Andor', 'game']])
  })

  it('were watched, and a dinner was not', () => {
    const says = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }))
      const said = screen.getByRole('dialog').textContent!
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      return said
    }
    show([title('b', 'Andor', 'tv'), title('p', 'Pho', 'food')])
    expect(says('Andor — see')).toContain('Watched 2026-11')
    const pho = says('Pho — see')
    expect(pho).toContain('2026-11')
    expect(pho).not.toContain('Watched')
  })
})
