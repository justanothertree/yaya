// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * What a call holds when the relay could not answer /ice — found in review. A failed refetch
 * keeps the config it had, which is right while that config works; but TURN credentials expire,
 * and loadIce only refetches once its copy is half an hour old, so the one it falls back to may
 * already be dead. It kept it anyway with `haveTurn` true: the screen said "relay ready", and the
 * "the call relay wasn't reachable" error was suppressed, for a relay nobody could use. The relay
 * now says how long its credentials have left (`expiresIn`), and the client lets them go then.
 */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    },
  }),
}))

const TURN = [{ urls: 'turn:turn.example.test:3478', username: 'u', credential: 'c' }]
const COULD_NOT_CHECK = { status: 503, body: { error: 'could not check' } }
const MIN = 60_000
let answers: Array<{ status: number; body: unknown }> = []

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T12:00:00Z'))
  globalThis.fetch = (async () => {
    const a = answers.shift()
    if (!a) throw new Error('nothing more to answer')
    return new Response(JSON.stringify(a.body), { status: a.status })
  }) as typeof fetch
})
afterEach(() => vi.useRealTimers())

/** a fresh module (its ICE state is module-level), and a warm-up that waits for its answer */
async function call() {
  const { voiceSession } = await import(`./voiceSession?fresh=${answers.length}`)
  return {
    hasTurn: () => voiceSession.hasTurn(),
    warm: async () => {
      voiceSession.warmIce()
      for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    },
  }
}
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

describe('a relay that could not answer /ice', () => {
  it('leaves the relay credentials held while they still work', async () => {
    answers = [{ status: 200, body: { iceServers: TURN, relay: true, expiresIn: 3600 } }]
    answers.push(COULD_NOT_CHECK)
    const c = await call()
    await c.warm()
    expect(c.hasTurn()).toBe(true)
    later(31 * MIN)
    await c.warm()
    expect(answers).toEqual([])
    expect(c.hasTurn()).toBe(true)
  })

  it('lets them go once they have expired', async () => {
    answers = [{ status: 200, body: { iceServers: TURN, relay: true, expiresIn: 3600 } }]
    answers.push(COULD_NOT_CHECK)
    const c = await call()
    await c.warm()
    later(61 * MIN)
    await c.warm()
    expect(answers).toEqual([])
    expect(c.hasTurn()).toBe(false)
  })

  /* a relay that does not say re-mints at half its TTL, so what it handed out was only ever
     promised that half: half an hour */
  it('and from a relay that does not say, trusts them only for the half hour it promises', async () => {
    answers = [{ status: 200, body: { iceServers: TURN, relay: true } }]
    answers.push(COULD_NOT_CHECK)
    const c = await call()
    await c.warm()
    later(31 * MIN)
    await c.warm()
    expect(answers).toEqual([])
    expect(c.hasTurn()).toBe(false)
  })
})
