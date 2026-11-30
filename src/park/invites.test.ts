import { describe, expect, it, vi } from 'vitest'

/**
 * Who a park's host has let in (the Supabase failure audit, mapsCloud.ts:215). A failed read was
 * returned as `[]`, so the host saw no guests, had no ✕ to send anybody away, and on a private door
 * was told "Nobody yet — only you can get in" about a park other people could walk into.
 */
type Answer = { data: unknown; error: unknown; status?: number }
let answer: Answer = { data: null, error: null }
const fake = { rpc: () => Promise.resolve(answer) }
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))

const { parkInvites } = await import('./mapsCloud')

describe('the guest list', () => {
  it('is the list when the server answers', async () => {
    answer = { data: [{ username: 'jo', name: 'Jo' }], error: null, status: 200 }
    expect(await parkInvites()).toEqual({ ok: true, data: [{ username: 'jo', name: 'Jo' }] })
  })

  it('is an empty list only when the server says there is nobody', async () => {
    answer = { data: [], error: null, status: 200 }
    expect(await parkInvites()).toEqual({ ok: true, data: [] })
  })

  it('is a failure when the read fails — never "nobody is let in"', async () => {
    answer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
    expect(await parkInvites()).toMatchObject({ ok: false })
  })

  it('is a failure when the answer is not a list', async () => {
    answer = { data: { nope: true }, error: null, status: 200 }
    expect(await parkInvites()).toMatchObject({ ok: false })
  })
})
