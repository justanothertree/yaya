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
  const trade = (i: number) => ({
    id: 't' + i,
    date: '2026-11-01',
    symbol: 'ABC' + i,
    platform: 'Robinhood',
    dollars: 10,
    units: 1,
    isFamilySymbol: false,
    alreadyHeld: 0,
  })
  /* the list is capped at 200; a full one is the only case where its length is not the backlog */
  const FULL = Array.from({ length: 200 }, (_, i) => trade(i))

  it('a failed count on a full list is said, and the heading says "at least", never the cap', async () => {
    answers.admin_unallocated_trades = [ok(FULL)]
    answers.admin_attention = [refused, ok({ undecided: 512 })]
    render(<ImportPanel />)
    await settle()
    expect(screen.queryByText(/^200 trades/)).toBeNull()
    expect(screen.getByText(/200\+ trades/)).toBeTruthy()
    const notice = screen.getByText(/Couldn.t load how many wait in all/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/how many wait in all/)).toBeNull()
    expect(screen.getByText(/512 trades/)).toBeTruthy()
  })

  it('under the cap the list is the whole backlog, so a failed count changes nothing', async () => {
    answers.admin_unallocated_trades = [ok([trade(1), trade(2)])]
    answers.admin_attention = [refused]
    render(<ImportPanel />)
    await settle()
    expect(screen.getByText(/^2 trades/)).toBeTruthy()
    expect(screen.queryByText(/how many wait in all/)).toBeNull()
  })

  /* found in the second review: a count that FAILS after one that answered left the old number,
     stated as exact — designating a symbol settles trades the answered rows never counted */
  it('a failed count after an answered one does not leave the old total standing', async () => {
    const t = (i: number, symbol: string) => ({ ...trade(i), symbol })
    answers.admin_unallocated_trades = [
      ok([t(1, 'ABC'), t(2, 'ABC'), t(3, 'XYZ'), t(4, 'XYZ'), t(5, 'XYZ')]),
      ok([t(3, 'XYZ')]), // after ABC is settled, two more XYZ were split by it too
    ]
    answers.admin_attention = [ok({ undecided: 5 }), refused]
    render(<ImportPanel />)
    await settle()
    expect(screen.getByText(/^5 trades/)).toBeTruthy()
    const also = screen
      .getByText(/treat ABC/)
      .closest('label')!
      .querySelector('input')!
    fireEvent.click(also)
    fireEvent.click(screen.getByRole('button', { name: 'All 2 mine' }))
    await settle()
    /* the list is under the cap, so its length is the backlog: 1, never the stale 5 - 2 */
    expect(screen.getByText(/^1 trade — was any/)).toBeTruthy() // the heading, not the group row
  })

  /* found in review: a Retry whose list read failed returned before clearing "Retrying…" */
  it('a Retry whose list read fails does not stay on "Retrying…"', async () => {
    answers.admin_unallocated_trades = [ok(FULL), refused]
    answers.admin_attention = [refused]
    render(<ImportPanel />)
    await settle()
    const notice = screen.getByText(/Couldn.t load how many wait in all/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })
})
