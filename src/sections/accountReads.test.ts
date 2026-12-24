import { describe, expect, it } from 'vitest'
import {
  loadBacklogSize,
  loadMemberFeatures,
  loadMyCircuits,
  loadMyDetails,
  loadReporterNames,
  loadSignedIn,
} from './accountReads'

/**
 * Account and admin reads, asked with a stand-in client that fails the ways supabase-js can. Each
 * failure must come back as one — the shapes these replaced read a failure as "not a member" (the
 * details card hidden), "not in a circuit", every feature off, nobody's name, a capped list as the
 * whole backlog, and "signed out" (Supabase failure audit: AccountSettings, AdminPanel,
 * ImportPanel, InviteFriends).
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }
const empty: Answer = { data: null, error: null, status: 200 }

function client(answer: Answer | 'throw', session: unknown = 'me') {
  const asked: { fn: string; args?: unknown }[] = []
  const reply = () =>
    answer === 'throw' ? Promise.reject(new Error('network')) : Promise.resolve(answer)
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
    rpc: (fn: string, args?: unknown) => (asked.push({ fn, args }), reply()),
    from: (table: string) => ({
      select: () => ({
        in: (col: string, ids: string[]) => (
          asked.push({ fn: table, args: { col, ids } }),
          reply()
        ),
      }),
    }),
  }
}
const FAILURES = [refused, empty, 'throw' as const]

describe('loadMyDetails — your own details', () => {
  it('a row is the answer, and no row is a real "not a member yet"', async () => {
    expect(await loadMyDetails(client(ok([{ username: 'ada' }])))).toEqual({
      ok: true,
      data: { username: 'ada' },
    })
    expect(await loadMyDetails(client(ok([])))).toEqual({ ok: true, data: null })
  })

  it('a failure is not "not a member", which hid the card', async () => {
    for (const a of FAILURES) expect((await loadMyDetails(client(a))).ok).toBe(false)
  })
})

describe('loadMyCircuits — the circuits you are in', () => {
  it('none is an answer', async () => {
    expect(await loadMyCircuits(client(ok([])))).toEqual({ ok: true, data: [] })
  })

  it('a failure is not "you are not in a circuit yet"', async () => {
    for (const a of FAILURES) expect((await loadMyCircuits(client(a))).ok).toBe(false)
  })
})

describe('loadMemberFeatures — an admin reading a member’s switches', () => {
  it('maps each feature', async () => {
    const sb = client(ok([{ feature: 'lab', enabled: true }]))
    expect(await loadMemberFeatures(sb, 'u1')).toEqual({ ok: true, data: { lab: true } })
    expect(sb.asked[0]).toEqual({ fn: 'admin_member_features', args: { p_user_id: 'u1' } })
  })

  it('a failure is not "every feature off"', async () => {
    for (const a of FAILURES) expect((await loadMemberFeatures(client(a), 'u1')).ok).toBe(false)
  })
})

describe('loadReporterNames — who sent each bug report', () => {
  it('maps the names that exist', async () => {
    const sb = client(
      ok([
        { user_id: 'u1', username: 'ada' },
        { user_id: 'u2', username: null },
      ]),
    )
    const q = sb.from('profiles').select().in('user_id', ['u1', 'u2'])
    expect(await loadReporterNames(q)).toEqual({ ok: true, data: { u1: 'ada' } })
  })

  it('a failure is not "nobody has a name"', async () => {
    for (const a of FAILURES) {
      const q = client(a).from('profiles').select().in('user_id', ['u1'])
      expect((await loadReporterNames(q)).ok).toBe(false)
    }
  })
})

describe('loadBacklogSize — how many trades wait in all', () => {
  it('answers the server’s count', async () => {
    expect(await loadBacklogSize(client(ok({ undecided: 512 })))).toEqual({ ok: true, data: 512 })
  })

  it('a failure — or an answer with no count — is not the capped list’s length', async () => {
    for (const a of [...FAILURES, ok({})]) expect((await loadBacklogSize(client(a))).ok).toBe(false)
  })
})

describe('loadSignedIn — whether to offer invites at all', () => {
  it('answers yes and a real no', async () => {
    expect(await loadSignedIn(client(ok(null)))).toEqual({ ok: true, data: true })
    expect(await loadSignedIn(client(ok(null), null))).toEqual({ ok: true, data: false })
  })

  it('a session read that failed, or threw, is a failure — not "signed out"', async () => {
    expect((await loadSignedIn(client(ok(null), 'fail'))).ok).toBe(false)
    expect((await loadSignedIn(client(ok(null), 'throw'))).ok).toBe(false)
  })
})
