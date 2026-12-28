// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FeedRoom } from './FeedRoom'

/**
 * The Feed as a reader sees it, fed the rows `feed_recent` actually sends. The pure modules say
 * what the words are; this says the room draws those words and nothing else — the two bugs here
 * were both in what the ROOM did with a row it was handed (FeedRoom printed a comment preview
 * whole, and filed and clocked a workout by an instant that was never one).
 *
 * The clock is 3pm on 1 December 2026 in New York: five hours behind the server's midnight, which
 * is where a workout's day used to go wrong.
 */
let rows: Array<Record<string, unknown>> = []
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string) =>
      fn === 'feed_recent' ? { data: rows, error: null } : { data: null, error: { message: fn } },
  }),
}))

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

beforeEach(() => {
  vi.stubEnv('TZ', 'America/New_York')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T15:00:00-05:00'))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

/** the day heading a row sits under */
const dayOf = (el: HTMLElement) => el.closest('section')?.querySelector('h3')?.textContent

describe('the Feed room', () => {
  it('draws a Lab note’s recorded result as words, never as its marker', async () => {
    rows = [
      {
        kind: 'comment',
        id: 'lab:n1',
        who: 'quill',
        name: 'Quill',
        at: '2026-12-01T14:00:00Z',
        /* exactly what feed_preview makes of "Great game" + a Bowling card */
        detail: 'Great game ⟦recorded bowling⟧ Bowling: 212 pins',
        score: null,
        on: 'lab',
        about: 'bowling',
        about_who: null,
        about_mine: false,
      },
    ]
    render(<FeedRoom authed />)
    await settle()
    expect(screen.getByText('Great game').tagName).toBe('Q')
    expect(screen.getByText('🏆 Bowling: 212 pins · recorded')).toBeTruthy()
    expect(document.body.textContent).not.toContain('⟦')
    expect(document.body.textContent).not.toContain('recorded bowling')
  })

  it('files a workout logged today under Today, with no clock it never had', async () => {
    rows = [
      {
        kind: 'circuit_log',
        id: 'l1',
        who: 'marlow',
        name: 'Marlow',
        /* l.date::timestamptz for a workout logged against 1 December */
        at: '2026-12-01T00:00:00+00:00',
        detail: null,
        score: 118,
        items: [{ name: 'Push-ups', unit: 'reps', val: 40, points: 40 }],
      },
      {
        /* a real instant, for contrast: 9am today, which keeps its clock */
        kind: 'rating',
        id: 'r1',
        who: 'quill',
        name: 'Quill',
        at: '2026-12-01T14:00:00Z',
        detail: 'Mistfall Hunter',
        score: 94,
      },
    ]
    render(<FeedRoom authed />)
    await settle()
    const workout = screen.getByText('40 reps Push-ups')
    expect(dayOf(workout)).toBe('Today')
    expect(screen.queryByText('Yesterday')).toBeNull()
    const when = (el: HTMLElement) => el.closest('li')?.querySelector('.feed-when')?.textContent
    expect(when(workout)).toBe('')
    /* 9am in this test's zone, written however the machine writes 9am ("9:00 AM", "9.00",
       "오전 9:00"). Built from a local instant, not the row's, so the hour is still the room's. */
    const nine = new Date(2026, 11, 1, 9).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    })
    expect(when(screen.getByText('Mistfall Hunter'))).toBe(nine)
  })

  /* ⚠️ THE BUTTON IS ONLY DRAWN ON THE NARROW TAB, so pressing it removes it in the same render.
     Focus went with it to <body>: no ring anywhere, and nothing said the tab had changed. */
  it('puts focus on the All members tab when “Look at all members” takes you there', async () => {
    rows = []
    render(<FeedRoom authed />)
    await settle()
    const door = screen.getByRole('button', { name: 'Look at all members' })
    door.focus()
    expect(document.activeElement).toBe(door)
    fireEvent.click(door)
    await settle()

    const wider = screen.getByRole('tab', { name: 'All members' })
    expect(wider.getAttribute('aria-selected')).toBe('true')
    /* the button really has gone, which is what used to take focus with it */
    expect(screen.queryByRole('button', { name: 'Look at all members' })).toBeNull()
    expect(document.activeElement).toBe(wider)
    /* and the strip is still one tab stop, on the tab that is selected */
    expect(wider.tabIndex).toBe(0)
  })
})
