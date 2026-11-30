import { describe, expect, it } from 'vitest'
import { loadLoungeIn, loadMyId, loadMyName, loadOverview } from './chatReads'

/**
 * Chat's opening reads, asked with a stand-in client that fails the three ways supabase-js can:
 * an error answer, a null with no error, and a rejection. Each must come back as a failure — the
 * shapes these replaced read every one of them as an answer (Supabase failure audit, Chat.tsx).
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }
const empty: Answer = { data: null, error: null, status: 200 }

function client(answers: Record<string, Answer | 'throw'>, session: unknown = 'me') {
  return {
    auth: {
      getSession: async () => {
        if (session === 'throw') throw new Error('storage full')
        if (session === 'fail')
          return { data: { session: null }, error: { name: 'AuthRetryableFetchError' } }
        if (session === null) return { data: { session: null }, error: null }
        return { data: { session: { user: { id: session } } }, error: null }
      },
    },
    rpc: (fn: string) => {
      const a = answers[fn]
      if (a === 'throw') return Promise.reject(new Error('network'))
      return Promise.resolve(a ?? refused)
    },
  }
}

describe('loadMyId — the account, for presence and calls', () => {
  it('answers the signed-in id', async () => {
    expect(await loadMyId(client({}))).toEqual({ ok: true, data: 'me' })
  })

  it('a really signed-out visitor is an answer: nobody', async () => {
    expect(await loadMyId(client({}, null))).toEqual({ ok: true, data: null })
  })

  it('a session read that failed on the network, or threw, is a failure — not "signed out"', async () => {
    expect((await loadMyId(client({}, 'fail'))).ok).toBe(false)
    expect((await loadMyId(client({}, 'throw'))).ok).toBe(false)
  })

  /* ⚠️ found in review: the id and the name were one read, so a failed NAME took presence with
     it — every friend drawn offline. The id must not wait on the profile at all. */
  it('does not ask for the profile', async () => {
    const asked: string[] = []
    const c = client({})
    const spy = { ...c, rpc: (fn: string) => (asked.push(fn), c.rpc(fn)) }
    await loadMyId(spy)
    expect(asked).toEqual([])
  })
})

describe('loadMyName — the name a call announces', () => {
  it('answers the first name', async () => {
    const r = await loadMyName(
      client({ get_my_profile: ok([{ first_name: 'Ada', username: 'ada1' }]) }),
    )
    expect(r).toEqual({ ok: true, data: 'Ada' })
  })

  it('falls back to the username, the way the server resolves a name', async () => {
    const r = await loadMyName(
      client({ get_my_profile: ok([{ first_name: null, username: 'ada1' }]) }),
    )
    expect(r).toEqual({ ok: true, data: 'ada1' })
  })

  it('a profile read that fails is a failure — never a call announced as "You"', async () => {
    for (const a of [refused, empty, 'throw' as const]) {
      const r = await loadMyName(client({ get_my_profile: a }))
      expect(r.ok).toBe(false)
    }
  })
})

describe('loadOverview — your conversations', () => {
  it('an empty list is an answer', async () => {
    expect(await loadOverview(client({ list_chat_overview: ok([]) }))).toEqual({
      ok: true,
      data: [],
    })
  })

  it('a failure is not an empty list', async () => {
    for (const a of [refused, empty, 'throw' as const])
      expect((await loadOverview(client({ list_chat_overview: a }))).ok).toBe(false)
  })
})

describe('loadLoungeIn — whether you are in the Lounge', () => {
  it('answers true and false', async () => {
    expect(await loadLoungeIn(client({ my_lounge_opt_in: ok(true) }))).toEqual({
      ok: true,
      data: true,
    })
    expect(await loadLoungeIn(client({ my_lounge_opt_in: ok(false) }))).toEqual({
      ok: true,
      data: false,
    })
  })

  it('a failure is not "not in", which offered Join to somebody already there', async () => {
    for (const a of [refused, empty, 'throw' as const])
      expect((await loadLoungeIn(client({ my_lounge_opt_in: a }))).ok).toBe(false)
  })
})
