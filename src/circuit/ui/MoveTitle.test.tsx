// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie } from '../types'

/**
 * "Move to circuit" in a title's dialog (Evan, 1 Jan 2027): who will see it is said before it is asked,
 * and what happened is said after, wherever you have got to by then.
 *
 * The store here answers a move when the test says so. What a move does is moveTitle.test.ts's.
 */
const ME = 'zed'
let state: CircuitState
const hear = new Set<() => void>()
const become = (next: Partial<CircuitState>) =>
  act(() => {
    state = { ...state, ...next }
    hear.forEach((h) => h())
  })
type Move = { id: string; to: string; yes: () => Promise<void>; no: (e: Error) => Promise<void> }
const moves: Move[] = []
vi.mock('../store', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useCircuit: () =>
      useSyncExternalStore(
        (h) => (hear.add(h), () => hear.delete(h)),
        () => state,
      ),
    circuitStore: {
      getState: () => state,
      moveMovie: (id: string, to: string) =>
        new Promise<void>((yes, no) =>
          moves.push({
            id,
            to,
            /* the board says so first, and then the promise does, as the store's does */
            yes: () =>
              act(async () => {
                state = {
                  ...state,
                  movies: state.movies.map((m) => (m.id === id ? { ...m, groupId: to } : m)),
                }
                hear.forEach((h) => h())
                yes()
              }),
            no: (e) => act(async () => no(e)),
          }),
        ),
    },
  }
})
/** each read of who is in a circuit, answered when the test says so */
type Ask = { of: string; say: (ids: string[] | null) => Promise<void> }
const asks: Ask[] = []
vi.mock('../../finance/client', () => ({
  getSupabaseClientOrNull: () => ({
    from: () => ({
      select: () => ({
        eq: (_col: string, of: string) =>
          new Promise((done) =>
            asks.push({
              of,
              say: (ids) =>
                act(async () =>
                  done(
                    ids
                      ? { data: ids.map((user_id) => ({ user_id })), error: null }
                      : { data: null, error: { message: 'TypeError: Failed to fetch' } },
                  ),
                ),
            }),
          ),
      }),
    }),
    rpc: async () => ({
      data: [
        { user_id: 'al', name: 'Al' },
        { user_id: 'cy', name: 'Cy' },
      ],
      error: null,
    }),
  }),
}))
let signedIn = ME
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => signedIn }))
const said: string[] = []
vi.mock('../toast', () => ({ showToast: (t: string) => void said.push(t) }))
const { useCircuit } = await import('../store')
const { MoveTitle } = await import('./MoveTitle')
const { Modal } = await import('./Modal')
const { NotMoved } = await import('../notMoved')

/* happy-dom has no layout, and the dialogs leave out what is not drawn */
Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
  configurable: true,
  get: () => document.body,
})
const CREW = { id: 'g-crew', name: 'The Crew' }
const CLUB = { id: 'g-club', name: 'The Club' }
const SOUP: Movie = {
  id: 'm-soup',
  title: 'Soup',
  kind: 'food',
  ratings: {},
  groupId: null,
  createdBy: ME,
}
/** the title's own dialog, as far as this is concerned: it opens from a row, and can be shut. It goes on
    showing the title it opened with when that is removed */
function Room() {
  const [open, setOpen] = useState(false)
  const live = useCircuit().movies.at(0)
  const [opened] = useState(live!)
  return (
    <>
      <button onClick={() => setOpen(true)}>Open Soup</button>
      {open && (
        <Modal title="Soup" onClose={() => setOpen(false)}>
          <MoveTitle movie={live ?? opened} gone={!live} me={ME} />
          <button>Rate</button>
        </Modal>
      )}
    </>
  )
}
const named = (name: string | RegExp) => screen.getByRole('button', { name })
const maybe = (name: string | RegExp) => screen.queryByRole('button', { name })
/** a press takes the focus with it, as one does */
const press = (b: HTMLElement) => {
  b.focus()
  fireEvent.click(b)
}
const room = (over: Partial<CircuitState> = {}, movie: Partial<Movie> = {}) => {
  state = {
    people: [],
    logs: [],
    watchlist: [],
    groups: [CREW],
    groupsLoaded: true,
    movies: [{ ...SOUP, ...movie }],
    ...over,
  }
  render(<Room />)
  press(named('Open Soup'))
}
const sheet = () => screen.getByRole('dialog', { name: 'Move “Soup” to a circuit' })
/** the last button of the sheet by that name: its ✕ is called Close too */
const last = (name: string) => within(sheet()).getAllByRole('button', { name }).at(-1)!
const noSheet = () => expect(screen.queryByRole('dialog', { name: /^Move/ })).toBeNull()
const escape = () => fireEvent.keyDown(window, { key: 'Escape' })
/** opened, and told who is there */
const asking = async (ids = ['zed', 'al', 'cy']) => {
  press(named('Move to circuit'))
  await asks[0].say(ids)
}

