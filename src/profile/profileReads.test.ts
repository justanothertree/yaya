import { describe, expect, it, vi } from 'vitest'
import { activityLine } from '../sections/activityLine'
import {
  loadAchievements,
  loadActivity,
  loadDirectory,
  loadMemberProfile,
  loadPublicActivity,
  loadPublishing,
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

/**
 * A workout on a profile's Activity block is the day it was logged. The server sends
 * `circuit_logs.date` as `l.date::timestamptz` — midnight UTC — and read as an instant west of UTC
 * that is the evening before, so the line said 30/11 about a workout done on 1/12. The expected
 * day is the one logged, as a literal.
 */
describe('the activity reads put a workout on the day it was logged', () => {
  const workout = {
    kind: 'circuit_log',
    at: '2026-12-01T00:00:00+00:00',
    detail: null,
    score: 118,
    items: [{ name: 'Push-ups', unit: 'reps', val: 40, points: 40 }],
  }
  const rating = { kind: 'rating', at: '2026-12-01T00:30:00+00:00', detail: 'Mistfall', score: 94 }

  it.each([
    ['activity', loadActivity],
    ['public activity', loadPublicActivity],
  ] as const)('%s, west of UTC', async (_name, load) => {
    vi.stubEnv('TZ', 'America/New_York')
    try {
      /* ⚠️ IN THE SERVER'S OWN ORDER, found in review. `get_member_activity` ends `order by at desc`
         on the stamps it made, so the rating (00:30Z) comes before the workout (00:00Z). A fixture
         in the other order hid that moving the workout's `at` broke the newest-first list. */
      const r = await load(client(ok([rating, workout])), 'ada')
      if (!r.ok) throw new Error('expected an answer')
      /* newest first, by the reader's calendar: the workout was logged for 1 Dec, the rating
         was made at 7:30pm on 30 Nov here */
      expect(r.data.map((a) => a.kind)).toEqual(['circuit_log', 'rating'])
      expect(new Date(r.data[0].at).toLocaleDateString('en-CA')).toBe('2026-12-01')
      // and the sentence the block draws says that day, as this reader's calendar writes it
      expect(activityLine(r.data[0])).toContain(new Date(2026, 11, 1, 12).toLocaleDateString())
      // a rating carries a real clock, so it is left at the instant the server sent
      expect(r.data[1]).toEqual(rating)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('keeps a list with no workout in it exactly as the server sent it', async () => {
    const older = { kind: 'rating', at: '2026-11-30T10:00:00Z', detail: 'Older', score: 70 }
    const r = await loadActivity(client(ok([rating, older])), 'ada')
    if (!r.ok) throw new Error('expected an answer')
    expect(r.data).toEqual([rating, older])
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

/**
 * Whether your page is published, and whether it may be. ⚠️ `may_i_publish_a_page` IS THE HALF
 * NOTHING ASKED: the card offered "Publish my page" to every member and said "Live to anyone with
 * the link" after a flip that `get_public_profile` ignores for all but an admin.
 */
describe('loadPublishing — the two switches behind "Your page"', () => {
  /** a client answering each rpc by name */
  function both(on: Answer | 'throw', may: Answer | 'throw') {
    const asked: string[] = []
    return {
      asked,
      rpc: (fn: string) => {
        asked.push(fn)
        const a = fn === 'may_i_publish_a_page' ? may : on
        return a === 'throw' ? Promise.reject(new Error('network')) : Promise.resolve(a)
      },
    }
  }

  it('asks both, and gives both answers', async () => {
    const sb = both(ok(true), ok(false))
    expect(await loadPublishing(sb)).toEqual({ ok: true, data: { on: true, may: false } })
    expect([...sb.asked].sort()).toEqual(['get_my_public_page', 'may_i_publish_a_page'])
  })

  it('an admin who has not published', async () => {
    expect(await loadPublishing(both(ok(false), ok(true)))).toEqual({
      ok: true,
      data: { on: false, may: true },
    })
  })

  /* ⚠️ never "may publish" from a read that failed — and never "not published" either */
  it('a failure of either is a failure, not an answer', async () => {
    for (const a of [...FAILURES, ok('yes')]) {
      expect((await loadPublishing(both(a, ok(true)))).ok).toBe(false)
      expect((await loadPublishing(both(ok(false), a))).ok).toBe(false)
    }
  })
})
