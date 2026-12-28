// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A press in Chat's list that is refused — Join, or opening a conversation — rendered, with the
 * same stand-ins as Chat.start.test.tsx.
 *
 * The sentence was a plain paragraph at the top of the list: not announced, out of sight when the
 * press was a screen below it, and not drawn at all while the directory's own error stood, because
 * the two came in as `ppl.err ?? listErr`. The claims: it is an alert, it is shown beside the other
 * error rather than instead of it, it is brought into view, and a second refusal is said again.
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
const BO = { username: 'bo', name: 'Bo', user_id: 'u-bo', rel: 'friend' as const }

let answers: Record<string, Answer[]> = {}
const calls: string[] = []
/** what the directory itself is saying, and who is in it */
let peopleErr: string | null = null
let peopleBusy: string | null = null
let friends: (typeof BO)[] = []

const fake = {
  auth: {
    getSession: async () => ({ data: { session: { user: { id: 'me-1' } } }, error: null }),
  },
  rpc: (fn: string) => {
    calls.push(fn)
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
    people: friends,
    online: {},
    q: '',
    setQ: () => {},
    busy: peopleBusy,
    err: peopleErr,
    found: null,
    looking: false,
    act: async () => {},
    lookUp: async () => {},
    groups: { requests: [], friends, others: [] },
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

const TOO_LONG = 'Lounge names can be up to 40 characters.'
/** every element that was scrolled into view, in order */
let shown: Element[] = []

beforeEach(() => {
  calls.length = 0
  shown = []
  peopleErr = null
  peopleBusy = null
  friends = []
  window.location.hash = '#chat'
  answers = {
    list_chat_overview: [ok([ROOM])],
    get_my_profile: [ok([{ first_name: 'Ada', username: 'ada1' }])],
    my_lounge_opt_in: [ok(false)],
    my_lounge_display_name: [ok('Moth')],
    mark_room_read: [ok(null)],
  }
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
    shown.push(this)
  })
  /* a name one character past the limit, typed at Join's prompt */
  vi.stubGlobal(
    'prompt',
    vi.fn(() => 'x'.repeat(41)),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a refused press in the list', () => {
  it('a Join that is refused says why, as an alert, and is brought into view', async () => {
    render(<Chat authed />)
    await settle()
    expect(shown).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await settle()
    const said = screen.getByText(TOO_LONG)
    expect(said.closest('[role="alert"]')).not.toBeNull()
    /* Join is under every friend and room: the sentence at the top has to come to the reader */
    expect(shown).toEqual([said])
    /* refused before anything was sent: nobody was joined under a name they did not choose */
    expect(calls).not.toContain('set_lounge_opt_in')
  })

  it('it is still said while the list is saying it could not load members', async () => {
    peopleErr = 'Could not load members'
    render(<Chat authed />)
    await settle()
    /* that one is an alert too, and is not scrolled to: it arrived with the page, not on a press */
    expect(screen.getByText('Could not load members').closest('[role="alert"]')).not.toBeNull()
    expect(shown).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await settle()
    expect(screen.getByText(TOO_LONG).closest('[role="alert"]')).not.toBeNull()
    expect(screen.getByText('Could not load members')).toBeTruthy()
  })

  it('a refused ＋ Add is brought into view too, because a press was out when it arrived', async () => {
    const view = render(<Chat authed />)
    await settle()
    /* the press goes out: busy with nothing said, as usePeople's act leaves it */
    peopleBusy = 'bo'
    view.rerender(<Chat authed />)
    await settle()
    /* and its answer comes back as the directory's own line */
    peopleBusy = null
    peopleErr = 'You already have a request out to Bo.'
    view.rerender(<Chat authed />)
    await settle()
    const said = screen.getByText('You already have a request out to Bo.')
    expect(said.closest('[role="alert"]')).not.toBeNull()
    expect(shown).toEqual([said])
  })

  it('a conversation that could not be opened says so, and says so again on the next press', async () => {
    friends = [BO]
    /* no rooms: Bo is a friend never messaged, so the press has to ask for a conversation */
    answers.list_chat_overview = [ok([])]
    answers.open_dm = [refused]
    render(<Chat authed />)
    await settle()
    const row = () => screen.getByRole('button', { name: /Bo/ })

    fireEvent.click(row())
    await settle()
    const first = screen.getByText('upstream timeout')
    expect(first.closest('[role="alert"]')).not.toBeNull()
    expect(shown).toEqual([first])

    /* the same refusal twice is the same sentence: it has to leave and come back to be heard */
    fireEvent.click(row())
    await settle()
    const second = screen.getByText('upstream timeout')
    expect(second).not.toBe(first)
    expect(shown).toEqual([first, second])
  })
})
