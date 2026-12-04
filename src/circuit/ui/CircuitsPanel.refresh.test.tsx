// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
const { refresh } = vi.hoisted(() => ({ refresh: vi.fn(async () => undefined) }))
vi.mock('../store', () => ({
  useCircuit: () => ({ people: [], logs: [], movies: [], watchlist: [] }),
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
})
afterEach(cleanup)

async function open() {
  render(<CircuitsPanel />)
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
