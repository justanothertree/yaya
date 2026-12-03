// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A shared pool's names when the read fails. It used to leave the map empty, so every voter and
 * the owner became "Someone" with nothing said (Supabase failure audit, Watchlist.tsx:206).
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

let answers: Answer[] = []
let asked = 0
vi.mock('../../finance/client', () => ({
  getSupabaseClientOrNull: () => ({
    rpc: () => (asked++, Promise.resolve(answers.length > 1 ? answers.shift()! : answers[0])),
  }),
}))
const { usePoolNames } = await import('./usePoolNames')
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })

beforeEach(() => {
  answers = [ok([{ user_id: 'u1', name: 'Bo' }])]
})

describe('usePoolNames', () => {
  it('maps the names that answered', async () => {
    const h = renderHook(() => usePoolNames('p1', 1, true))
    await settle()
    expect(h.result.current).toMatchObject({ names: { u1: 'Bo' }, failed: false })
  })

  it('a failed read is said, and Retry asks again', async () => {
    answers = [refused, ok([{ user_id: 'u1', name: 'Bo' }])]
    const h = renderHook(() => usePoolNames('p1', 1, true))
    await settle()
    expect(h.result.current.failed).toBe(true)
    act(() => h.result.current.retry())
    await settle()
    expect(h.result.current).toMatchObject({ names: { u1: 'Bo' }, failed: false })
  })

  it('a later failure keeps the names already known — stale, not false', async () => {
    answers = [ok([{ user_id: 'u1', name: 'Bo' }]), refused]
    const h = renderHook(({ votes }) => usePoolNames('p1', votes, true), {
      initialProps: { votes: 1 },
    })
    await settle()
    h.rerender({ votes: 2 })
    await settle()
    expect(h.result.current).toMatchObject({ names: { u1: 'Bo' }, failed: true })
  })
})

describe('found in review', () => {
  /* a failure belongs to the pool it was for: switching to a pool with no people used to keep the
     notice, and its Retry then stuck on "Retrying…" because nothing was asked */
  it('a failure does not outlive its pool, and nothing is stuck retrying', async () => {
    answers = [refused]
    const h = renderHook(({ pool }) => usePoolNames(pool, 1, true), {
      initialProps: { pool: 'p1' as string | null },
    })
    await settle()
    expect(h.result.current.failed).toBe(true)
    act(() => h.result.current.retry())
    h.rerender({ pool: null })
    await settle()
    expect(h.result.current).toMatchObject({ failed: false, retrying: false })
  })

  it('switching to another pool does not show the last pool’s failure on it', async () => {
    let release!: (a: Answer) => void
    answers = [refused, new Promise<Answer>((r) => (release = r)) as unknown as Answer]
    const h = renderHook(({ pool }) => usePoolNames(pool, 1, true), {
      initialProps: { pool: 'p1' },
    })
    await settle()
    expect(h.result.current.failed).toBe(true)
    h.rerender({ pool: 'p2' }) // its read is held
    await settle()
    expect(h.result.current.failed).toBe(false)
    release(ok([]))
    await settle()
  })
})

describe('signed out', () => {
  /* ⚠️ found in review: pool_names is members-only, so a signed-out sandbox pool could only ever
     be refused — and said so, with a Retry that could never work. Signed out, nobody is asked. */
  it('asks nobody and has no failure to say', async () => {
    asked = 0
    answers = [refused]
    const h = renderHook(() => usePoolNames('p1', 1, false))
    await settle()
    expect(asked).toBe(0)
    expect(h.result.current).toMatchObject({ failed: false, names: {} })
  })
})

describe('signing in with the pool open', () => {
  /* found in review: the Watchlist handed over a sign-in read once, when it mounted, so names
     never loaded after signing in with the Pool tab still open. The hook asks when it changes. */
  it('asks once signed in, without being remounted', async () => {
    asked = 0
    answers = [ok([{ user_id: 'u1', name: 'Bo' }])]
    const h = renderHook(({ signedIn }) => usePoolNames('p1', 1, signedIn), {
      initialProps: { signedIn: false },
    })
    await settle()
    expect(asked).toBe(0)
    h.rerender({ signedIn: true })
    await settle()
    expect(h.result.current.names).toEqual({ u1: 'Bo' })
  })
})
