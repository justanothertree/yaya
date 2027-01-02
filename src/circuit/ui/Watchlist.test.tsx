// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie, Pool, WatchlistItem } from '../types'
import { subscribeToast } from '../toast'

/**
 * What the pool files a typed option as, and how it counts them (the owner's Ratings notes,
 * 30 Dec 2026). The first thing typed into a new pool was kept as a film, so a lunch pool's wheel
 * said 🎬 Sushi, and everything typed after it followed the first.
 */
const LUNCH: Pool = { id: 'p1', name: 'Lunch', audience: 'just_me', ownerUserId: 'me' }
const FILMS: Pool = { id: 'p2', name: 'Friday film', audience: 'just_me', ownerUserId: 'me' }
const thing = (title: string, kind: string, poolId = 'p1'): WatchlistItem => ({
  id: 'wl-' + title,
  title,
  kind,
  poolId,
})
let state: CircuitState
const saveWatchlist = vi.hoisted(() => vi.fn<(w: WatchlistItem) => Promise<void>>(async () => {}))
const saveMovie = vi.hoisted(() => vi.fn<(m: Movie) => Promise<void>>(async () => {}))

vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: {
    getState: () => state,
    saveWatchlist,
    saveMovie,
    deleteWatchlist: async () => {},
  },
}))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => 'me' }))
vi.mock('../../finance/client', () => ({ getSupabaseClientOrNull: () => null }))
/* everybody watching the same wheel is poolRoll's subject, and wants a channel */
vi.mock('../poolRoll', async (actual) => ({
  ...(await actual<typeof import('../poolRoll')>()),
  watchRolls: () => () => {},
  sendRoll: () => {},
}))
/* the strip's fade asks for layout, which is not this file's subject */
vi.mock('../../hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))
const { Watchlist } = await import('./Watchlist')

const holding = (watchlist: WatchlistItem[], pools = [LUNCH]) => {
  state = { people: [], logs: [], movies: [], watchlist, pools, votes: [] }
}
beforeEach(() => {
  saveWatchlist.mockClear()
  saveMovie.mockClear()
  localStorage.clear()
  window.location.hash = ''
})
afterEach(cleanup)

const box = () => screen.getByRole('textbox', { name: 'Add an option to the pool' })
const type = (title: string) => fireEvent.change(box(), { target: { value: title } })
/** the category chips under the box that say they are on */
const chosen = () =>
  screen
    .getAllByRole('button', { pressed: true })
    .filter((b) => b.closest('.cz-add-kinds'))
    .map((b) => b.textContent)
const kept = () => saveWatchlist.mock.calls.map(([w]) => [w.title, w.kind])
const add = (title: string) => {
  type(title)
  fireEvent.keyDown(box(), { key: 'Enter' })
}
const goTo = (pool: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Which pool' }), {
    target: { value: pool },
  })

/* it is the other way a title is added, and one that does not say it is yours cannot be moved */
it('a winner from a pool of your own is put on the board as yours, in no circuit', () => {
  vi.useFakeTimers()
  try {
    holding([thing('Sushi', 'food')])
    render(<Watchlist />)
    fireEvent.click(screen.getByRole('button', { name: '🎲 Pick for us' }))
    act(() => void vi.runAllTimers())
    fireEvent.click(screen.getByRole('button', { name: '★ Rate it' }))
    const [m] = saveMovie.mock.calls[0]
    expect([m.title, m.groupId ?? null, m.createdBy]).toEqual(['Sushi', null, 'me'])
  } finally {
    vi.useRealTimers()
  }
})

/* ⚠️ in a pool that is shared it is asked which board, and "Just me" is an answer. Taken for no answer,
   and sent to a circuit, it is shown to everybody in it */
it('a winner from a shared pool goes where it was said to go, filed as what it is', () => {
  vi.useFakeTimers()
  const said: string[] = []
  const stop = subscribeToast((t) => said.push(t))
  try {
    for (const [view, board, groupId, words] of [
      ['g-crew', 'Just me', null, ['“Andor” was added for just you']],
      ['g-crew', 'The Club', 'g-club', ['“Andor” is in The Club']],
      ['g-crew', 'The Crew', 'g-crew', []],
      /* every circuit is being shown, which is what one you have left comes to as well: it will be there
         to be seen, and which of them has it will not */
      ['', 'Just me', null, ['“Andor” was added for just you']],
      ['', 'The Club', 'g-club', ['“Andor” is in The Club']],
      ['g-left', 'Just me', null, ['“Andor” was added for just you']],
    ] as const) {
      saveMovie.mockClear()
      said.length = 0
      /* and the reviews it lands on are showing one circuit, so it may not be there to be seen */
      localStorage.setItem('circuit_view_group', view)
      holding([thing('Andor', 'TV')], [{ ...LUNCH, audience: 'friends' }])
      state.groups = [
        { id: 'g-crew', name: 'The Crew' },
        { id: 'g-club', name: 'The Club' },
      ]
      render(<Watchlist />)
      fireEvent.click(screen.getByRole('button', { name: '🎲 Pick for us' }))
      act(() => void vi.runAllTimers())
      fireEvent.click(screen.getByRole('button', { name: '★ Rate it' }))
      expect(saveMovie).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: board }))
      const [m] = saveMovie.mock.calls[0]
      expect([m.title, m.kind, m.groupId ?? null]).toEqual(['Andor', 'tv', groupId])
      expect(said).toEqual(words)
      cleanup()
    }
  } finally {
    stop()
    vi.useRealTimers()
  }
})

