// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitGroup, CircuitState, Movie } from '../types'
import type { CircuitAdapter } from '../adapter'

/**
 * The Add dialog: what it asks about each kind of thing, and where it says the title goes
 * (Evan, 1 Jan 2027).
 *
 * The store is the real one, over a server that only remembers what it was sent.
 */
const ME = 'acct-zed'
let signedIn: string | null = ME
vi.mock('../../finance/auth', () => ({
  peekPersistedUserId: () => signedIn,
  isAuthDenial: () => false,
}))
vi.mock('../../finance/client', () => ({ getSupabaseClientOrNull: () => null }))
const { circuitStore } = await import('../store')
const { AddMovie } = await import('./AddMovie')

const sent: Movie[] = []
let land: (next: Partial<CircuitState>) => void
/** the board as the server has it; `groupsLoaded` is only on one it has answered with */
async function board(over: Partial<CircuitState>) {
  let now: CircuitState = { people: [], logs: [], movies: [], watchlist: [], ...over }
  const nothing = async () => undefined
  const server: CircuitAdapter = {
    load: async () => structuredClone(now),
    subscribe: (hear) => {
      land = (next) => act(() => hear(structuredClone((now = { ...now, ...next }))))
      return () => undefined
    },
    saveMovie: async (m) => void sent.push(m),
    deleteMovie: nothing,
    savePerson: nothing,
    deletePerson: nothing,
    saveLog: nothing,
    deleteLog: nothing,
    saveWatchlist: nothing,
    deleteWatchlist: nothing,
    savePool: nothing,
    deletePool: nothing,
    saveVote: nothing,
    deleteVote: nothing,
    saveRating: nothing,
    deleteRating: nothing,
  }
  await circuitStore.init(server)
}
const closed = vi.fn()
const open = (props: { viewGroup?: string; groups?: CircuitGroup[] } = {}) =>
  render(<AddMovie onClose={closed} {...props} />)

beforeEach(() => {
  signedIn = ME
  sent.length = 0
  closed.mockClear()
})
afterEach(cleanup)

const chip = (name: string) => screen.getByRole('button', { name })
const chosen = () => screen.queryAllByRole('button', { pressed: true }).map((b) => b.textContent)
const fields = () =>
  [...document.querySelectorAll<HTMLInputElement>('[role=dialog] label input')].map((i) => [
    i.closest('label')!.textContent,
    i.placeholder,
  ])
const type = (field: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(field), { target: { value } })
const add = () => fireEvent.click(chip('Add'))

describe('what it asks', () => {
  beforeEach(() => board({ groups: [], groupsLoaded: true }))

  it('of a show is what it asks of a film', () => {
    open()
    expect(fields()).toEqual([
      ['Title', 'Movie title'],
      ['Date watched (optional)', ''],
      ['Rotten Tomatoes % (optional)', 'e.g. 94%'],
    ])
    fireEvent.click(chip('📺 TV show'))
    expect(chosen()).toEqual(['📺 TV show'])
    expect(fields()).toEqual([
      ['Title', 'Show title'],
      ['Date watched (optional)', ''],
      ['Rotten Tomatoes % (optional)', 'e.g. 94%'],
    ])
    type('Title', 'Severance')
    type(/Rotten Tomatoes/, '96%')
    add()
    expect(sent).toMatchObject([{ title: 'Severance', kind: 'tv', rt: '96%' }])
  })

  it('of anything else is its name and when', () => {
    open()
    fireEvent.click(chip('🍺 Beer'))
    expect(fields()).toEqual([
      ['Beer name', 'e.g. Hazy IPA'],
      ['Date (optional)', ''],
    ])
  })
})

describe('a category of your own', () => {
  beforeEach(() => board({ groups: [], groupsLoaded: true }))
  const own = () => screen.getByRole('textbox', { name: 'Your own category' }) as HTMLInputElement
  const makeOwn = (name: string) => {
    fireEvent.click(chip('＋ Custom'))
    fireEvent.change(own(), { target: { value: name } })
  }

  /* it was said in a `title` alone, which a phone never shows */
  it('is explained in words on the page, and to a screen reader on the button', () => {
    open()
    const why = screen.getByText('Not here? Press ＋ Custom and name your own.')
    expect(chip('＋ Custom').getAttribute('aria-describedby')).toBe(why.id)
    fireEvent.click(chip('＋ Custom'))
    const how = screen.getByText('Type a category. Left empty, it goes under Other.')
    expect(own().getAttribute('aria-describedby')).toBe(how.id)
    expect(document.activeElement).toBe(own())
  })

  it('is kept as it was typed, and is not asked for a score it cannot have', () => {
    open()
    makeOwn('T.V.')
    expect(chosen()).toEqual([])
    expect(fields()[0][0]).toBe('T.V. name')
    expect(screen.queryByLabelText(/Rotten Tomatoes/)).toBeNull()
    type('T.V. name', 'Severance')
    add()
    expect(sent).toMatchObject([{ title: 'Severance', kind: 'T.V.' }])
    expect(sent[0].rt).toBeUndefined()
  })

  it('is the one there is, when that is what was typed', () => {
    open()
    makeOwn(' tv ')
    expect(chosen()).toEqual(['📺 TV show'])
    type('Title', 'Severance')
    add()
    expect(sent).toMatchObject([{ title: 'Severance', kind: 'tv' }])
  })

  /* it was kept as a kind with no name, which no chip on the board could show */
  it('left empty is Other', () => {
    open()
    fireEvent.click(chip('＋ Custom'))
    expect(chosen()).toEqual(['⭐ Other'])
    type('Name', 'Stargazing')
    add()
    expect(sent).toMatchObject([{ title: 'Stargazing', kind: 'other' }])
  })

  it('gives way to one that is pressed', () => {
    open()
    makeOwn('T.V.')
    fireEvent.click(chip('📺 TV show'))
    expect(screen.queryByRole('textbox', { name: 'Your own category' })).toBeNull()
    expect(chosen()).toEqual(['📺 TV show'])
  })
})

describe('where it goes', () => {
  const dialog = () => screen.getByRole('dialog').textContent!

  it('is said when you are in no circuit, once the server has said so', async () => {
    await board({ groups: [] })
    open()
    /* the list has not come yet, and an empty one reads the same */
    expect(dialog()).not.toContain('circuit')
    land({ groups: [], groupsLoaded: true })
    expect(dialog()).toContain(
      'Where it goes: Just me. You’re not in a circuit, so it isn’t shared with one.',
    )
    type('Title', 'Fargo')
    add()
    expect(sent[0].groupId ?? null).toBeNull()
  })

  it('is not said signed out, where there is no circuit to be in', async () => {
    signedIn = null
    await board({})
    open()
    expect(dialog()).not.toContain('circuit')
  })
})
