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
 * so (found by the discarded-call lint rule, 10 Dec 2026). Signup must finish either way, which was
 * already true; what is new is that the welcome says where to claim it by hand, because this page
 * is never shown again.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null })

let claim: Answer | 'throws' = ok(null)
/**
 * What App's sign-in listener does while signUp is resolving. supabase-js announces SIGNED_IN
 * before signUp's own promise settles, and App hands the session's user to finishSignup there:
 * - 'running': as App does it, without waiting, so the run is still going when this page asks
 * - 'over': waited for, so the whole run is finished before this page asks
 */
let listener: 'none' | 'running' | 'over' = 'none'
/** what the listener's own call answered, and how many redemptions had happened by then */
let heard: { r: unknown; redeemed: number } | null = null
let redeemed = 0
const fake = {
  auth: {
    signUp: async (a: { email: string; options: { data: Record<string, unknown> } }) => {
      const user = { id: 'u-sam', email: a.email, user_metadata: a.options.data }
      if (listener !== 'none') {
        const p = finishSignup(fake as unknown as Client, user).then((r) => {
          heard = { r, redeemed }
        })
        if (listener === 'over') await p
      }
      return { data: { session: { user } }, error: null }
    },
    updateUser: async () => ({ error: null }),
  },
  /* a newcomer has no profile until complete_member_signup writes one */
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
  }),
  rpc: (fn: string) => {
    if (fn === 'complete_member_signup') redeemed++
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
const { finishSignup, forgetFinished } = await import('../auth/finishSignup')
type Client = Parameters<typeof finishSignup>[0]

/* what the console was told: the reason, which the page does not show */
let said: string[] = []
beforeEach(() => {
  /* every test signs the same 'u-sam' up, and a page finishes an account only once */
  forgetFinished()
  claim = ok(null)
  listener = 'none'
  heard = null
  redeemed = 0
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
  type('e.g. your first name', 'Sam')
  type('you@example.com', 'sam@example.com')
  type('at least 8 characters', 'correct-horse')
  type('repeat password', 'correct-horse')
  fireEvent.submit(screen.getByRole('button', { name: 'Create account' }).closest('form')!)
}

/* the welcome's line about it, or null */
const unlinked = () => screen.queryByText(/those scores didn’t link to you/)

describe('claiming a reserved Snake name at the end of signup', () => {
  it('says nothing when there was no name to claim, or one was', async () => {
    await signUp()
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    expect(unlinked()).toBeNull()
    cleanup()
    forgetFinished()
    claim = ok('SamTheSnake')
    await signUp()
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    expect(unlinked()).toBeNull()
    expect(said).toEqual([])
  })

  it('finishes signup when the server refused the claim, and says where to claim it', async () => {
    claim = { data: null, error: { message: 'your account is suspended' } }
    await signUp()
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    expect(unlinked()!.textContent).toMatch(/You can claim them in Account\.$/)
    expect(said).toEqual(['[invite] your Snake name was not claimed: your account is suspended'])
  })

  /* supabase-js resolves a dropped connection too, as an error with status 0 */
  it('says the same when the connection dropped', async () => {
    claim = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
    await signUp()
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    expect(unlinked()).toBeTruthy()
    expect(said).toEqual(['[invite] your Snake name was not claimed: TypeError: Failed to fetch'])
  })

  it('says the same when the call throws instead of answering', async () => {
    claim = 'throws'
    await signUp()
    expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
    expect(unlinked()).toBeTruthy()
    expect(said).toEqual(['[invite] your Snake name was not claimed: Failed to fetch'])
  })
})

/**
 * ⚠️ THE ORDER THE TWO CALLERS ARRIVE IN. App's sign-in listener and this page both finish the same
 * account, and whichever asks second must hear the first one's answer — the reason a reserved
 * Snake name was refused included, because this page is the only one that says it.
 *
 * Both orders are asked. 'running' is the one production makes: App does not wait, so this page
 * joins a run still in flight. 'over' is the one that broke: when the listener's run had already
 * FINISHED, this page used to hear "nothing pending" and welcomed somebody whose reserved name had
 * just been refused without a word.
 *
 * `heard` pins the listener's own call as the one that did the work — without it, a listener that
 * quietly found nothing pending would leave this page to redeem on its own, and every other line
 * here would still pass.
 */
describe.each(['running', 'over'] as const)(
  'when the app is finishing signup as this page asks (%s)',
  (order) => {
    const refused = { outcome: 'done', claimWhy: 'your account is suspended' }

    it('still says the Snake name was not claimed, and redeems the invite once', async () => {
      listener = order
      claim = { data: null, error: { message: 'your account is suspended' } }
      await signUp()
      expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
      expect(unlinked()!.textContent).toMatch(/You can claim them in Account\.$/)
      expect(heard).toEqual({ r: refused, redeemed: 1 })
      expect(redeemed).toBe(1)
      expect(said).toEqual(['[invite] your Snake name was not claimed: your account is suspended'])
    })

    it('says nothing when the name was claimed', async () => {
      listener = order
      claim = ok('SamTheSnake')
      await signUp()
      expect(await screen.findByText('Welcome, Sam!')).toBeTruthy()
      expect(unlinked()).toBeNull()
      expect(heard).toEqual({ r: { outcome: 'done', claimWhy: null }, redeemed: 1 })
      expect(redeemed).toBe(1)
    })
  },
)
