// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * What a form on Account says back, and where.
 *
 * ⚠️ THE PASSWORD FORM'S ANSWER WAS DRAWN TEN CARDS AWAY FROM IT. Every form on the bottom half of
 * this page shared one notice, drawn once under the sign-in email form. A reset link moves the
 * password form to the top of the page, so "Passwords do not match." landed off screen, with
 * nothing changed near the button that was pressed — and nothing was a live region, so none of it
 * was read out either (the 22 Dec 2026 audit).
 *
 * So each case asks two things of an answer: that it is INSIDE the form that was submitted, and
 * that it has the role a screen reader announces.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

let answers: Record<string, Answer[]> = {}
const next = (fn: string): Answer => {
  const q = answers[fn] ?? [ok([])]
  return q.length > 1 ? q.shift()! : q[0]
}
/* the nicknames card reads its own row from the table, so the fake answers that too — without
   it the card says it could not load, and Save names is never offered */
const NAMES = { user_id: 'u1', nickname: 'Ada', circuit_nickname: 'Countess', snake_nickname: 'AL' }
const fake = {
  rpc: (fn: string) => Promise.resolve(next(fn)),
  auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1' } } } }) },
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(ok(NAMES)) }) }),
  }),
}

/** how the page was opened: from a reset link, or by somebody who came to change a setting */
let fromResetLink = true
const { updateUserEmail, updateUserPassword } = vi.hoisted(() => ({
  updateUserEmail: vi.fn(),
  updateUserPassword: vi.fn(),
}))

vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('../dev/previewMember', () => ({
  previewMember: false,
  PREVIEW_ME: { id: 'x', username: 'x', email: 'x' },
  PREVIEW_GROUPS: [],
}))
vi.mock('../finance/env', () => ({ hasFinanceSupabaseEnv: () => true }))
vi.mock('../finance/auth', () => ({
  cameFromPasswordReset: () => fromResetLink,
  getSessionUser: () => Promise.resolve({ id: 'u1', email: 'ada@example.test' }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  peekPersistedUserId: () => 'u1',
  signOut: vi.fn(),
  updateUserEmail,
  updateUserPassword,
}))

const { AccountSettings } = await import('./AccountSettings')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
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

async function page() {
  render(<AccountSettings canFinance={false} username="ada1" onRenamed={vi.fn()} />)
  await settle()
}
/** the form a heading or a button belongs to */
const formOf = (el: HTMLElement) => within(el.closest('form') as HTMLElement)
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  fromResetLink = true
  updateUserEmail.mockReset()
  updateUserEmail.mockResolvedValue({ id: 'u1' })
  updateUserPassword.mockReset()
  updateUserPassword.mockResolvedValue({ id: 'u1' })
  answers = { get_my_profile: [ok([ME])], my_circuits: [ok([])], may_i_publish_a_page: [ok(true)] }
})
afterEach(cleanup)

