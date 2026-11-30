// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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

/** what each rpc answers, one entry per call, the last repeating — a promise is held back */
let answers: Record<string, (Answer | Promise<Answer>)[]> = {}
let session: 'ok' | 'fail' = 'ok'
const calls: string[] = []

function next(fn: string): Answer | Promise<Answer> {
  calls.push(fn)
  const q = answers[fn] ?? [ok(null)]
  return q.length > 1 ? q.shift()! : q[0]
}

/** an answer the test releases when it chooses */
function held() {
  let release!: (a: Answer) => void
  const p = new Promise<Answer>((r) => (release = r))
  return { p, release }
}

/** a message landing somewhere you can see — what chat:overview's handler is told */
let bump: () => void = () => {}
/** the id usePeople was last handed, which is what presence subscribes on */
let presenceId: string | null | undefined
const BO = { username: 'bo', name: 'Bo', user_id: 'u-bo', rel: 'friend' as const }
let friends: (typeof BO)[] = []

const fake = {
  auth: {
    getSession: async () =>
      session === 'ok'
        ? { data: { session: { user: { id: 'me-1' } } }, error: null }
        : { data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'fetch' } },
  },
  rpc: (fn: string) => Promise.resolve(next(fn)),
  channel: (topic: string) => {
    const ch = {
      on: (_e: string, _f: unknown, cb: () => void) => {
        if (topic === 'chat:overview') bump = cb
        return ch
      },
      subscribe: () => ch,
    }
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
  usePeople: (_authed: boolean, meId: string | null) => {
    presenceId = meId
    return {
      people: friends,
      online: {},
      q: '',
      setQ: () => {},
      busy: null,
      err: null,
      found: null,
      looking: false,
      act: async () => {},
      lookUp: async () => {},
      groups: { requests: [], friends, others: [] },
    }
  },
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
  friends = []
  presenceId = undefined
  bump = () => {}
  window.location.hash = '#chat'
  answers = {
    list_chat_overview: [ok([ROOM])],
    get_my_profile: [ok([{ first_name: 'Ada', username: 'ada1' }])],
    my_lounge_opt_in: [ok(false)],
    my_lounge_display_name: [ok('Ada')],
    mark_room_read: [ok(null)],
    open_dm: [ok('r2')],
  }
})

const DM = { ...ROOM, id: 'r2', kind: 'dm', name: 'Bo', peer_user_id: 'u-bo', last_body: null }
/** the name in the open thread's head — a circuit's name, or the friend a DM is with */
const openThread = () => document.querySelector('.cz-thread-head .cz-thread-name')?.textContent
const friendButton = () => screen.getByText('Bo', { selector: '.cz-conv-name' }).closest('button')!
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
    const notice = screen.getByText(/Couldn.t load your name for calls/)
    session = 'ok'
    /* the thread's own Retry — the list has one too, for who is online */
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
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

describe('found in review', () => {
  /* ⚠️ the id and the name were one read, so a failed NAME took presence with it: every friend
     drawn offline, and nothing said in the list */
  it('a failed name read leaves presence on — it waits on the session alone', async () => {
    answers.get_my_profile = [refused]
    render(<Chat authed />)
    await settle()
    expect(presenceId).toBe('me-1')
  })

  it('a failed session read says so in the list, where presence is drawn', async () => {
    session = 'fail'
    render(<Chat authed />)
    await settle()
    expect(presenceId).toBeNull()
    expect(screen.getByText(/Couldn.t load who.s online/)).toBeTruthy()
    session = 'ok'
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(presenceId).toBe('me-1')
    expect(screen.queryByText(/who.s online/)).toBeNull()
  })

  /* newest-wins was by REQUEST: a bump's read sent after the opening one made the opening
     answer stale, and when the bump's own read then failed the screen said it could not load a
     list it had been handed */
  it('a good list is kept when a later refresh fails first', async () => {
    const first = held()
    answers.list_chat_overview = [first.p, refused]
    render(<Chat authed />)
    await settle()
    bump()
    await settle()
    first.release(ok([ROOM]))
    await settle()
    expect(screen.getByText('Tuesday crew')).toBeTruthy()
    expect(screen.queryByText(/Couldn.t load your conversations/)).toBeNull()
  })

  it('an older list landing after a newer one does not put the old one back', async () => {
    const first = held()
    answers.list_chat_overview = [first.p, ok([ROOM, DM])]
    render(<Chat authed />)
    await settle()
    bump()
    await settle()
    first.release(ok([ROOM]))
    await settle()
    expect(calls.filter((c) => c === 'list_chat_overview')).toHaveLength(2)
    /* the DM is only in the newer list, and it is still there */
    expect(screen.getByText('Bo')).toBeTruthy()
  })

  it('opening a friend after a failed list opens their room and clears the failure', async () => {
    friends = [BO]
    answers.list_chat_overview = [refused, ok([ROOM, DM])]
    render(<Chat authed />)
    await settle()
    fireEvent.click(friendButton())
    await settle()
    expect(openThread()).toBe('Bo')
    expect(screen.queryByText(/Couldn.t load your conversations/)).toBeNull()
  })

  it('a ?room= link does not take you away from a room you opened yourself', async () => {
    window.location.hash = '#chat?room=r1'
    friends = [BO]
    /* the opening list fails, opening Bo's room reads a list that fails too, and Retry's works */
    answers.list_chat_overview = [refused, refused, ok([ROOM, DM])]
    render(<Chat authed />)
    await settle()
    fireEvent.click(friendButton())
    await settle()
    expect(openThread()).toBe('Bo')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(openThread()).toBe('Bo')
  })

  it('opening a friend whose list read fails does not put back the list from before you tapped', async () => {
    friends = [BO]
    const theirs = held()
    answers.list_chat_overview = [refused, theirs.p, ok([ROOM, DM])]
    render(<Chat authed />)
    await settle()
    fireEvent.click(friendButton()) // its list read is held
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })) // lands [ROOM, DM]
    await settle()
    theirs.release(refused)
    await settle()
    expect(screen.getByText('Tuesday crew')).toBeTruthy()
  })
})