describe('what a typed option is filed as', () => {
  it('is Other in a pool with nothing in it, and the chip says so before it is added', () => {
    holding([])
    render(<Watchlist />)
    type('Sushi')
    expect(chosen()).toEqual(['⭐ Other'])
    /* the score of a film is not asked about lunch */
    expect(screen.queryByRole('spinbutton', { name: /Rotten Tomatoes/ })).toBeNull()
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(kept()).toEqual([['Sushi', 'other']])
  })

  it('is a film when 🎬 is pressed first, and then the score box is there', () => {
    holding([])
    render(<Watchlist />)
    type('Dune')
    fireEvent.click(screen.getByRole('button', { name: '🎬 Movie' }))
    expect(screen.getByRole('spinbutton', { name: /Rotten Tomatoes/ })).toBeTruthy()
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(kept()).toEqual([['Dune', 'movie']])
  })

  it('still follows a pool that is about something', () => {
    holding([thing('Nobu', 'restaurant'), thing('Dishoom', 'restaurant')])
    render(<Watchlist />)
    add('Padella')
    expect(kept()).toEqual([['Padella', 'restaurant']])
  })

  it('still files a film in a pool of films', () => {
    holding([thing('Alien', 'movie'), thing('Heat', 'movie')])
    render(<Watchlist />)
    add('Dune')
    expect(kept()).toEqual([['Dune', 'movie']])
  })

  /* a show has a Rotten Tomatoes score as a film does, and "TV" was filed by hand before there was
     a category for it */
  it('is a TV show in a pool of them, with the box for its score, however "tv" was typed', () => {
    holding([thing('Andor', 'TV'), thing('Severance', 'tv'), thing('Shogun', 'Tv')])
    render(<Watchlist />)
    expect(screen.getByRole('button', { name: 'RT%' })).toBeTruthy()
    type('Silo')
    expect(chosen()).toEqual(['📺 TV show'])
    expect(screen.getByRole('spinbutton', { name: /Rotten Tomatoes/ })).toBeTruthy()
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(kept()).toEqual([['Silo', 'tv']])
  })

  it('counts and filters those as one category', () => {
    holding([thing('Andor', 'TV'), thing('Severance', 'tv'), thing('Popcorn', 'food')])
    render(<Watchlist />)
    fireEvent.click(screen.getByRole('button', { name: '📺 2' }))
    expect(screen.getByText('2 options')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Up for Andor' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Up for Popcorn' })).toBeNull()
  })

  it('does not take a category pressed in the last pool into the next one', () => {
    holding([], [LUNCH, FILMS])
    render(<Watchlist />)
    goTo('p2')
    type('Dune')
    fireEvent.click(screen.getByRole('button', { name: '🎬 Movie' }))
    goTo('p1')
    add('Sushi')
    expect(kept()).toEqual([['Sushi', 'other']])
  })
})

describe('the pool around its options', () => {
  /* ⚠️ `getByText` ALONE PASSES EITHER WAY: it joins an element's pieces of text with nothing
     between them, which is not what a tool that reads them one at a time does. The pieces are
     the claim. */
  it('says how many there are as one piece of text', () => {
    holding(['Sushi', 'Ramen', 'Tacos', 'Pho'].map((t) => thing(t, 'other')))
    render(<Watchlist />)
    const said = screen.getByText('4 options')
    expect([...said.childNodes].map((n) => n.textContent)).toEqual(['4 options'])
    cleanup()
    holding([thing('Sushi', 'other')])
    render(<Watchlist />)
    expect([...screen.getByText('1 option').childNodes]).toHaveLength(1)
  })

  it('offers to sort by RT% for films, and not for nothing at all', () => {
    holding([])
    render(<Watchlist />)
    expect(screen.queryByRole('button', { name: 'RT%' })).toBeNull()
    cleanup()
    holding([thing('Alien', 'movie')])
    render(<Watchlist />)
    expect(screen.getByRole('button', { name: 'RT%' })).toBeTruthy()
  })

  /* the filter's chips are only drawn for a pool of more than one kind, so one carried into a pool
     of a single kind hid everything in it and left nothing to press to get it back */
  it('shows all of the next pool, whatever the last one was filtered to', () => {
    holding(
      [thing('Alien', 'movie', 'p2'), thing('Popcorn', 'food', 'p2'), thing('Nobu', 'restaurant')],
      [FILMS, LUNCH],
    )
    render(<Watchlist />)
    fireEvent.click(screen.getByRole('button', { name: '🎬 1' }))
    expect(screen.queryByText('Popcorn')).toBeNull()
    goTo('p1')
    expect(screen.getByRole('button', { name: 'Up for Nobu' })).toBeTruthy()
    expect(screen.getByText('1 option')).toBeTruthy()
  })
})
