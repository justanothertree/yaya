// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Ceiling } from './useMyCeiling'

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
/** every listener the hook has on the session, so a test can say "the account just changed" */
const heard = new Set<() => void>()
vi.mock('../finance/auth', () => ({
  peekPersistedUserId: () => signedIn,
  onAuthStateChange: (cb: () => void) => {
    heard.add(cb)
    return { data: { subscription: { unsubscribe: () => heard.delete(cb) } } }
  },
}))
/** sign somebody else in on this tab, the way the nav does it: no reload, and the session says so */
const becomes = (who: string | null) =>
  act(async () => {
    signedIn = who
    heard.forEach((cb) => cb())
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })
/**
 * Every call the stand-in server was sent, and as whom. A test that infers "nothing was asked" from
 * an empty queue answering "down" only knows about asks that came back different; one the server
 * answers the same way, as it would for the same account, shows nothing on screen.
 */
const sent: Array<{ fn: string; as: string | null }> = []
const asksAs = (who: string) =>
  sent.filter((s) => s.fn === 'my_visibility_ceiling' && s.as === who).length
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string) => {
      sent.push({ fn, as: signedIn })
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

/**
 * A row that keeps what EVERY render returned. `result.current` is only the last one, read after
 * act has flushed the effects, so a single commit showing somebody else's tier passes unseen — and
 * one commit is a painted row: the Seen-by buttons draw the admin's "Anyone", and the effect that
 * drops a level no longer offered has not run yet.
 */
const drawn = () => {
  const seen: Ceiling[] = []
  const row = renderHook(() => {
    const c = useMyCeiling()
    seen.push(c)
    return c
  })
  return { row, seen }
}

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

/* Every case above remounts the hook between accounts, which is what a room change does. The
   Seen-by row and a visibility picker can also STAY on screen across a sign-out and a sign-in from
   the nav, and the hook asked once, on mount — so the row went on offering the last account's
   levels until something else redrew it. */
describe('a row that stays on screen across an account change', () => {
  it('lets go of the last account’s ceiling at once, and asks for the next one’s', async () => {
    signedIn = 'stay-admin-id'
    ceilings['stay-admin-id'] = ['public']
    let land!: (t: string) => void
    ceilings['stay-family-id'] = [new Promise<string>((r) => (land = r))]
    const { row, seen } = drawn()
    await settle()
    expect(row.result.current).toEqual({ tier: 'public', failed: false })

    const from = seen.length
    await becomes('stay-family-id')
    const since = seen.slice(from)
    /* the switch drew the row again — a check over no renders would pass about nothing */
    expect(since.length).toBeGreaterThan(0)
    /* and not one of those renders offered the admin's "Anyone" to the family member, the first
       included: still asking, from the commit the account changed on */
    expect(since.map((c) => c.tier)).not.toContain('public')
    expect(row.result.current).toEqual({ tier: undefined, failed: false })

    land('friends')
    await settle()
    expect(row.result.current).toEqual({ tier: 'friends', failed: false })
    row.unmount()
  })

  it('says a failed lookup for the next account, not the last account’s answer', async () => {
    signedIn = 'stay-ok-id'
    ceilings['stay-ok-id'] = ['members']
    ceilings['stay-down-id'] = [null]
    const row = renderHook(() => useMyCeiling())
    await settle()
    expect(row.result.current.tier).toBe('members')

    await becomes('stay-down-id')
    expect(row.result.current).toEqual({ tier: undefined, failed: true })
    row.unmount()
  })

  /* A token refresh, or a sign-in heard from another tab, fires the same event with the same
     account behind it, and every row on screen hears it. */
  it('a session event for the same account asks nothing again', async () => {
    signedIn = 'stay-same-id'
    /* a second answer is waiting, the same one the server would give the same account: a re-ask
       would change nothing on screen, so only the count of what was sent can say it happened */
    ceilings['stay-same-id'] = ['members', 'members']
    const listening = heard.size
    const { row, seen } = drawn()
    await settle()
    /* the row hears the session, so the event below reaches it — one that reached nobody would
       prove nothing about what the row does with it */
    expect(heard.size).toBe(listening + 1)
    expect(asksAs('stay-same-id')).toBe(1)
    expect(row.result.current).toEqual({ tier: 'members', failed: false })

    const from = seen.length
    await becomes('stay-same-id')
    expect(asksAs('stay-same-id')).toBe(1)
    /* and nothing drawn since the event went back to asking or said it could not check */
    expect(seen.slice(from).filter((c) => c.tier !== 'members')).toEqual([])
    expect(row.result.current).toEqual({ tier: 'members', failed: false })
    row.unmount()
  })

  it('stops listening when the row goes', async () => {
    signedIn = 'stay-gone-id'
    ceilings['stay-gone-id'] = ['members']
    const before = heard.size
    const row = renderHook(() => useMyCeiling())
    await settle()
    expect(heard.size).toBe(before + 1)
    row.unmount()
    expect(heard.size).toBe(before)
  })
})
