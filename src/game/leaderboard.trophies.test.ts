import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Trophy counts for leaderboard rows. The function already has a ladder — the client, then a
 * plain REST request, then this browser's own copy — but only a THROW moved down it: a client
 * answer of `{ data: null, error }` returned an empty count, so a blip drew every row with no
 * trophies (Supabase failure audit, leaderboard.ts:547). A refusal now takes the next rung.
 */
let clientAnswer: { data: unknown; error: unknown } = { data: [], error: null }
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ in: async () => clientAnswer }) }),
  }),
}))

const REST_ROWS = [
  { leaderboard_id: 7, trophy_name: 'gold' },
  { leaderboard_id: 7, trophy_name: 'bronze' },
]
let fetched = 0

/* ⚠️ BEFORE the import: the module reads `import.meta.env` through a cast, which in vitest is a
   copy taken when the module loads — a stub set afterwards never reaches it (measured) */
vi.stubEnv('VITE_SUPABASE_URL', 'https://example.test')
vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon')

beforeEach(() => {
  fetched = 0
  globalThis.fetch = (async () => {
    fetched++
    return new Response(JSON.stringify(REST_ROWS), { status: 200 })
  }) as typeof fetch
})

const { fetchTrophiesFor } = await import('./leaderboard')

describe('fetchTrophiesFor', () => {
  it('counts what the client answers, and asks nothing else', async () => {
    clientAnswer = { data: [{ leaderboard_id: 7, trophy_name: 'silver' }], error: null }
    expect(await fetchTrophiesFor([7])).toEqual({ 7: { gold: 0, silver: 1, bronze: 0 } })
    expect(fetched).toBe(0)
  })

  it('a refused client read takes the next rung, not "no trophies"', async () => {
    clientAnswer = { data: null, error: { message: 'upstream timeout' } }
    expect(await fetchTrophiesFor([7])).toEqual({ 7: { gold: 1, silver: 0, bronze: 1 } })
    expect(fetched).toBe(1)
  })
})
