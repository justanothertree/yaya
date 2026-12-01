// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Two Account cards when their read fails — rendered, not reasoned about. Your details used to
 * vanish as if you were not a member, and your circuits said "You're not in a circuit yet"
 * (Supabase failure audit, AccountSettings.tsx:270 and :891).
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

let answers: Record<string, Answer[]> = {}
function next(fn: string): Answer {
  const q = answers[fn] ?? [ok([])]
  return q.length > 1 ? q.shift()! : q[0]
}
const fake = { rpc: (fn: string) => Promise.resolve(next(fn)) }

vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('../dev/previewMember', () => ({
  previewMember: false,
  PREVIEW_ME: { id: 'x', username: 'x', email: 'x' },
  PREVIEW_GROUPS: [],
}))

const { MemberProfileCard, CircuitsCard } = await import('./AccountSettings')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })

const ME = {
  username: 'ada1',
  first_name: 'Ada',
  middle_name: null,
  last_name: 'L',
  email: 'ada@example.test',
  phone: null,
  birthday: null,
  address: null,
  venmo: null,
  cashapp: null,
  zelle: null,
}

beforeEach(() => {
  answers = { get_my_profile: [ok([ME])], my_circuits: [ok([])] }
})
afterEach(cleanup)

describe('your info', () => {
  it('answers: the card', async () => {
    render(<MemberProfileCard canFinance={false} />)
    await settle()
    expect(screen.getByText('Your info')).toBeTruthy()
  })

  it('a failed read is said, with Retry — not a card that vanished', async () => {
    answers.get_my_profile = [refused, ok([ME])]
    render(<MemberProfileCard canFinance={false} />)
    await settle()
    expect(screen.getByText(/Couldn.t load your info/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText('Your info')).toBeTruthy()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
  })

  it('no profile row at all is a real "not a member yet": nothing to show', async () => {
    answers.get_my_profile = [ok([])]
    const { container } = render(<MemberProfileCard canFinance={false} />)
    await settle()
    expect(container.textContent).toBe('')
  })
})

describe('your circuits', () => {
  it('none is said as none', async () => {
    render(<CircuitsCard />)
    await settle()
    expect(screen.getByText(/You’re not in a circuit yet/)).toBeTruthy()
  })

  it('a failed read is said, never "not in a circuit yet"', async () => {
    answers.my_circuits = [
      refused,
      ok([{ id: 'c1', name: 'Tuesday crew', role: 'member', member_count: 3, is_owner: false }]),
    ]
    render(<CircuitsCard />)
    await settle()
    expect(screen.queryByText(/not in a circuit yet/)).toBeNull()
    expect(screen.getByText(/Couldn.t load your circuits/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText('Tuesday crew')).toBeTruthy()
  })
})
