// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Chat as a member sees it when a read fails — rendered, not reasoned about. Each case is one of
 * the screen's opening reads answering with an error, and the claim is the audit's: a failure is
 * said as one, with Retry, and is never drawn as the empty or "no" answer it used to be
 * (docs/2026-11-27-supabase-failure-audit.md, Chat.tsx). Everything that is not the read under test
 * is a stand-in, so a case can only pass by what Chat itself renders.
 */

type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

const ROOM = {
  id: 'r1',
  kind: 'circuit',
  name: 'Tuesday crew',
  last_body: 'hi',
  last_author: 'Bo',
  last_at: '2026-11-30T12:00:00Z',
  unread: 0,
  peer_user_id: null,
}

/** what each rpc answers, one entry per call, the last repeating */
let answers: Record<string, Answer[]> = {}
let session: 'ok' | 'fail' = 'ok'
const calls: string[] = []

function next(fn: string): Answer {
  calls.push(fn)
  const q = answers[fn] ?? [ok(null)]
  return q.length > 1 ? q.shift()! : q[0]
}

const fake = {
  auth: {
    getSession: async () =>
      session === 'ok'
        ? { data: { session: { user: { id: 'me-1' } } }, error: null }
        : { data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'fetch' } },
  },
  rpc: (fn: string) => Promise.resolve(next(fn)),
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
vi.mock('../../voice/VoiceBar', () => ({
  VoiceBar: (p: { myName: string; meId: string | null }) => (
    <div data-testid="voicebar">
      call as {p.myName} ({p.meId})
    </div>
  ),
}))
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

beforeEach(() => {
  calls.length = 0
  session = 'ok'
  window.location.hash = '#chat'
  answers = {
    list_chat_overview: [ok([ROOM])],
    get_my_profile: [ok([{ first_name: 'Ada', username: 'ada1' }])],
    my_lounge_opt_in: [ok(false)],
    my_lounge_display_name: [ok('Ada')],
    mark_room_read: [ok(null)],
  }
})
afterEach(cleanup)

describe('your conversations', () => {
  it('a failed list says so with Retry, and Retry brings the rooms', async () => {
    answers.list_chat_overview = [refused, ok([ROOM])]
    render(<Chat authed />)
    await settle()
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn.t load your conversations/)
    expect(screen.queryByText('Tuesday crew')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText('Tuesday crew')).toBeTruthy()
    expect(screen.queryByText(/Couldn.t load your conversations/)).toBeNull()
  })

  it('a deep link to a room still opens it once Retry has the list', async () => {
    window.location.hash = '#chat?room=r1'
    answers.list_chat_overview = [refused, ok([ROOM])]
    render(<Chat authed />)
    await settle()
    expect(screen.queryByText('Pick a friend or a room to start reading.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText('Pick a friend or a room to start reading.')).toBeNull()
    expect(calls).toContain('mark_room_read')
  })
})

describe('the Lounge', () => {
  it('a failed opt-in read offers no Join, says so, and Retry asks again', async () => {
    answers.my_lounge_opt_in = [refused, ok(true)]
    render(<Chat authed />)
    await settle()
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull()
    expect(screen.getByText(/Couldn.t load whether you.re in the Lounge/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/whether you.re in the Lounge/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull()
  })

  it('a real "not in" still offers Join', async () => {
    render(<Chat authed />)
    await settle()
    expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy()
  })
})

describe('your name for calls', () => {
  it('a failed profile read offers no call rather than one announced as "You"', async () => {
    window.location.hash = '#chat?room=r1'
    answers.get_my_profile = [refused, ok([{ first_name: 'Ada', username: 'ada1' }])]
    render(<Chat authed />)
    await settle()
    expect(screen.queryByTestId('voicebar')).toBeNull()
    expect(screen.getByText(/Couldn.t load your name for calls/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByTestId('voicebar').textContent).toBe('call as Ada (me-1)')
  })

  it('a session read that failed on the network is the same failure, not a signed-out member', async () => {
    window.location.hash = '#chat?room=r1'
    session = 'fail'
    render(<Chat authed />)
    await settle()
    expect(screen.queryByTestId('voicebar')).toBeNull()
    expect(screen.getByText(/Couldn.t load your name for calls/)).toBeTruthy()
    session = 'ok'
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByTestId('voicebar').textContent).toBe('call as Ada (me-1)')
  })

  it('when everything answers, the call is offered under the real name', async () => {
    window.location.hash = '#chat?room=r1'
    render(<Chat authed />)
    await settle()
    expect(screen.getByTestId('voicebar').textContent).toBe('call as Ada (me-1)')
  })
})
