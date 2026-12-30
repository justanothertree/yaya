// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitAdapter } from '../adapter'
import type { CircuitState, Pool, WatchlistItem } from '../types'

/**
 * The Pool while the board changes under it (review of PR 627, 30 Dec 2026).
 *
 * The pool on screen can go with nobody here choosing anything: deleted on a phone, or its owner
 * takes you out. The next one in the list takes its place, and an open settings sheet was handed
 * that one while still holding the first one's name and audience, so Save shared the wrong pool.
 *
 * ⚠️ THE REAL STORE, over a stand-in for the server. It takes a deleted pool off the board before the
 * server has answered, and that gap is half of what is asked about here.
 */
const SECRET: Pool = { id: 'p1', name: 'Gift ideas', audience: 'just_me', ownerUserId: 'me' }
const CREW: Pool = { id: 'p2', name: 'Friday film', audience: 'friends', ownerUserId: 'me' }
const thing = (title: string, kind: string, poolId = 'p1', rt?: string): WatchlistItem => ({
  id: 'wl-' + title,
  title,
  kind,
  poolId,
  rt,
})

vi.mock('../toast', () => ({ showToast: () => {} }))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => 'me' }))
vi.mock('../../finance/client', () => ({ getSupabaseClientOrNull: () => null }))
/* everybody watching the same wheel is poolRoll's subject, and wants a channel */
vi.mock('../poolRoll', async (actual) => ({
  ...(await actual<typeof import('../poolRoll')>()),
  watchRolls: () => () => {},
  sendRoll: () => {},
}))
/** the answer without the two seconds of names, unless a test wants them */
let still = true
vi.mock('../../ui/motion', async (actual) => ({
  ...(await actual<typeof import('../../ui/motion')>()),
  motionReduced: () => still,
}))
/* the strip's fade asks for layout, which is not this file's subject */
vi.mock('../../hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))
const { Watchlist } = await import('./Watchlist')
const { circuitStore } = await import('../store')
const { ROLL_MS } = await import('../poolRoll')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })
/** every pool the server was sent, as sent */
const saved: Pool[] = []
/** the deletes waiting on an answer */
const deletes: (() => void)[] = []
let board: CircuitState
/** a board from somewhere else: another device, or the owner of a pool you were in */
let land: (next: Partial<CircuitState>) => Promise<void>

