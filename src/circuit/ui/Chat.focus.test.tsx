// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Where the keyboard is after a press swaps Chat's panes — rendered, with the same stand-ins as
 * Chat.start.test.tsx.
 *
 * Back and Leave unmount with the thread they close, and where the panes take turns the row just
 * pressed is hidden with the list. Nothing put the focus anywhere afterwards, so it fell to
 * <body>: the next Tab started at the top of the page. The claims: opening lands on Back, Back
 * lands on the row it came from, Leave lands on the list, and nothing moves that was not pressed.
 *
 * ⚠️ happy-dom LETS ANYTHING TAKE THE FOCUS, AND READS NO STYLESHEET, so left alone it agrees with
 * two mistakes a browser would not: a <div> with no tabindex took the focus (the list, with its
 * `tabIndex` deleted, still passed), and Back is always there to take it. `focus` is stood in for
 * below with the browser's own two rules — only a control or something with a tabindex, and
 * nothing that is not drawn. Side by side, Back is `display: none` (index.css, `.cz-thread-back`).
 */

type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })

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
const LOUNGE = { ...ROOM, id: 'lg', kind: 'lounge', name: 'The Lounge', unread: 0 }
/* a friend, and the conversation with them: drawn as the friend's row, not as a room's */
const BO = { username: 'bo', name: 'Bo', user_id: 'u-bo', rel: 'friend' as const }
const DM = { ...ROOM, id: 'dm1', kind: 'dm', name: 'Bo', last_body: 'hello', peer_user_id: 'u-bo' }

/** what each rpc answers, one entry per call, the last repeating — a promise is held back */
let answers: Record<string, (Answer | Promise<Answer>)[]> = {}
/** what is typed in the list's search box, and who is in the directory */
let typed = ''
let friends: (typeof BO)[] = []

