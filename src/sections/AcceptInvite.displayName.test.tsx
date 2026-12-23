// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The display name on the invite page is optional. A friend who only wants a handle leaves it
 * blank, and is shown everywhere as @username; a family member can still give a name.
 *
 * ⚠️ BLANK MUST ARRIVE AS NULL. complete_member_signup writes `first_name` from what it is given,
 * and the fallbacks to @username are `??`, which an empty string walks straight past — so a blank
 * sent as '' would be a member drawn with no name at all, rather than one drawn by their handle.
 */
type Answer = { data: unknown; error: unknown }
const ok = (data: unknown): Answer => ({ data, error: null })

let calls: { fn: string; args: unknown }[] = []
let signUps: unknown[] = []
const fake = {
  auth: {
    signUp: async (opts: unknown) => {
      signUps.push(opts)
      return { data: { session: { user: { id: 'u-fox' } } }, error: null }
    },
    updateUser: async () => ({ error: null }),
  },
  /* joining finishes through finishSignup, which reads the profile first: a newcomer has none */
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
  }),
  rpc: (fn: string, args?: unknown) => {
    calls.push({ fn, args })
    if (fn === 'get_invite_by_token')
      return Promise.resolve(ok([{ label: 'Sam', is_used: false, is_expired: false }]))
    return Promise.resolve(ok(null))
  },
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))

const { AcceptInvite } = await import('./AcceptInvite')
const { forgetFinished } = await import('../auth/finishSignup')

beforeEach(() => {
  /* every test signs the same 'u-fox' up, and a page finishes an account only once */
  forgetFinished()
  calls = []
  signUps = []
  window.location.hash = '#accept?token=tok-81'
})
afterEach(cleanup)

async function fill(displayName: string) {
  render(<AcceptInvite />)
  await screen.findByText('Hey Sam!')
  const type = (placeholder: string, value: string) =>
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } })
  type('pick a username', 'pixelfox')
  if (displayName) type('e.g. your first name', displayName)
  type('you@example.com', 'fox@example.com')
  type('at least 8 characters', 'correct-horse')
  type('repeat password', 'correct-horse')
}
const create = () => screen.getByRole('button', { name: 'Create account' }) as HTMLButtonElement
const joined = () =>
  calls.find((c) => c.fn === 'complete_member_signup')?.args as Record<string, unknown> | undefined

describe('the display name when accepting an invite', () => {
  it('is named plainly, says where it shows, and is not required', async () => {
    await fill('')
    const field = screen.getByLabelText('Display name (optional)') as HTMLInputElement
    expect(field.required).toBe(false)
    const help = document.getElementById(field.getAttribute('aria-describedby') ?? '')
    expect(help?.textContent).toMatch(/profile and in chat/)
    expect(screen.queryByText(/what we call you/)).toBeNull()
    expect(create().disabled).toBe(false)
  })

  it('left blank, joins with no name — null, never an empty string', async () => {
    await fill('')
    fireEvent.submit(create().closest('form')!)
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    expect(joined()).toMatchObject({ p_username: 'pixelfox', p_display_name: null })
    expect(signUps[0]).not.toHaveProperty('options.data.full_name')
  })

  it('only spaces is blank too', async () => {
    await fill('   ')
    fireEvent.submit(create().closest('form')!)
    await screen.findByText('Welcome, Sam!')
    expect(joined()?.p_display_name).toBeNull()
  })

  it('given, is kept — trimmed — on the profile and the account', async () => {
    await fill('  Sam ')
    fireEvent.submit(create().closest('form')!)
    await screen.findByText('Welcome, Sam!')
    expect(joined()?.p_display_name).toBe('Sam')
    expect(signUps[0]).toMatchObject({ options: { data: { full_name: 'Sam' } } })
  })
})
