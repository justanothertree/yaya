// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The widest level an account may choose, kept for the session. ⚠️ FOUND IN REVIEW: it was kept for
 * the TAB, whoever was signed in. On a shared device the admin signs out from the nav (no reload)
 * and a family member signs in, and the Seen-by row went on offering the admin's "Anyone" — the
 * promise the row was narrowed to stop making. A failed lookup stuck the same way, saying "couldn't
 * check" to the next account too.
 */
let signedIn: string | null = 'admin-id'
/** what each account's lookups answer, in order — a promise is an answer held back */
const ceilings: Record<string, Array<string | null | Promise<string | null>>> = {}
vi.mock('../finance/auth', () => ({ peekPersistedUserId: () => signedIn }))
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async () => {
      /* taken before the await: a lookup is asked as whoever is signed in when it is SENT */
      const next = (await ceilings[signedIn ?? '']?.shift()) ?? null
      return next ? { data: next, error: null } : { data: null, error: { message: 'down' } }
    },
  }),
}))
vi.mock('../dev/previewMember', () => ({ previewMember: false }))

const { useMyCeiling } = await import('./useMyCeiling')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })

afterEach(() => {
  signedIn = 'admin-id'
})

describe('the ceiling belongs to the account that asked', () => {
  it('is asked again for the next account signed in on the same tab', async () => {
    ceilings['admin-id'] = ['public']
    ceilings['family-id'] = ['friends']
    const first = renderHook(() => useMyCeiling())
    await settle()
    expect(first.result.current.tier).toBe('public')
    first.unmount()

    signedIn = 'family-id'
    const second = renderHook(() => useMyCeiling())
    await settle()
    expect(second.result.current.tier).toBe('friends')
    second.unmount()
  })

  it('and a lookup that failed for one account is not the next account’s answer', async () => {
    signedIn = 'down-id'
    ceilings['down-id'] = [null]
    const first = renderHook(() => useMyCeiling())
    await settle()
    expect(first.result.current.failed).toBe(true)
    first.unmount()

    signedIn = 'member-id'
    ceilings['member-id'] = ['members']
    const second = renderHook(() => useMyCeiling())
    await settle()
    expect(second.result.current).toEqual({ tier: 'members', failed: false })
    second.unmount()
  })

  it('is kept for the same account, and not asked twice', async () => {
    signedIn = 'steady-id'
    ceilings['steady-id'] = ['members']
    const a = renderHook(() => useMyCeiling())
    await settle()
    a.unmount()
    /* the queue is empty now: a second ask would come back as a failure */
    const b = renderHook(() => useMyCeiling())
    expect(b.result.current).toEqual({ tier: 'members', failed: false })
    b.unmount()
  })

  /* found in the second review: the cache was keyed to the account, and the WRITE was not — a
     lookup sent as the admin that was still out when the next account signed in landed in that
     account's cache, and every later picker offered it the admin's "Anyone" */
  it('a lookup still out when the account changed does not answer for the next one', async () => {
    let land!: (t: string) => void
    signedIn = 'slow-admin-id'
    ceilings['slow-admin-id'] = [new Promise<string>((r) => (land = r))]
    const first = renderHook(() => useMyCeiling())
    await settle()
    expect(first.result.current).toEqual({ tier: undefined, failed: false })
    first.unmount()

    signedIn = 'next-id'
    ceilings['next-id'] = ['friends']
    const second = renderHook(() => useMyCeiling())
    await settle()
    expect(second.result.current.tier).toBe('friends')
    second.unmount()

    /* the admin's answer arrives last */
    land('public')
    await settle()
    /* the queue is empty: a second ask would come back as a failure, so this is the cache */
    const third = renderHook(() => useMyCeiling())
    expect(third.result.current).toEqual({ tier: 'friends', failed: false })
    third.unmount()
  })
})
