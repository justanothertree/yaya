import { describe, expect, it, vi } from 'vitest'

/**
 * Which maps are on my account (the Supabase failure audit, mapsCloud.ts:132). A failed read was
 * returned as `[]`, and in the park `[]` is an offer to overwrite: every map in this browser read as
 * "not on your account", so '⇪ Share this map' — park_map_put, which replaces by name — was offered
 * beside a map the account held a newer copy of, and a host's door said a map was not there.
 */
type Answer = { data: unknown; error: unknown; status?: number }
let answer: Answer = { data: null, error: null }
const fake = { rpc: () => Promise.resolve(answer) }
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))

const { myPublished, onAccount } = await import('./mapsCloud')

const row = { id: 'm1', name: 'Meadow', bytes: 2048, updated_at: '2026-12-01T00:00:00Z' }

describe('the maps on my account', () => {
  it('is the list when the server answers', async () => {
    answer = { data: [row], error: null, status: 200 }
    expect(await myPublished()).toEqual({ ok: true, data: [row] })
  })

  it('is an empty list only when the server says there are none', async () => {
    answer = { data: [], error: null, status: 200 }
    expect(await myPublished()).toEqual({ ok: true, data: [] })
  })

  it('is a failure when the read fails — never "nothing on your account"', async () => {
    answer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
    expect(await myPublished()).toMatchObject({ ok: false, transient: true })
  })

  it('is a failure when the answer is not a list', async () => {
    answer = { data: { nope: true }, error: null, status: 200 }
    expect(await myPublished()).toMatchObject({ ok: false })
  })
})

describe('whether one map is on the account', () => {
  const answered = { ok: true as const, data: ['Meadow'] }

  it('is yes or no only from an answer', () => {
    expect(onAccount(answered, 'Meadow')).toBe(true)
    expect(onAccount(answered, 'Hollow')).toBe(false)
  })

  it('is "nobody knows" — never "no" — while the list is loading or after it failed', () => {
    /* `false` offers Share, which writes over the account's copy, and turns a host's door away */
    expect(onAccount(null, 'Meadow')).toBeNull()
    expect(onAccount({ ok: false, why: 'Failed to fetch', transient: true }, 'Meadow')).toBeNull()
  })
})