const fake = {
  auth: {
    getSession: async () => ({ data: { session: { user: { id: 'me-1' } } }, error: null }),
  },
  rpc: (fn: string) => {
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
    q: typed,
    setQ: () => {},
    busy: null,
    err: null,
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

/** an answer the test releases when it chooses */
function held() {
  let release!: (a: Answer) => void
  const p = new Promise<Answer>((r) => (release = r))
  return { p, release }
}

/** a press as a keyboard makes one: the control has the focus, then it is activated */
function press(el: HTMLElement) {
  el.focus()
  expect(document.activeElement).toBe(el)
  fireEvent.click(el)
}

const crewRow = () => screen.getByRole('button', { name: /Tuesday crew/ })
const loungeRow = () => screen.getByRole('button', { name: /The Lounge/ })
const backButton = () => screen.getByRole('button', { name: 'Back to messages' })
const theList = () => screen.getByRole('group', { name: 'Messages' })
const openThread = () => document.querySelector('.cz-thread-head .cz-thread-name')?.textContent

/** both panes showing, which is where Back is not drawn */
let sideBySide = false
/** what a browser lets take the focus, of what is on this screen */
const takesFocus = (el: HTMLElement) =>
  !(sideBySide && el.classList.contains('cz-thread-back')) &&
  (el.hasAttribute('tabindex') ||
    (el.matches('button, input, a[href]') && !(el as HTMLButtonElement).disabled))

beforeEach(() => {
  sideBySide = false
  const focus = HTMLElement.prototype.focus
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
    this: HTMLElement,
    options?: FocusOptions,
  ) {
    if (takesFocus(this)) focus.call(this, options)
  })
  typed = ''
  friends = []
  window.location.hash = '#chat'
  answers = {
    list_chat_overview: [ok([ROOM, LOUNGE])],
    get_my_profile: [ok([{ first_name: 'Ada', username: 'ada1' }])],
    my_lounge_opt_in: [ok(true)],
    my_lounge_display_name: [ok('Moth')],
    my_lounge_presence_id: [ok('pid-1')],
    mark_room_read: [ok(null)],
    set_lounge_opt_in: [ok(null)],
  }
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('the focus, where the panes take turns', () => {
  it('opening a conversation puts you on Back, and Back puts you on the row you came from', async () => {
    render(<Chat authed />)
    await settle()
    press(crewRow())
    await settle()
    expect(openThread()).toBe('Tuesday crew')
    expect(document.activeElement).toBe(backButton())

    press(backButton())
    await settle()
    expect(openThread()).toBeUndefined()
    expect(document.activeElement).toBe(crewRow())
  })

  it('Back from a friend’s conversation puts you on that friend’s row', async () => {
    friends = [BO]
    answers.list_chat_overview = [ok([DM])]
    render(<Chat authed />)
    await settle()
    const boRow = () => screen.getByRole('button', { name: /Bo/ })
    press(boRow())
    await settle()
    expect(openThread()).toBe('Bo')
    expect(document.activeElement).toBe(backButton())

    press(backButton())
    await settle()
    expect(document.activeElement).toBe(boRow())
  })

  it('leaving the Lounge puts you on the list, and you are still there once its row has gone', async () => {
    /* ⚠️ the list read after leaving is HELD: the thread closes a round trip before the Lounge's
       row goes, and answered at once the two land as one commit — which is how aiming at that
       row passed here and would have dropped the focus on the site */
    const after = held()
    answers.list_chat_overview = [ok([ROOM, LOUNGE]), after.p]
    render(<Chat authed />)
    await settle()
    press(loungeRow())
    await settle()
    press(screen.getByRole('button', { name: 'Leave' }))
    await settle()
    expect(openThread()).toBeUndefined()
    /* the row is still drawn, and is not where you were put */
    expect(loungeRow()).toBeTruthy()
    expect(document.activeElement).toBe(theList())

    after.release(ok([ROOM]))
    await settle()
    expect(screen.queryByRole('button', { name: /The Lounge/ })).toBeNull()
    expect(document.activeElement).toBe(theList())
  })

  it('a Leave that answers late does not take the focus from the search box', async () => {
    /* Leave asks first, and Back is live while it is out: the answer lands on somebody who has
       already gone back and started looking for a friend */
    const leaving = held()
    answers.set_lounge_opt_in = [leaving.p]
    render(<Chat authed />)
    await settle()
    press(loungeRow())
    await settle()
    press(screen.getByRole('button', { name: 'Leave' }))
    await settle()
    press(backButton())
    await settle()
    const search = screen.getByLabelText('Search friends and conversations')
    search.focus()
    expect(document.activeElement).toBe(search)

    leaving.release(ok(null))
    await settle()
    expect(document.activeElement).toBe(search)
  })

  it('Back from a conversation the search is hiding puts you on the list', async () => {
    /* opened by a link, with a search typed that its row does not match */
    typed = 'zzz'
    window.location.hash = '#chat?room=r1'
    render(<Chat authed />)
    await settle()
    expect(openThread()).toBe('Tuesday crew')
    expect(screen.queryByRole('button', { name: /Tuesday crew/ })).toBeNull()
    /* ⚠️ and arriving by a link moved nothing: nobody pressed anything here */
    expect(document.activeElement).toBe(document.body)

    press(backButton())
    await settle()
    expect(document.activeElement).toBe(theList())
  })
})

describe('the focus, with both panes showing', () => {
  it('the row you pressed keeps it', async () => {
    sideBySide = true
    render(<Chat authed />)
    await settle()
    press(crewRow())
    await settle()
    expect(openThread()).toBe('Tuesday crew')
    expect(document.activeElement).toBe(crewRow())
  })

  it('Open the Lounge goes with the empty pane, and hands it to the Lounge’s row', async () => {
    sideBySide = true
    render(<Chat authed />)
    await settle()
    press(screen.getByRole('button', { name: 'Open the Lounge' }))
    await settle()
    expect(openThread()).toBe('The Lounge')
    expect(document.activeElement).toBe(loungeRow())
  })
})
