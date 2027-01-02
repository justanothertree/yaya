// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CircuitAdapter } from '../adapter'
import type { CircuitState } from '../types'

/**
 * ➕ Add me, over the Circuit's real store. CircuitsPanel.refresh.test.tsx stands in for it, and so it
 * could not see the store itself end the wait.
 *
 * ⚠️ A JOIN FILES A CLAIM, AND A NAME TYPED BESIDE IT MAKES A SECOND BOARD. The card knows about the claim
 * only once the board has come, so Add me waits for the board and not for a clock: on a slow line it
 * could be pressed after fifteen seconds (review, 2 Jan 2027).
 */
const CREW = {
  id: 'g1',
  name: 'The Crew',
  join_code: 'ABC123',
  role: 'member',
  member_count: 2,
  is_owner: false,
}
const ASKED = {
  id: 'c1',
  person_id: 'p-sam',
  person_name: 'Sam',
  status: 'pending',
  requested_at: '2027-01-02T12:00:00Z',
}
const DATA: Record<string, unknown> = { my_circuits: [CREW], my_person_claims: [ASKED] }
vi.mock('../../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string) => ({ data: DATA[fn] ?? null, error: null }),
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
    },
  }),
}))
vi.mock('../toast', () => ({ showToast: () => undefined }))
vi.mock('../../components/VisibilityPicker', () => ({ VisibilityPicker: () => null }))
vi.mock('../../components/InviteFriends', () => ({ InviteFriends: () => null }))

const { CircuitsPanel } = await import('./CircuitsPanel')
const { circuitStore } = await import('../store')

const NOBODY: CircuitState = {
  people: [],
  logs: [],
  movies: [],
  watchlist: [],
  groupsLoaded: true,
}
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const SAM = {
  id: 'p-sam',
  name: 'Sam',
  color: '#7c6af7',
  exercises: [],
  colLabels: [],
  ownerUserId: null,
  groupIds: ['g1'],
}
describe('➕ Add me, after joining on a slow line', () => {
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const addMe = () => screen.queryByRole('button', { name: '➕ Add me' }) as HTMLButtonElement
  const asked = () => screen.queryByText('Waiting for an admin to confirm you are Sam')
  /** every read of the board, in the order they were sent */
  let out: ((board: CircuitState) => void)[] = []
  const open = async () => {
    vi.useFakeTimers()
    out = []
    await circuitStore.init({
      load: async () => NOBODY,
      reload: () => new Promise((r) => void out.push(r)),
      subscribe: () => () => undefined,
    } as unknown as CircuitAdapter)
    render(<CircuitsPanel />)
    await wait(0)
    expect(addMe().disabled).toBe(false)
  }
  const join = async () => {
    fireEvent.change(screen.getByPlaceholderText('Paste a join code'), {
      target: { value: 'ABC123' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await wait(0)
    expect(addMe().disabled).toBe(true)
  }

  it('waits for as long as the board does', async () => {
    await open()
    await join()
    await wait(60_000)
    expect(addMe().disabled).toBe(true)
    out[0]({ ...NOBODY, people: [SAM] })
    await wait(0)
    expect(asked()).toBeTruthy()
    expect(addMe()).toBeNull()
  })

  /* ⚠️ THE ROOM'S OWN READ WAS OUT BEFORE THE JOIN, and came last, whole, and without the claim's person */
  it('and is not given back by a board from before the join', async () => {
    await open()
    void circuitStore.refresh()
    await join()
    await wait(20_100)
    expect(out).toHaveLength(2)
    out[1]({ ...NOBODY, loadFailed: ['circuit_logs'] })
    await wait(0)
    expect(addMe()).toBeNull()
    out[0](NOBODY)
    await wait(0)
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t load the board.')
    expect(addMe()).toBeNull()
    out[2]({ ...NOBODY, people: [SAM] })
    await wait(0)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(asked()).toBeTruthy()
    expect(addMe()).toBeNull()
  })
})
