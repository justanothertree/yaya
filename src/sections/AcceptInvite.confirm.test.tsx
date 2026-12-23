// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Joining with an invite while email confirmation is ON.
 *
 * ⚠️ THE BUG THIS IS FOR: `signUp` comes back with no session, the page says the profile "will be
 * saved on first sign-in", and nothing ever saved it — the invite token, the username and the
 * name were written down nowhere, so the first sign-in after confirming had nothing to finish
 * with and nothing that would have tried. `complete_member_signup` never ran: no profile, no role,
 * no friend. Production has email confirmation off (16 Dec 2026: all 15 accounts confirmed at
 * creation), so nobody has been stranded — this is the path the moment it is switched on.
 *
 * The first sign-in is played the way the app plays it: App's auth listener hands the session's
 * user to `finishSignup`, and the user is the one `signUp` made, carrying what the form stored.
 */

type Row = Record<string, unknown>
let stored: Row = {}
let profiles = new Set<string>()
let calls: { fn: string; args?: Row }[] = []
let redeem: { error: unknown } = { error: null }
let readFails = false
/** another tab redeems the invite between this one's read and its call */
let otherTabWins = false

const SAM = 'u-sam'
const fake = {
  auth: {
    signUp: async (a: { email: string; options: { data: Row } }) => {
      stored = { ...a.options.data }
      /* confirmation on: an account, and no session until the emailed link is followed */
      return {
        data: { session: null, user: { id: SAM, email: a.email, user_metadata: stored } },
        error: null,
      }
    },
    updateUser: async (a: { data: Row }) => {
      calls.push({ fn: 'auth.updateUser', args: a.data })
      stored = { ...stored, ...a.data }
      return { error: null }
    },
  },
  from: () => ({
    select: () => ({
      eq: (_c: string, uid: string) => ({
        maybeSingle: async () => {
          /* every way out of the fake is recorded, so "asks nothing" means nothing */
          calls.push({ fn: 'profiles.read', args: { uid } })
          return readFails
            ? { data: null, error: { message: 'Failed to fetch' } }
            : { data: profiles.has(uid) ? { user_id: uid } : null, error: null }
        },
      }),
    }),
  }),
  rpc: (fn: string, args?: Row) => {
    calls.push({ fn, args })
    if (fn === 'get_invite_by_token')
      return Promise.resolve({
        data: [{ label: 'Sam', is_used: false, is_expired: false }],
        error: null,
      })
    if (fn === 'complete_member_signup') {
      if (otherTabWins) {
        profiles.add(SAM)
        return Promise.resolve({
          data: null,
          error: { message: 'invite not found or already used' },
        })
      }
      if (!redeem.error) profiles.add(SAM)
      return Promise.resolve({ data: null, ...redeem })
    }
    return Promise.resolve({ data: null, error: null })
  },
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))

const { AcceptInvite } = await import('./AcceptInvite')
const { finishSignup, forgetFinished, onSignupFinished } = await import('../auth/finishSignup')
type Client = Parameters<typeof finishSignup>[0]

/** What App's sign-in listener does with the session that arrives after confirming. */
const signIn = () =>
  finishSignup(fake as unknown as Client, {
    id: SAM,
    email: 'sam@example.com',
    user_metadata: { ...stored },
  })
const redemptions = () => calls.filter((c) => c.fn === 'complete_member_signup')

beforeEach(() => {
  forgetFinished()
  stored = {}
  profiles = new Set()
  calls = []
  redeem = { error: null }
  readFails = false
  otherTabWins = false
  window.location.hash = '#accept?token=tok-81'
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function signUpWithConfirmationOn(name = 'Sam') {
  render(<AcceptInvite />)
  const type = (placeholder: string, value: string) =>
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } })
  await screen.findByText('Hey Sam!')
  type('pick a username', 'sam_w')
  if (name) type('e.g. your first name', name)
  type('you@example.com', 'sam@example.com')
  type('at least 8 characters', 'correct-horse')
  type('repeat password', 'correct-horse')
  fireEvent.submit(screen.getByRole('button', { name: 'Create account' }).closest('form')!)
  await screen.findByText('Check your email')
}

