// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The invite button and the trade review's backlog when a read fails — rendered. The invite
 * button vanished on a session read that failed, as if you were signed out; and the review fell
 * back to its capped list's length for "how many wait in all", which its own comment says it must
 * never show (Supabase failure audit, InviteFriends.tsx:77 and ImportPanel.tsx:138).
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

let answers: Record<string, Answer[]> = {}
let session: 'ok' | 'fail' | 'none' = 'ok'
function next(fn: string): Answer {
  const q = answers[fn] ?? [ok([])]
  return q.length > 1 ? q.shift()! : q[0]
}
const fake = {
  auth: {
    getSession: async () =>
      session === 'ok'
        ? { data: { session: { user: { id: 'me-1' } } }, error: null }
        : session === 'none'
          ? { data: { session: null }, error: null }
          : { data: { session: null }, error: { name: 'AuthRetryableFetchError' } },
  },
  rpc: (fn: string) => Promise.resolve(next(fn)),
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('../finance/portfolio', () => ({
  fetchRecentReviews: async () => [],
  setSymbolDesignation: async () => {},
}))

const { InviteFriends } = await import('./InviteFriends')
const { ImportPanel } = await import('./ImportPanel')
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

beforeEach(() => {
  session = 'ok'
  answers = {}
  globalThis.fetch = (async () => new Response('{}', { status: 404 })) as typeof fetch
})
afterEach(cleanup)

const invite = () => (
  <InviteFriends
    body="come play"
    label="Invite a friend"
    title="Invite"
    verb="Send"
    hint="hint"
    emptyHint="none yet"
    onSend={async () => null}
  />
)

describe('the invite button', () => {
  it('is there for somebody signed in, and not for somebody signed out', async () => {
    render(invite())
    await settle()
    expect(screen.getByRole('button', { name: /Invite a friend/ })).toBeTruthy()
    cleanup()
    session = 'none'
    const { container } = render(invite())
    await settle()
    expect(container.textContent).toBe('')
  })

  it('a session read that failed is said, with Retry — not a button that vanished', async () => {
    session = 'fail'
    render(invite())
    await settle()
    const notice = screen.getByText(/Couldn.t load your sign-in/)
    session = 'ok'
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByRole('button', { name: /Invite a friend/ })).toBeTruthy()
  })
})

describe('the trade review’s backlog', () => {
  const TRADE = {
    id: 't1',
    date: '2026-11-01',
    symbol: 'ABC',
    platform: 'Robinhood',
    dollars: 10,
    units: 1,
    isFamilySymbol: false,
    alreadyHeld: 0,
  }

  it('a failed count is said, rather than the capped list taken for the whole backlog', async () => {
    answers.admin_unallocated_trades = [ok([TRADE])]
    answers.admin_attention = [refused, ok({ undecided: 512 })]
    render(<ImportPanel />)
    await settle()
    const notice = screen.getByText(/Couldn.t load how many wait in all/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/how many wait in all/)).toBeNull()
    expect(screen.getByText(/512 trades/)).toBeTruthy()
  })
})
