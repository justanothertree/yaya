// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, type RenderResult } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Person } from '../types'

/**
 * Circuits: what changing your circuits tells the Circuit's own board (OPEN-DECISIONS §30f).
 *
 * A circuit's card decides "✓ you're on this board" from the Circuit STORE, and creating, joining
 * or Add me re-read only the list of circuits and your claims — never the store. For a brand-new
 * member that healed itself, because their first board is written to a table the store watches.
 * For somebody who already owned a board (only `circuit_person_groups` is written) or whose Add me
 * filed a claim (only `circuit_person_claims`) it did not: the card went on offering ➕ Add me for a
 * circuit they were on, or waiting on — and adding again under another name beside a pending claim
 * makes the second board the card hides Add me to prevent.
 */
type Answer = { data: unknown; error: { message: string } | null }
const ok = (data: unknown): Answer => ({ data, error: null })
const refused = (message: string): Answer => ({ data: null, error: { message } })

const CREW = {
  id: 'g1',
  name: 'The Crew',
  join_code: 'ABC123',
  role: 'member',
  member_count: 2,
  is_owner: false,
}
let answers: Record<string, Answer> = {}
const calls: string[] = []
vi.mock('../../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string) => {
      calls.push(fn)
      return answers[fn] ?? ok(null)
    },
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
    },
  }),
}))
/** the Circuit's board once the server has answered: nobody on it, and no mark that a load failed */
const NO_BOARD: CircuitState = {
  people: [],
  logs: [],
  movies: [],
  watchlist: [],
  groupsLoaded: true,
}
const { refresh, board } = vi.hoisted(() => ({
  refresh: vi.fn(async () => undefined),
  /* what the store holds — a test replaces it and draws the panel again, see `boardLands` */
  board: { now: { people: [], logs: [], movies: [], watchlist: [] } as CircuitState },
}))
vi.mock('../store', () => ({
  useCircuit: () => board.now,
  circuitStore: { refresh },
}))
vi.mock('../toast', () => ({ showToast: () => undefined }))
/* the pickers and the invite card ask questions of their own that are not this file's subject */
vi.mock('../../components/VisibilityPicker', () => ({ VisibilityPicker: () => null }))
vi.mock('../../components/InviteFriends', () => ({ InviteFriends: () => null }))

const { CircuitsPanel } = await import('./CircuitsPanel')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

beforeEach(() => {
  calls.length = 0
  refresh.mockClear()
  sessionStorage.clear()
  answers = { my_circuits: ok([CREW]), my_person_claims: ok([]) }
  board.now = NO_BOARD
})
afterEach(cleanup)

async function open() {
  const view = render(<CircuitsPanel />)
  await settle()
  return view
}
/** the store's board changes and the panel is drawn from it again — the stand-in is not subscribed */
async function boardLands(view: RenderResult, next: CircuitState) {
  board.now = next
  view.rerender(<CircuitsPanel />)
  await settle()
}
const type = (placeholder: string, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } })
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}

