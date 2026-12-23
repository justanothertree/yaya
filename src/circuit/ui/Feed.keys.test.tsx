// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FeedSocial } from '../social'
import type { CircuitState, DayLog, Person } from '../types'

/**
 * The Circuit's feed, worked without a mouse.
 *
 * Two things on a workout card were a pointer's alone (the 22 Dec 2026 audit). Opening the
 * person's log was a click on the card's <div>: no tab stop and no key. And the ＋ Kudos picker
 * said nothing about being open, shut for nothing but its own toggle, and took focus away with it
 * when an emoji was chosen.
 *
 * happy-dom does not turn Enter into a click the way a browser does for a <button>, so what is
 * asked is that the control IS a button in the tab order — the browser supplies the keys for one.
 */
let state: CircuitState
let social: FeedSocial
vi.mock('../store', () => ({ useCircuit: () => state }))
vi.mock('../social', async (original) => ({
  ...(await original<typeof import('../social')>()),
  useFeedSocial: () => social,
}))
const { Feed } = await import('./Feed')

const ana: Person = {
  id: 'ana',
  name: 'Ana',
  color: '#7c6af7',
  goal: 100,
  exercises: [{ id: 'quad', name: 'Quad Curl', unit: 'reps', mult: 1, col: 0, row: 0 }],
  colLabels: [],
  ownerUserId: 'u1',
}
/* 1 December 2026 is a Tuesday */
const workout: DayLog = {
  id: 'l1',
  personId: 'ana',
  date: '2026-12-01',
  entries: [{ eid: 'quad', val: 40 }],
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })

beforeEach(() => {
  state = { people: [ana], logs: [workout], movies: [], watchlist: [], groups: [] }
  social = {
    uid: 'u1',
    reactionsByLog: {},
    commentsByLog: {},
    failed: false,
    retry: vi.fn(),
    toggleReaction: vi.fn(async () => null),
    addComment: vi.fn(async () => null),
    deleteComment: vi.fn(async () => null),
  }
})
afterEach(cleanup)

describe('a workout card', () => {
  const door = () => screen.getByRole('button', { name: "Open Ana's log for Tue, Dec 1" })

  it('has a button that opens that person’s log for that day, once', () => {
    const opened = vi.fn()
    render(<Feed onOpenLog={opened} />)
    /* a real button and not a div with a click: Tab reaches it, and Enter and Space press it */
    expect(door().tagName).toBe('BUTTON')
    expect(door().getAttribute('tabindex')).toBeNull()
    door().focus()
    expect(document.activeElement).toBe(door())
    /* its words are the name, as before — what it does is in its accessible name */
    expect(door().textContent).toBe('Ana')

    fireEvent.click(door())
    /* once: the card under it opens on a click too, and must not hear this one */
    expect(opened.mock.calls).toEqual([['ana', '2026-12-01']])
  })

  it('still opens on a click anywhere else on it', () => {
    const opened = vi.fn()
    render(<Feed onOpenLog={opened} />)
    fireEvent.click(screen.getByText('Quad Curl 40 reps'))
    expect(opened.mock.calls).toEqual([['ana', '2026-12-01']])
  })

  it('has the same button on the Week view’s small cards', () => {
    const opened = vi.fn()
    render(<Feed onOpenLog={opened} />)
    fireEvent.click(screen.getByRole('button', { name: '📆 Week' }))
    fireEvent.click(door())
    expect(opened.mock.calls).toEqual([['ana', '2026-12-01']])
  })

  it('offers no button where there is no log to open', () => {
    render(<Feed />)
    expect(screen.queryByRole('button', { name: /^Open Ana/ })).toBeNull()
    expect(screen.getAllByText('Ana').length).toBeGreaterThan(0)
  })
})

describe('the ＋ Kudos picker', () => {
  const toggle = () => screen.getByRole('button', { name: '＋ Kudos' })
  const emoji = (e: string) => screen.queryByRole('button', { name: e })
  const comments = () => screen.getByRole('button', { name: 'Comments' })

  it('says whether it is open', () => {
    render(<Feed authed />)
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(emoji('👍')).not.toBeNull()
    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(emoji('👍')).toBeNull()
  })

  it('shuts on Escape and gives focus back to ＋ Kudos', () => {
    render(<Feed authed />)
    fireEvent.click(toggle())
    emoji('👍')!.focus()
    fireEvent.keyDown(emoji('👍')!, { key: 'Escape' })
    expect(emoji('👍')).toBeNull()
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(toggle())
  })

  it('keeps that Escape to itself, and leaves every other one alone', () => {
    const heard = vi.fn()
    window.addEventListener('keydown', heard)
    try {
      render(<Feed authed />)
      /* shut: the key is not the picker's business */
      fireEvent.keyDown(toggle(), { key: 'Escape' })
      expect(heard).toHaveBeenCalledTimes(1)
      /* open: it shuts the picker, and whatever holds the feed does not hear it as well */
      fireEvent.click(toggle())
      fireEvent.keyDown(toggle(), { key: 'Escape' })
      expect(heard).toHaveBeenCalledTimes(1)
      expect(emoji('👍')).toBeNull()
    } finally {
      window.removeEventListener('keydown', heard)
    }
  })

  it('gives the kudos and puts focus back on ＋ Kudos, not nowhere', async () => {
    render(<Feed authed />)
    fireEvent.click(toggle())
    emoji('🔥')!.focus()
    fireEvent.click(emoji('🔥')!)
    await settle()
    expect(social.toggleReaction).toHaveBeenCalledTimes(1)
    expect(vi.mocked(social.toggleReaction).mock.calls[0].slice(0, 2)).toEqual(['l1', '🔥'])
    expect(emoji('🔥')).toBeNull()
    expect(document.activeElement).toBe(toggle())
  })

  it('shuts when focus moves on to another control', () => {
    render(<Feed authed />)
    fireEvent.click(toggle())
    fireEvent.blur(toggle(), { relatedTarget: comments() })
    expect(emoji('👍')).toBeNull()
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
  })

  it('stays open while focus moves into it', () => {
    render(<Feed authed />)
    fireEvent.click(toggle())
    fireEvent.blur(toggle(), { relatedTarget: emoji('👍') })
    expect(emoji('👍')).not.toBeNull()
  })

  /* ⚠️ Safari does not focus a button on a click, so pressing an emoji with a mouse blurs the
     toggle to NOTHING. Shutting then would take the emoji away before its click arrived. */
  it('stays open when focus goes nowhere, so a press on an emoji still lands', () => {
    render(<Feed authed />)
    fireEvent.click(toggle())
    fireEvent.blur(toggle(), { relatedTarget: null })
    expect(emoji('👍')).not.toBeNull()
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
  })
})