async function open(pools: Pool[], watchlist: WatchlistItem[] = []) {
  board = { people: [], logs: [], movies: [], watchlist, pools, votes: [] }
  board.groups = [{ id: 'g1', name: 'The Crew' }]
  const nothing = async () => undefined
  const server: CircuitAdapter = {
    load: async () => structuredClone(board),
    subscribe: (hear) => {
      land = async (next) => {
        board = { ...board, ...next }
        act(() => hear(structuredClone(board)))
        await settle()
      }
      return () => {}
    },
    savePool: async (p) => void saved.push(p),
    deletePool: () => new Promise((answer) => deletes.push(() => answer())),
    savePerson: nothing,
    deletePerson: nothing,
    saveLog: nothing,
    deleteLog: nothing,
    saveMovie: nothing,
    deleteMovie: nothing,
    saveWatchlist: nothing,
    deleteWatchlist: nothing,
    saveVote: nothing,
    deleteVote: nothing,
    saveRating: nothing,
    deleteRating: nothing,
  }
  await circuitStore.init(server)
  render(<Watchlist />)
  await settle()
}
beforeEach(() => {
  saved.length = 0
  deletes.length = 0
  still = true
  localStorage.clear()
  window.location.hash = ''
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const press = (name: string | RegExp) => fireEvent.click(button(name))
const sheet = () => screen.queryByRole('dialog')
const inSheet = (name: string | RegExp) =>
  within(screen.getByRole('dialog')).getByRole('button', { name })
const nameField = () => screen.getByPlaceholderText(/Friday film/) as HTMLInputElement
/** the pool on screen, by the picker or, when there is only one, by the heading */
const onScreen = () => {
  const pick = screen.queryByRole('combobox', { name: 'Which pool' }) as HTMLSelectElement | null
  return pick ? pick.selectedOptions[0].text : screen.getAllByRole('heading')[0].textContent
}
const box = () => screen.getByRole('textbox', { name: 'Add an option to the pool' })
const type = (title: string) => fireEvent.change(box(), { target: { value: title } })
/** the category a typed option would be filed as */
const filedAs = () =>
  screen
    .getAllByRole('button', { pressed: true })
    .filter((b) => b.closest('.cz-add-kinds'))
    .map((b) => b.textContent)
const listed = () =>
  screen.queryAllByRole('button', { name: /^Up for / }).map((b) => b.getAttribute('aria-label'))

describe('a pool’s settings, when the pool goes away', () => {
  it('close, rather than turn into the next pool’s', async () => {
    await open([SECRET, CREW])
    press('Pool settings')
    expect(nameField().value).toBe('Gift ideas')
    await land({ pools: [CREW] })
    expect(sheet()).toBeNull()
    expect(onScreen()).toBe('Friday film')
    expect(saved).toEqual([])
  })

  it('close when somebody takes you out of theirs', async () => {
    const THEIRS: Pool = { ...SECRET, audience: 'selected', ownerUserId: 'cy' }
    await open([THEIRS, CREW])
    press('Who is in this pool')
    expect(inSheet('Leave this pool')).toBeTruthy()
    await land({ pools: [CREW] })
    expect(sheet()).toBeNull()
  })

  it('stay with their own pool when another one comes on screen', async () => {
    await open([SECRET, CREW])
    press('Pool settings')
    /* the bell's link, which goes to a pool without a press on this page */
    window.location.hash = '#ratings?tab=watchlist&pool=p2'
    act(() => void window.dispatchEvent(new HashChangeEvent('hashchange')))
    expect(onScreen()).toBe('Friday film')
    fireEvent.click(inSheet(/All my friends/))
    fireEvent.click(inSheet('Save'))
    await settle()
    expect(saved).toEqual([{ ...SECRET, audience: 'friends' }])
    expect(sheet()).toBeNull()
  })

  it('go on naming the pool being deleted until the server answers', async () => {
    await open([SECRET, CREW])
    press('Pool settings')
    fireEvent.click(inSheet('Delete this pool'))
    fireEvent.click(inSheet(/^Delete “Gift ideas”/))
    await settle()
    expect(deletes).toHaveLength(1)
    /* off the board already, and the page behind has moved on */
    expect(onScreen()).toBe('Friday film')
    expect((inSheet(/^Delete “/) as HTMLButtonElement).textContent).toBe(
      'Delete “Gift ideas” and everything in it',
    )
    /* and nothing in it can be saved, or kept, by now */
    expect((inSheet('Save') as HTMLButtonElement).disabled).toBe(true)
    expect((inSheet('Keep it') as HTMLButtonElement).disabled).toBe(true)
    deletes[0]()
    await settle()
    expect(sheet()).toBeNull()
  })

  it('do not become a new pool when the only one is being deleted', async () => {
    await open([SECRET])
    press('Pool settings')
    fireEvent.click(inSheet('Delete this pool'))
    fireEvent.click(inSheet(/^Delete “Gift ideas”/))
    await settle()
    expect(screen.getByRole('dialog', { name: 'Pool settings' })).toBeTruthy()
    expect(inSheet(/^Delete “Gift ideas”/)).toBeTruthy()
    deletes[0]()
    await settle()
    expect(sheet()).toBeNull()
  })

  /* shut while the delete is out, and another one opened: the answer is not about that one */
  it('do not shut another sheet when the answer comes', async () => {
    await open([SECRET, CREW])
    press('Pool settings')
    fireEvent.click(inSheet('Delete this pool'))
    fireEvent.click(inSheet(/^Delete “Gift ideas”/))
    fireEvent.click(inSheet('Cancel'))
    press('＋ New pool')
    fireEvent.change(nameField(), { target: { value: 'Lunch' } })
    deletes[0]()
    await settle()
    expect(nameField().value).toBe('Lunch')
  })

  it('are still how a new pool is made, and it is the one shown after', async () => {
    await open([SECRET, CREW])
    press('＋ New pool')
    expect(screen.getByRole('dialog', { name: 'New pool' })).toBeTruthy()
    fireEvent.change(nameField(), { target: { value: 'Lunch' } })
    /* a board landing meanwhile is not a pool going: this one was never on it */
    await land({ pools: [CREW] })
    fireEvent.click(inSheet('Make it'))
    await settle()
    expect(saved.map((p) => [p.name, p.audience, p.ownerUserId])).toEqual([
      ['Lunch', 'friends', 'me'],
    ])
    expect(sheet()).toBeNull()
    expect(onScreen()).toBe('Lunch')
  })
})

describe('what was pressed in a pool that goes away', () => {
  const FILMS = [thing('Alien', 'movie'), thing('Popcorn', 'food')]

  it('does not file the next pool’s options', async () => {
    await open([SECRET, CREW], FILMS)
    type('Dune')
    press('🎬 Movie')
    expect(filedAs()).toEqual(['🎬 Movie'])
    await land({ pools: [CREW], watchlist: [] })
    expect(onScreen()).toBe('Friday film')
    expect(filedAs()).toEqual(['⭐ Other'])
  })

  it('does not filter the next pool', async () => {
    const NEXT = [
      thing('Heat', 'movie', 'p2'),
      thing('Nachos', 'food', 'p2'),
      thing('Nobu', 'restaurant', 'p2'),
    ]
    await open([SECRET, CREW], [...FILMS, ...NEXT])
    press('🎬 1')
    expect(listed()).toEqual(['Up for Alien'])
    await land({ pools: [CREW], watchlist: NEXT })
    expect(listed()).toHaveLength(3)
    expect(button('All 3').getAttribute('aria-pressed')).toBe('true')
  })

  it('does not leave its answer, or the question about it, over the next pool', async () => {
    await open([CREW, SECRET], [thing('Alien', 'movie', 'p2')])
    press('🎲 Pick for us')
    press('★ Rate it')
    expect(screen.getByText('Put “Alien” on which board?')).toBeTruthy()
    /* the way back out of the question is not the button it points at */
    expect(button('Cancel').className).toBe('btn btn-ghost cz-tap')
    expect(button('Cancel').getAttribute('style')).toBeNull()
    await land({ pools: [SECRET], watchlist: [] })
    expect(screen.queryByText('Put “Alien” on which board?')).toBeNull()
    expect(screen.queryByRole('button', { name: '★ Rate it' })).toBeNull()
  })

  it('does not land its wheel on the next pool', async () => {
    await open([CREW, SECRET], [thing('Alien', 'movie', 'p2')])
    still = false
    vi.useFakeTimers()
    press('🎲 Pick for us')
    expect(document.querySelector('.cz-stage.is-spinning')).toBeTruthy()
    await land({ pools: [SECRET], watchlist: [] })
    act(() => void vi.advanceTimersByTime(ROLL_MS + 1000))
    expect(document.querySelector('.cz-stage.is-spinning')).toBeNull()
    expect(screen.queryByRole('button', { name: '★ Rate it' })).toBeNull()
  })

  it('does not leave a film’s score on what is typed into the next one', async () => {
    await open([SECRET, CREW], [thing('Alien', 'movie')])
    const send = vi.spyOn(circuitStore, 'saveWatchlist')
    type('Dune')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '83' } })
    /* the words come along and the score's box does not */
    await land({ pools: [CREW], watchlist: [] })
    expect(screen.queryByRole('spinbutton')).toBeNull()
    press('＋ Add')
    await settle()
    expect(send.mock.calls.map(([w]) => [w.title, w.kind, w.rt])).toEqual([
      ['Dune', 'other', undefined],
    ])

    /* and with its box there it is still sent */
    type('Heat')
    press('🎬 Movie')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '87' } })
    press('＋ Add')
    await settle()
    expect(send.mock.lastCall![0]).toMatchObject({ title: 'Heat', kind: 'movie', rt: '87%' })
    send.mockRestore()
  })

  it('stays put while the pool does', async () => {
    await open([SECRET, CREW], [...FILMS, thing('Heat', 'movie')])
    press('🎬 2')
    type('Dune')
    press('🍔 Food')
    await land({ watchlist: [...FILMS, thing('Heat', 'movie'), thing('Ran', 'movie')] })
    expect(listed()).toHaveLength(3)
    expect(filedAs()).toEqual(['🍔 Food'])
  })
})