beforeEach(() => {
  moves.length = asks.length = said.length = 0
  hear.clear()
  signedIn = ME
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const NOWHERE = 'It isn’t in a circuit.'
describe('who is offered it', () => {
  it('whoever added a title that is in no circuit, and is in one themselves', () => {
    room()
    expect(named('Move to circuit')).toBeTruthy()
  })

  it.each([
    ['one in a circuit', {}, { groupId: 'g-crew' }, 'In The Crew.'],
    /* you left it, or you run the site */
    ['one in a circuit you are not in', {}, { groupId: 'g-x' }, 'In a circuit you’re not in.'],
    /* ⚠️ not "just me" of one that somebody else can see */
    ['one somebody else added', {}, { createdBy: 'al' }, NOWHERE],
    ['one that does not say who added it', {}, { createdBy: null }, NOWHERE],
    /* ⚠️ moving it would show what they said to people they never said it to */
    [
      'one somebody else has rated',
      {},
      { ratings: { zed: { score: 82 }, al: { score: 11 } } },
      NOWHERE,
    ],
    ['one from before that was read', {}, { createdBy: undefined }, NOWHERE],
    ['nobody who is in no circuit', { groups: [] }, {}, 'Just me: it isn’t in a circuit.'],
    ['nobody until the circuits are known', { groups: undefined, groupsLoaded: undefined }, {}, ''],
  ] as [string, Partial<CircuitState>, Partial<Movie>, string][])(
    'not %s, and it says where it is',
    (_, s, m, where) => {
      room(s, m)
      expect(screen.getByRole('dialog').textContent).toBe(`Soup✕${where}Rate`)
    },
  )
})

describe('before it moves', () => {
  it('says by name who will see it, and what goes with it', async () => {
    room({}, { ratings: { zed: { score: 82, review: { note: 'hot' }, picture: 'pic' } } })
    press(named('Move to circuit'))
    expect(sheet().textContent).toContain('Checking who is in The Crew…')
    expect((named('Move it') as HTMLButtonElement).disabled).toBe(true)
    expect(asks.map((a) => a.of)).toEqual(['g-crew'])
    await asks[0].say(['zed', 'al', 'cy', 'x1'])
    const words = sheet().textContent!
    expect(words).toContain('Al, Cy and 1 other will see it. So will anyone who joins later.')
    expect(words).toContain('Your rating, note and photo go with it.')
    expect(words).toContain('Anyone in The Crew can edit or remove it. It can’t be moved again.')
    expect(words).not.toMatch(/zed|public|signed in/)
    expect((named('Move it') as HTMLButtonElement).disabled).toBe(false)
    expect(moves).toEqual([])
  })

  it('says so when it is only you there, and when you have not rated it', async () => {
    room()
    await asking(['zed'])
    expect(sheet().textContent).toContain(
      'Nobody else is in The Crew yet. Anyone who joins later will see it.',
    )
    expect(sheet().textContent).toContain('If you rate it, your rating shows there too.')
  })

  it('says when anybody at all can see it', async () => {
    const person = { id: 'p', name: 'Al', color: '#888', exercises: [], colLabels: [] }
    room({ people: [{ ...person, visibility: 'public', groupIds: ['g-crew'] }] })
    await asking()
    expect(sheet().textContent).toContain(
      'Every board in The Crew is public, so people who aren’t signed in can see it too.',
    )
  })

  /* ⚠️ with a list it has no right to believe, it would be asking you to agree to something unknown */
  it('cannot be done while that is not known: it says so, and asks again', async () => {
    room()
    press(named('Move to circuit'))
    await asks[0].say(null)
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t load who is in The Crew. Retry')
    expect(maybe('Move it')).toBeNull()
    press(named('Retry'))
    expect(sheet().textContent).toContain('Checking who is in The Crew…')
    /* the button that was pressed is gone, and the hands are still in here */
    expect(sheet().contains(document.activeElement)).toBe(true)
    await asks[1].say(['zed', 'al'])
    expect(sheet().textContent).toContain('Al will see it.')
    press(named('Move it'))
    expect(moves.map((m) => [m.id, m.to])).toEqual([['m-soup', 'g-crew']])
  })

  it('asks which, when there is more than one, and says who is in THAT one', async () => {
    room({ groups: [CREW, CLUB] })
    press(named('Move to circuit'))
    const which = within(sheet()).getByRole('combobox', { name: 'Which circuit' })
    expect((which as HTMLSelectElement).value).toBe('')
    expect((named('Move it') as HTMLButtonElement).disabled).toBe(true)
    expect(asks).toEqual([])
    fireEvent.change(which, { target: { value: 'g-crew' } })
    fireEvent.change(which, { target: { value: 'g-club' } })
    /* the first answer comes last, and is not who is in the one picked */
    await asks[1].say(['zed', 'cy'])
    await asks[0].say(['zed', 'al'])
    expect(sheet().textContent).toContain('Cy will see it.')
    /* and back again is asked again, with the other's names gone at once */
    fireEvent.change(which, { target: { value: 'g-crew' } })
    expect(sheet().textContent).not.toMatch(/Cy|Al\b/)
    expect((named('Move it') as HTMLButtonElement).disabled).toBe(true)
    await asks[2].say(['zed', 'al'])
    press(named('Move it'))
    expect(moves.map((m) => m.to)).toEqual(['g-crew'])
  })

  it('and not into one you have left, whoever says so first', async () => {
    const LEFT = 'You’re not in The Crew any more, so it can’t go there.'
    room()
    await asking(['al', 'cy'])
    expect(sheet().textContent).toContain(LEFT)
    expect(maybe('Move it')).toBeNull()
    cleanup()
    asks.length = 0
    room()
    await asking()
    become({ groups: [] })
    expect(sheet().textContent).toContain(LEFT)
    expect(maybe('Move it')).toBeNull()
    press(named('Keep it just me'))
    noSheet()
    expect(moves).toEqual([])
  })

  /* a title put back into no circuit by an app from before today keeps what its circuit said of it */
  it('nor once somebody else’s rating of it has come', async () => {
    room()
    await asking()
    named('Move it').focus()
    become({ movies: [{ ...SOUP, ratings: { al: { score: 11, review: { note: 'cold' } } } }] })
    expect(sheet().textContent).toContain('Somebody else has rated it, so it can’t be moved.')
    expect(maybe('Move it')).toBeNull()
    escape()
    noSheet()
    expect(document.activeElement?.textContent).toBe('It isn’t in a circuit.')
    expect(moves).toEqual([])
  })

  /* ⚠️ the button went from under the hands, and the focus went to the page behind */
  it.each([
    ['moved', { movies: [{ ...SOUP, groupId: 'g-crew' }] }, 'It’s in The Crew already.'],
    ['removed', { movies: [] }, 'It has been removed.'],
    ['left', { groups: [] }, 'You’re not in The Crew any more, so it can’t go there.'],
  ] as [string, Partial<CircuitState>, string][])(
    'and when it is %s under their hands, the focus is on what says so',
    async (_, next, words) => {
      room()
      await asking()
      named('Move it').focus()
      become(next)
      expect(maybe('Move it')).toBeNull()
      expect(document.activeElement?.textContent).toBe(words)
      expect(sheet().contains(document.activeElement)).toBe(true)
      /* and shut, it is in the title's own dialog, not on the page behind both */
      escape()
      noSheet()
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
    },
  )

  it('removed while this is open, it is said after too, and only then', async () => {
    room()
    await asking()
    become({ movies: [] })
    press(last('Close'))
    noSheet()
    expect(document.activeElement?.textContent).toBe('It has been removed.')
    /* with this shut there is nothing to say here: it was not being moved */
    cleanup()
    room()
    become({ movies: [] })
    expect(screen.getByRole('dialog').textContent).toBe('Soup✕Rate')
  })

  /* it asked for one of two, and had nothing left to ask with */
  it('leaving one of two with this open still leaves the other to pick', async () => {
    room({ groups: [CREW, CLUB] })
    press(named('Move to circuit'))
    become({ groups: [CLUB] })
    fireEvent.change(within(sheet()).getByRole('combobox', { name: 'Which circuit' }), {
      target: { value: 'g-club' },
    })
    await asks[0].say(['zed', 'cy'])
    press(named('Move it'))
    expect(moves.map((m) => m.to)).toEqual(['g-club'])
  })

  it('nor one that has gone into a circuit since, on another device', async () => {
    room({ groups: [CREW, CLUB] })
    press(named('Move to circuit'))
    become({ movies: [{ ...SOUP, groupId: 'g-club' }] })
    expect(sheet().textContent).toContain('It’s in The Club already.')
    expect(maybe('Move it')).toBeNull()
    /* the button that opened this has gone, so the focus goes to what is there instead of it */
    escape()
    noSheet()
    expect(document.activeElement?.textContent).toBe('It’s in The Club now.')
    expect([moves, said]).toEqual([[], []])
  })
})

describe('moving it', () => {
  it('is sent once, however often it is pressed, and shows that it is on its way', async () => {
    room()
    await asking()
    const go = () => within(sheet()).getByRole('button', { name: /^Mov(e it|ing…)$/ })
    for (let i = 0; i < 3; i++) press(go())
    expect(moves).toHaveLength(1)
    const going = go() as HTMLButtonElement
    expect(going.textContent).toBe('Moving…')
    expect(going.getAttribute('aria-disabled')).toBe('true')
    /* ⚠️ not `disabled`, which drops the focus on the page */
    expect([going.disabled, document.activeElement === going]).toEqual([false, true])
    expect(maybe('Keep it just me')).toBeNull()
  })

  /* the board can hear of a move before the answer to it comes, and that is this one, not another */
  it('and what the board says meanwhile is left for the answer to say', async () => {
    for (const heard of [{ movies: [{ ...SOUP, groupId: 'g-crew' }] }, { groups: [] }]) {
      moves.length = asks.length = 0
      room()
      await asking()
      press(named('Move it'))
      const was = sheet().textContent
      become(heard)
      expect(sheet().textContent).toBe(was)
      expect(document.activeElement).toBe(named('Moving…'))
      await moves[0].yes()
      noSheet()
      expect(document.activeElement?.textContent).toBe('It’s in The Crew now.')
      cleanup()
    }
  })

  /* the names on screen would be of people it is not going to */
  it('and where it is going cannot be changed while it is on its way', async () => {
    room({ groups: [CREW, CLUB] })
    press(named('Move to circuit'))
    const which = within(sheet()).getByRole('combobox') as HTMLSelectElement
    fireEvent.change(which, { target: { value: 'g-crew' } })
    await asks[0].say(['zed', 'al'])
    expect(which.disabled).toBe(false)
    press(named('Move it'))
    expect(which.disabled).toBe(true)
  })

  it('done, the dialog goes and the line that says so has the focus', async () => {
    room()
    await asking()
    press(named('Move it'))
    await moves[0].yes()
    noSheet()
    expect(maybe('Move to circuit')).toBeNull()
    expect(document.activeElement?.textContent).toBe('It’s in The Crew now.')
    expect(said).toEqual([])
    /* and the title's own dialog is still open under it, with the keys */
    escape()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  /* ⚠️ Safari does not focus a button that is pressed, so the dialog's own box has the focus when the
     sheet goes, and "It’s in The Crew now." was only ever heard by getting it */
  it('and is where the focus goes when the button never had it', async () => {
    room()
    await asking()
    fireEvent.click(named('Move it'))
    ;(document.activeElement as HTMLElement).blur()
    screen.getByRole('dialog', { name: 'Soup' }).focus()
    await moves[0].yes()
    expect(document.activeElement?.textContent).toBe('It’s in The Crew now.')
  })

  /* whoever asked has signed out, and the title is not for the next one to read */
  it('and nothing is said of it to somebody else', async () => {
    for (const end of [(m: Move) => m.yes(), (m: Move) => m.no(new NotMoved())]) {
      moves.length = asks.length = 0
      room()
      await asking()
      press(named('Move it'))
      escape()
      signedIn = 'al'
      await end(moves[0])
      expect(said).toEqual([])
      cleanup()
      signedIn = ME
    }
  })

  it.each([
    [new NotMoved(), 'It was not moved.', 'Keep it just me'],
    [new Error('anything else'), 'It was not moved.', 'Keep it just me'],
    [
      new NotMoved(true),
      'No answer came back, so it may have moved. Check your connection, then try again.',
      'Close',
    ],
  ])('not done, says so there and can be tried again: %s', async (why, words, close) => {
    room()
    await asking()
    press(named('Move it'))
    await moves[0].no(why)
    expect(screen.getByRole('alert').textContent).toBe(words)
    expect(last(close).textContent).toBe(close)
    expect(document.activeElement).toBe(named('Move it'))
    press(named('Move it'))
    expect(screen.queryByRole('alert')).toBeNull()
    await moves[1].yes()
    noSheet()
    expect(said).toEqual([])
  })
})

describe('leaving it', () => {
  it('changes nothing, and gives the focus back to the button', async () => {
    room()
    for (const leave of [
      () => press(named('Keep it just me')),
      escape,
      () => press(within(sheet()).getByRole('button', { name: 'Close' })),
    ]) {
      press(named('Move to circuit'))
      leave()
      noSheet()
      expect(document.activeElement).toBe(named('Move to circuit'))
      /* and only it: the title's dialog is still there */
      expect(screen.getByRole('dialog', { name: 'Soup' })).toBeTruthy()
    }
    /* who is in it, answered after */
    for (const a of asks) await a.say(['zed', 'al'])
    noSheet()
    expect([moves, said]).toEqual([[], []])
  })

  /* ⚠️ it cannot be called off once it is sent, so what became of it is said where they are */
  it('while it is moving, it is told when it has', async () => {
    room()
    await asking()
    press(named('Move it'))
    escape()
    noSheet()
    /* not asked for twice: it is still going */
    const going = named('Moving…')
    press(going)
    noSheet()
    await moves[0].yes()
    expect(said).toEqual(['“Soup” is in The Crew now'])
    expect(document.activeElement?.textContent).toBe('It’s in The Crew now.')
    expect(moves).toHaveLength(1)
  })

  it('and it does not take the focus from what they are doing by then', async () => {
    room()
    await asking()
    press(named('Move it'))
    escape()
    named('Rate').focus()
    await moves[0].yes()
    expect(document.activeElement).toBe(named('Rate'))
  })

  it('or when it has not', async () => {
    room()
    await asking()
    press(named('Move it'))
    press(last('Close'))
    await moves[0].no(new NotMoved())
    expect(said).toEqual(['“Soup” was not moved'])
    expect(named('Move to circuit')).toBeTruthy()
    /* opened again, it starts from nothing */
    press(named('Move to circuit'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('after it was not done, starts from nothing when it is opened again', async () => {
    room()
    await asking()
    press(named('Move it'))
    await moves[0].no(new NotMoved())
    escape()
    press(named('Move to circuit'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  /* the board says what the answer did not, and the two are not left side by side */
  it('no answer, and then the board shows it there: that is what is said', async () => {
    room()
    await asking()
    press(named('Move it'))
    await moves[0].no(new NotMoved(true))
    become({ movies: [{ ...SOUP, groupId: 'g-crew' }] })
    expect(sheet().textContent).toContain('It’s in The Crew already.')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  /* the title is removed by somebody, or the room is left, with the sheet still up */
  it('and when all of it is taken away at once, it is still said', async () => {
    room()
    await asking()
    press(named('Move it'))
    cleanup()
    await moves[0].yes()
    expect(said).toEqual(['“Soup” is in The Crew now'])
  })

  it('and with the title’s own dialog shut too, it is still said', async () => {
    room()
    await asking()
    press(named('Move it'))
    escape()
    escape()
    expect(screen.queryByRole('dialog')).toBeNull()
    await moves[0].no(new NotMoved(true))
    expect(said).toEqual(['“Soup” may not have moved. Check your connection'])
  })
})
