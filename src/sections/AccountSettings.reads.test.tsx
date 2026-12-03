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

/* a Promise stands for a read still out — it answers when the test releases it */
let answers: Record<string, (Answer | Promise<Answer>)[]> = {}
function next(fn: string): Answer | Promise<Answer> {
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
/* the whole Account page, for the link to your page: signed in, with the network stood in */
vi.mock('../finance/env', () => ({ hasFinanceSupabaseEnv: () => true }))
vi.mock('../finance/auth', () => ({
  cameFromPasswordReset: () => false,
  getSessionUser: () => Promise.resolve({ id: 'u1', email: 'ada@example.test' }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  peekPersistedUserId: () => 'u1',
  signOut: vi.fn(),
  updateUserEmail: vi.fn(),
  updateUserPassword: vi.fn(),
}))

const { AccountSettings, MemberProfileCard, CircuitsCard, PublishCard } = await import(
  './AccountSettings'
)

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

  /**
   * ⚠️ THE LINK STOOD WHERE THE PUBLISH BUTTON WAS ABOUT TO BE. While the read was out the card was
   * the heading and the link; when it answered "members only", the sentence and the switch row
   * went in BETWEEN them, so the link moved down and Publish my page took its place. On a wide
   * screen the sentence is one line, and by the stylesheet's sizes the button covered the lower
   * part of where the link had been — a press meant for View my page, landing as a slow read
   * answered, published the page, and every block marked "Anyone" was open to anyone with the link.
   *
   * So the question is about ORDER, which is the one thing here that decides it: the card is a
   * single column with nothing reordered or lifted out of the flow, so whatever is drawn before the
   * link is what is above it. Nothing may be added there when the read answers — then the link
   * cannot move, and the switch can only arrive below it. Pixels are the Browser pane's question;
   * happy-dom lays nothing out.
   */
  it.each([
    ['members-only', false, /publish my page/i],
    ['published', true, /members-only/i],
  ])(
    'the publish read answering %s adds nothing above the link, so the switch lands below it',
    async (_state, on, button) => {
      let release!: (a: Answer) => void
      answers.get_my_public_page = [new Promise<Answer>((r) => (release = r))]
      const { container } = render(<PublishCard username="ada1" />)
      await settle()
      const door = () => screen.getByRole('link', { name: /view my page/i })
      /* everything drawn before the link that is not the card holding it */
      const above = () =>
        [...container.querySelectorAll('*')]
          .filter((el) => !el.contains(door()))
          .filter((el) => el.compareDocumentPosition(door()) & Node.DOCUMENT_POSITION_FOLLOWING)
          .map((el) => el.outerHTML)
      const before = above()
      expect(before.length).toBeGreaterThan(0)

      release(ok(on))
      await settle()
      const sw = screen.getByRole('button', { name: button })
      expect(above()).toEqual(before)
      expect(sw.compareDocumentPosition(door()) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    },
  )
})

/**
 * The same link, asked of the whole Account page rather than of the card handed a handle by hand.
 *
 * ⚠️ EVERY CASE ABOVE PASSES THE HANDLE IN DIRECTLY, so they say the card CAN draw the door and
 * nothing about whether the page gives it a handle to draw it with. Dropping that one prop would
 * have brought back the missing link with all of them green — and the last of them reading a
 * dropped prop as "no handle yet".
 *
 * ⚠️ AND A RENAME ON THIS PAGE IS THE LIKELIEST WAY TO MAKE THE HANDLE STALE. The handle row sits
 * three cards above, and the app read your handle at sign-in and never again — so a link built
 * from that alone went to `#profile?u=<the handle you just gave up>`, which is "No member named …"
 * about your own page. The page follows a rename itself, and tells the app the new handle so the
 * menu's My profile follows too — what the app does with it, a failed read after it included, is
 * asked in src/hooks/useMe.test.tsx.
 */
describe('the Account page', () => {
  const link = () => screen.getByRole('link', { name: /view my page/i }).getAttribute('href')

  it('gives the card your handle, so the link is to your page', async () => {
    answers.get_my_public_page = [ok(false)]
    render(<AccountSettings canFinance={false} username="ada1" onRenamed={vi.fn()} />)
    await settle()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('and after you rename yourself on it, the link is to the new handle — and the app is told', async () => {
    answers.get_my_public_page = [ok(false)]
    answers.rename_my_handle = [ok('ada2')]
    const told = vi.fn()
    render(<AccountSettings canFinance={false} username="ada1" onRenamed={told} />)
    await settle()
    expect(link()).toBe('#profile?u=ada1')

    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Your handle' }), {
      target: { value: 'ada2' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await settle()

    expect(screen.getByText('@ada2')).toBeTruthy()
    expect(link()).toBe('#profile?u=ada2')
    expect(told).toHaveBeenCalledWith('ada2')
  })
})
