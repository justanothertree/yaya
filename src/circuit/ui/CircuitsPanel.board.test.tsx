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

describe('➕ Add me, after joining on a slow line', () => {
  it('waits for as long as the board does', async () => {
    vi.useFakeTimers()
    const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
    let land!: (board: CircuitState) => void
    await circuitStore.init({
      load: async () => NOBODY,
      reload: () => new Promise((r) => (land = r)),
      subscribe: () => () => undefined,
    } as unknown as CircuitAdapter)
    render(<CircuitsPanel />)
    await wait(0)
    const addMe = () => screen.queryByRole('button', { name: '➕ Add me' }) as HTMLButtonElement
    expect(addMe().disabled).toBe(false)
    fireEvent.change(screen.getByPlaceholderText('Paste a join code'), {
      target: { value: 'ABC123' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await wait(0)
    expect(addMe().disabled).toBe(true)
    await wait(60_000)
    expect(addMe().disabled).toBe(true)
    land({
      ...NOBODY,
      people: [
        {
          id: 'p-sam',
          name: 'Sam',
          color: '#7c6af7',
          exercises: [],
          colLabels: [],
          ownerUserId: null,
          groupIds: ['g1'],
        },
      ],
    })
    await wait(0)
    expect(screen.getByText('Waiting for an admin to confirm you are Sam')).toBeTruthy()
    expect(addMe()).toBeNull()
  })
})
