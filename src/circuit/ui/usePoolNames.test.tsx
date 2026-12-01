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
vi.mock('../../finance/client', () => ({
  getSupabaseClientOrNull: () => ({
    rpc: () => Promise.resolve(answers.length > 1 ? answers.shift()! : answers[0]),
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
    const h = renderHook(() => usePoolNames('p1', 1))
    await settle()
    expect(h.result.current).toMatchObject({ names: { u1: 'Bo' }, failed: false })
  })

  it('a failed read is said, and Retry asks again', async () => {
    answers = [refused, ok([{ user_id: 'u1', name: 'Bo' }])]
    const h = renderHook(() => usePoolNames('p1', 1))
    await settle()
    expect(h.result.current.failed).toBe(true)
    act(() => h.result.current.retry())
    await settle()
    expect(h.result.current).toMatchObject({ names: { u1: 'Bo' }, failed: false })
  })

  it('a later failure keeps the names already known — stale, not false', async () => {
    answers = [ok([{ user_id: 'u1', name: 'Bo' }]), refused]
    const h = renderHook(({ votes }) => usePoolNames('p1', votes), { initialProps: { votes: 1 } })
    await settle()
    h.rerender({ votes: 2 })
    await settle()
    expect(h.result.current).toMatchObject({ names: { u1: 'Bo' }, failed: true })
  })
})
