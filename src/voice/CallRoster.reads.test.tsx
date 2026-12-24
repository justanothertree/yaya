// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Who's in a call, when the lookup of whose page each of them is fails. It used to return quietly
 * and the 👤 and 💬 went missing for everybody, exactly as if they were all guests (Supabase failure
 * audit, CallRoster.tsx:76). Rendered with a stand-in session holding one peer.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

let answers: Answer[] = []
let lookups = 0
let roomKind: string | null = 'circuit'
const fake = {
  rpc: () => (lookups++, Promise.resolve(answers.length > 1 ? answers.shift()! : answers[0])),
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('./useVoiceSession', () => ({
  useVoiceSession: () => ({
    roomKind,
    peers: [{ id: 'u1', name: 'Bo', status: 'connected', speaking: false, relayed: false }],
  }),
}))
vi.mock('./voiceSession', () => ({ partyMeter: () => null }))
vi.mock('../lab/social/where', () => ({ useFriendsOnToys: () => [], useToyNames: () => null }))

const { CallRoster } = await import('./CallRoster')
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })

beforeEach(() => {
  answers = [ok([{ user_id: 'u1', username: 'bo' }])]
  lookups = 0
  roomKind = 'circuit'
})
afterEach(cleanup)

describe('the roster', () => {
  it('links each person to their page when the lookup answers', async () => {
    render(<CallRoster onClose={() => {}} />)
    await settle()
    expect(screen.getByTitle('View profile')).toBeTruthy()
  })

  it('a failed lookup is said, with Retry — not every person drawn as a guest', async () => {
    answers = [refused, ok([{ user_id: 'u1', username: 'bo' }])]
    render(<CallRoster onClose={() => {}} />)
    await settle()
    expect(screen.queryByTitle('View profile')).toBeNull()
    expect(screen.getByText(/Couldn.t load whose page is whose/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByTitle('View profile')).toBeTruthy()
    expect(screen.queryByText(/whose page is whose/)).toBeNull()
  })
})

/* found in review: a Lounge peer's id is a presence id the server made up, never an account, so
   the lookup can only answer "nobody" there — and a failed one said it could not load pages the
   Lounge never links, which is the very link the Lounge exists not to make */
describe('in the Lounge', () => {
  it('asks nobody’s page, so there is no failure to say', async () => {
    roomKind = 'lounge'
    answers = [refused]
    render(<CallRoster onClose={() => {}} />)
    await settle()
    expect(lookups).toBe(0)
    expect(screen.queryByText(/whose page is whose/)).toBeNull()
    expect(screen.queryByTitle('View profile')).toBeNull()
  })
})
