import { describe, expect, it, vi } from 'vitest'

/**
 * Whether you are the fund's admin. ⚠️ A FAILURE IS NOT "NO": `data === true` read every failure as
 * "not an admin", so an is_admin blip quietly took the admin view off the Investments page with
 * nothing said (Supabase failure audit, portfolio.ts:108). It is a read now: the page keeps the
 * member's own portfolio and says the rest could not be loaded. (A first version threw, which took
 * the member's whole portfolio down with it and dropped the error's code — found in review.)
 * is_admin is an EXISTS, so it never answers null.
 */
let answer: { data: unknown; error: unknown } = { data: true, error: null }
vi.mock('./client', () => ({
  getSupabaseClient: () => ({ rpc: async () => answer }),
}))
const { checkIsAdmin } = await import('./portfolio')

describe('checkIsAdmin', () => {
  it('answers yes and no', async () => {
    answer = { data: true, error: null }
    expect(await checkIsAdmin()).toEqual({ ok: true, data: true })
    answer = { data: false, error: null }
    expect(await checkIsAdmin()).toEqual({ ok: true, data: false })
  })

  it('a failure is a failure, rather than "not an admin"', async () => {
    answer = { data: null, error: { message: 'upstream timeout' } }
    expect((await checkIsAdmin()).ok).toBe(false)
  })

  it('a null answer with no error is a failure too', async () => {
    answer = { data: null, error: null }
    expect((await checkIsAdmin()).ok).toBe(false)
  })
})
