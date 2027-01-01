// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * What a submitted Snake run became, as the board answered it.
 *
 * ⚠️ THE BUG THIS IS FOR: `submit_score` answered HTTP 400 (`null value in column "player_id" of
 * relation "score_history"`, a name differing only in case from a registered one), the REST retry
 * got the same 400, and the run fell through to the copy kept on this device, which came back as
 * `local` — and the game said "Score saved!" with a rank over a run the board never held.
 */
type Rpc = { data: unknown; error: unknown; status: number }
let rpcAnswer: Rpc | 'throws'
let rpcCalls = 0
let rpcSent: unknown
vi.mock('../finance/client', () => ({
  getSupabaseClientOrNull: () => ({
    rpc: (fn: string, params: unknown) => {
      if (fn !== 'submit_score') throw new Error('unexpected rpc ' + fn)
      rpcCalls++
      rpcSent = params
      if (rpcAnswer === 'throws') return Promise.reject(new Error('boom'))
      return Promise.resolve(rpcAnswer)
    },
    auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
  }),
}))

const { fetchLeaderboard, submitScore } = await import('./leaderboard')

const RUN = {
  username: 'gemini',
  score: 42,
  date: '2026-12-21T03:00:00.000Z',
  gameMode: 'survival',
}
const NOT_NULL = {
  message:
    'null value in column "player_id" of relation "score_history" violates not-null constraint',
  code: '23502',
}
const kept = () => localStorage.getItem('snake.leaderboard.v2')
let rest: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key')
  localStorage.clear()
  rpcCalls = 0
  rpcSent = undefined
  rest = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
  vi.stubGlobal('fetch', rest)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('submitScore', () => {
  it('a 400 from the board is a refusal, with its reason, and is not kept as if saved', async () => {
    rpcAnswer = { data: null, error: NOT_NULL, status: 400 }
    expect(await submitScore(RUN)).toEqual({ outcome: 'refused', why: NOT_NULL.message })
    expect(rpcCalls).toBe(1)
    /* not asked again the slow way, and nothing on this device claims the run */
    expect(rest).not.toHaveBeenCalled()
    expect(kept()).toBe(null)
  })

  it('a suspended account is a refusal that says so', async () => {
    rpcAnswer = {
      data: null,
      error: { message: 'your account is suspended', code: 'P0001' },
      status: 400,
    }
    expect(await submitScore(RUN)).toEqual({ outcome: 'refused', why: 'your account is suspended' })
  })

  it('an id is a save, and a null is the board declining it', async () => {
    rpcAnswer = { data: 17, error: null, status: 200 }
    expect(await submitScore(RUN)).toEqual({ outcome: 'saved' })
    rpcAnswer = { data: null, error: null, status: 200 }
    expect(await submitScore(RUN)).toEqual({ outcome: 'declined' })
    expect(kept()).toBe(null)
  })

  it('a dropped connection asks again over REST, and a 400 there is a refusal too', async () => {
    rpcAnswer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
    rest.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(NOT_NULL), { status: 400 })),
    )
    expect(await submitScore(RUN)).toEqual({ outcome: 'refused', why: NOT_NULL.message })
    expect(rest).toHaveBeenCalledTimes(1)
    expect(kept()).toBe(null)
  })

  it('a server error asks again over REST, which can still answer', async () => {
    rpcAnswer = { data: null, error: { message: 'upstream timeout' }, status: 503 }
    rest.mockImplementation(() => Promise.resolve(new Response('null', { status: 200 })))
    expect(await submitScore(RUN)).toEqual({ outcome: 'declined' })
    rest.mockImplementation(() => Promise.resolve(new Response('17', { status: 200 })))
    expect(await submitScore(RUN)).toEqual({ outcome: 'saved' })
  })

  /* ⚠️ WHAT IS SENT, NOT ONLY WHAT COMES BACK. The browser used to send its own clock, and the board
     filed the run there: a slow clock left it out of Today and put it above an equal score
     (OPEN-DECISIONS §110). Both ways in are asked, because both send the same object. */
  it('sends no time of its own, so the database dates the run', async () => {
    const SENT = {
      p_name: 'gemini',
      p_score: 42,
      p_game_mode: 'survival',
      p_apples: null,
      p_time: null,
    }
    rpcAnswer = { data: null, error: { message: 'upstream timeout' }, status: 503 }
    rest.mockImplementation(() => Promise.resolve(new Response('17', { status: 200 })))
    expect(await submitScore(RUN)).toEqual({ outcome: 'saved' })
    expect(rpcSent).toStrictEqual(SENT)
    expect(rest).toHaveBeenCalledTimes(1)
    expect(JSON.parse(rest.mock.calls[0][1].body)).toStrictEqual(SENT)
  })

  it('a run kept on this device keeps its own date, which is how Today finds it there', async () => {
    rpcAnswer = 'throws'
    const justNow = new Date().toISOString()
    await submitScore({
      ...RUN,
      username: 'played before',
      score: 50,
      date: '2026-03-01T12:00:00Z',
    })
    await submitScore({ ...RUN, date: justNow })
    const names = async (p: 'all' | 'today') => (await fetchLeaderboard(p)).map((e) => e.username)
    expect(await names('all')).toEqual(['played before', 'gemini'])
    expect(await names('today')).toEqual(['gemini'])
  })

  it('only a board that cannot be reached keeps the run on this device', async () => {
    rpcAnswer = 'throws'
    expect(await submitScore(RUN)).toEqual({ outcome: 'local' })
    expect(JSON.parse(kept()!)).toEqual([
      expect.objectContaining({ username: 'gemini', score: 42 }),
    ])

    localStorage.clear()
    rpcAnswer = { data: null, error: { message: 'upstream timeout' }, status: 503 }
    rest.mockImplementation(() => Promise.resolve(new Response('', { status: 503 })))
    expect(await submitScore(RUN)).toEqual({ outcome: 'local' })
    expect(kept()).not.toBe(null)
  })
})
