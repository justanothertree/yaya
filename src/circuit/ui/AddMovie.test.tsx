// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie } from '../types'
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
const { circuitStore, useCircuit } = await import('../store')
const { AddMovie } = await import('./AddMovie')

const sent: Movie[] = []
let land: (next: Partial<CircuitState>) => void
/** what the board fetched again is answered with, when the test lets it */
let again: Promise<Partial<CircuitState>>
/** the board as the server has it; `groupsLoaded` is only on one it has answered with */
async function board(over: Partial<CircuitState>) {
  let now: CircuitState = { people: [], logs: [], movies: [], watchlist: [], ...over }
  const nothing = async () => undefined
  const server: CircuitAdapter = {
    load: async () => structuredClone(now),
    reload: async () => structuredClone((now = { ...now, ...(await again) })),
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
const open = (viewGroup = '') => render(<AddMovie onClose={closed} viewGroup={viewGroup} />)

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

  /* the box it was typed in is gone by then, and a beer with a Rotten Tomatoes score is on the board */
  it('and what was typed when it was a film is not sent', () => {
    open()
    type('Title', 'Hazy IPA')
    type(/Rotten Tomatoes/, '94%')
    fireEvent.click(chip('🍺 Beer'))
    add()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ title: 'Hazy IPA', kind: 'beer' })
    expect(sent[0].rt).toBeUndefined()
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

const CREW = { id: 'g-crew', name: 'The Crew' }
const CLUB = { id: 'g-club', name: 'The Club' }
const inGroup = (id: string, groupId: string | null): Movie => ({
  id,
  title: id,
  ratings: {},
  groupId,
  createdBy: 'acct-al',
})

describe('where it goes', () => {
  const dialog = () => screen.getByRole('dialog').textContent!
  const where = () => screen.getByRole('combobox', { name: 'Where it goes' }) as HTMLSelectElement
  const choices = () => [...where().options].map((o) => o.textContent)
  const goTo = (value: string) => fireEvent.change(where(), { target: { value } })
  const went = () => sent.map((m) => m.groupId ?? null)
  const addOne = (title = 'Fargo') => {
    type('Title', title)
    add()
  }

  it('is Just me when you are in no circuit, once the server has said so', async () => {
    await board({ groups: [], groupsLoaded: true })
    open()
    expect(dialog()).toContain(
      'Where it goes: Just me. You’re not in a circuit, so it isn’t shared with one.',
    )
    expect(screen.queryByRole('combobox')).toBeNull()
    addOne()
    expect(went()).toEqual([null])
  })

  it('is said with one circuit too, and can be Just me', async () => {
    await board({ groups: [CREW], groupsLoaded: true })
    open()
    expect(choices()).toEqual(['The Crew', 'Just me'])
    expect(where().value).toBe('g-crew')
    expect(dialog()).toContain('Everyone in The Crew will see it.')
    goTo('')
    expect(dialog()).not.toContain('Everyone in')
    expect(dialog()).toContain('It isn’t shared with a circuit. You can move it into one later.')
    addOne()
    expect(went()).toEqual([null])
  })

  it('starts as the circuit you are looking at', async () => {
    await board({
      groups: [CREW, CLUB],
      groupsLoaded: true,
      movies: [inGroup('a', 'g-crew'), inGroup('b', 'g-crew')],
    })
    open('g-club')
    expect(choices()).toEqual(['The Crew', 'The Club', 'Just me'])
    addOne()
    expect(went()).toEqual(['g-club'])
  })

  it('or else as the one with the most titles, which is where it has always gone', async () => {
    await board({
      groups: [CREW, CLUB],
      groupsLoaded: true,
      movies: [inGroup('a', 'g-crew'), inGroup('b', 'g-club'), inGroup('c', 'g-club')],
    })
    open()
    addOne()
    expect(went()).toEqual(['g-club'])
  })

  /* ⚠️ titles you rated stay on your board after you leave, and the server takes no new one there */
  it('and never as one you have left, however many of its titles you still see', async () => {
    await board({
      groups: [CREW, CLUB],
      groupsLoaded: true,
      movies: [
        ...['a', 'b', 'c'].map((id) => inGroup(id, 'g-left')),
        ...['d', 'e'].map((id) => inGroup(id, 'g-club')),
        inGroup('f', 'g-crew'),
      ],
    })
    open()
    addOne()
    expect(went()).toEqual(['g-club'])
  })

  it('says when anybody at all can see it there', async () => {
    const person = { id: 'p', name: 'Al', color: '#888', exercises: [], colLabels: [] }
    await board({
      groups: [CREW],
      groupsLoaded: true,
      people: [{ ...person, visibility: 'public', groupIds: ['g-crew'] }],
    })
    open()
    expect(dialog()).toContain(
      'Everyone in The Crew will see it, and so can people who aren’t signed in.',
    )
  })

  /* ⚠️ it was kept as in no circuit, by somebody in one, for being quick */
  it('waits for the circuits to be known, and only then can it be added', async () => {
    await board({ groups: [] })
    open()
    expect(dialog()).toContain('Checking which circuits you’re in…')
    expect(dialog()).not.toMatch(/Just me|not in a circuit/)
    type('Title', 'Fargo')
    expect((chip('Add') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Enter' })
    expect([sent, closed.mock.calls]).toEqual([[], []])
    land({ groups: [CREW], groupsLoaded: true })
    cleanup()
    open()
    expect(where().value).toBe('g-crew')
  })

  it('and takes them when they come with the dialog open, keeping what was typed', async () => {
    await board({ groups: [] })
    /* the circuit being looked at is one of yours, so the room has none until they are known either */
    const Room = () => {
      const known = (useCircuit().groups ?? []).some((g) => g.id === 'g-club')
      return <AddMovie onClose={closed} viewGroup={known ? 'g-club' : ''} />
    }
    render(<Room />)
    type('Title', 'Fargo')
    land({ groups: [CREW, CLUB], groupsLoaded: true })
    expect(where().value).toBe('g-club')
    add()
    expect(sent).toMatchObject([{ title: 'Fargo', groupId: 'g-club' }])
  })

  /* ⚠️ THE FOCUS STARTS IN TITLE, past all of this. Somebody who cannot see the page typed a name and
     pressed Enter, and had shared it with a whole circuit unheard (review, 1 Jan 2027). And under a
     phone's keyboard there is room for the box and what is just above it */
  it('is what the box for the title is described by, and just above it', async () => {
    await board({ groups: [] })
    open()
    const box = () => screen.getByLabelText('Title')
    const told = () =>
      (box().getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join()
    expect(told()).toBe('Checking which circuits you’re in…')
    land({ groups: [CREW], groupsLoaded: true })
    expect(told()).toBe('Everyone in The Crew will see it.')
    goTo('')
    expect(told()).toBe('It isn’t shared with a circuit. You can move it into one later.')
    expect(where().closest('.cz-goes')!.nextElementSibling).toBe(box().closest('label'))
    land({ groups: [] })
    expect(told()).toContain('Where it goes: Just me.')
  })

  /* ⚠️ it went on saying it was checking, for ever, with Add switched off and no reason given: the
     page's own "Couldn't load" is behind this */
  it('says so when the circuits could not be loaded, and asks again from there', async () => {
    await board({ groups: [] })
    open()
    type('Title', 'Fargo')
    land({ loadFailed: ['circuit_groups'] })
    const COULD_NOT = 'Couldn’t load which circuits you’re in. Retry'
    expect(screen.getByRole('alert').textContent).toBe(COULD_NOT)
    expect(dialog()).not.toMatch(/Checking|Just me|not in a circuit/)
    expect((chip('Add') as HTMLButtonElement).disabled).toBe(true)
    for (const answer of [
      { loadFailed: ['circuit_groups'] },
      { loadFailed: undefined, groups: [CREW], groupsLoaded: true },
    ]) {
      let say!: () => void
      again = new Promise((done) => (say = () => done(answer)))
      chip('Retry').focus()
      fireEvent.click(chip('Retry'))
      expect(dialog()).toContain('Checking which circuits you’re in…')
      expect(screen.queryByRole('alert')).toBeNull()
      /* the button that was pressed is gone, and the hands are still in here */
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
      await act(async () => {
        say()
        for (let i = 0; i < 10; i++) await Promise.resolve()
      })
      expect(screen.queryByRole('alert')?.textContent ?? '').toBe(
        answer.groupsLoaded ? '' : COULD_NOT,
      )
    }
    expect(where().value).toBe('g-crew')
    add()
    expect(sent).toMatchObject([{ title: 'Fargo', groupId: 'g-crew' }])
  })

  it('and again when nothing has come of that for a while', async () => {
    await board({ groups: [] })
    open()
    land({ loadFailed: ['circuit_groups'] })
    vi.useFakeTimers()
    try {
      again = new Promise(() => {})
      fireEvent.click(chip('Retry'))
      await act(async () => void (await vi.advanceTimersByTimeAsync(19_000)))
      expect(screen.queryByRole('alert')).toBeNull()
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)))
      expect(chip('Retry')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  /* ⚠️ into another of yours, it would be shown to people nobody mentioned */
  it('is Just me when the circuit it was going to is not yours any more, and says so', async () => {
    await board({ groups: [CREW, CLUB], groupsLoaded: true, movies: [inGroup('a', 'g-club')] })
    const { rerender } = open('g-crew')
    type('Title', 'Fargo')
    land({ groups: [CLUB], groupsLoaded: true })
    rerender(<AddMovie onClose={closed} viewGroup="" />)
    expect(where().value).toBe('')
    expect(screen.getByRole('status').textContent).toContain(
      'You’re not in The Crew any more, so this is Just me now.',
    )
    /* and it does not go back by itself */
    land({ groups: [CREW, CLUB], groupsLoaded: true })
    rerender(<AddMovie onClose={closed} viewGroup="" />)
    expect(where().value).toBe('')
    /* said until they pick another, and then it is about that one */
    goTo('g-club')
    expect(screen.getByRole('status').textContent).toBe('Everyone in The Club will see it.')
    goTo('')
    add()
    expect(went()).toEqual([null])
  })

  it('and so it is when that was the only one', async () => {
    await board({ groups: [CREW], groupsLoaded: true })
    const { rerender } = open()
    land({ groups: [], groupsLoaded: true })
    rerender(<AddMovie onClose={closed} viewGroup="" />)
    expect(dialog()).toContain('You’re not in The Crew any more, so this is Just me now.')
    addOne()
    expect(went()).toEqual([null])
  })

  /* ⚠️ the dialog goes on the way down, the focus goes back to ＋ Add, and the rest of the same press
     pressed that: a title added from the keyboard opened an empty dialog over it */
  it('Enter adds it, and the rest of that press goes nowhere', async () => {
    await board({ groups: [CREW], groupsLoaded: true })
    open()
    type('Title', 'Fargo')
    expect(fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Enter' })).toBe(false)
    expect([went(), closed.mock.calls.length]).toEqual([['g-crew'], 1])
  })

  /* or it could not be moved until the board had been fetched again */
  it('and it is yours from the start, which is not sent', async () => {
    await board({ groups: [], groupsLoaded: true })
    open()
    addOne()
    expect(circuitStore.getState().movies).toMatchObject([{ title: 'Fargo', createdBy: ME }])
  })

  it('is not said signed out, where there is no circuit to be in', async () => {
    signedIn = null
    await board({})
    open()
    expect(dialog()).not.toMatch(/circuit|Just me/i)
    addOne()
    expect(sent).toHaveLength(1)
    expect([sent[0].groupId, sent[0].createdBy]).toEqual([undefined, undefined])
  })
})
