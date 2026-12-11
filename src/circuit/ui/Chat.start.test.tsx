// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Chat's empty conversation pane says how to start (OPEN-DECISIONS §30e, Evan, 4 Dec 2026) —
 * rendered, with the same stand-ins as Chat.reads.test.tsx, so a case passes only by what Chat
 * draws. The claims: each door is the list's own press, a door to the Lounge is offered only when
 * the screen knows which one is true, and nothing opens — or is marked read — until somebody
 * presses something.
 */

type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

/* unread in both, so a pane that opened one by itself would have something to mark read */
const ROOM = {
  id: 'r1',
  kind: 'circuit',
  name: 'Tuesday crew',
  last_body: 'hi',
  last_author: 'Bo',
  last_at: '2026-11-30T12:00:00Z',
  unread: 2,
  peer_user_id: null,
}
const LOUNGE = { ...ROOM, id: 'lg', kind: 'lounge', name: 'The Lounge', unread: 5 }

let answers: Record<string, Answer[]> = {}
const calls: string[] = []
/** the rooms mark_room_read was asked about, in order */
const marked: unknown[] = []

const fake = {
  auth: {
    getSession: async () => ({ data: { session: { user: { id: 'me-1' } } }, error: null }),
  },
  rpc: (fn: string, args?: { p_room?: unknown }) => {
    calls.push(fn)
    if (fn === 'mark_room_read') marked.push(args?.p_room)
    const q = answers[fn] ?? [ok(null)]
    return Promise.resolve(q.length > 1 ? q.shift()! : q[0])
  },
  channel: () => {
    const ch = { on: () => ch, subscribe: () => ch }
    return ch
  },
  removeChannel: () => Promise.resolve(),
}

vi.mock('../../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('../../dev/previewMember', () => ({
  previewMember: false,
  PREVIEW_ME: { id: 'x', name: 'x' },
  PREVIEW_UNREAD: {},
  previewOverview: () => [],
  previewOpenDm: () => null,
  PREVIEW_LOUNGE_IN: false,
}))
vi.mock('../../hooks/notifySignal', () => ({ notificationsChanged: () => {} }))
vi.mock('../../voice/useRoomPresence', () => ({ useRoomPresence: () => [] }))
vi.mock('../../voice/VoiceBar', () => ({ VoiceBar: () => <div /> }))
vi.mock('../usePeople', () => ({
  usePeople: () => ({
    people: [],
    online: {},
    q: '',
    setQ: () => {},
    busy: null,
    err: null,
    found: null,
    looking: false,
    act: async () => {},
    lookUp: async () => {},
    groups: { requests: [], friends: [], others: [] },
  }),
}))
vi.mock('../roomThread', () => ({
  useThread: () => ({ msgs: [], songs: {}, err: null, loaded: true }),
  sendToThread: async () => null,
}))
vi.mock('./MessageLog', () => ({ MessageLog: () => <div /> }))
vi.mock('./Composer', () => ({ Composer: () => <div /> }))
vi.mock('../../lab/matches/ProfileChallenge', () => ({ ProfileChallenge: () => <div /> }))

const { Chat } = await import('./Chat')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })
/** the empty pane, and the name in an open thread's head */
const pane = () => document.querySelector<HTMLElement>('.cz-thread-empty')
const openThread = () => document.querySelector('.cz-thread-head .cz-thread-name')?.textContent
const doors = () =>
  [...(pane()?.querySelectorAll('button') ?? [])].map((b) => b.textContent?.trim())

beforeEach(() => {
  calls.length = 0
  marked.length = 0
  window.location.hash = '#chat'
  answers = {
    list_chat_overview: [ok([ROOM, LOUNGE])],
    get_my_profile: [ok([{ first_name: 'Ada', username: 'ada1' }])],
    my_lounge_opt_in: [ok(true)],
    my_lounge_display_name: [ok('Moth')],
    my_lounge_presence_id: [ok('pid-1')],
    mark_room_read: [ok(null)],
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the empty conversation pane', () => {
  it('opens nothing by itself, and offers the Lounge to a member who is in it', async () => {
    render(<Chat authed />)
    await settle()
    expect(openThread()).toBeUndefined()
    expect(marked).toEqual([])
    expect(pane()!.textContent).toContain('Pick a friend or a room to start reading.')
    expect(doors()).toEqual(['🛋️ Open the Lounge', '🔍 Find a friend'])
  })

  it('Open the Lounge is the list row’s own press: it opens it and marks it read', async () => {
    render(<Chat authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Open the Lounge' }))
    await settle()
    expect(openThread()).toBe('The Lounge')
    expect(marked).toEqual(['lg'])
    expect(pane()).toBeNull()
  })

  it('a member not in the Lounge is offered Join, which asks for a Lounge name as the card does', async () => {
    answers.list_chat_overview = [ok([ROOM])]
    answers.my_lounge_opt_in = [ok(false)]
    /* cancelled: nobody is put in a room with every other account without saying yes */
    const prompt = vi.fn<(q: string) => string | null>(() => null)
    vi.stubGlobal('prompt', prompt)
    render(<Chat authed />)
    await settle()
    expect(doors()).toEqual(['🛋️ Join the Lounge', '🔍 Find a friend'])
    fireEvent.click(screen.getByRole('button', { name: 'Join the Lounge' }))
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(prompt.mock.calls[0][0]).toMatch(/What name should other Lounge members see you as/)
    /* and the card's own Join asks the very same */
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    expect(prompt.mock.calls[1][0]).toBe(prompt.mock.calls[0][0])
    expect(calls).not.toContain('set_lounge_opt_in')
  })

  it('says nothing about the Lounge while that cannot be known', async () => {
    answers.my_lounge_opt_in = [refused]
    answers.list_chat_overview = [ok([ROOM])]
    render(<Chat authed />)
    await settle()
    expect(doors()).toEqual(['🔍 Find a friend'])
  })

  it('Find a friend puts you in the list’s search, where an @handle is looked up', async () => {
    render(<Chat authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Find a friend' }))
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Search friends and conversations' }),
    )
    expect(pane()!.textContent).toContain('Search their @handle, then press ＋ Add.')
  })
})