describe('a filter on a kind the pool has no more of', () => {
  const MIXED = [thing('Alien', 'movie'), thing('Popcorn', 'food'), thing('Nobu', 'restaurant')]

  it('shows the pool, with All pressed, and files by what is left', async () => {
    await open([SECRET], [...MIXED, thing('Nachos', 'food')])
    press('🎬 1')
    expect(listed()).toEqual(['Up for Alien'])
    fireEvent.click(screen.getByTitle('Take it out of the pool'))
    await settle()
    expect(screen.getByText('3 options')).toBeTruthy()
    expect(screen.queryByText(/Nothing in the pool yet/)).toBeNull()
    expect(listed()).toHaveLength(3)
    expect(button('All 3').getAttribute('aria-pressed')).toBe('true')
    type('Crisps')
    expect(filedAs()).toEqual(['🍔 Food'])
  })

  /* one kind left draws no chips at all, so nothing was there to press */
  it('shows it when there is only one kind left', async () => {
    await open([SECRET], MIXED.slice(0, 2))
    press('🎬 1')
    fireEvent.click(screen.getByTitle('Take it out of the pool'))
    await settle()
    expect(screen.queryByRole('button', { name: /^All/ })).toBeNull()
    expect(listed()).toEqual(['Up for Popcorn'])
  })
})

describe('the RT% order', () => {
  const pressed = (name: string) => button(name).getAttribute('aria-pressed')
  const FILMS = [thing('Alien', 'movie', 'p1', '40%'), thing('Heat', 'movie', 'p1', '90%')]
  const LUNCH = [
    thing('Nobu', 'restaurant', 'p2', '10%'),
    thing('Dishoom', 'restaurant', 'p2', '95%'),
  ]
  const VOTE = { id: 'wl-Nobu::ada', itemId: 'wl-Nobu', userId: 'ada' }

  it('is Top in a pool that is not about films, and looks it', async () => {
    await open([SECRET, CREW], [...FILMS, ...LUNCH])
    await land({ votes: [VOTE] })
    press('RT%')
    expect(listed()).toEqual(['Up for Heat', 'Up for Alien'])
    const pick = screen.getByRole('combobox', { name: 'Which pool' })
    fireEvent.change(pick, { target: { value: 'p2' } })
    expect(screen.queryByRole('button', { name: 'RT%' })).toBeNull()
    expect([pressed('Top'), pressed('A–Z')]).toEqual(['true', 'false'])
    expect(listed()).toEqual(['Up for Nobu', 'Up for Dishoom'])
    /* and it is still the order of the pool it was pressed in */
    fireEvent.change(pick, { target: { value: 'p1' } })
    expect([pressed('Top'), pressed('RT%')]).toEqual(['false', 'true'])
  })
})