describe('setting a new password from a reset link', () => {
  const form = () => formOf(screen.getByRole('heading', { name: 'Set a new password' }))
  async function submit(first: string, second: string) {
    type('New password', first)
    type('Confirm new password', second)
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
    await settle()
  }

  it('says two passwords do not match inside the form, as an alert', async () => {
    await page()
    await submit('abcdefgh', 'abcdefgx')
    expect(form().getByRole('alert').textContent).toBe('Passwords do not match.')
    /* said once, there — not also in the card ten cards down */
    expect(screen.getAllByText('Passwords do not match.')).toHaveLength(1)
    expect(updateUserPassword).not.toHaveBeenCalled()
  })

  it('says a password is too short there too', async () => {
    await page()
    await submit('abc', 'abc')
    expect(form().getByRole('alert').textContent).toBe('Password must be at least 8 characters.')
  })

  it('says “Password updated.” inside the form, by a status line that was already there', async () => {
    await page()
    /* a polite region is read when its words change, so it has to be on the page first */
    const line = form().getByRole('status')
    expect(line.textContent).toBe('')
    await submit('abcdefgh', 'abcdefgh')
    expect(updateUserPassword).toHaveBeenCalledWith('abcdefgh')
    expect(form().getByRole('status')).toBe(line)
    expect(line.textContent).toBe('Password updated.')
    expect(form().queryByRole('alert')).toBeNull()
    expect(screen.getAllByText('Password updated.')).toHaveLength(1)
  })

  it('says the same refusal again on the second try, as a new alert', async () => {
    await page()
    await submit('abcdefgh', 'abcdefgx')
    const first = form().getByRole('alert')
    expect(first.textContent).toBe('Passwords do not match.')
    /* nothing changed and the button is pressed again: an unchanged node is an unheard one */
    fireEvent.submit(first.closest('form')!)
    await settle()
    const second = form().getByRole('alert')
    expect(second.textContent).toBe('Passwords do not match.')
    expect(second).not.toBe(first)
  })

  it('says the server’s refusal inside the form, as an alert', async () => {
    updateUserPassword.mockRejectedValue(
      new Error('New password should be different from the old password.'),
    )
    await page()
    await submit('abcdefgh', 'abcdefgh')
    expect(form().getByRole('alert').textContent).toBe(
      'New password should be different from the old password.',
    )
  })

  it('takes back what it said when the next try goes through', async () => {
    await page()
    await submit('abcdefgh', 'abcdefgx')
    expect(form().getByRole('alert')).toBeTruthy()
    await submit('abcdefgh', 'abcdefgh')
    expect(form().queryByRole('alert')).toBeNull()
    expect(form().getByRole('status').textContent).toBe('Password updated.')
  })

  /* ⚠️ THE OTHER HALF: the email form is still at the bottom on this arrival, so its answer must
     not be carried up into the password form at the top — that is the same fault, mirrored. */
  it('leaves the sign-in email form’s answer beside that form, as an alert', async () => {
    updateUserEmail.mockRejectedValue(new Error('Email rate limit exceeded'))
    await page()
    type('Login email', 'ada2@example.test')
    fireEvent.click(screen.getByRole('button', { name: 'Update login email' }))
    await settle()
    expect(updateUserEmail).toHaveBeenCalledWith('ada2@example.test')
    const said = screen.getByText('Email rate limit exceeded')
    expect(said.getAttribute('role')).toBe('alert')
    expect(form().queryByRole('alert')).toBeNull()
    /* and it comes after the email form on the page, where it always was */
    const emailForm = screen.getByRole('heading', { name: 'Sign-in email' }).closest('form')!
    expect(emailForm.compareDocumentPosition(said) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('and that form’s “requested” is a status', async () => {
    await page()
    type('Login email', 'ada2@example.test')
    fireEvent.click(screen.getByRole('button', { name: 'Update login email' }))
    await settle()
    const said = screen.getByText(/^Email update requested\./)
    expect(said.getAttribute('role')).toBe('status')
    /* the password form's own line is there and has nothing to say about this */
    expect(form().getByRole('status').textContent).toBe('')
  })
})

describe('changing your password the ordinary way', () => {
  it('says what went wrong inside the password form, as an alert', async () => {
    fromResetLink = false
    await page()
    type('New password', 'abcdefgh')
    type('Confirm new password', 'abcdefgx')
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
    await settle()
    const form = formOf(screen.getByRole('heading', { name: 'Password' }))
    expect(form.getByRole('alert').textContent).toBe('Passwords do not match.')
  })
})

describe('the other forms on Account', () => {
  const info = () => formOf(screen.getByRole('heading', { name: 'Your info' }))

  it('your info: a save that failed is an alert', async () => {
    answers.update_my_profile = [refused]
    await page()
    fireEvent.click(screen.getByRole('button', { name: 'Save your info' }))
    await settle()
    expect(info().getByRole('alert').textContent).toBe('upstream timeout')
  })

  it('your info: “Saved.” is said by a status line that was already there', async () => {
    answers.update_my_profile = [ok(null)]
    await page()
    const line = info().getByRole('status')
    expect(line.textContent).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Save your info' }))
    await settle()
    expect(info().getByRole('status')).toBe(line)
    expect(line.textContent).toBe('Saved.')
  })

  it('your handle: the server’s refusal is an alert', async () => {
    answers.rename_my_handle = [
      { data: null, error: { message: 'That handle is taken.' }, status: 400 },
    ]
    await page()
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    type('Your handle', 'ada2')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await settle()
    expect(info().getByRole('alert').textContent).toBe('That handle is taken.')
  })

  /* a rule broken mid-word waits its turn: an alert on every keystroke would cut the reader off */
  it('your handle: a rule broken while typing is a status, not an alert', async () => {
    await page()
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    type('Your handle', 'a')
    /* the card's own status line is there as well, waiting with nothing to say */
    const saying = info()
      .getAllByRole('status')
      .map((el) => el.textContent)
      .filter(Boolean)
    expect(saying).toEqual(['A handle is 2 to 16 characters.'])
    expect(info().queryByRole('alert')).toBeNull()
  })

  it('what people call you: a save that failed is an alert', async () => {
    answers.set_my_nicknames = [refused]
    await page()
    const names = formOf(screen.getByRole('heading', { name: 'What people call you' }))
    fireEvent.click(names.getByRole('button', { name: 'Save names' }))
    await settle()
    expect(names.getByRole('alert').textContent).toBe('upstream timeout')
  })
})