describe('joining with an invite while email confirmation is on', () => {
  it('finishes on the first sign-in after confirming, with what the form said', async () => {
    await signUpWithConfirmationOn()
    expect(redemptions()).toEqual([]) // nothing can run before there is a session

    expect(await signIn()).toEqual({ outcome: 'done', claimWhy: null })
    expect(redemptions()).toEqual([
      {
        fn: 'complete_member_signup',
        args: {
          p_token: 'tok-81',
          p_username: 'sam_w',
          p_display_name: 'Sam',
          p_contact_email: 'sam@example.com',
        },
      },
    ])
    /* the Snake name is claimed on this path too, as it is on the other */
    expect(calls.map((c) => c.fn)).toContain('claim_my_reserved_snake_name')
    /* and the note is taken off the account */
    expect(stored).toMatchObject({ invite_token: null, invite_username: null })
  })

  /* ⚠️ THE NAME IS OPTIONAL ON THIS PATH TOO (§37c). It used to fill a blank with the username,
     from when the page required a name — so the same blank form made a member with no name while
     confirmation was off and one whose first name was their own handle while it was on. */
  it('left blank, joins with no name on this path as on the other', async () => {
    await signUpWithConfirmationOn('')
    /* nothing is kept for the name, and what finishing needs still is */
    expect(stored).toEqual({ invite_token: 'tok-81', invite_username: 'sam_w' })
    expect(await signIn()).toEqual({ outcome: 'done', claimWhy: null })
    expect(redemptions()[0].args).toEqual({
      p_token: 'tok-81',
      p_username: 'sam_w',
      p_display_name: null,
      p_contact_email: 'sam@example.com',
    })
  })

  it('only spaces is no name either, and a given one is kept trimmed', async () => {
    await signUpWithConfirmationOn('   ')
    expect(stored).not.toHaveProperty('full_name')
    await signIn()
    expect(redemptions()[0].args?.p_display_name).toBeNull()

    cleanup()
    forgetFinished()
    profiles = new Set()
    calls = []
    await signUpWithConfirmationOn('  Sam W ')
    expect(stored.full_name).toBe('Sam W')
    await signIn()
    expect(redemptions()[0].args?.p_display_name).toBe('Sam W')
  })

  it('runs it once when the sign-in events arrive together', async () => {
    await signUpWithConfirmationOn()
    const [a, b, c] = await Promise.all([signIn(), signIn(), signIn()])
    expect(redemptions()).toHaveLength(1)
    expect([a.outcome, b.outcome, c.outcome]).toEqual(['done', 'done', 'done'])
    /* and later events in the same page get the same answer, and ask nothing at all */
    calls = []
    expect(await signIn()).toEqual({ outcome: 'done', claimWhy: null })
    expect(calls).toEqual([])
  })

  it('never redeems again for an account that is finished, in a page that has not seen it', async () => {
    await signUpWithConfirmationOn()
    profiles.add(SAM) // finished in another tab, whose metadata write has not landed here
    expect(await signIn()).toEqual({ outcome: 'already' })
    expect(redemptions()).toEqual([])
    expect(stored).toMatchObject({ invite_token: null })
  })

  it('reads a lost race in another tab as finished, not as a failure', async () => {
    await signUpWithConfirmationOn()
    otherTabWins = true
    expect(await signIn()).toEqual({ outcome: 'already' })
    expect(stored).toMatchObject({ invite_token: null })
  })

  it('keeps it pending when the invite is refused and no profile exists, so a later sign-in asks again', async () => {
    await signUpWithConfirmationOn()
    redeem = { error: { message: 'invite not found or already used' } }
    expect(await signIn()).toEqual({ outcome: 'refused', why: 'invite not found or already used' })
    expect(stored).toMatchObject({ invite_token: 'tok-81', invite_username: 'sam_w' })
    /* reopened by Evan, the same link works again on the next sign-in */
    redeem = { error: null }
    expect(await signIn()).toEqual({ outcome: 'done', claimWhy: null })
    expect(redemptions()).toHaveLength(2)
  })

  it('does not redeem when it cannot tell whether the account is finished', async () => {
    await signUpWithConfirmationOn()
    readFails = true
    expect(await signIn()).toEqual({ outcome: 'refused', why: 'could not read your profile' })
    expect(redemptions()).toEqual([])
  })

  it('does nothing for an account with nothing pending', async () => {
    expect(
      await finishSignup(fake as unknown as Client, {
        id: 'u-old',
        user_metadata: { full_name: 'Old' },
      }),
    ).toEqual({
      outcome: 'none',
    })
    expect(calls).toEqual([])
  })
})

/**
 * Who hears that a run finished: useMe reads the profile again on it, because App does not wait
 * for the run and the menu may have read "no profile" first (src/hooks/useMe.test.tsx).
 */
describe('a finished run is told, once', () => {
  let heard: [string, unknown][] = []
  let off = () => {}
  beforeEach(() => {
    heard = []
    off = onSignupFinished((id, r) => heard.push([id, r]))
  })
  afterEach(() => off())

  it('when this run finished it, and not again for the answer kept from it', async () => {
    await signUpWithConfirmationOn()
    await signIn()
    expect(heard).toEqual([[SAM, { outcome: 'done', claimWhy: null }]])
    await signIn()
    await signIn()
    expect(heard).toHaveLength(1)
  })

  it('once for callers that arrive together and share the run', async () => {
    await signUpWithConfirmationOn()
    await Promise.all([signIn(), signIn(), signIn()])
    expect(redemptions()).toHaveLength(1)
    expect(heard).toEqual([[SAM, { outcome: 'done', claimWhy: null }]])
  })

  it('when another tab finished it, since this one may have read the profile before', async () => {
    await signUpWithConfirmationOn()
    otherTabWins = true
    expect(await signIn()).toEqual({ outcome: 'already' })
    expect(heard).toEqual([[SAM, { outcome: 'already' }]])
  })

  it('never for a refusal, which leaves no profile to read, and then for the run that works', async () => {
    await signUpWithConfirmationOn()
    redeem = { error: { message: 'invite not found or already used' } }
    await signIn()
    expect(heard).toEqual([])
    redeem = { error: null }
    await signIn()
    expect(heard).toEqual([[SAM, { outcome: 'done', claimWhy: null }]])
  })

  it('never for an account with nothing pending, nor to a listener that has left', async () => {
    await signIn()
    expect(heard).toEqual([])
    off()
    await signUpWithConfirmationOn()
    await signIn()
    expect(heard).toEqual([])
  })
})
