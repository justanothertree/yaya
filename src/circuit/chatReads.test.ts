import { describe, expect, it } from 'vitest'
import { loadLoungeIn, loadMe, loadOverview } from './chatReads'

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

describe('loadMe — your account and the name a call announces', () => {
  it('answers both halves', async () => {
    const r = await loadMe(
      client({ get_my_profile: ok([{ first_name: 'Ada', username: 'ada1' }]) }),
    )
    expect(r).toEqual({ ok: true, data: { id: 'me', name: 'Ada' } })
  })

  it('falls back to the username, the way the server resolves a name', async () => {
    const r = await loadMe(client({ get_my_profile: ok([{ first_name: null, username: 'ada1' }]) }))
    expect(r).toEqual({ ok: true, data: { id: 'me', name: 'ada1' } })
  })

  it('a session read that failed on the network is a failure, not "signed out"', async () => {
    const r = await loadMe(client({ get_my_profile: ok([{ username: 'ada1' }]) }, 'fail'))
    expect(r.ok).toBe(false)
  })

  it('a session read that throws is a failure', async () => {
    const r = await loadMe(client({ get_my_profile: ok([{ username: 'ada1' }]) }, 'throw'))
    expect(r.ok).toBe(false)
  })

  it('a really signed-out visitor is an answer: nobody', async () => {
    expect(await loadMe(client({}, null))).toEqual({ ok: true, data: null })
  })

  it('a profile read that fails is a failure — never a call announced as "You"', async () => {
    for (const a of [refused, empty, 'throw' as const]) {
      const r = await loadMe(client({ get_my_profile: a }))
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
