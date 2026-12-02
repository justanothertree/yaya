// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The line under Paint's paper, asked of the ROOM rather than of the sentence.
 *
 * ⚠️ THE SENTENCES WERE NEVER THE BUG. "Nothing here is uploaded." was said to members because
 * the room took no props and so could not tell a member from a visitor — and
 * src/draw/paintNote.test.ts asks only `paintNote(true)` and `paintNote(false)`, which would stay
 * green if the room went back to the old constant, or ignored what it is told. This renders the
 * room both ways and reads the line a person reads.
 *
 * The other half of the wiring is App passing it: `authed` is a required prop, so a mount that
 * drops it fails `npm run typecheck` rather than quietly defaulting a member to the visitor's line.
 */

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({ rpc: () => Promise.resolve({ data: [], error: null }) }),
  getSupabaseClientOrNull: () => null,
}))

const { PaintRoom } = await import('./PaintRoom')

afterEach(cleanup)

const note = (c: HTMLElement) => c.querySelector('.paint-note')?.textContent ?? ''

describe('the line under the paper', () => {
  it('signed in: says what you keep follows your account, and never that it stays here', () => {
    const { container } = render(<PaintRoom authed />)
    expect(note(container)).toMatch(/account/i)
    expect(note(container)).not.toMatch(/this browser/i)
    expect(note(container)).not.toMatch(/upload/i)
  })

  it('signed out: says it stays in this browser, and that signing in carries it', () => {
    const { container } = render(<PaintRoom authed={false} />)
    expect(note(container)).toMatch(/this browser/i)
    expect(note(container)).toMatch(/sign in/i)
  })

  it('signing in with the room open changes the line, without leaving the room', () => {
    const { container, rerender } = render(<PaintRoom authed={false} />)
    const before = note(container)
    rerender(<PaintRoom authed />)
    expect(note(container)).not.toBe(before)
    expect(note(container)).not.toMatch(/this browser/i)
  })
})
