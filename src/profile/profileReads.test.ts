import { describe, expect, it } from 'vitest'
import {
  loadAchievements,
  loadActivity,
  loadDirectory,
  loadMemberProfile,
  loadPublicActivity,
  loadTrophies,
  loadWriterUid,
} from './profileReads'

/**
 * A profile's reads, asked with a stand-in client that fails the ways supabase-js can — an error
 * answer, a null with no error, a rejection — and the one way a list can arrive wrong: not a list.
 * Each must come back as a failure. The shapes these replaced read every one as "nothing here":
 * "Nothing to show yet", "0 trophies", no People card (Supabase failure audit, Profile.tsx).
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }
const empty: Answer = { data: null, error: null, status: 200 }
const FAILURES: (Answer | 'throw')[] = [refused, empty, 'throw', ok({ not: 'a list' })]

function client(answer: Answer | 'throw', session: unknown = 'me') {
  const asked: { fn: string; args?: Record<string, unknown> }[] = []
  return {
    asked,
    auth: {
      getSession: async () => {
        if (session === 'throw') throw new Error('storage full')
        if (session === 'fail')
          return { data: { session: null }, error: { name: 'AuthRetryableFetchError' } }
        if (session === null) return { data: { session: null }, error: null }
        return { data: { session: { user: { id: session } } }, error: null }
      },
    },
    rpc: (fn: string, args?: Record<string, unknown>) => {
      asked.push({ fn, args })
      return answer === 'throw' ? Promise.reject(new Error('network')) : Promise.resolve(answer)
    },
  }
}

const LISTS = [
  ['activity', (sb: ReturnType<typeof client>) => loadActivity(sb, 'ada'), 'get_member_activity'],
  ['trophies', (sb: ReturnType<typeof client>) => loadTrophies(sb, 'ada'), 'get_member_trophies'],
  [
    'achievements',
    (sb: ReturnType<typeof client>) => loadAchievements(sb, 'ada'),
    'list_achievements',
  ],
  [
    'public activity',
    (sb: ReturnType<typeof client>) => loadPublicActivity(sb, 'ada'),
    'get_public_activity',
  ],
  ['the directory', (sb: ReturnType<typeof client>) => loadDirectory(sb), 'list_member_directory'],
] as const

describe.each(LISTS)('%s', (_name, load, fn) => {
  it('an empty list is an answer — these return [] when there is nothing, never null', async () => {
    const sb = client(ok([]))
    expect(await load(sb)).toEqual({ ok: true, data: [] })
    expect(sb.asked[0].fn).toBe(fn)
  })

  it('a list is an answer', async () => {
    expect(await load(client(ok([{ a: 1 }])))).toEqual({ ok: true, data: [{ a: 1 }] })
  })

  it('a failure is not an empty list', async () => {
    for (const a of FAILURES) expect((await load(client(a))).ok).toBe(false)
  })
})

describe('the page’s own reads ask about the page in the address', () => {
  it('passes the username and the feed limit', async () => {
    const sb = client(ok([]))
    await loadActivity(sb, 'ada')
    await loadPublicActivity(sb, 'ada')
    await loadTrophies(sb, 'ada')
    await loadAchievements(sb, 'ada')
    await loadMemberProfile(sb, 'ada')
    expect(sb.asked.map((a) => a.args)).toEqual([
      { p_username: 'ada', p_limit: 20 },
      { p_username: 'ada', p_limit: 20 },
      { p_username: 'ada' },
      { p_username: 'ada' },
      { p_username: 'ada' },
    ])
  })
})

describe('loadMemberProfile — the refresh after a friend action', () => {
  it('a row is an answer', async () => {
    expect(await loadMemberProfile(client(ok({ username: 'ada' })), 'ada')).toEqual({
      ok: true,
      data: { username: 'ada' },
    })
  })

  it('a failure is a failure, not "nothing changed"', async () => {
    for (const a of [refused, empty, 'throw' as const])
      expect((await loadMemberProfile(client(a), 'ada')).ok).toBe(false)
  })
})

describe('loadWriterUid — whose page writer this is', () => {
  it('answers the signed-in id, and a real signed-out answer as nobody', async () => {
    expect(await loadWriterUid(client(ok(null)))).toEqual({ ok: true, data: 'me' })
    expect(await loadWriterUid(client(ok(null), null))).toEqual({ ok: true, data: null })
  })

  it('a session read that failed on the network, or threw, is a failure', async () => {
    expect((await loadWriterUid(client(ok(null), 'fail'))).ok).toBe(false)
    expect((await loadWriterUid(client(ok(null), 'throw'))).ok).toBe(false)
  })
})
