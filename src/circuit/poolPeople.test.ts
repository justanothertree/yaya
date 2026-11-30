import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadPoolCandidates, loadPoolMembers } from './poolPeople'

/**
 * Who is in a pool, and who could be (the Supabase failure audit, PoolSheet.tsx:70, :83, :84).
 * A failed read of the pool's people was an empty pool: the owner saw every box unticked, ticking
 * somebody already in it failed on the primary key with a raw message, and REMOVING ANYBODY WAS
 * IMPOSSIBLE — the one control for taking somebody's access away, gone without a word. A failed
 * read of the directory said "Nobody to add yet — add a friend in Chat first".
 */
type Answer = { data: unknown; error: unknown; status?: number }
function client(answers: Record<string, Answer>) {
  const q = (key: string) => {
    const a = Promise.resolve(answers[key])
    return { eq: () => a, then: (res: (x: Answer) => unknown) => a.then(res) }
  }
  return {
    rpc: (name: string) => Promise.resolve(answers[name]),
    from: (t: string) => ({ select: () => q(t) }),
  } as unknown as SupabaseClient
}
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const down: Answer = { data: null, error: { message: 'Failed to fetch' }, status: 0 }

describe('who is in a pool', () => {
  it('is the people and their names when both answer', async () => {
    const sb = client({
      pool_people: ok([{ user_id: 'a' }, { user_id: 'b' }]),
      pool_names: ok([{ user_id: 'a', name: 'Ada' }]),
    })
    expect(await loadPoolMembers(sb, 'p1')).toEqual({
      ok: true,
      data: { chosen: ['a', 'b'], names: { a: 'Ada' } },
    })
  })

  it('is a failure when the people did not load — never an empty pool', async () => {
    const sb = client({ pool_people: down, pool_names: ok([]) })
    expect(await loadPoolMembers(sb, 'p1')).toMatchObject({ ok: false })
  })

  it('keeps the people when only their names did not load — "Someone" rather than nobody', async () => {
    const sb = client({ pool_people: ok([{ user_id: 'a' }]), pool_names: down })
    expect(await loadPoolMembers(sb, 'p1')).toEqual({
      ok: true,
      data: { chosen: ['a'], names: null },
    })
  })
})

describe('who could be added', () => {
  it('is the directory when it answers', async () => {
    const sb = client({
      list_member_directory: ok([{ user_id: 'a', name: 'Ada', is_friend: true }]),
    })
    expect(await loadPoolCandidates(sb, true)).toEqual({
      ok: true,
      data: [{ user_id: 'a', name: 'Ada', is_friend: true }],
    })
  })

  it('is a failure when the directory did not load — never "nobody to add"', async () => {
    expect(await loadPoolCandidates(client({ list_member_directory: down }), true)).toMatchObject({
      ok: false,
    })
  })
})

describe('found in review, 29 Nov 2026', () => {
  it('signed out, the account-only directory is not asked, and there is nobody to add', async () => {
    /* list_member_directory is not granted to anon, so asking it signed out failed every time and
       drew a "Couldn't load" whose Retry could never work */
    let asked = false
    const sb = {
      rpc: () => {
        asked = true
        return Promise.resolve(down)
      },
    } as unknown as SupabaseClient
    expect(await loadPoolCandidates(sb, false)).toEqual({ ok: true, data: [] })
    expect(asked).toBe(false)
  })
})
