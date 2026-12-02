// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The line under Paint's paper, asked of the ROOM rather than of the sentence.
 *
 * ⚠️ THE SENTENCES WERE NEVER THE BUG. "Nothing here is uploaded." was said to members because
 * the room took no props and so could not tell a member from a visitor — and
 * src/draw/paintNote.test.ts asks only the pure `paintNote`, which would stay green if the room
 * went back to the old constant, or ignored what it is told. This renders the
 * room for each kind of visitor and reads the line a person reads.
 *
 * The other half of the wiring is App passing it: `viewer` is a required prop, and it is App's own
 * `viewer` rather than an expression built at the mount — the first version passed
 * `hasFinanceSupabaseEnv() && isFinanceAuthed`, which dropped the suspension and told a paused
 * member, whose every keep the account refuses, that their drawings follow it.
 */

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({ rpc: () => Promise.resolve({ data: [], error: null }) }),
  getSupabaseClientOrNull: () => null,
}))

const { PaintRoom } = await import('./PaintRoom')

afterEach(cleanup)

const note = (c: HTMLElement) => c.querySelector('.paint-note')?.textContent ?? ''

/** who is looking, as App's `viewer` says it */
const MEMBER = { financeOn: true, authed: true, suspended: false }
const PAUSED = { financeOn: true, authed: true, suspended: true }
const VISITOR = { financeOn: true, authed: false, suspended: false }
/** a build with no Supabase environment: no Sign in in the nav, and no account to follow */
const NO_BACKEND = { financeOn: false, authed: false, suspended: false }

describe('the line under the paper', () => {
  it('signed in: says what you keep follows your account, and never that it stays here', () => {
    const { container } = render(<PaintRoom viewer={MEMBER} />)
    expect(note(container)).toMatch(/account/i)
    expect(note(container)).not.toMatch(/this browser/i)
    expect(note(container)).not.toMatch(/upload/i)
  })

  it('signed out: says it stays in this browser, and that signing in carries it', () => {
    const { container } = render(<PaintRoom viewer={VISITOR} />)
    expect(note(container)).toMatch(/this browser/i)
    expect(note(container)).toMatch(/sign in/i)
  })

  it('a build with no backend: says it stays in this browser, and never to sign in', () => {
    const { container } = render(<PaintRoom viewer={NO_BACKEND} />)
    expect(note(container)).toMatch(/this browser/i)
    expect(note(container)).not.toMatch(/sign in/i)
    expect(note(container)).not.toMatch(/account/i)
  })

  it('signed in but paused: says it stays in this browser while paused, not that it follows', () => {
    const { container } = render(<PaintRoom viewer={PAUSED} />)
    expect(note(container)).toMatch(/this browser/i)
    expect(note(container)).toMatch(/paused/i)
    expect(note(container)).not.toMatch(/follows/i)
    expect(note(container)).not.toMatch(/sign in/i)
  })

  it('signing in with the room open changes the line, without leaving the room', () => {
    const { container, rerender } = render(<PaintRoom viewer={VISITOR} />)
    const before = note(container)
    rerender(<PaintRoom viewer={MEMBER} />)
    expect(note(container)).not.toBe(before)
    expect(note(container)).not.toMatch(/this browser/i)
  })

  it('a pause arriving with the room open changes the line too', () => {
    const { container, rerender } = render(<PaintRoom viewer={MEMBER} />)
    rerender(<PaintRoom viewer={PAUSED} />)
    expect(note(container)).toMatch(/paused/i)
  })
})
