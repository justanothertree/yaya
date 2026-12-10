import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The REAL handler in index.ts, asked what it does when a question it puts to Postgres FAILS —
 * which verdict.ts cannot be asked, because those questions live in the handler. Deno, Supabase
 * and R2 are stood in for; nothing here reaches a network. The same shape as chat-songs'
 * handler.test.ts.
 *
 * ⚠️ WHY THESE TESTS EXIST. A supabase-js call RESOLVES on failure as `{ data: null, error }`, and
 * this file read `data` alone in four places. Two of them were gates: `is_suspended` read a
 * timeout as "not suspended", and for `seen` and `check` nothing in the database asks again.
 * (An upload is asked again there — `picture_claim` to start one and `picture_pending` to finish
 * it both refuse a suspended member as the caller — which is why `ready` is not asked here.)
 */

type Answer = { data: unknown; error: { message: string } | null }
const ok = (data: unknown): Answer => ({ data, error: null })
const failed: Answer = { data: null, error: { message: 'canceling statement due to timeout' } }

const state = {
  rpcs: [] as string[],
  /** what each rpc answers; anything not named answers ok(null) */
  answers: {} as Record<string, Answer>,
  /** what R2 answers a DELETE with */
  r2Delete: 204,
}

vi.mock('jsr:@supabase/supabase-js@2', () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
        error: null,
      }),
    },
    rpc: async (fn: string) => {
      state.rpcs.push(fn)
      return state.answers[fn] ?? ok(null)
    },
  }),
}))

vi.mock('npm:aws4fetch@1.0.20', () => ({
  AwsClient: class {
    async sign(req: Request) {
      return new Request(req.url + '&X-Amz-Signature=stand-in', { method: req.method })
    }
    async fetch(_url: string, init?: { method?: string }) {
      return new Response(null, { status: init?.method === 'DELETE' ? state.r2Delete : 200 })
    }
  },
}))

let handler: (req: Request) => Promise<Response>

beforeAll(async () => {
  const env: Record<string, string> = {
    SUPABASE_URL: 'https://stand-in.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
    R2_ACCOUNT_ID: 'acct',
    R2_BUCKET: 'bucket',
    R2_ACCESS_KEY_ID: 'id',
    R2_SECRET_ACCESS_KEY: 'secret',
  }
  ;(globalThis as unknown as { Deno: unknown }).Deno = {
    serve: (h: typeof handler) => {
      handler = h
    },
    env: { get: (k: string) => env[k] },
  }
  await import('./index.ts')
})

beforeEach(() => {
  state.rpcs = []
  state.answers = { is_suspended: ok(false), pictures_mine: ok([]) }
  state.r2Delete = 204
})

const ask = (body: Record<string, unknown>) =>
  handler(
    new Request('https://stand-in.supabase.co/functions/v1/pictures', {
      method: 'POST',
      headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )

const upload = { op: 'upload', mime: 'image/webp', bytes: 1000, thumbBytes: 100, w: 10, h: 10 }
const RETRY = 'couldn’t check your account just now — try again'

describe('the suspension check', () => {
  it('refuses an upload when it could not be asked, and says to try again', async () => {
    state.answers.is_suspended = failed
    const res = await ask(upload)
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: RETRY })
    expect(state.rpcs).not.toContain('picture_claim')
  })

  /* ⚠️ picture_pending refuses a suspended member itself, as the caller, before the service client
     is reached (20261103173426) — and the objects are already in R2 by now, so a second asking
     here would only strand them when it failed */
  it('leaves finishing an upload to picture_pending, which asks in the database', async () => {
    state.answers.is_suspended = failed
    state.answers.picture_pending = { data: null, error: { message: 'your account is suspended' } }
    const res = await ask({ op: 'ready', id: '22222222-2222-4222-8222-222222222222' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'your account is suspended' })
    expect(state.rpcs).toEqual(['picture_pending'])
  })

  it('does not refuse a finish the database let through because the check here failed', async () => {
    state.answers.is_suspended = failed
    state.answers.picture_pending = ok({ ready: true })
    const res = await ask({ op: 'ready', id: '22222222-2222-4222-8222-222222222222' })
    expect(res.status).toBe(200)
    expect(state.rpcs).not.toContain('is_suspended')
  })

  it('refuses a suspended caller’s upload, as before', async () => {
    state.answers.is_suspended = ok(true)
    const res = await ask(upload)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'your account is suspended' })
    expect(state.rpcs).not.toContain('picture_claim')
  })

  it('lets a view through when it could not be asked — a suspended member may look', async () => {
    state.answers.is_suspended = failed
    const res = await ask({ op: 'view' })
    expect(res.status).toBe(200)
    expect(state.rpcs).toContain('pictures_mine')
  })

  it('lets an upload through when the answer is no', async () => {
    state.answers.picture_claim = ok({ id: 'p1', key: 'k', thumb_key: 't' })
    const res = await ask(upload)
    expect(res.status).toBe(200)
    expect(state.rpcs).toContain('picture_claim')
  })
})

describe('the admin check on the storage diagnostic', () => {
  it('says to try again when it could not be asked, rather than "not allowed"', async () => {
    state.answers.is_admin = failed
    const res = await ask({ op: 'check' })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: RETRY })
  })

  it('refuses somebody who is not the admin, as before', async () => {
    state.answers.is_admin = ok(false)
    const res = await ask({ op: 'check' })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'not allowed' })
  })
})

describe('the usage figure beside the gallery', () => {
  it('is null, never a number, when it could not be read — the room draws no figure', async () => {
    state.answers.pictures_used = failed
    const res = await ask({ op: 'view' })
    expect(res.status).toBe(200)
    expect((await res.json()).used).toBeNull()
  })

  it('is the server’s figure when it was read', async () => {
    state.answers.pictures_used = ok({ bytes: 5, limit: 50 })
    expect((await (await ask({ op: 'view' })).json()).used).toEqual({ bytes: 5, limit: 50 })
  })
})

describe('an object left in R2 after a delete', () => {
  /* a refused call RESOLVES, so the try/catch around the log never saw one — and the row is gone
     by then, so the function's own log is the only place the keys can still be found */
  it('is said in the function log when it could not be written down', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    state.r2Delete = 500
    state.answers.picture_drop = ok({ key: 'u/p1', thumb_key: 'u/p1-t' })
    state.answers.picture_orphan_log = failed
    const res = await ask({ op: 'remove', id: '22222222-2222-4222-8222-222222222222' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, orphaned: true })
    expect(state.rpcs).toContain('picture_orphan_log')
    expect(said.mock.calls.map((c) => c.join(' '))).toContain(
      'could not log an orphaned picture u/p1 u/p1-t canceling statement due to timeout',
    )
    said.mockRestore()
  })
})
