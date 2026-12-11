// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The last step of accepting an invite: claiming a Snake name that was reserved for you.
 *
 * ⚠️ BEST-EFFORT, AND IT WAS SILENT ABOUT THE ONE THING THAT IS A FAILURE. The call sat in a
 * try/catch whose note said "nothing reserved, or it's already claimed" — but those two come back
 * as null with no error, and a refusal RESOLVES, so the catch saw neither. A claim the server
 * refused left a new member's old scores under a handle nobody owns, with nothing anywhere saying
 * so (found by the discarded-call lint rule, 10 Dec 2026). Signup must finish either way; that is
 * the half pinned here that was already true.
 */
type Answer = { data: unknown; error: unknown }
const ok = (data: unknown): Answer => ({ data, error: null })

let claim: Answer | 'throws' = ok(null)
const fake = {
  auth: {
    signUp: async () => ({ data: { session: { user: { id: 'u-sam' } } }, error: null }),
  },
  rpc: (fn: string) => {
    if (fn === 'get_invite_by_token')
      return Promise.resolve(ok([{ label: 'Sam', is_used: false, is_expired: false }]))
    if (fn === 'claim_my_reserved_snake_name')
      return claim === 'throws'
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve(claim)
    return Promise.resolve(ok(null))
  },
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))

const { AcceptInvite } = await import('./AcceptInvite')

/* what the console was told, which is the only place this failure has to be said */
let said: string[] = []
beforeEach(() => {
  claim = ok(null)
  said = []
  window.location.hash = '#accept?token=tok-81'
  vi.spyOn(console, 'warn').mockImplementation((...told: unknown[]) => {
    said.push(String(told[0]))
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** Fill the form the way somebody would and press Create account. */
async function signUp() {
  render(<AcceptInvite />)
  const type = (placeholder: string, value: string) =>
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } })
  await screen.findByText('Hey Sam!')
  type('pick a username', 'sam_w')
  type('your first name', 'Sam')
  type('you@example.com', 'sam@example.com')
  type('at least 8 characters', 'correct-horse')
  type('repeat password', 'correct-horse')
  fireEvent.submit(screen.getByRole('button', { name: 'Create account' }).closest('form')!)
}

describe('claiming a reserved Snake name at the end of signup', () => {
  it('says nothing when there was no name to claim, or one was', async () => {
    await signUp()
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    cleanup()
    claim = ok('SamTheSnake')
    await signUp()
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    expect(said).toEqual([])
  })

  it('finishes signup when the server refused the claim, and the console says so', async () => {
    claim = { data: null, error: { message: 'upstream timeout' } }
    await signUp()
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    expect(said).toEqual(['[invite] your Snake name was not claimed: upstream timeout'])
  })

  it('finishes signup when the claim never reached the server, and the console says so', async () => {
    claim = 'throws'
    await signUp()
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    expect(said).toEqual(['[invite] your Snake name was not claimed: Failed to fetch'])
  })
})
