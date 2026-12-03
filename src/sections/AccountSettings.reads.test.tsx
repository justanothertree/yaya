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
/* ⚠️ WHAT WAS ASKED, not only what was answered (found in review): a fake that dropped the
   arguments could not tell "make it members-only" from a button that asked to publish */
let calls: Array<{ fn: string; args?: Record<string, unknown> }> = []
const fake = {
  rpc: (fn: string, args?: Record<string, unknown>) => {
    calls.push({ fn, args })
    return Promise.resolve(next(fn))
  },
}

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
  calls = []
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
 * "Your page" — the switch that decides whether a link works for strangers. ⚠️ `get_public_profile`
 * serves a page only while `may_publish_a_page` admits its owner, which today is the admin alone,
 * and nothing on the card asked: every member was offered "Publish my page", told "Your page is
 * live", and shown "● Live to anyone with the link" about a page a stranger could not open.
 */
describe('your page', () => {
  const NOT_YET = /Pages can.t be opened to people without an account yet/

  it('a member who may not publish is not offered it, and is told why in one line', async () => {
    answers.get_my_public_page = [ok(false)]
    answers.may_i_publish_a_page = [ok(false)]
    render(<PublishCard />)
    await settle()
    expect(screen.getByText(NOT_YET)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Publish my page' })).toBeNull()
    expect(screen.queryByText(/“Anyone” starts meaning anyone at all/)).toBeNull()
  })

  /* the dead switch was pressed by somebody: the way back stays, and nothing says it is live */
  it('a page already switched on is not called live, and can be switched back', async () => {
    answers.get_my_public_page = [ok(true)]
    answers.may_i_publish_a_page = [ok(false)]
    answers.set_my_public_page = [ok(false)]
    render(<PublishCard />)
    await settle()
    expect(screen.queryByText('● Live to anyone with the link')).toBeNull()
    expect(screen.queryByText(/Anyone with the link can open your page/)).toBeNull()
    expect(screen.getByText(NOT_YET)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Make it members-only' }))
    await settle()
    expect(calls.filter((c) => c.fn === 'set_my_public_page').map((c) => c.args)).toEqual([
      { p_on: false },
    ])
    expect(screen.queryByRole('button', { name: 'Make it members-only' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Publish my page' })).toBeNull()
  })

  it('an account that may publish keeps the switch', async () => {
    answers.get_my_public_page = [ok(false)]
    answers.may_i_publish_a_page = [ok(true)]
    render(<PublishCard />)
    await settle()
    expect(screen.getByRole('button', { name: 'Publish my page' })).toBeTruthy()
    expect(screen.queryByText(NOT_YET)).toBeNull()
  })

  it('and its published page says so', async () => {
    answers.get_my_public_page = [ok(true)]
    answers.may_i_publish_a_page = [ok(true)]
    render(<PublishCard />)
    await settle()
    expect(screen.getByText('● Live to anyone with the link')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Make it members-only' })).toBeTruthy()
    /* found in review: get_public_profile hands a stranger the name, the Snake best and the film
       count with no setting asked, so "only what you set to Anyone" understated it */
    const says = screen.getByText(/Anyone with the link can open your page/).textContent ?? ''
    expect(says).not.toMatch(/only what you set/)
    expect(says).toMatch(/name/)
    expect(says).toMatch(/Snake best/)
    expect(says).toMatch(/films/)
    /* found in the second review: and member_since, which the page heads with "member since" */
    expect(says).toMatch(/when you joined/)
  })

  /* ⚠️ never "may publish" from a read that failed, and never a card that silently vanished */
  it('a failed read is said, with Retry — not the switch, and not nothing', async () => {
    answers.get_my_public_page = [ok(false)]
    answers.may_i_publish_a_page = [refused, ok(true)]
    render(<PublishCard />)
    await settle()
    expect(screen.getByText(/Couldn.t load who your page is open to/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Publish my page' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Publish my page' })).toBeTruthy()
  })
})