describe('changing your circuits brings the Circuit’s board up to date', () => {
  it('after creating a circuit', async () => {
    await open()
    type('Circuit name (e.g. The Crew)', 'Band')
    await press('Create')
    expect(calls).toContain('create_circuit')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('after joining with a code', async () => {
    await open()
    type('Paste a join code', 'ABC123')
    await press('Join')
    expect(calls).toContain('join_circuit')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('after Add me — so the card says you are on it, or waiting, rather than offering it again', async () => {
    await open()
    await press('➕ Add me')
    type('Your name in this circuit', 'Quill')
    await press(/^Add$/)
    expect(calls).toContain('add_self_to_circuit')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('after joining from an invite link', async () => {
    sessionStorage.setItem('circuit_pending_join', 'ABC123')
    await open()
    expect(calls).toContain('join_circuit')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  /* the same membership, the other way: a board you left should not go on showing its people */
  it('after leaving a circuit', async () => {
    await open()
    await press('Leave')
    expect(calls).toContain('leave_circuit')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  /* the 👥 picker and the pool's circuit list read names from the board, which a rename alone
     never told (review, 4 Dec) */
  it('after renaming a circuit', async () => {
    answers.my_circuits = ok([{ ...CREW, is_owner: true, role: 'owner' }])
    await open()
    await press('✏️ Rename')
    type('New circuit name', 'Band')
    await press(/^Save$/)
    expect(calls).toContain('rename_circuit')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('and not after a change that was refused, which changed nothing', async () => {
    answers.join_circuit = refused('that code is not a circuit')
    answers.create_circuit = refused('you already have a circuit called that')
    answers.add_self_to_circuit = refused('pick a name')
    await open()
    type('Paste a join code', 'NOPE')
    await press('Join')
    type('Circuit name (e.g. The Crew)', 'Band')
    await press('Create')
    await press('➕ Add me')
    type('Your name in this circuit', 'Quill')
    await press(/^Add$/)
    expect(refresh).not.toHaveBeenCalled()
  })
})

/**
 * What is left of §30f once the board is read again (review, 10 Dec 2026): the list of circuits is
 * a far smaller read than the board, so it lands first. For that gap a circuit just joined has a
 * card and a board that does not know about it yet — and the card offered ➕ Add me beside the claim
 * the join had just filed. A name typed there made the second board.
 */
describe('➕ Add me is offered only by a board that has answered', () => {
  const NAME = 'Your name in this circuit'
  const addMe = () => screen.getByRole('button', { name: '➕ Add me' }) as HTMLButtonElement
  /** an unclaimed person in The Crew, and the caller's request to be them */
  const SAM: Person = {
    id: 'p-sam',
    name: 'Sam',
    color: '#7c6af7',
    exercises: [],
    colLabels: [],
    ownerUserId: null,
    groupIds: ['g1'],
  }
  const ASKED = {
    id: 'c1',
    person_id: 'p-sam',
    person_name: 'Sam',
    status: 'pending',
    requested_at: '2026-12-10T12:00:00Z',
  }
  /** a board read that stays out until the test lands it */
  function slowBoard() {
    let land!: () => void
    refresh.mockImplementationOnce(() => new Promise<undefined>((r) => (land = () => r(undefined))))
    return () => land()
  }

  /* ⚠️ the form was keyed on which card had been pressed and nothing else, so it stayed when the
     card stopped offering — with Add still live and its ✕ Cancel gone with the button */
  it('takes the form away when the board lands and the card stops offering', async () => {
    /* the list has landed, the request with it; the board has not, so nobody is on it yet */
    answers.my_person_claims = ok([ASKED])
    const view = await open()
    await press('➕ Add me')
    type(NAME, 'Sammy')
    expect(screen.getByRole('button', { name: /^Add$/ })).toBeTruthy()
    await boardLands(view, { ...NO_BOARD, people: [SAM] })
    expect(screen.getByText('Waiting for an admin to confirm you are Sam')).toBeTruthy()
    expect(screen.queryByPlaceholderText(NAME)).toBeNull()
    expect(screen.queryByRole('button', { name: /^Add$/ })).toBeNull()
    expect(calls).not.toContain('add_self_to_circuit')
  })

  it('cannot be pressed while a change to your circuits is still being read back', async () => {
    const land = slowBoard()
    await open()
    type('Paste a join code', 'ABC123')
    await press('Join')
    /* the list is back and the board is not */
    expect(addMe().disabled).toBe(true)
    await press('➕ Add me')
    expect(screen.queryByPlaceholderText(NAME)).toBeNull()
    land()
    await settle()
    expect(addMe().disabled).toBe(false)
    await press('➕ Add me')
    expect(screen.getByPlaceholderText(NAME)).toBeTruthy()
  })

  /* a form opened before the change stays where it is, and waits like the button does */
  it('will not send a form that was already open until the board has answered', async () => {
    const land = slowBoard()
    await open()
    await press('➕ Add me')
    type(NAME, 'Quill')
    type('Circuit name (e.g. The Crew)', 'Band')
    await press('Create')
    expect((screen.getByRole('button', { name: /^Add$/ }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(screen.getByPlaceholderText(NAME), { key: 'Enter' })
    await settle()
    expect(calls).not.toContain('add_self_to_circuit')
    land()
    await settle()
    await press(/^Add$/)
    expect(calls).toContain('add_self_to_circuit')
  })

  /* ⚠️ the read-back REJECTING, which the store's own refresh never does and a stand-in can: a
     wait that only ends on success is a button that is dead until the room is left */
  it('can be pressed again when the read-back fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      refresh.mockRejectedValueOnce(new Error('the board threw'))
      await open()
      type('Paste a join code', 'ABC123')
      await press('Join')
      expect(addMe().disabled).toBe(false)
      await press('➕ Add me')
      expect(screen.getByPlaceholderText(NAME)).toBeTruthy()
      /* and it is said somewhere, since nothing awaits this to hear it */
      expect(logged).toHaveBeenCalledTimes(1)
    } finally {
      logged.mockRestore()
    }
  })

  /* ⚠️ the room draws this panel anew for each tab, so a wait kept in the panel started again at
     nothing on a look at the Board and back — with the join's board read still out */
  it('is still held after a look at another tab and back', async () => {
    const land = slowBoard()
    const view = await open()
    type('Paste a join code', 'ABC123')
    await press('Join')
    expect(addMe().disabled).toBe(true)
    view.unmount()
    await open()
    expect(addMe().disabled).toBe(true)
    land()
    await settle()
    expect(addMe().disabled).toBe(false)
  })

  /* ⚠️ on a device with no kept board the list of circuits lands before the first board does,
     and until it did every card read "nobody of yours is on this" off a board with nobody on it */
  it('is not offered before the board has answered at all', async () => {
    board.now = { people: [], logs: [], movies: [], watchlist: [] }
    const view = await open()
    /* the card is there, and says nothing yet about whether you are on it */
    expect(screen.getByRole('button', { name: 'Leave' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '➕ Add me' })).toBeNull()
    await boardLands(view, NO_BOARD)
    expect(addMe().disabled).toBe(false)
  })

  /* "you are not on this board" is read off the board, and one that did not load cannot say it —
     the same reason nothing is offered when who you are could not be read */
  it('is not offered on a board that did not load, which says so and offers Retry', async () => {
    board.now = { ...NO_BOARD, loadFailed: ['circuit_people'] }
    await open()
    expect(screen.queryByRole('button', { name: '➕ Add me' })).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t load the board.')
    await press('Retry')
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})

/* 30 Dec 2026: "2", " member", "s" is three pieces of text on the page, and a tool that reads them
   one at a time says "2 member s". Asked of the pieces: getByText joins them, and passes either way. */
describe('the counts on the Circuits tab', () => {
  const pieces = (el: Element) => [...el.childNodes].map((n) => n.textContent)
  const YOURS = (id: string, name: string): Person => ({
    id,
    name,
    color: '#7c6af7',
    exercises: [],
    colLabels: [],
    ownerUserId: 'u1',
    groupIds: ['g1'],
  })

  it('are each one piece of text', async () => {
    const view = await open()
    expect(pieces(screen.getByText(/^2 members ·/))).toContain('2 members')
    await boardLands(view, { ...NO_BOARD, people: [YOURS('a', 'Quill')] })
    expect(pieces(screen.getByText('Your Circuit'))).toEqual(['Your Circuit'])
    await boardLands(view, { ...NO_BOARD, people: [YOURS('a', 'Quill'), YOURS('b', 'Pen')] })
    expect(pieces(screen.getByText('Your Circuits'))).toEqual(['Your Circuits'])
  })
})

/* 1 Jan 2027: the names here are in each person's own colour, darkened on a light page. This tab is
   the one view personInk.rooms.test.tsx does not draw, for want of this file's stand-ins. */
describe('the names on the Circuits tab, when the theme is switched', () => {
  const YELLOW = '#f5c842'
  const wear = (bg: string) =>
    act(async () => {
      document.documentElement.style.setProperty('--bg', bg)
      await new Promise((r) => setTimeout(r, 0))
    })
  const person = (id: string, name: string, ownerUserId?: string): Person => ({
    id,
    name,
    color: YELLOW,
    exercises: [],
    colLabels: [],
    ownerUserId,
    groupIds: ['g1'],
  })
  afterEach(() => document.documentElement.removeAttribute('style'))

  it('are drawn again, yours and the ones nobody has claimed', async () => {
    board.now = { ...NO_BOARD, people: [person('a', 'Quill', 'u1'), person('b', 'Pen')] }
    await wear('#ffffff')
    await open()
    fireEvent.click(screen.getByRole('button', { name: /Claim your Circuit/ }))
    const inks = () => ['Quill', 'Pen'].map((n) => screen.getByText(n).style.color)
    const light = inks()
    for (const ink of light) expect(ink).not.toBe(YELLOW)
    await wear('#08080f')
    expect(inks()).toEqual([YELLOW, YELLOW])
    await wear('#ffffff')
    expect(inks()).toEqual(light)
  })
})
