import { describe, expect, it } from 'vitest'
import { loadProfileRoom, loadRoomInvites, loadUsernames } from './callReads'

/**
 * A profile call's reads, asked with a stand-in client that fails the ways supabase-js can. Each
 * failure must come back as one — the shapes these replaced read a failure as "no call" (so the
 * owner was offered Start over a call that was open), "nobody invited", and a roster with no way to
 * anybody's page (Supabase failure audit, ProfileCall.tsx and CallRoster.tsx).
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }
const empty: Answer = { data: null, error: null, status: 200 }
const FAILURES: (Answer | 'throw')[] = [refused, empty, 'throw', ok({ not: 'a table' })]

function client(answer: Answer | 'throw') {
  const asked: { fn: string; args?: Record<string, unknown> }[] = []
  return {
    asked,
    rpc: (fn: string, args?: Record<string, unknown>) => {
      asked.push({ fn, args })
      return answer === 'throw' ? Promise.reject(new Error('network')) : Promise.resolve(answer)
    },
  }
}

const ROOM = { room_id: 'pr1', audience: 'friends', is_owner: true, open_since: '2026-11-30' }

describe('loadProfileRoom — the call on a page', () => {
  it('no row is a real answer: no call you may see (it RETURNS TABLE, so [] not null)', async () => {
    const sb = client(ok([]))
    expect(await loadProfileRoom(sb, 'bo')).toEqual({ ok: true, data: null })
    expect(sb.asked).toEqual([{ fn: 'get_profile_room', args: { p_username: 'bo' } }])
  })

  it('a row is the call', async () => {
    expect(await loadProfileRoom(client(ok([ROOM])), 'bo')).toEqual({ ok: true, data: ROOM })
  })

  it('a failure is not "no call"', async () => {
    for (const a of FAILURES) expect((await loadProfileRoom(client(a), 'bo')).ok).toBe(false)
  })
})

describe('loadRoomInvites — who may come into your call', () => {
  it('nobody is an answer', async () => {
    expect(await loadRoomInvites(client(ok([])))).toEqual({ ok: true, data: [] })
  })

  it('a failure is not "nobody is invited"', async () => {
    for (const a of FAILURES) expect((await loadRoomInvites(client(a))).ok).toBe(false)
  })
})

describe('loadUsernames — whose page each person in a call is', () => {
  it('maps the ids it was given', async () => {
    const sb = client(ok([{ user_id: 'u1', username: 'bo' }]))
    expect(await loadUsernames(sb, ['u1', 'u2'])).toEqual({ ok: true, data: { u1: 'bo' } })
    expect(sb.asked[0].args).toEqual({ p_user_ids: ['u1', 'u2'] })
  })

  it('a failure is a failure', async () => {
    for (const a of FAILURES) expect((await loadUsernames(client(a), ['u1'])).ok).toBe(false)
  })
})
