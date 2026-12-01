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

const { MemberProfileCard, CircuitsCard, PublishCard } = await import('./AccountSettings')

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

/**
 * The way to your own page, from the card about publishing it.
 *
 * ⚠️ THE CARD TOLD YOU TO OPEN YOUR PAGE AND HAD NO WAY TO. "Open your own page signed out, or
 * in a private window" sat on the Your page card, and nothing on the whole Account page linked
 * there — PublishCard reads only whether the page is published, so it never knew whose page it
 * was. It is handed the handle now, the same one the menu's My profile uses.
 *
 * ⚠️ AND THE LINK DOES NOT WAIT FOR THE PUBLISH READ. The card draws nothing while that read is
 * out or after it failed, and neither has anything to do with whether your page exists — so the
 * door is asked for in all four states, not only the two that render a switch.
 */
describe('your page', () => {
  const link = () => screen.getByRole('link', { name: /view my page/i }).getAttribute('href')

  it('links to your own page while it is members-only', async () => {
    answers.get_my_public_page = [ok(false)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.getByRole('button', { name: /publish my page/i })).toBeTruthy()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('and once it is published', async () => {
    answers.get_my_public_page = [ok(true)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.getByRole('button', { name: /members-only/i })).toBeTruthy()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('and before the publish read has answered', () => {
    answers.get_my_public_page = [ok(false)]
    /* no settle: the read is still out, which is the state the card used to draw nothing in */
    render(<PublishCard username="ada1" />)
    expect(screen.queryByRole('button', { name: /publish my page/i })).toBeNull()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('and when the publish read failed', async () => {
    answers.get_my_public_page = [refused]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.queryByRole('button', { name: /publish my page/i })).toBeNull()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('a handle is written into the link as a fragment value, not as more of the fragment', async () => {
    answers.get_my_public_page = [ok(false)]
    render(<PublishCard username="a&b c" />)
    await settle()
    expect(link()).toBe('#profile?u=a%26b%20c')
  })

  it('no handle yet: no link to nowhere', async () => {
    answers.get_my_public_page = [ok(false)]
    render(<PublishCard username={null} />)
    await settle()
    expect(screen.getByRole('button', { name: /publish my page/i })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /view my page/i })).toBeNull()
  })
})
