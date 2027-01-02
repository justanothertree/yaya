// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A profile page as a member sees it when one of its reads fails — rendered, not reasoned about.
 * Every case is a read that used to take `data` and draw the failure as an answer: "Nothing to
 * show yet", "0 trophies", no People card, an empty page, a friend button that kept its old
 * standing (docs/2026-11-27-supabase-failure-audit.md, Profile.tsx). The children that are not
 * about these reads are stand-ins; ProfileBlocksView is the real one, because it is where the
 * answers are drawn, and so is the call card wherever a test asks for it (`realCall`).
 */

type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

const BLOCKS = [
  { id: 'a', block_type: 'activity', size: 'half', config: {}, visibility: 'friends' },
  { id: 's', block_type: 'stats', size: 'half', config: {}, visibility: 'friends' },
  { id: 't', block_type: 'trophies', size: 'half', config: {}, visibility: 'friends' },
]
/* every field ProfileData declares, so the page renders as it would for a real member */
const BO_FIELDS = () => ({
  username: 'bo',
  first_name: 'Bo',
  member_since: '2026-01-01T00:00:00Z',
  is_me: false,
  friend_status: null,
  shared_circuits: [],
  movies_rated: 0,
  snake_best: null,
  viewer_snake_best: null,
  activity_visibility: 'friends',
  look: null,
})
const BO = BO_FIELDS()

/** what each rpc answers, one entry per call, the last repeating — a promise is held back */
let answers: Record<string, (Answer | Promise<Answer>)[]> = {}
const calls: string[] = []
/** every rpc with what it was asked about — the queue above answers by order, not by name */
const asked: { fn: string; args?: Record<string, unknown> }[] = []
function next(fn: string): Answer | Promise<Answer> {
  calls.push(fn)
  const q = answers[fn] ?? [ok([])]
  return q.length > 1 ? q.shift()! : q[0]
}

/** whose session the page reads — a test signs somebody else in by changing it */
let sessionUid = 'me-1'
/** whose session useMyCeiling sees in storage; null (nobody) unless a test says otherwise */
let peek: string | null = null
/** the signed-in account's accepted friends, as the Certain chooser reads them; none unless set */
let roster: { friends: { username: string; name: string; status: string }[]; circles: [] } | null =
  null

const fake = {
  auth: {
    getSession: async () => ({ data: { session: { user: { id: sessionUid } } }, error: null }),
    /* the Seen-by row listens for the account changing (useMyCeiling); nothing here changes it */
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  },
  rpc: (fn: string, args?: Record<string, unknown>) => {
    asked.push({ fn, args })
    return Promise.resolve(next(fn))
  },
  channel: () => {
    const ch = { on: () => ch, subscribe: () => ch }
    return ch
  },
  removeChannel: () => Promise.resolve(),
}

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => fake,
  getSupabaseClientOrNull: () => fake,
}))
vi.mock('../finance/auth', async (actual) => ({
  ...(await actual<typeof import('../finance/auth')>()),
  peekPersistedUserId: () => peek,
}))
vi.mock('../dev/previewMember', () => ({
  previewMember: false,
  PREVIEW_ME: { id: 'x', name: 'x' },
  PREVIEW_PROFILES: {},
  /* the Account window's switch, rendered beside the page in the publishing tests */
  PREVIEW_GROUPS: [],
  previewMyBlocks: () => [],
}))
vi.mock('../profile/SiteBackdrop', () => ({ SiteBackdrop: () => null }))
/**
 * The call card draws nothing unless a test asks for the real one: it makes reads of its own, and
 * a test about something else should not have to answer them. The voice session is a stand-in, as
 * in ProfileCall.reads.test.tsx.
 */
let realCall = false
vi.mock('../voice/ProfileCall', async (actual) => {
  const { ProfileCall } = await actual<typeof import('../voice/ProfileCall')>()
  const { createElement } = await import('react')
  return {
    ProfileCall: (props: Parameters<typeof ProfileCall>[0]) =>
      realCall ? createElement(ProfileCall, props) : null,
  }
})
vi.mock('../voice/voiceSession', () => ({
  voiceSession: { join: () => Promise.resolve(), leave() {} },
}))
vi.mock('../voice/useVoiceSession', () => ({
  useVoiceSession: () => ({ inCall: false, joining: false, roomId: null }),
}))
vi.mock('../lab/matches/ProfileChallenge', () => ({
  ProfileChallenge: () => null,
  ProfileChallengeButton: () => null,
}))
/** what the friends list says — a stand-in, because CertainChooser.reads.test.tsx asks the real one */
type RosterSays = { state: 'loading' | 'ok' | 'failed'; data?: unknown }
let rosterSays: RosterSays = { state: 'loading' }
const rosterRetry = vi.fn()
/* a test sets `roster` for an answered list, or `rosterSays` for loading and failure */
/** renders that read the roster — every one is a listener, and a listener re-reads on each return */
let rosterReads = 0
vi.mock('../components/friendRoster', () => ({
  useFriendRoster: () => {
    rosterReads++
    return {
      ...(roster ? { state: 'ok' as const, data: roster } : rosterSays),
      retry: rosterRetry,
      retrying: false,
    }
  },
}))
/** what the page writer tells its subscribers — the test says it through this */
let writerSays: (e: { type: string; name: string; page: unknown }) => void = () => {}
vi.mock('../profile/pageWriterLive', () => ({
  writerFor: () => ({
    known: () => null,
    peekOrphan: () => null,
    subscribe: (fn: typeof writerSays) => {
      writerSays = fn
      return () => {}
    },
    load: async () => ({ page: BLOCKS, rev: 1 }),
    /* what the editor asks of it — attached, idle, nothing to save */
    attach: () => 1,
    statusOf: () => ({ kind: 'idle' }),
    release: () => {},
    stage: () => {},
    unstage: () => {},
    discard: () => {},
    flushNow: async () => {},
  }),
}))

const { Profile } = await import('./Profile')
const { ratingsChanged } = await import('../profile/profileReads')

/** an answer the test releases when it chooses */
function held() {
  let release!: (a: Answer) => void
  const p = new Promise<Answer>((r) => (release = r))
  return { p, release }
}
/** walk to another page the way a link does: the hash changes under a mounted page */
const walkTo = (u: string) => {
  window.location.hash = u === 'demo' ? '#profile?demo=1' : '#profile?u=' + u
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}
const CY = { ...BO_FIELDS(), username: 'cy', first_name: 'Cy' }
const SNAKE = { kind: 'snake_score', at: '2026-11-01T00:00:00Z', detail: null, score: 4242 }

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

beforeEach(() => {
  calls.length = 0
  asked.length = 0
  rosterSays = { state: 'loading' }
  rosterRetry.mockClear()
  rosterReads = 0
  sessionUid = 'me-1'
  peek = null
  roster = null
  realCall = false
  writerSays = () => {}
  /* open your own page in the read view unless a test says otherwise */
  localStorage.setItem('profile_open_in_edit_v1', 'view')
  window.location.hash = '#profile?u=bo'
  answers = {
    get_member_profile: [ok(BO)],
    get_profile_blocks: [ok(BLOCKS)],
    get_member_activity: [ok([])],
    get_member_trophies: [ok([])],
    list_achievements: [ok([])],
    list_member_directory: [ok([{ username: 'cy', name: 'Cy', is_friend: true }])],
    get_public_profile: [ok({ ...BO, blocks: BLOCKS })],
    get_public_activity: [ok([])],
    request_friend: [ok(null)],
  }
})
afterEach(cleanup)

/** the card a block heading sits in */
const card = (heading: RegExp) => screen.getByText(heading, { selector: 'h3' }).closest('.card')!

describe('a page whose reads all answered', () => {
  it('says plainly that there is nothing yet', async () => {
    render(<Profile authed />)
    await settle()
    expect(screen.getByText('Nothing to show yet.')).toBeTruthy()
    expect(screen.getByText('0 trophies')).toBeTruthy()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
  })
})

describe('a page whose reads failed', () => {
  it('activity: said, never "Nothing to show yet", and Retry asks again', async () => {
    answers.get_member_activity = [refused, ok([])]
    render(<Profile authed />)
    await settle()
    const box = card(/Activity/)
    expect(within(box as HTMLElement).queryByText('Nothing to show yet.')).toBeNull()
    fireEvent.click(within(box as HTMLElement).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText('Nothing to show yet.')).toBeTruthy()
    expect(screen.queryByText(/Couldn.t load activity/)).toBeNull()
  })

  it('trophies: said in both places that count them, never "0 trophies"', async () => {
    answers.get_member_trophies = [refused]
    render(<Profile authed />)
    await settle()
    expect(screen.queryByText('0 trophies')).toBeNull()
    expect(screen.getAllByText(/Couldn.t load trophies/)).toHaveLength(2)
  })

  it('the People list: said where the card was left out, and Retry brings it', async () => {
    answers.list_member_directory = [refused, ok([{ username: 'cy', name: 'Cy', is_friend: true }])]
    render(<Profile authed />)
    await settle()
    expect(screen.getByText(/Couldn.t load the people list/)).toBeTruthy()
    fireEvent.click(within(card(/People/) as HTMLElement).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/the people list/)).toBeNull()
    expect(screen.getByText('Cy')).toBeTruthy()
  })

  it('the page itself: said, never an empty page', async () => {
    answers.get_profile_blocks = [refused, ok(BLOCKS)]
    render(<Profile authed />)
    await settle()
    expect(screen.getByText(/Couldn.t load Bo.s page/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/Bo.s page/)).toBeNull()
    expect(screen.getByText('Nothing to show yet.')).toBeTruthy()
  })
})

describe('a friend action', () => {
  it('a refresh that fails after it is said, and Retry shows the new standing', async () => {
    answers.get_member_profile = [ok(BO), refused, ok({ ...BO, friend_status: 'pending_out' })]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    expect(screen.getByText(/Couldn.t load where you stand with Bo/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy()
    expect(screen.queryByText(/where you stand/)).toBeNull()
  })

  it('a refusal is said, not dropped', async () => {
    answers.request_friend = [{ data: null, error: { message: 'You cannot add yourself.' } }]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    expect(screen.getByText('You cannot add yourself.')).toBeTruthy()
  })
})

/**
 * "Remove friend" ended a friendship in one tap, beside 💬 Message under a thumb, and putting it
 * back takes a request and their yes (decided 4 Dec 2026: it asks first). What is asked here is
 * what the server is sent: nothing until the Remove inside the question, and then the person it
 * named.
 */
describe('Remove friend', () => {
  const FRIEND = { ...BO_FIELDS(), friend_status: 'friends' }
  const opener = () => screen.getByRole('button', { name: 'Remove friend…' })
  const question = () => screen.queryByRole('group', { name: 'Remove Bo as a friend?' })
  /** every friendship write the page has sent, of any kind */
  const friendWrites = () =>
    asked.filter((a) => /^(remove_friend|request_friend|respond_friend)$/.test(a.fn))

  it('asks first, naming who, and sends nothing', async () => {
    answers.get_member_profile = [ok(FRIEND)]
    render(<Profile authed />)
    await settle()
    expect(question()).toBeNull()
    fireEvent.click(opener())
    await settle()
    expect(friendWrites()).toEqual([])
    expect(within(question()!).getByText('Remove Bo as a friend?')).toBeTruthy()
    expect(opener().getAttribute('aria-expanded')).toBe('true')
  })

  it('Stay friends leaves everything as it was, and hands focus back', async () => {
    answers.get_member_profile = [ok(FRIEND)]
    render(<Profile authed />)
    await settle()
    fireEvent.click(opener())
    await settle()
    fireEvent.click(within(question()!).getByRole('button', { name: 'Stay friends' }))
    await settle()
    expect(question()).toBeNull()
    expect(friendWrites()).toEqual([])
    /* still friends: the same buttons, the question shut, and the keyboard where it was */
    expect(screen.getByRole('button', { name: '💬 Message' })).toBeTruthy()
    expect(opener().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(opener())
  })

  it('Remove sends it for the person it named, and the page shows where that left you', async () => {
    answers.get_member_profile = [ok(FRIEND), ok({ ...FRIEND, friend_status: null })]
    answers.remove_friend = [ok(null)]
    render(<Profile authed />)
    await settle()
    fireEvent.click(opener())
    await settle()
    fireEvent.click(within(question()!).getByRole('button', { name: 'Remove' }))
    await settle()
    expect(friendWrites()).toEqual([{ fn: 'remove_friend', args: { p_username: 'bo' } }])
    expect(question()).toBeNull()
    expect(screen.getByRole('button', { name: /Add friend/ })).toBeTruthy()
  })

  it('a question opened on one friend’s page is not open on the next', async () => {
    answers.get_member_profile = [ok(FRIEND), ok({ ...CY, friend_status: 'friends' })]
    render(<Profile authed />)
    await settle()
    fireEvent.click(opener())
    await settle()
    walkTo('cy')
    await settle()
    expect(screen.getAllByText('Cy').length).toBeGreaterThan(0)
    expect(screen.queryByRole('group', { name: /as a friend\?$/ })).toBeNull()
    expect(opener().getAttribute('aria-expanded')).toBe('false')
  })
})

describe('a published page, seen signed out', () => {
  it('a failed feed is said, never "Nothing public here"', async () => {
    answers.get_public_activity = [refused, ok([])]
    render(<Profile authed={false} />)
    await settle()
    expect(screen.queryByText(/Nothing public here/)).toBeNull()
    expect(screen.getByText(/Couldn.t load activity/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText(/Nothing public here/)).toBeTruthy()
  })
})

describe('an answer for a page you have walked away from', () => {
  it('a friend action’s refresh does not put Bo back on Cy’s page', async () => {
    const refresh = held()
    answers.get_member_profile = [ok(BO), refresh.p, ok(CY)]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    walkTo('cy')
    await settle()
    refresh.release(ok({ ...BO, friend_status: 'pending_out' }))
    await settle()
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull()
    expect(screen.getAllByText('Cy').length).toBeGreaterThan(0)
  })

  /* the next page's own feed read would supersede it — but only once that page has loaded, and
     until then its blocks would be drawn with the last page's feed */
  it('a published page’s feed does not land on the next published page', async () => {
    const boFeed = held()
    const cyPage = held()
    const cyFeed = held()
    answers.get_public_profile = [ok({ ...BO, blocks: BLOCKS }), cyPage.p]
    answers.get_public_activity = [boFeed.p, cyFeed.p]
    render(<Profile authed={false} />)
    await settle()
    walkTo('cy')
    await settle()
    boFeed.release(ok([SNAKE])) // lands while Cy's page is still loading
    await settle()
    cyPage.release(ok({ ...CY, blocks: BLOCKS })) // Cy's page draws; its own feed is still out
    await settle()
    expect(screen.queryByText(/4242/)).toBeNull()
    cyFeed.release(ok([]))
    await settle()
    expect(screen.getByText(/Nothing public here/)).toBeTruthy()
  })
})

describe('found in review', () => {
  const ME = { ...BO_FIELDS(), is_me: true }

  /* ⚠️ the flags were cleared only by effects that return early with no member in the address —
     and the demo has none, so the last page's failure was drawn over the demo with a dead Retry */
  it('walking to the demo leaves the last page’s failures behind', async () => {
    answers.get_profile_blocks = [refused]
    answers.get_demo_profile = [ok({ ...CY, blocks: BLOCKS })]
    answers.request_friend = [{ data: null, error: { message: 'Not now.' } }]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    expect(screen.getByText(/Couldn.t load Bo.s page/)).toBeTruthy()
    expect(screen.getByText('Not now.')).toBeTruthy()
    walkTo('demo')
    await settle()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
    expect(screen.queryByText('Not now.')).toBeNull()
  })

  /* the writer is a second way the page arrives, and it never cleared the failure */
  it('a page the writer delivers clears "Couldn’t load your page"', async () => {
    answers.get_member_profile = [ok(ME)]
    answers.get_profile_blocks = [refused]
    render(<Profile authed />)
    await settle()
    expect(screen.getByText(/Couldn.t load your page/)).toBeTruthy()
    await act(async () => writerSays({ type: 'written', name: 'bo', page: BLOCKS }))
    await settle()
    expect(screen.queryByText(/Couldn.t load your page/)).toBeNull()
    expect(screen.getByText('Nothing to show yet.')).toBeTruthy()
  })

  /* clearing the flag at the start of a Retry drew the page as empty while the read was out */
  it('the page is not drawn empty while its Retry is out', async () => {
    const again = held()
    answers.get_profile_blocks = [refused, again.p]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText(/Couldn.t load Bo.s page/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Retrying…' })).toBeTruthy()
    again.release(ok(BLOCKS))
    await settle()
    expect(screen.queryByText(/Bo.s page/)).toBeNull()
  })

  it('a refusal for a page you have left is not said on the next one', async () => {
    const asked = held()
    answers.get_member_profile = [ok(BO), ok(CY)]
    answers.request_friend = [asked.p]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    walkTo('cy')
    await settle()
    asked.release({ data: null, error: { message: 'Not now.' } })
    await settle()
    expect(screen.queryByText('Not now.')).toBeNull()
  })

  /* a second tap of Accept, while the first was out, was refused and drew a false alert under
     "✓ Friends" — the buttons wait for the action they started */
  it('the friend buttons wait while an action is out', async () => {
    const asked = held()
    answers.request_friend = [asked.p]
    render(<Profile authed />)
    await settle()
    const add = screen.getByRole('button', { name: /Add friend/ }) as HTMLButtonElement
    fireEvent.click(add)
    await settle()
    expect(add.disabled).toBe(true)
    asked.release(ok(null))
    await settle()
  })

  /* the editor's canvas takes every click to select a block, so a Retry drawn inside a preview
     could never be pressed — the previews say it, and the one Retry sits above the editor */
  it('in the editor, the failure is said in the previews and retried above them', async () => {
    localStorage.setItem('profile_open_in_edit_v1', 'edit')
    answers.get_member_profile = [ok(ME)]
    answers.get_member_activity = [refused, ok([])]
    render(<Profile authed />)
    await settle()
    await settle()
    const retries = screen.getAllByRole('button', { name: 'Retry' })
    expect(retries).toHaveLength(1)
    expect(screen.getAllByText(/Couldn.t load activity/).length).toBeGreaterThan(1)
    fireEvent.click(retries[0])
    await settle()
    expect(screen.queryByText(/Couldn.t load activity/)).toBeNull()
  })
})

describe('found in the second review', () => {
  /* the Retry in flight belonged to the last page, and its "Retrying…" was drawn — disabled — on
     the next page's failure, which nobody had retried */
  it('a Retry still out on one page does not leave the next page’s Retry disabled', async () => {
    const boAgain = held()
    const cyTrophies = held() // Cy's reads are not all back: its own run has not finished
    answers.get_member_profile = [ok(BO), ok(CY)]
    answers.get_member_trophies = [refused, boAgain.p, cyTrophies.p]
    answers.get_member_activity = [ok([]), ok([]), refused]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0])
    await settle()
    walkTo('cy')
    await settle()
    const box = card(/Activity/) as HTMLElement
    const retry = within(box).getByRole('button', { name: 'Retry' }) as HTMLButtonElement
    expect(retry.disabled).toBe(false)
    boAgain.release(ok([]))
    cyTrophies.release(ok([]))
    await settle()
  })

  /* the buttons wait for the action THEY started — one still out on Bo's page is not Cy's */
  it('an action still out on one page does not hold the next page’s buttons', async () => {
    const asked = held()
    answers.get_member_profile = [ok(BO), ok(CY)]
    answers.request_friend = [asked.p, ok(null)]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    walkTo('cy')
    await settle()
    const add = screen.getByRole('button', { name: /Add friend/ }) as HTMLButtonElement
    expect(add.disabled).toBe(false)
    asked.release(ok(null))
    await settle()
  })
})

describe('found in the third review', () => {
  /* a refresh for a page you have left cleared the "Retrying…" of the page you are on before it
     checked whose answer it was — so B's Retry came back while B's own read was still out */
  it('a late refresh for the last page does not clear this page’s Retrying…', async () => {
    const aRefresh = held()
    const bAgain = held()
    answers.get_member_profile = [ok(BO), aRefresh.p, ok(CY), refused, bAgain.p]
    answers.request_friend = [ok(null)]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ })) // Bo's refresh is held
    await settle()
    walkTo('cy')
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ })) // Cy's refresh fails
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })) // and its Retry is held
    await settle()
    expect(screen.getByRole('button', { name: 'Retrying…' })).toBeTruthy()
    aRefresh.release(ok({ ...BO, friend_status: 'pending_out' }))
    await settle()
    expect(screen.getByRole('button', { name: 'Retrying…' })).toBeTruthy()
    bAgain.release(ok({ ...CY, friend_status: 'pending_out' }))
    await settle()
  })
})

describe('found in the fourth review', () => {
  /* "the page you are on" was the check, and a page can be visited twice — a refresh from the
     first visit, failing late, laid a failure over the second visit's good read */
  it('a refresh from an earlier visit to this page is not said on this one', async () => {
    const first = held()
    answers.get_member_profile = [
      ok(BO),
      first.p,
      ok(CY),
      ok({ ...BO, friend_status: 'pending_out' }),
    ]
    answers.request_friend = [ok(null)]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ })) // its refresh is held
    await settle()
    walkTo('cy')
    await settle()
    walkTo('bo')
    await settle()
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy()
    first.release(refused)
    await settle()
    expect(screen.queryByText(/where you stand/)).toBeNull()
  })

  /* one slot remembered one page: an action started on Cy forgot that Bo's was still out */
  it('an action still out on a page you return to still holds its buttons', async () => {
    const onBo = held()
    answers.get_member_profile = [ok(BO), ok(CY), ok(CY), ok(BO)]
    answers.request_friend = [onBo.p, ok(null)]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ })) // out on Bo
    await settle()
    walkTo('cy')
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ })) // starts and lands on Cy
    await settle()
    walkTo('bo')
    await settle()
    const add = screen.getByRole('button', { name: /Add friend/ }) as HTMLButtonElement
    expect(add.disabled).toBe(true)
    onBo.release(ok(null))
    await settle()
  })
})

describe('found in the fifth review', () => {
  /* the visit check dropped the action's answer on a later visit to the same page — and with it
     the refresh, so the buttons came back over a standing read before the action landed */
  it('an action landing on a later visit to its page reads the standing again', async () => {
    const asked = held()
    answers.get_member_profile = [
      ok(BO),
      ok(CY),
      ok(BO), // the return visit's read, sent before the request landed
      ok({ ...BO, friend_status: 'pending_out' }),
    ]
    answers.request_friend = [asked.p]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    walkTo('cy')
    await settle()
    walkTo('bo')
    await settle()
    asked.release(ok(null))
    await settle()
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy()
  })

  /* a Retry and an action's refresh on one visit had no order: an older answer could land last
     and put back a standing the action had just changed */
  it('an older refresh landing last does not put back the standing before an action', async () => {
    const retried = held()
    answers.get_member_profile = [
      ok(BO),
      refused, // the first action's refresh fails
      retried.p, // Retry, held
      ok({ ...BO, friend_status: 'pending_out' }), // the second action's refresh
    ]
    answers.request_friend = [ok(null), ok(null)]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy()
    retried.release(ok(BO)) // older: from before the second action
    await settle()
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy()
  })

  /* the demo hard-codes "no friendship", so its Add friend could only ever fail — and now that a
     refusal is said, it said "no such member" about a real member */
  it('the demo offers no friend actions', async () => {
    window.location.hash = '#profile?demo=1'
    answers.get_demo_profile = [ok({ ...CY, blocks: BLOCKS })]
    render(<Profile authed />)
    await settle()
    expect(screen.getByText('Nothing to show yet.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Add friend/ })).toBeNull()
  })
})

describe('found in the sixth review', () => {
  /* a late action's re-read ran after a sign-out: asked as nobody it could only fail, and a
     signed-out visitor was shown a member's notice with a Retry that could never work */
  it('an action landing after a sign-out says nothing to the signed-out visitor', async () => {
    const asked = held()
    answers.get_member_profile = [ok(BO), refused]
    answers.request_friend = [asked.p]
    const view = render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    view.rerender(<Profile authed={false} />) // signed out, still on Bo's published page
    await settle()
    const asking = calls.length
    asked.release(ok(null))
    await settle()
    /* nothing members-only is asked as nobody, so there is no failure to say */
    expect(calls.slice(asking)).not.toContain('get_member_profile')
    expect(screen.queryByText(/where you stand/)).toBeNull()
  })

  /* the demo guard asked the demo FLAG, which a pinned window reads from the hash when it opens —
     so a window pinned to a real member, opened from the demo, lost its friend buttons */
  it('a window pinned to a member offers friend actions, whatever the address says', async () => {
    window.location.hash = '#profile?demo=1'
    answers.get_demo_profile = [held().p] // the demo's own read never lands here
    render(<Profile authed username="bo" />)
    await settle()
    expect(screen.getByRole('button', { name: /Add friend/ })).toBeTruthy()
  })
})

describe('found in the seventh review', () => {
  /* the queue answers by order and ignores the name, so a re-read of the WRONG page answered with
     the right page's profile and nothing could see it — asked here by what was asked for */
  it('an action landing on another page’s visit does not re-read its own page there', async () => {
    const out = held()
    answers.get_member_profile = [ok(BO), ok(CY)]
    answers.request_friend = [out.p]
    render(<Profile authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Add friend/ }))
    await settle()
    walkTo('cy')
    await settle()
    const from = asked.length
    out.release(ok(null))
    await settle()
    const reads = asked.slice(from).filter((a) => a.fn === 'get_member_profile')
    expect(reads.map((a) => a.args?.p_username)).not.toContain('bo')
  })
})

/**
 * "Seen by → Certain friends" asks which friend to look through the eyes of, from the same list
 * the chooser uses. A failed list left one option, "a friend on no list", and said nothing — the
 * row read as an account with no friends (Supabase failure audit, friendRoster.ts:66).
 */
describe('the "Seen by" friend picker', () => {
  const ME = { ...BO_FIELDS(), is_me: true }
  const seenAsCertain = async () => {
    /* the row offers levels only up to the account's own ceiling, which useMyCeiling caches in
       module state — so a fresh page and an answered ceiling, as 'your own page’s audience' does */
    vi.resetModules()
    const { Profile: Fresh } = await import('./Profile')
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_member_profile = [ok(ME)]
    render(<Fresh authed />)
    await settle()
    const row = screen.getByRole('group', { name: 'Preview this page as' })
    fireEvent.click(within(row).getByRole('button', { name: 'Certain friends' }))
    return row
  }

  it('says a friends list that failed, with Retry, beside the one friend it can still offer', async () => {
    rosterSays = { state: 'failed' }
    const row = await seenAsCertain()
    const notice = within(row).getByText(/Couldn.t load your friends/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    expect(rosterRetry).toHaveBeenCalledTimes(1)
    /* a friend on no list needs no list to preview, so it stays */
    expect(within(row).getByRole('option', { name: 'a friend on no list' })).toBeTruthy()
  })

  it('offers each friend once the list has answered, and says nothing about failing', async () => {
    rosterSays = {
      state: 'ok',
      data: { friends: [{ username: 'quill', name: 'Quill', status: 'accepted' }], circles: [] },
    }
    const row = await seenAsCertain()
    expect(within(row).getByRole('option', { name: 'Quill' })).toBeTruthy()
    expect(within(row).queryByText(/Couldn.t load/)).toBeNull()
  })

  /**
   * ⚠️ THE FRIEND CHOSEN OUTLIVES THE LIST THAT OFFERED THEM (found in review). The roster is read
   * again when the page comes back, and a read again that fails is published as a failure — so
   * Quill's option went, the controlled select showed its first option, "a friend on no list",
   * and the page under it went on drawing what Quill gets. Choosing the option it appeared to
   * show did nothing, because it was not the value. The control and the preview must agree.
   */
  it('keeps the friend chosen, by name, when the list is read again and fails', async () => {
    rosterSays = {
      state: 'ok',
      data: { friends: [{ username: 'quill', name: 'Quill', status: 'accepted' }], circles: [] },
    }
    vi.resetModules()
    const { Profile: Fresh } = await import('./Profile')
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_member_profile = [ok(ME)]
    const page = render(<Fresh authed />)
    await settle()
    const row = screen.getByRole('group', { name: 'Preview this page as' })
    fireEvent.click(within(row).getByRole('button', { name: 'Certain friends' }))
    fireEvent.change(within(row).getByRole('combobox'), { target: { value: 'quill' } })
    await settle()
    expect(screen.getByText(/What Quill gets/)).toBeTruthy()
    /* the store publishing the failed read again: every reader draws again */
    rosterSays = { state: 'failed' }
    page.rerender(<Fresh authed />)
    await settle()
    expect(within(row).getByText(/Couldn.t load your friends/)).toBeTruthy()
    const select = within(row).getByRole('combobox') as HTMLSelectElement
    expect(select.value).toBe('quill')
    expect(select.selectedOptions[0]?.textContent).toBe('Quill')
    expect(screen.getByText(/What Quill gets/)).toBeTruthy()
    /* and the option it is not on is one a press reaches */
    fireEvent.change(select, { target: { value: '' } })
    await settle()
    expect(screen.getByText(/A friend who is on no list/)).toBeTruthy()
  })

  /* ⚠️ BUT ONLY WHILE THE LIST IS NOT THERE TO SAY (found in review). Kept past an answer that no
     longer holds them, an ex-friend went on being previewed as a Certain friend — "What Quill gets:
     blocks set to Friends or wider…" — when the server sends Quill none of it */
  it('lets go of a friend the list, read again, no longer holds', async () => {
    rosterSays = {
      state: 'ok',
      data: { friends: [{ username: 'quill', name: 'Quill', status: 'accepted' }], circles: [] },
    }
    vi.resetModules()
    const { Profile: Fresh } = await import('./Profile')
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_member_profile = [ok(ME)]
    const page = render(<Fresh authed />)
    await settle()
    const row = screen.getByRole('group', { name: 'Preview this page as' })
    fireEvent.click(within(row).getByRole('button', { name: 'Certain friends' }))
    fireEvent.change(within(row).getByRole('combobox'), { target: { value: 'quill' } })
    await settle()
    expect(screen.getByText(/What Quill gets/)).toBeTruthy()
    rosterSays = { state: 'ok', data: { friends: [], circles: [] } }
    page.rerender(<Fresh authed />)
    await settle()
    expect((within(row).getByRole('combobox') as HTMLSelectElement).value).toBe('')
    expect(within(row).queryByRole('option', { name: 'Quill' })).toBeNull()
    expect(screen.queryByText(/What Quill gets/)).toBeNull()
    expect(screen.getByText(/A friend who is on no list/)).toBeTruthy()
  })

  /* every reader is a listener, and a listener makes each return to the tab read the roster again
     (friendRoster's watchReturn) — so only the row that draws your friends may be one */
  it('reads your friends only while the row that offers them is drawn', async () => {
    rosterSays = {
      state: 'ok',
      data: { friends: [{ username: 'quill', name: 'Quill', status: 'accepted' }], circles: [] },
    }
    vi.resetModules()
    const { Profile: Fresh } = await import('./Profile')
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_member_profile = [ok({ ...BO_FIELDS(), username: 'cy', first_name: 'Cy' })]
    const page = render(<Fresh authed username="cy" />)
    await settle()
    expect(rosterReads, 'somebody else’s page').toBe(0)
    page.unmount()
    answers.get_member_profile = [ok(ME)]
    render(<Fresh authed />)
    await settle()
    expect(rosterReads, 'your own page, previewed as nobody').toBe(0)
    const row = screen.getByRole('group', { name: 'Preview this page as' })
    fireEvent.click(within(row).getByRole('button', { name: 'Certain friends' }))
    await settle()
    expect(rosterReads, 'Seen by → Certain friends').toBeGreaterThan(0)
  })
})

/**
 * Who your own page can be previewed as, and what the editor says a stranger sees. ⚠️ Both
 * promised "Anyone" to accounts that cannot reach it: the Seen-by row was a fixed list of all five
 * levels, so a member capped at "Anyone with an account" could preview as Anyone and be told to
 * "set a block's audience to Anyone" — which their own picker does not offer — and the editor
 * counted what "a visitor who is not signed in sees" of a page `get_public_profile` will not open.
 *
 * ⚠️ `useMyCeiling` CACHES FOR THE SESSION in module state, so the page is imported afresh for each
 * test: the first ceiling answered would otherwise be every test's ceiling.
 */
describe('your own page’s audience', () => {
  const ME = { ...BO_FIELDS(), is_me: true }
  let Fresh: typeof Profile
  beforeEach(async () => {
    vi.resetModules()
    ;({ Profile: Fresh } = await import('./Profile'))
    answers.get_member_profile = [ok(ME)]
  })

  /** the labels in the Seen-by row, in order */
  const levels = () =>
    within(screen.getByRole('group', { name: 'Preview this page as' }))
      .getAllByRole('button')
      .map((b) => b.textContent)

  /* the row speaks in the short names (TIER_SHORT): "Members" is "Anyone with an account" */
  it('an adult account previews as far as Members, and not as Anyone', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    render(<Fresh authed />)
    await settle()
    expect(levels()).toEqual(['Me', 'Certain friends', 'Friends', 'Members'])
  })

  it('an account capped at Friends previews as far as Friends', async () => {
    answers.my_visibility_ceiling = [ok('friends')]
    render(<Fresh authed />)
    await settle()
    expect(levels()).toEqual(['Me', 'Certain friends', 'Friends'])
  })

  it('the one account that may choose Anyone can preview as Anyone', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    render(<Fresh authed />)
    await settle()
    expect(levels()).toEqual(['Me', 'Certain friends', 'Friends', 'Members', 'Anyone'])
  })

  /* ⚠️ never the whole ladder because the answer did not come — the picker's own rule */
  it('a ceiling that could not be read offers nothing past Me, and says so', async () => {
    answers.my_visibility_ceiling = [refused]
    render(<Fresh authed />)
    await settle()
    expect(levels()).toEqual(['Me'])
    expect(
      within(screen.getByRole('group', { name: 'Preview this page as' })).getByText(
        /Couldn.t check which levels this account can use/,
      ),
    ).toBeTruthy()
  })

  /** press a level in the Seen-by row */
  const pick = (name: string) =>
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('button', {
        name,
      }),
    )
  const note = () => document.querySelector('.profile-seenas-note')?.textContent ?? ''
  /** both switches get_public_profile asks before it opens a page to a stranger */
  const published = (on: boolean, may = true) => {
    answers.get_my_public_page = [ok(on)]
    answers.may_i_publish_a_page = [ok(may)]
  }

  /* found in the second review: the preview as Anyone drew the OWNER's feed — get_member_activity
     asked as you, every item — while a stranger is sent get_public_activity, which is [] unless
     Activity itself is set to Anyone. Round 1 took the note's activity caveat out, so the row said
     nothing while the block showed a feed no stranger gets. (This fixture's Activity is Friends.) */
  it('the preview as Anyone draws no activity while Activity is not set to Anyone', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    answers.get_member_activity = [ok([SNAKE])]
    published(true)
    BLOCKS[0].visibility = 'public'
    try {
      render(<Fresh authed />)
      await settle()
      /* as you, the feed is there — so its absence below is the preview's doing */
      expect(within(card(/Activity/) as HTMLElement).getByText(/Scored 4242/)).toBeTruthy()
      pick('Anyone')
      await settle()
      const box = card(/Activity/) as HTMLElement
      expect(within(box).queryByText(/Scored 4242/)).toBeNull()
      expect(within(box).getByText('Nothing public here — sign in to see more.')).toBeTruthy()
      expect(note()).toMatch(/^A stranger with your link\./)
      expect(note()).not.toMatch(/activity/i)
    } finally {
      BLOCKS[0].visibility = 'friends'
    }
  })

  /* …and where a stranger IS sent a feed, it is a part of yours this page cannot pick out (circuit
     people not set to Anyone, films), so it is drawn as you see it and the note says so */
  it('activity set to Anyone is drawn, and the note says a stranger may be sent less', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    answers.get_member_profile = [ok({ ...ME, activity_visibility: 'public' })]
    answers.get_member_activity = [ok([SNAKE])]
    published(true)
    BLOCKS[0].visibility = 'public'
    try {
      render(<Fresh authed />)
      await settle()
      pick('Anyone')
      await settle()
      expect(within(card(/Activity/) as HTMLElement).getByText(/Scored 4242/)).toBeTruthy()
      expect(note()).toMatch(/a stranger may be sent less/i)
    } finally {
      BLOCKS[0].visibility = 'friends'
    }
  })

  /* found in the second review: the row offered Anyone on the ceiling alone and said "A stranger
     with your link" — but get_public_profile opens a page only while it is published, and the
     admin can turn his members-only. A stranger then gets "This page is not published". */
  it('the preview as Anyone of a page that is not published says so', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    published(false)
    BLOCKS[1].visibility = 'public'
    try {
      render(<Fresh authed />)
      await settle()
      pick('Anyone')
      await settle()
      expect(note()).toMatch(/isn.t published, so a stranger with your link gets no page/)
      expect(note()).not.toMatch(/^A stranger with your link\./)
    } finally {
      BLOCKS[1].visibility = 'friends'
    }
  })

  it('and with nothing set to Anyone, it does not say "this is what they get"', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    /* switched on, but not allowed to open: still no page for a stranger */
    published(true, false)
    render(<Fresh authed />)
    await settle()
    pick('Anyone')
    await settle()
    expect(note()).toMatch(/isn.t published, so a stranger with your link gets no page/)
    expect(note()).not.toMatch(/this is what they get/)
  })

  it('a publishing read that failed is said, with Retry, and claims neither', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    answers.get_my_public_page = [refused, ok(true)]
    answers.may_i_publish_a_page = [ok(true)]
    BLOCKS[1].visibility = 'public'
    try {
      render(<Fresh authed />)
      await settle()
      pick('Anyone')
      await settle()
      expect(note()).toMatch(/Couldn.t check whether your page is published/)
      expect(note()).not.toMatch(/with your link/)
      fireEvent.click(
        within(document.querySelector('.profile-seenas-note') as HTMLElement).getByRole('button', {
          name: 'Retry',
        }),
      )
      await settle()
      expect(note()).toMatch(/^A stranger with your link\./)
    } finally {
      BLOCKS[1].visibility = 'friends'
    }
  })

  /* found in the third review: the note read publishing once, when Anyone was pressed — and the
     canvas holds the Account window open beside this one. Publishing there left this saying a
     stranger gets no page while get_public_profile was serving it, and unpublishing the reverse. */
  it('the note as Anyone hears the page published, and unpublished, from the Account window', async () => {
    const { PublishCard } = await import('./AccountSettings')
    answers.my_visibility_ceiling = [ok('public')]
    /* the card's own read, the note's, then one after each flip */
    answers.get_my_public_page = [ok(false), ok(false), ok(true), ok(false)]
    answers.may_i_publish_a_page = [ok(true)]
    answers.set_my_public_page = [ok(true), ok(false)]
    BLOCKS[1].visibility = 'public'
    try {
      render(
        <>
          <Fresh authed />
          {/* the switch is what is asked here, not the link to your page */}
          <PublishCard username={null} />
        </>,
      )
      await settle()
      pick('Anyone')
      await settle()
      expect(note()).toMatch(/isn.t published, so a stranger with your link gets no page/)
      fireEvent.click(screen.getByRole('button', { name: 'Publish my page' }))
      await settle()
      expect(note()).toMatch(/^A stranger with your link\./)
      fireEvent.click(screen.getByRole('button', { name: 'Make it members-only' }))
      await settle()
      expect(note()).toMatch(/isn.t published, so a stranger with your link gets no page/)
    } finally {
      BLOCKS[1].visibility = 'friends'
    }
  })

  const NOTE = {
    id: 'n1',
    body: 'Lovely page!',
    at: '2026-11-01T00:00:00Z',
    author: 'Cy',
    author_username: 'cy',
    can_delete: true,
  }
  const GUESTBOOK = {
    id: 'g',
    block_type: 'guestbook',
    size: 'large',
    config: {},
    visibility: 'public',
  }

  /* found in the third review: the guestbook kept the notes it had read as you, so the preview as
     Anyone drew every member's note — with its ✕ — under a line saying the guestbook stays between
     members. A stranger is sent none of them, and is told so. */
  it('the preview as Anyone draws none of the guestbook’s notes', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    answers.get_profile_blocks = [ok([GUESTBOOK])]
    answers.list_profile_notes = [ok([NOTE])]
    published(true)
    render(<Fresh authed />)
    await settle()
    /* as you, the note is there — so its absence below is the preview's doing */
    expect(screen.getByText('Lovely page!')).toBeTruthy()
    pick('Anyone')
    await settle()
    expect(screen.queryByText('Lovely page!')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove this note' })).toBeNull()
    expect(screen.getByText(/^Notes here are between members/)).toBeTruthy()
  })

  /* …nor a read sent as you that lands after Anyone was pressed, which emptying the list on the
     way in would not have stopped */
  it('nor a notes read that lands after Anyone was pressed', async () => {
    const out = held()
    answers.my_visibility_ceiling = [ok('public')]
    answers.get_profile_blocks = [ok([GUESTBOOK])]
    answers.list_profile_notes = [out.p]
    published(true)
    render(<Fresh authed />)
    await settle()
    pick('Anyone')
    await settle()
    out.release(ok([NOTE]))
    await settle()
    expect(screen.queryByText('Lovely page!')).toBeNull()
    expect(screen.getByText(/^Notes here are between members/)).toBeTruthy()
  })

  /* found in the seventh review: at Members, Friends and Certain the guestbook was still handed
     isMe, so it spoke as it does to you, and kept the can_delete every note was read with — and
     list_profile_notes sends the page's owner true on every note, where a member is sent it on their
     own notes alone. So each level drew a working ✕ on every note, under "Leave a note on your own
     page…". Here Cy and Dee each wrote one, and the owner's read says both may go. */
  const DEES = { ...NOTE, id: 'n2', body: 'Hi Bo', author: 'Dee', author_username: 'dee' }
  const removable = () =>
    screen
      .queryAllByRole('button', { name: 'Remove this note' })
      .map((b) => b.closest('.profile-note')?.querySelector('.profile-note-author')?.textContent)
  it('a member-level preview draws the guestbook as they are sent it: their words, their ✕ only', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    roster = { friends: [{ username: 'Cy', name: 'Cy', status: 'accepted' }], circles: [] }
    answers.get_profile_blocks = [ok([GUESTBOOK])]
    answers.list_profile_notes = [ok([NOTE, DEES])]
    render(<Fresh authed />)
    await settle()
    /* as you, your words and a ✕ on each — so what changes below is the preview's doing */
    expect(removable()).toEqual(['Cy', 'Dee'])
    expect(screen.getByPlaceholderText('Leave a note on your own page…')).toBeTruthy()
    for (const level of ['Members', 'Friends', 'Certain friends']) {
      pick(level)
      await settle()
      expect(screen.getByText('Lovely page!')).toBeTruthy()
      expect(removable()).toEqual([])
      expect(screen.getByPlaceholderText('Say something to bo…')).toBeTruthy()
    }
    /* Cy, chosen by name, is sent a ✕ on the note Cy wrote and on no other (the roster spells the
       name differently from the note: the server matches usernames on lower()) */
    fireEvent.change(
      within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('combobox'),
      { target: { value: 'Cy' } },
    )
    await settle()
    expect(removable()).toEqual(['Cy'])
    pick('Me')
    await settle()
    expect(removable()).toEqual(['Cy', 'Dee'])
  })

  it('and an empty guestbook, or an empty shelf, in their words rather than yours', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_profile_blocks = [ok([GUESTBOOK, { ...BLOCKS[2], visibility: 'public' }])]
    answers.list_profile_notes = [ok([])]
    render(<Fresh authed />)
    await settle()
    expect(screen.getByText('Nothing yet — your friends can write here.')).toBeTruthy()
    expect(screen.getByText('No trophies yet — go win a round.')).toBeTruthy()
    /* Activity is at Friends in this fixture, so it admits Friends and Certain; Members is kept
       out, and says so (KEPT_BY_ACTIVITY), which is tested where that was fixed */
    for (const level of ['Friends', 'Certain friends']) {
      pick(level)
      await settle()
      expect(screen.queryByText(/your friends can write here/)).toBeNull()
      expect(screen.getByText('Be the first to write something.')).toBeTruthy()
      expect(screen.queryByText(/go win a round/)).toBeNull()
      expect(screen.getByText('None yet.')).toBeTruthy()
    }
    pick('Members')
    await settle()
    expect(screen.getByText('Be the first to write something.')).toBeTruthy()
  })

  /* found in the third review: the feed was swapped for [] and the failure flag was not, so the
     owner's own failed read still drew "Couldn't load activity" with a Retry — about a read a
     stranger's view does not depend on, since Activity here is not set to Anyone */
  it('the preview as Anyone does not draw your failed feed read where a stranger gets none', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    answers.get_member_activity = [refused]
    published(true)
    BLOCKS[0].visibility = 'public'
    try {
      render(<Fresh authed />)
      await settle()
      /* as you, the failure is said — so its absence below is the preview's doing */
      expect(
        within(card(/Activity/) as HTMLElement).getByText(/Couldn.t load activity/),
      ).toBeTruthy()
      pick('Anyone')
      await settle()
      const box = card(/Activity/) as HTMLElement
      expect(within(box).queryByText(/Couldn.t load/)).toBeNull()
      expect(within(box).getByText('Nothing public here — sign in to see more.')).toBeTruthy()
    } finally {
      BLOCKS[0].visibility = 'friends'
    }
  })

  const TROPHY = { trophy_name: 'gold', at: '2026-11-01T00:00:00Z', handle: null, game_mode: null }
  const ACT = { code: 'a1', module: 'snake', label: 'First run', note: '', have: 1, goal: 1 }
  const BEST = { score: 990, game_mode: null, achieved: '2026-11-01' }
  /** the Snake card under the blocks — not the Stats block's line, which `best` reads */
  const snakeCard = () => screen.queryByText(/Snake$/, { selector: 'h3' })?.closest('.card')
  /** what the three blocks Activity's setting gates draw, and the Snake card, read off the page */
  const drawn = () => ({
    feed: within(card(/Activity/) as HTMLElement).queryByText(/Scored 4242/) !== null,
    shelf: card(/Trophies/).querySelectorAll('.profile-trophy, .profile-act').length,
    best: within(card(/Stats/) as HTMLElement).queryByText('990') !== null,
    count: card(/Stats/).querySelector('p.muted')?.textContent,
    /* found in the fourth review: `best` alone stayed green while this said 990 under it */
    card: /990 personal best/.test(snakeCard()?.textContent ?? ''),
  })
  /** what a block Activity's setting empties says in the preview — see the fourth review below */
  const KEPT = 'Kept from them by your Activity setting.'
  const ALL = { feed: true, shelf: 2, best: true, count: '2 trophies', card: true }
  const NONE = { feed: false, shelf: 0, best: false, count: KEPT, card: false }
  /** what the row says where a named friend's place on Activity's own list is not read */
  const UNASKED =
    ' Your Activity list isn’t checked here; Cy gets your activity, trophies and Snake best only if they’re on it.'
  /** what a Chronicle block says in a preview it cannot draw */
  const CHRONICLE_NOTE = 'Not shown in a preview — they may be sent less than you see.'
  /** what the row says at every member level about the People card — see the sixth review below */
  const PEOPLE_NOTE = ' People isn’t shown here; each person sees their own list.'

  /* found in the third review: Activity's own setting gates the feed, the medals, the
     achievements and the Snake best alike (get_member_activity, get_member_trophies,
     list_achievements and get_member_profile all ask can_see_item on 'profile_activity'), and
     only the preview as Anyone asked it. With Activity at Friends, a member who is not a friend is
     sent none of the four — and the preview as Members drew all of them. */
  it('the preview as Members draws nothing Activity keeps from members; as Friends, all of it', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_member_profile = [ok({ ...ME, snake_best: BEST })] // Activity: Friends
    answers.get_profile_blocks = [ok(BLOCKS.map((b) => ({ ...b, visibility: 'members' })))]
    answers.get_member_activity = [ok([SNAKE])]
    answers.get_member_trophies = [ok([TROPHY])]
    answers.list_achievements = [ok([ACT])]
    render(<Fresh authed />)
    await settle()
    expect(drawn()).toEqual(ALL)
    pick('Members')
    await settle()
    expect(drawn()).toEqual(NONE)
    pick('Friends')
    await settle()
    expect(drawn()).toEqual(ALL)
  })

  /* the same rule at Certain, where it can be answered: a friend on no list is not on Activity's */
  it('as a friend on no list, Activity set to Certain friends sends them none of it', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_member_profile = [ok({ ...ME, snake_best: BEST, activity_visibility: 'certain' })]
    answers.get_member_activity = [ok([SNAKE])]
    answers.get_member_trophies = [ok([TROPHY])]
    answers.list_achievements = [ok([ACT])]
    render(<Fresh authed />)
    await settle()
    expect(drawn()).toEqual(ALL)
    pick('Certain friends')
    await settle()
    expect(drawn()).toEqual(NONE)
  })

  /* …and not answered for a NAMED friend, whose place on Activity's own list is a read this page
     does not make — so it is drawn as you see it, the direction that never understates who sees */
  it('as a named friend, Activity set to Certain friends is drawn as you see it', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    roster = { friends: [{ username: 'cy', name: 'Cy', status: 'accepted' }], circles: [] }
    answers.get_member_profile = [ok({ ...ME, snake_best: BEST, activity_visibility: 'certain' })]
    answers.get_member_activity = [ok([SNAKE])]
    answers.get_member_trophies = [ok([TROPHY])]
    answers.list_achievements = [ok([ACT])]
    render(<Fresh authed />)
    await settle()
    pick('Certain friends')
    fireEvent.change(
      within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('combobox'),
      { target: { value: 'cy' } },
    )
    await settle()
    expect(drawn()).toEqual(ALL)
    /* found in the fourth review: whether Cy is on Activity's own list is not read here, and the
       row said nothing about drawing it as you see it */
    expect(note()).toBe(
      'What Cy gets: blocks set to Friends or wider, plus the ones whose list names them.' +
        UNASKED +
        ' Activity shows here as you see it; they may be sent less.' +
        PEOPLE_NOTE,
    )
  })

  /* found in the fifth review: the sentence above was the FEED's caveat, so it was said only while
     a feed block with items was on the page — and the shared fixture always has one. Take the feed
     away and Stats, Trophies and the Snake card were still drawn as you see them, under a row that
     read "What Cy gets: blocks set to Friends or wider, …" and nothing more, where Cy, off
     Activity's list, is sent no Snake best, no trophies and no achievements. Each thing Activity
     gates is asked about on its own: with a Snake best, the card under the blocks alone owes it. */
  const BIO = { id: 'b', block_type: 'bio', size: 'half', config: { text: 'hi' } }
  it.each([
    ['Stats and Trophies, no feed block', [BLOCKS[1], BLOCKS[2]], [], BEST],
    ['a feed block with nothing in it', BLOCKS, [], BEST],
    ['only the Snake card', [{ ...BIO, visibility: 'friends' }], [], BEST],
    [
      'only the Snake card, and no block reaching Cy',
      [{ ...BIO, visibility: 'private' }],
      [],
      BEST,
    ],
    ['Stats alone, and no Snake best', [BLOCKS[1]], [], null],
    ['Trophies alone, and no Snake best', [BLOCKS[2]], [], null],
    ['a feed alone, and no Snake best', [BLOCKS[0]], [SNAKE], null],
  ])(
    'as a named friend with Activity at Certain friends, the row says so for %s',
    async (_, page, feed, best) => {
      answers.my_visibility_ceiling = [ok('members')]
      roster = { friends: [{ username: 'cy', name: 'Cy', status: 'accepted' }], circles: [] }
      answers.get_member_profile = [ok({ ...ME, snake_best: best, activity_visibility: 'certain' })]
      answers.get_profile_blocks = [ok(page)]
      answers.get_member_activity = [ok(feed)]
      answers.get_member_trophies = [ok([TROPHY])]
      answers.list_achievements = [ok([ACT])]
      render(<Fresh authed />)
      await settle()
      pick('Certain friends')
      fireEvent.change(
        within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('combobox'),
        { target: { value: 'cy' } },
      )
      await settle()
      /* drawn as you see it, which is the decision this sentence has to own */
      expect(/990 personal best/.test(snakeCard()?.textContent ?? '')).toBe(best !== null)
      expect(note()).toContain(UNASKED)
    },
  )

  /* and only there: where the level is answered, there is nothing unasked to own up to */
  it('the row says nothing about Activity’s list where the preview answers it', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    roster = { friends: [{ username: 'cy', name: 'Cy', status: 'accepted' }], circles: [] }
    answers.get_member_profile = [ok({ ...ME, snake_best: BEST, activity_visibility: 'certain' })]
    answers.get_profile_blocks = [ok([BLOCKS[1], BLOCKS[2]])]
    answers.get_member_trophies = [ok([TROPHY])]
    render(<Fresh authed />)
    await settle()
    pick('Certain friends') // a friend on no list: Activity's list cannot name them
    await settle()
    expect(snakeCard()).toBeFalsy()
    expect(note()).not.toContain('Activity list')
    /* Activity at Friends: Cy is a friend, so it is answered */
    cleanup()
    answers.get_member_profile = [ok({ ...ME, snake_best: BEST })]
    render(<Fresh authed />)
    await settle()
    pick('Certain friends')
    fireEvent.change(
      within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('combobox'),
      { target: { value: 'cy' } },
    )
    await settle()
    expect(snakeCard()?.textContent).toMatch(/990 personal best/)
    expect(note()).not.toContain('Activity list')
  })

  /** a Chronicle block as get_member_chronicle answers its OWNER: browsing, an Only-me goal */
  const CHRONICLE = {
    id: 'c',
    block_type: 'chronicle',
    size: 'half',
    config: { goals: true, live: true },
    visibility: 'members',
  }
  const MINE = {
    days: 7,
    time: { free: 150 },
    top: [{ name: 'Browsing', cat: 'free', colour: null, mins: 150 }],
    goals: [{ title: 'Quit drinking', target: null, unit: null, done: false }],
    now: { name: 'Browsing', cat: 'free', colour: null, mins: 12 },
    reached: 0,
    open: 1,
  }
  const chron = () => card(/Chronicle/) as HTMLElement

  /* found in the fifth review: at Members, Friends and Certain the Chronicle block fetched its
     figures as you, and get_member_chronicle gives its owner what nobody else is sent — browsing
     time (card_hides_browsing exempts only `v_target = v_viewer`) and every goal, Only-me ones
     included (can_see_item is true for an owner at every tier). A MemberChronicle carries neither
     an `auto` flag nor a goal's level, so there is nothing here to filter it with. */
  it('the Chronicle block is not drawn as you see it in a preview, and says it cannot be', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    roster = { friends: [{ username: 'cy', name: 'Cy', status: 'accepted' }], circles: [] }
    answers.get_profile_blocks = [ok([CHRONICLE])]
    answers.get_member_chronicle = [ok(MINE)]
    render(<Fresh authed />)
    await settle()
    /* as you, all of it — so its absence below is the preview's doing */
    expect(chron().textContent).toMatch(/Browsing.*Quit drinking.*1 goal on the go/)
    const asThem = async () => {
      await settle()
      expect(chron().textContent).not.toMatch(/Browsing|Quit drinking|goal|2h 30m/)
      expect(within(chron()).getByText(CHRONICLE_NOTE)).toBeTruthy()
    }
    pick('Members')
    await asThem()
    pick('Friends')
    await asThem()
    pick('Certain friends')
    await asThem()
    fireEvent.change(
      within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('combobox'),
      { target: { value: 'cy' } },
    )
    await asThem()
    pick('Me')
    await settle()
    expect(chron().textContent).toMatch(/Browsing.*Quit drinking/)
  })

  /* the guestbook's lesson: a read sent as you can land after the level was pressed */
  it('nor a Chronicle read that lands after the level was pressed', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_profile_blocks = [ok([CHRONICLE])]
    const late = held()
    answers.get_member_chronicle = [late.p]
    render(<Fresh authed />)
    await settle()
    pick('Friends')
    await settle()
    late.release(ok(MINE))
    await settle()
    expect(chron().textContent).not.toMatch(/Browsing|Quit drinking/)
    expect(within(chron()).getByText(CHRONICLE_NOTE)).toBeTruthy()
  })

  /* the one of the four a stranger is sent whatever Activity says: get_public_profile carries it */
  it('the preview as Anyone still draws the Snake best, which a stranger is sent regardless', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    answers.get_member_profile = [ok({ ...ME, snake_best: BEST })] // Activity: Friends
    published(true)
    BLOCKS[1].visibility = 'public'
    try {
      render(<Fresh authed />)
      await settle()
      pick('Anyone')
      await settle()
      expect(within(card(/Stats/) as HTMLElement).queryByText('990')).toBeTruthy()
      expect(within(card(/Stats/) as HTMLElement).getByText('Sign in to see trophies')).toBeTruthy()
    } finally {
      BLOCKS[1].visibility = 'friends'
    }
  })

  /* found in the fourth review: emptied for an audience Activity's setting keeps them from, the
     shelf took your own empty line — "No trophies yet — go win a round." — about trophies you have,
     and the feed and the Stats block said "Nothing to show yet" and "No Snake score yet" the same
     way. A list held back says it is held back. */
  it('what Activity keeps from an audience says it is kept, never that it is empty', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_member_profile = [ok({ ...ME, snake_best: BEST })] // Activity: Friends
    answers.get_profile_blocks = [ok(BLOCKS.map((b) => ({ ...b, visibility: 'members' })))]
    answers.get_member_activity = [ok([SNAKE])]
    answers.get_member_trophies = [ok([TROPHY])]
    answers.list_achievements = [ok([ACT])]
    render(<Fresh authed />)
    await settle()
    pick('Members')
    await settle()
    for (const heading of [/Activity/, /Trophies/, /Stats/]) {
      const box = card(heading) as HTMLElement
      expect(within(box).getByText(KEPT)).toBeTruthy()
      expect(box.textContent).not.toMatch(/yet|0 trophies/)
    }
    /* and the row does not call a feed nobody here is sent "as you see it" */
    expect(note()).not.toMatch(/as you see it/)
  })

  /* found in the fourth review: with Activity set to Members, the preview as Members drew your
     whole feed with no word about it, where get_member_activity filters a member's copy item by
     item (circuit people, films) — the caveat the preview as Anyone already carried */
  it('the preview as Members says the feed is drawn as you see it, where Activity admits them', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_member_profile = [ok({ ...ME, activity_visibility: 'members' })]
    answers.get_profile_blocks = [ok(BLOCKS.map((b) => ({ ...b, visibility: 'members' })))]
    answers.get_member_activity = [ok([SNAKE])]
    render(<Fresh authed />)
    await settle()
    pick('Members')
    await settle()
    expect(within(card(/Activity/) as HTMLElement).getByText(/Scored 4242/)).toBeTruthy()
    expect(note()).toBe(
      'Blocks set to Members or wider. Activity shows here as you see it; they may be sent less.' +
        PEOPLE_NOTE,
    )
  })

  /* found in the fourth review: the Stats block was drawn as each audience is sent it and the Snake
     card under the blocks was not, so the preview as Members said "No Snake score yet" above
     "990 personal best" on one screen */
  it('the Snake card under the blocks is drawn as each audience is sent it', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    answers.get_member_profile = [ok({ ...ME, snake_best: BEST })] // Activity: Friends
    published(true)
    render(<Fresh authed />)
    await settle()
    expect(snakeCard()?.textContent).toMatch(/990 personal best/)
    pick('Members')
    await settle()
    expect(snakeCard()).toBeFalsy()
    pick('Friends')
    await settle()
    expect(snakeCard()?.textContent).toMatch(/990 personal best/)
    /* get_public_profile sends a stranger the Snake best whatever Activity says */
    pick('Anyone')
    await settle()
    expect(snakeCard()?.textContent).toMatch(/990 personal best/)
  })

  /** whether the two per-viewer cards under the blocks are drawn */
  const below = () => ({
    circuits: screen.queryByText(/Circuits together/, { selector: 'h3' }) !== null,
    movies: screen.queryByText(/Movies/, { selector: 'h3' }) !== null,
  })

  /* found in the fourth review: "Circuits together" listed every circuit you are in, and the names
     you log as, under every preview — and Movies your own count. A member is sent only the circuits
     the two of you share and the films rated in them (nothing at all where Activity keeps it from
     them), and a stranger no circuits and a count of every rating, which this page does not read. */
  it('Circuits together and Movies are left out of a preview, and the row names them where they would show', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    answers.get_member_profile = [
      ok({ ...ME, shared_circuits: [{ name: 'Film club', people: ['Ev'] }], movies_rated: 3 }),
    ] // Activity: Friends
    published(true)
    render(<Fresh authed />)
    await settle()
    expect(below()).toEqual({ circuits: true, movies: true })
    /* the page has blocks on it, so the line names what is missing without calling it empty */
    expect(screen.getByText(/^Not on your page yet/)).toBeTruthy()
    /* Activity at Friends: a member who is not one is sent neither, so there is nothing to name */
    pick('Members')
    await settle()
    expect(below()).toEqual({ circuits: false, movies: false })
    expect(note()).not.toMatch(/Circuits|Movies/)
    /* the owner's own words for what the page lacks are not part of anybody else's view */
    expect(screen.queryByText(/^No(t|thing) on your page yet/)).toBeNull()
    pick('Friends')
    await settle()
    expect(below()).toEqual({ circuits: false, movies: false })
    expect(note()).toMatch(
      / Circuits together and Movies aren.t shown here; each person sees only what is in circuits you share\. People isn.t shown here; each person sees their own list\.$/,
    )
    /* a stranger is sent no circuits, and a count this page does not read */
    pick('Anyone')
    await settle()
    expect(below()).toEqual({ circuits: false, movies: false })
    expect(note()).toMatch(
      / Movies isn.t shown here; for a stranger it counts every film you.ve rated\.$/,
    )
    expect(note()).not.toMatch(/Circuits/)
    /* and as you, both are back */
    pick('Me')
    await settle()
    expect(below()).toEqual({ circuits: true, movies: true })
  })

  /* the row names only what you have: one card is one name */
  it('with circuits and no ratings, the row names Circuits together alone', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    answers.get_member_profile = [
      ok({
        ...ME,
        activity_visibility: 'members',
        shared_circuits: [{ name: 'Film club', people: [] }],
      }),
    ]
    render(<Fresh authed />)
    await settle()
    pick('Members')
    await settle()
    expect(note()).toMatch(
      / Circuits together isn.t shown here; each person sees only what is in circuits you share\. People isn.t shown here; each person sees their own list\.$/,
    )
  })

  /* found beside the fourth review, in this fix: the address opens the editor without pressing
     Edit page (`edit=look`), so a level chosen before stays chosen — and the cards under the
     editor, which has no Seen-by row to say why, would be drawn as that audience */
  it.each(['Members', 'Anyone'])(
    'the editor opened from the address draws the cards under it as you see them (%s)',
    async (level) => {
      answers.my_visibility_ceiling = [ok('public')]
      answers.get_member_profile = [
        ok({
          ...ME,
          snake_best: BEST,
          shared_circuits: [{ name: 'Film club', people: [] }],
          movies_rated: 3,
        }),
      ] // Activity: Friends
      render(<Fresh authed />)
      await settle()
      pick(level)
      await settle()
      expect(below()).toEqual({ circuits: false, movies: false })
      window.location.hash = '#profile?u=bo&edit=look'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      await settle()
      expect(screen.getAllByRole('button', { name: /Done editing/ }).length).toBeGreaterThan(0)
      expect(below()).toEqual({ circuits: true, movies: true })
      expect(snakeCard()?.textContent).toMatch(/990 personal best/)
      expect(screen.getByText(/People/, { selector: 'h3' })).toBeTruthy()
    },
  )

  /* found in the fourth review: the People list is how a member finds other pages, and it needs
     a sign-in to read — a stranger is sent no such card, whole or failed */
  it('the preview as Anyone draws no People list, which a stranger is never sent', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    published(true)
    render(<Fresh authed />)
    await settle()
    expect(screen.getByText(/People/, { selector: 'h3' })).toBeTruthy()
    pick('Anyone')
    await settle()
    expect(screen.queryByText(/People/, { selector: 'h3' })).toBeNull()
    /* and not named: a stranger is drawn no People card of their own either */
    expect(note()).not.toMatch(/People/)
  })

  /* found in the sixth review: the People list is the READER's, read with their own sign-in — a
     member who opens your page is drawn their own friends and circuit-mates, starred by their own
     friendships, and none of yours. Only Anyone left it out, so the previews as Members, Friends and
     Certain drew your friends with a star on each, under a row that said nothing about it. */
  it('a preview at every member level draws no People list of yours, and the row says why', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    roster = { friends: [{ username: 'cy', name: 'Cy', status: 'accepted' }], circles: [] }
    answers.list_member_directory = [
      ok([
        { username: 'cy', name: 'Cy', is_friend: true },
        { username: 'dee', name: 'Dee', is_friend: true },
      ]),
    ]
    render(<Fresh authed />)
    await settle()
    /* as you, your list with your stars — so its absence below is the preview's doing */
    expect(card(/People/).textContent).toMatch(/Cy ⭐.*Dee ⭐/)
    const asThem = async () => {
      await settle()
      expect(screen.queryByText(/People/, { selector: 'h3' })).toBeNull()
      expect(screen.queryAllByLabelText('Friend')).toHaveLength(0)
      expect(note()).toContain(PEOPLE_NOTE)
    }
    /* Members reaches no block in this fixture ("Nothing on your page is set to Members"), and
       Friends and Certain reach all three, so both of the row's sentences are asked */
    pick('Members')
    await asThem()
    expect(note()).toMatch(/^Nothing on your page is set to Members/)
    pick('Friends')
    await asThem()
    expect(note()).toMatch(/^Blocks set to Friends or wider/)
    pick('Certain friends')
    await asThem()
    fireEvent.change(
      within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('combobox'),
      { target: { value: 'cy' } },
    )
    await asThem()
    expect(note()).toMatch(/^What Cy gets/)
    pick('Me')
    await settle()
    expect(card(/People/).textContent).toMatch(/Cy ⭐.*Dee ⭐/)
  })

  /* and named whatever your own list holds, because a member's is theirs: here yours failed */
  it('nor the People list’s failure at a member level, and the row still names it', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    answers.list_member_directory = [refused]
    render(<Fresh authed />)
    await settle()
    expect(screen.getByText(/Couldn.t load the people list/)).toBeTruthy()
    for (const level of ['Members', 'Friends', 'Certain friends']) {
      pick(level)
      await settle()
      expect(screen.queryByText(/Couldn.t load the people list/)).toBeNull()
      expect(note()).toContain(PEOPLE_NOTE)
    }
  })

  it('nor the People list’s failure', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    answers.list_member_directory = [refused]
    published(true)
    render(<Fresh authed />)
    await settle()
    expect(screen.getByText(/Couldn.t load the people list/)).toBeTruthy()
    pick('Anyone')
    await settle()
    expect(screen.queryByText(/Couldn.t load the people list/)).toBeNull()
  })

  /* found in the seventh review: the call card sat between the Seen-by row and the blocks and asked
     nothing about the preview, so every level drew YOUR card — "🎙 Your call", Start, and with a
     call open the guest list and Close. A visitor is drawn nothing while no call is open, a
     stranger nothing ever, and get_profile_room answers no row to anybody the call is not open to:
     "a private call right now" is itself the private fact. */
  const CALL_NOTE = ' Your call isn’t shown here; the people it’s open to see it.'
  /** the call card, by its class: the row's own sentence also says "Your call" */
  const yourCall = () => document.querySelector('.profile-call')
  it('your call card is drawn in no preview, and with no call open the row says nothing of it', async () => {
    realCall = true
    answers.my_visibility_ceiling = [ok('public')]
    roster = { friends: [{ username: 'cy', name: 'Cy', status: 'accepted' }], circles: [] }
    published(true)
    render(<Fresh authed />)
    await settle()
    /* as you, the card — so its absence below is the preview's doing */
    expect(yourCall()?.textContent).toMatch(/Your call.*Start a call on your own page/)
    expect(screen.getByRole('button', { name: /Open to friends/ })).toBeTruthy()
    for (const level of ['Certain friends', 'Friends', 'Members', 'Anyone']) {
      pick(level)
      await settle()
      expect(yourCall()).toBeNull()
      expect(screen.queryByRole('button', { name: /Open to friends|Invite only/ })).toBeNull()
      expect(note()).not.toMatch(/call/i)
    }
    pick('Certain friends')
    fireEvent.change(
      within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('combobox'),
      { target: { value: 'cy' } },
    )
    await settle()
    expect(yourCall()).toBeNull()
    pick('Me')
    await settle()
    expect(yourCall()).toBeTruthy()
  })

  it('an open call is not drawn in a preview either, and each member-level row says so', async () => {
    realCall = true
    answers.my_visibility_ceiling = [ok('public')]
    published(true)
    answers.get_profile_room = [
      ok([{ room_id: 'pr1', audience: 'private', is_owner: true, open_since: '2026-11-30' }]),
    ]
    answers.list_profile_room_invites = [ok([{ username: 'dee', name: 'Dee' }])]
    render(<Fresh authed />)
    await settle()
    /* as you: the call, its tier, its guest list and Close */
    expect(yourCall()?.textContent).toMatch(/Your call/)
    expect(screen.getByText('invite only')).toBeTruthy()
    expect(screen.getByTitle('Remove Dee from the guest list')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Close/ })).toBeTruthy()
    for (const level of ['Members', 'Friends', 'Certain friends']) {
      pick(level)
      await settle()
      expect(yourCall()).toBeNull()
      expect(screen.queryByText('invite only')).toBeNull()
      expect(screen.queryByTitle('Remove Dee from the guest list')).toBeNull()
      expect(screen.queryByRole('button', { name: /Close/ })).toBeNull()
      expect(note()).toContain(CALL_NOTE)
    }
    /* a stranger is sent no call, open or not, so their row does not mention one */
    pick('Anyone')
    await settle()
    expect(yourCall()).toBeNull()
    expect(note()).not.toMatch(/call/i)
    pick('Me')
    await settle()
    expect(screen.getByTitle('Remove Dee from the guest list')).toBeTruthy()
  })

  /* the page keeps what the card last told it, and the card is unmounted while a page loads — so
     Cy's open call, told on Cy's page, is not said to be yours on the next */
  it('the row does not call the last page’s open call yours', async () => {
    realCall = true
    answers.my_visibility_ceiling = [ok('members')]
    render(<Fresh authed />)
    await settle()
    pick('Members')
    await settle()
    answers.get_member_profile = [ok(CY)]
    answers.get_profile_room = [
      ok([{ room_id: 'pr2', audience: 'friends', is_owner: false, open_since: '2026-11-30' }]),
    ]
    walkTo('cy')
    await settle()
    expect(yourCall()?.textContent).toMatch(/Cy's call/)
    const yours = held()
    answers.get_member_profile = [ok(ME)]
    answers.get_profile_room = [yours.p]
    walkTo('bo')
    await settle()
    await settle()
    expect(note()).toMatch(/^Nothing on your page is set to Members/)
    expect(note()).not.toMatch(/call/i)
    yours.release(ok([]))
    await settle()
    expect(note()).not.toMatch(/call/i)
  })

  /* found beside the fourth review: the friend chosen at Certain was kept when another level was
     pressed, and the row went on asking whether blocks named them — so a page whose only block was
     on Cy's list said "Blocks set to Members or wider." over nothing, where ProfileBlocksView,
     which asks only at Certain, drew nothing */
  it('a friend chosen at Certain is not looked through at another level', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    roster = { friends: [{ username: 'cy', name: 'Cy', status: 'accepted' }], circles: [] }
    answers.get_profile_blocks = [ok([{ ...BLOCKS[1], visibility: 'certain', certain: ['cy'] }])]
    render(<Fresh authed />)
    await settle()
    pick('Certain friends')
    fireEvent.change(
      within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('combobox'),
      { target: { value: 'cy' } },
    )
    await settle()
    expect(note()).toMatch(/^What Cy gets/)
    pick('Members')
    await settle()
    expect(screen.queryByText(/Stats/, { selector: 'h3' })).toBeNull()
    expect(note()).toMatch(/^Nothing on your page is set to Members/)
  })

  /* found in the second review: a Seen-by choice survived a change of ACCOUNT. Sign-out from the
     nav does not navigate, so the page stays mounted; somebody else signs in (another tab) and
     opens their own page, which drew as the admin's "Anyone" preview with no button pressed. This
     second account has the same levels (the ceiling is not what is under test here). */
  it('a preview chosen by one account is not kept for the next to sign in', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    BLOCKS[1].visibility = 'public'
    try {
      const view = render(<Fresh authed />)
      await settle()
      pick('Anyone')
      expect(screen.getByText('Sign in to see trophies')).toBeTruthy()
      view.rerender(<Fresh authed={false} />)
      await settle()
      sessionUid = 'fam-1'
      answers.get_member_profile = [ok(BO_FIELDS())]
      view.rerender(<Fresh authed />)
      await settle()
      answers.get_member_profile = [
        ok({ ...BO_FIELDS(), username: 'fam', first_name: 'Fam', is_me: true }),
      ]
      walkTo('fam')
      await settle()
      await settle()
      const row = screen.getByRole('group', { name: 'Preview this page as' })
      expect(within(row).getByRole('button', { name: 'Me' }).getAttribute('aria-pressed')).toBe(
        'true',
      )
      expect(screen.queryByText('Sign in to see trophies')).toBeNull()
      expect(screen.getByText('0 trophies')).toBeTruthy()
    } finally {
      BLOCKS[1].visibility = 'friends'
    }
  })

  /* …and its other half, found in the third review: the test above presses Anyone, so it went red
     on the level alone and said nothing about the friend. Kept, the next account's Certain preview
     went on looking through the admin's friend — a name its own chooser does not hold. */
  it('a friend chosen for the Certain preview is not kept for the next to sign in', async () => {
    answers.my_visibility_ceiling = [ok('members')]
    roster = { friends: [{ username: 'cy', name: 'Cy', status: 'accepted' }], circles: [] }
    const row = () => screen.getByRole('group', { name: 'Preview this page as' })
    const view = render(<Fresh authed />)
    await settle()
    pick('Certain friends')
    fireEvent.change(within(row()).getByRole('combobox'), { target: { value: 'cy' } })
    expect(note()).toMatch(/^What Cy gets/)
    view.rerender(<Fresh authed={false} />)
    await settle()
    sessionUid = 'fam-1'
    roster = { friends: [{ username: 'dee', name: 'Dee', status: 'accepted' }], circles: [] }
    answers.get_member_profile = [ok(BO_FIELDS())]
    view.rerender(<Fresh authed />)
    await settle()
    answers.get_member_profile = [
      ok({ ...BO_FIELDS(), username: 'fam', first_name: 'Fam', is_me: true }),
    ]
    walkTo('fam')
    await settle()
    await settle()
    pick('Certain friends')
    expect((within(row()).getByRole('combobox') as HTMLSelectElement).value).toBe('')
    expect(note()).toMatch(/^A friend who is on no list/)
  })

  /* the same bug from the ceiling's side: whatever carried it, a level the row no longer offers is
     not a preview anybody can see pressed or undo. Here the page's own session read has not moved
     — only the stored session has, which is what useMyCeiling asks. */
  it('a level this account’s ceiling does not offer is not kept as the preview', async () => {
    peek = 'admin-id'
    answers.my_visibility_ceiling = [ok('public'), ok('members')]
    BLOCKS[1].visibility = 'public'
    try {
      render(<Fresh authed />)
      await settle()
      pick('Anyone')
      expect(screen.getByText('Sign in to see trophies')).toBeTruthy()
      peek = 'member-id'
      answers.get_member_profile = [ok(CY)]
      walkTo('cy')
      await settle()
      answers.get_member_profile = [ok(ME)]
      walkTo('bo')
      await settle()
      await settle()
      expect(levels()).toEqual(['Me', 'Certain friends', 'Friends', 'Members'])
      expect(screen.queryByText('Sign in to see trophies')).toBeNull()
    } finally {
      BLOCKS[1].visibility = 'friends'
    }
  })

  /* found in review: the choice was kept when you went on to somebody else's page, which has no
     Seen-by row to undo it — previewing yourself as Anyone made a friend's page say "Sign in" */
  it('a preview of your own page does not follow you onto somebody else’s', async () => {
    answers.my_visibility_ceiling = [ok('public')]
    /* a Stats block a stranger may see, so the preview as Anyone draws it as a stranger would */
    BLOCKS[1].visibility = 'public'
    try {
      const view = render(<Fresh authed username="bo" />)
      await settle()
      fireEvent.click(
        within(screen.getByRole('group', { name: 'Preview this page as' })).getByRole('button', {
          name: 'Anyone',
        }),
      )
      expect(screen.getByText('Sign in to see trophies')).toBeTruthy()
      /* Cy shares a circuit with you and has a Snake best and ratings you can see */
      answers.get_member_profile = [
        ok({
          ...BO_FIELDS(),
          username: 'cy',
          is_me: false,
          shared_circuits: [{ name: 'Film club', people: [] }],
          movies_rated: 2,
          snake_best: BEST,
        }),
      ]
      answers.get_profile_blocks = [ok(BLOCKS)]
      answers.get_member_trophies = [ok([])]
      answers.list_achievements = [ok([])]
      view.rerender(<Fresh authed username="cy" />)
      await settle()
      await settle()
      expect(screen.queryByText('Sign in to see trophies')).toBeNull()
      expect(screen.getByText('0 trophies')).toBeTruthy()
      /* and the cards a preview leaves out are drawn here, where nobody is previewing */
      for (const heading of [/Circuits together/, /Movies/, /Snake$/, /People/])
        expect(screen.getByText(heading, { selector: 'h3' })).toBeTruthy()
    } finally {
      BLOCKS[1].visibility = 'friends'
    }
  })

  describe('the editor’s line about a stranger', () => {
    beforeEach(() => {
      localStorage.setItem('profile_open_in_edit_v1', 'edit')
      answers.my_visibility_ceiling = [ok('public')]
      answers.get_my_public_page = [ok(true)]
    })
    const STRANGER = /Published — a visitor who is not signed in sees/

    it('a page switched on that may not open says nothing about what a stranger sees', async () => {
      answers.may_i_publish_a_page = [ok(false)]
      render(<Fresh authed />)
      await settle()
      await settle()
      /* the editor is open, so the line's absence is a decision rather than a missing editor */
      expect(screen.getAllByRole('button', { name: /Done editing/ }).length).toBeGreaterThan(0)
      expect(screen.queryByText(STRANGER)).toBeNull()
    })

    it('a page that is open counts what a stranger sees, and nothing more', async () => {
      answers.may_i_publish_a_page = [ok(true)]
      render(<Fresh authed />)
      await settle()
      await settle()
      const line = screen.getByText(STRANGER)
      /* BLOCKS holds three, none of them set to Anyone */
      expect(line.textContent).toBe(
        'Published — a visitor who is not signed in sees 0 of 3 blocks.',
      )
    })

    /* found in the third review, beside the Seen-by note: the editor read publishing once too */
    it('hears the page published from the Account window', async () => {
      const { PublishCard } = await import('./AccountSettings')
      answers.may_i_publish_a_page = [ok(true)]
      /* the card's own read, the editor's, then one after the flip */
      answers.get_my_public_page = [ok(false), ok(false), ok(true)]
      answers.set_my_public_page = [ok(true)]
      render(
        <>
          <Fresh authed />
          {/* the switch is what is asked here, not the link to your page */}
          <PublishCard username={null} />
        </>,
      )
      await settle()
      await settle()
      expect(screen.getAllByRole('button', { name: /Done editing/ }).length).toBeGreaterThan(0)
      expect(screen.queryByText(STRANGER)).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Publish my page' }))
      await settle()
      expect(screen.getByText(STRANGER)).toBeTruthy()
    })
  })
})

/* Profile is mounted without a key and signing out does not navigate, so the page outlives the
   session — and the list was only ever replaced by a read that succeeded */
describe('the People list belongs to the session that read it', () => {
  it('a sign-out takes the last member’s list off the published page', async () => {
    const view = render(<Profile authed />)
    await settle()
    expect(within(card(/People/) as HTMLElement).getByText('Cy')).toBeTruthy()
    view.rerender(<Profile authed={false} />) // signed out, still on Bo's published page
    await settle()
    expect(screen.getByText(/Nothing public here/)).toBeTruthy() // the published page is drawn
    expect(screen.queryByText('Cy')).toBeNull()
    expect(screen.queryByText(/People/, { selector: 'h3' })).toBeNull()
  })

  it('a different member whose read fails is told so, never shown the last one’s list', async () => {
    answers.list_member_directory = [ok([{ username: 'cy', name: 'Cy', is_friend: true }]), refused]
    const view = render(<Profile authed />)
    await settle()
    view.rerender(<Profile authed={false} />)
    await settle()
    sessionUid = 'me-2'
    view.rerender(<Profile authed />) // somebody else signs in, on the same mounted page
    await settle()
    expect(calls.filter((fn) => fn === 'list_member_directory')).toHaveLength(2)
    expect(screen.getByText(/Couldn.t load the people list/)).toBeTruthy()
    expect(screen.queryByText('Cy')).toBeNull()
    expect(screen.getAllByText(/People/, { selector: 'h3' })).toHaveLength(1)
  })

  /* the other half of the reset (found in review): the case above starts from a read that
     ANSWERED, so it only goes red without `setPeople([])` — and the last member's failure, kept
     under the sign-out, would otherwise be said to the next one while their own read is out */
  it('the last member’s failure is not said to the next one while their read is out', async () => {
    const theirs = held()
    answers.list_member_directory = [refused, theirs.p]
    const view = render(<Profile authed />)
    await settle()
    expect(screen.getByText(/Couldn.t load the people list/)).toBeTruthy() // the first read failed
    view.rerender(<Profile authed={false} />)
    await settle()
    sessionUid = 'me-2'
    view.rerender(<Profile authed />)
    await settle()
    expect(calls.filter((fn) => fn === 'list_member_directory')).toHaveLength(2) // theirs is out
    expect(screen.getByText(/Stats/, { selector: 'h3' })).toBeTruthy() // Bo's page is drawn
    expect(screen.queryByText(/Couldn.t load the people list/)).toBeNull()
    theirs.release(ok([{ username: 'dee', name: 'Dee', is_friend: false }]))
    await settle()
    expect(within(card(/People/) as HTMLElement).getByText('Dee')).toBeTruthy()
  })
})

/* Gemini, 21 Dec: "Nothing on your page yet — no circuits yet, no ratings yet, no Snake score"
   under a page full of blocks. The line counts three cards and nothing else, so a page of songs
   and drawings read as empty. */
describe('the line under the page', () => {
  const ME = { ...BO_FIELDS(), is_me: true }
  const BIO = {
    id: 'b',
    block_type: 'bio',
    size: 'half',
    config: { text: 'Hi' },
    visibility: 'members',
  }
  const line = () =>
    screen.queryByText(/^(Nothing|Not) (on your page|here) yet — /)?.textContent ?? null

  it('calls your page empty only when nothing on it draws', async () => {
    answers.get_member_profile = [ok(ME)]
    answers.get_profile_blocks = [ok([])]
    render(<Profile authed />)
    await settle()
    expect(line()).toBe(
      'Nothing on your page yet — no circuits yet, no ratings yet, no Snake score — go set one.',
    )
  })

  it('with a block on it, names what is missing without calling the page empty', async () => {
    answers.get_member_profile = [ok(ME)]
    answers.get_profile_blocks = [ok([BIO])]
    render(<Profile authed />)
    await settle()
    expect(screen.getByText('Hi')).toBeTruthy()
    expect(line()).toBe(
      'Not on your page yet — no circuits yet, no ratings yet, no Snake score — go set one.',
    )
  })

  /* the blocks area is not drawn at all for a page of unfinished blocks — see ProfileBlocksView */
  it('a page of only empty blocks is still a page with nothing on it', async () => {
    answers.get_member_profile = [ok(ME)]
    answers.get_profile_blocks = [ok([{ ...BIO, config: {} }])]
    render(<Profile authed />)
    await settle()
    expect(line()).toMatch(/^Nothing on your page yet — /)
  })

  it('signed out, a published page with blocks is not "nothing here"', async () => {
    answers.get_public_profile = [ok({ ...BO, blocks: [{ ...BIO, visibility: 'public' }] })]
    render(<Profile authed={false} />)
    await settle()
    expect(screen.getByText('Hi')).toBeTruthy()
    expect(line()).toMatch(/^Not here yet — /)
  })

  /* The owner, 30 Dec 2026: it still said "no ratings yet" after rating. `movies_rated` was 0 for
     every member then, and is still 0 for somebody who has rated no films (§101), so it is 0 here.
     The achievements beside it count every rating. */
  describe('about ratings', () => {
    const rated = (have: number) =>
      ok([
        { module: 'reviewer', code: 'first_rating', label: 'Critic', note: '', goal: 1, have },
        /* another count on the same list, so the right one has to be asked for */
        { module: 'snake', code: 'first_score', label: 'Played', note: '', goal: 1, have: 9 },
      ])
    beforeEach(() => {
      answers.get_member_profile = [ok(ME)]
      answers.get_profile_blocks = [ok([])]
    })

    it('does not say "no ratings yet" to somebody who has rated', async () => {
      answers.list_achievements = [rated(3)]
      render(<Profile authed />)
      await settle()
      expect(line()).toBe(
        'Nothing on your page yet — no circuits yet, no Snake score — go set one.',
      )
    })

    it('says it to somebody who has not', async () => {
      answers.list_achievements = [rated(0)]
      render(<Profile authed />)
      await settle()
      expect(line()).toContain('no ratings yet')
    })

    it('says it only once that has been answered', async () => {
      const theirs = held()
      answers.list_achievements = [theirs.p]
      render(<Profile authed />)
      await settle()
      expect(line()).toContain('no circuits yet')
      expect(line()).not.toContain('ratings')
      theirs.release(rated(0))
      await settle()
      expect(line()).toContain('no ratings yet')
    })

    it('says nothing about them when that could not be read', async () => {
      answers.list_achievements = [refused]
      render(<Profile authed />)
      await settle()
      expect(line()).toContain('no circuits yet')
      expect(line()).not.toContain('ratings')
    })

    it('on a friend’s page, claims none only when that is the answer', async () => {
      const theirLine = () => screen.getByText(/^Nothing in common yet — /).textContent
      answers.get_member_profile = [ok({ ...BO, friend_status: 'friends' })]
      answers.list_achievements = [rated(2)]
      const view = render(<Profile authed />)
      await settle()
      expect(theirLine()).toBe('Nothing in common yet — no circuits together, no Snake score.')
      view.unmount()
      answers.list_achievements = [ok([])] // what a page you may not see answers
      render(<Profile authed />)
      await settle()
      expect(theirLine()).toContain('no ratings you can see')
    })

    /* signed out nothing asks for achievements, and there movies_rated is every rating */
    it('signed out, takes the page’s own count', async () => {
      answers.get_public_profile = [ok({ ...BO, blocks: [] })]
      render(<Profile authed={false} />)
      await settle()
      expect(line()).toContain('no ratings you can see')
    })

    /* the canvas keeps a profile open beside Ratings, and it read this when it opened */
    it('asks again when a rating is saved with the page open', async () => {
      answers.list_achievements = [rated(0), rated(1)]
      render(<Profile authed />)
      await settle()
      expect(line()).toContain('no ratings yet')
      act(() => ratingsChanged())
      await settle()
      expect(line()).not.toContain('ratings')
      expect(line()).toContain('no circuits yet')
    })
  })
})

/**
 * A rating saved in the next window of the canvas asks this page's reads again (review of PR 627,
 * 30 Dec 2026). It went through Retry, on every profile open, and Retry clears what it cannot read:
 * a save with no connection still announces itself, so it emptied the feed, the trophies and the
 * achievements of a page that had all three.
 */
describe('a rating saved while a profile is open', () => {
  const ME = { ...BO_FIELDS(), is_me: true }
  const TROPHY = { trophy_name: 'gold', at: '2026-11-01T00:00:00Z', handle: null, game_mode: null }
  const ACT = { module: 'snake', code: 'first_score', label: 'Played', note: '', goal: 1, have: 1 }
  const NEWER = { ...SNAKE, score: 5151 }
  const EXTRAS = ['get_member_activity', 'get_member_trophies', 'list_achievements']
  const save = async () => {
    act(() => ratingsChanged())
    await settle()
  }
  /** what the three reads have put on the page: the feed, and one medal and one achievement counted */
  const drawn = () => [
    screen.queryAllByText(/Scored \d+/).map((e) => e.textContent?.match(/\d{4}/)?.[0]),
    screen.queryByText('2 trophies') !== null,
  ]
  const FULL = [['4242'], true]
  beforeEach(() => {
    answers.get_member_profile = [ok(ME)]
    answers.get_member_activity = [ok([SNAKE]), refused]
    answers.get_member_trophies = [ok([TROPHY]), refused]
    answers.list_achievements = [ok([ACT]), refused]
  })

  it('leaves the page as it was when the answer does not come', async () => {
    render(<Profile authed />)
    await settle()
    expect(drawn()).toEqual(FULL)
    calls.length = 0
    await save()
    /* asked, all three, so what stays on screen stayed through the failure */
    expect(calls.filter((c) => EXTRAS.includes(c)).sort()).toEqual([...EXTRAS].sort())
    expect(drawn()).toEqual(FULL)
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
  })

  it('draws the new answer when it does', async () => {
    answers.get_member_activity = [ok([SNAKE]), ok([NEWER, SNAKE])]
    render(<Profile authed />)
    await settle()
    await save()
    expect(drawn()[0]).toEqual(['5151', '4242'])
  })

  it('asks nothing about somebody else’s page', async () => {
    answers.get_member_profile = [ok(BO)]
    render(<Profile authed />)
    await settle()
    calls.length = 0
    await save()
    expect(calls).toEqual([])
    expect(drawn()).toEqual(FULL)
  })

  it('takes a failure off the page when it is answered, and adds none when it is not', async () => {
    answers.get_member_activity = [refused, refused, ok([SNAKE])]
    render(<Profile authed />)
    await settle()
    const retry = () =>
      within(card(/Activity/) as HTMLElement).queryByRole('button', { name: 'Retry' })
    expect(retry()).toBeTruthy()
    await save()
    expect((retry() as HTMLButtonElement).disabled).toBe(false)
    expect(drawn()).toEqual([[], true])
    await save()
    expect(retry()).toBeNull()
    expect(drawn()).toEqual(FULL)
  })

  /* the page's own first read is still out when the rating is saved, and lands behind the newer one */
  it('is not undone by an answer that was asked for before it', async () => {
    const first = held()
    answers.get_member_activity = [first.p, ok([NEWER])]
    render(<Profile authed />)
    await settle()
    await save()
    expect(drawn()[0]).toEqual(['5151'])
    first.release(ok([SNAKE]))
    await settle()
    expect(drawn()[0]).toEqual(['5151'])
  })

  it('and a Retry that fails is still said', async () => {
    answers.get_member_activity = [refused]
    render(<Profile authed />)
    await settle()
    fireEvent.click(within(card(/Activity/) as HTMLElement).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText(/Couldn.t load activity/)).toBeTruthy()
  })
})

describe('the Movies card', () => {
  const ME = { ...BO_FIELDS(), is_me: true }

  it('says "1 movie rated" on a member’s page, and keeps the plural for more', async () => {
    answers.get_member_profile = [ok({ ...ME, movies_rated: 1 })]
    const view = render(<Profile authed />)
    await settle()
    expect(screen.getByText('movie rated in your shared circuits')).toBeTruthy()
    expect(screen.queryByText('movies rated in your shared circuits')).toBeNull()
    view.unmount()
    answers.get_member_profile = [ok({ ...ME, movies_rated: 2 })]
    render(<Profile authed />)
    await settle()
    expect(screen.getByText('movies rated in your shared circuits')).toBeTruthy()
    expect(screen.queryByText('movie rated in your shared circuits')).toBeNull()
  })

  it('says "1 movie rated" signed out and on the demo', async () => {
    answers.get_public_profile = [ok({ ...BO, movies_rated: 1, blocks: [] })]
    const view = render(<Profile authed={false} />)
    await settle()
    expect(screen.getByText('movie rated')).toBeTruthy()
    expect(screen.queryByText('movies rated')).toBeNull()
    view.unmount()
    window.location.hash = '#profile?demo=1'
    answers.get_demo_profile = [ok({ ...CY, movies_rated: 1, blocks: [] })]
    const shown = render(<Profile authed={false} />)
    await settle()
    expect(screen.getByText('movie rated')).toBeTruthy()
    expect(screen.queryByText('movies rated')).toBeNull()
    shown.unmount()
    answers.get_demo_profile = [ok({ ...CY, movies_rated: 105, blocks: [] })]
    render(<Profile authed={false} />)
    await settle()
    expect(screen.getByText('movies rated')).toBeTruthy()
    expect(screen.queryByText('movie rated')).toBeNull()
  })

  it('does not tell a member looking at the demo that its count is of circuits they share', async () => {
    /* get_demo_profile counts for a stranger, whoever is asking */
    window.location.hash = '#profile?demo=1'
    answers.get_demo_profile = [ok({ ...CY, movies_rated: 105, blocks: [] })]
    render(<Profile authed />)
    await settle()
    expect(screen.getByText('movies rated')).toBeTruthy()
    expect(screen.queryByText(/in your shared circuits/)).toBeNull()
  })
})

/**
 * A plain `#profile`, which is where a typed /profile lands (public/profile.html) and what an old
 * bookmark of the room holds. Asked by what the server is asked for, because the queue above answers
 * any name alike.
 */
describe('an address that names nobody', () => {
  const ME = { ...BO_FIELDS(), is_me: true }
  const noOne = () => screen.queryByText(/No one to show/)
  const loading = () => screen.queryByText('Loading profile…')
  const editor = () => screen.queryAllByRole('button', { name: /Done editing/ }).length > 0
  /** whose pages were read, in order, by the three ways there are to read one */
  const pagesRead = () =>
    asked
      .filter((a) => /^(get_member_profile|get_public_profile|get_demo_profile)$/.test(a.fn))
      .map((a) => `${a.fn}:${a.args?.p_username ?? ''}`)
  /* ⚠️ the page hears of it once, as from a link. happy-dom says so a moment later, and an event of
     our own beside it would turn the editor on by another way */
  const goTo = async (hash: string) => {
    window.location.hash = hash
    await act(() => new Promise<void>((r) => setTimeout(r)))
    await settle()
  }

  it('is your own page when you are signed in', async () => {
    window.location.hash = '#profile'
    answers.get_member_profile = [ok(ME)]
    render(<Profile authed myName="bo" />)
    await settle()
    expect(pagesRead()).toEqual(['get_member_profile:bo'])
    expect(noOne()).toBeNull()
    expect(screen.getByText('Nothing to show yet.')).toBeTruthy()
    /* the address is left as it was typed */
    expect(window.location.hash).toBe('#profile')
  })

  it('waits for your handle, which arrives after the page does', async () => {
    window.location.hash = '#profile'
    answers.get_member_profile = [ok(ME)]
    const view = render(<Profile authed myName={null} myNameReading />)
    await settle()
    expect(pagesRead()).toEqual([])
    expect(loading()).toBeTruthy()
    expect(noOne()).toBeNull()
    view.rerender(<Profile authed myName="bo" />)
    await settle()
    expect(pagesRead()).toEqual(['get_member_profile:bo'])
    expect(loading()).toBeNull()
    expect(noOne()).toBeNull()
  })

  it('a handle that could not be read is said, with Retry, and only where it was needed', async () => {
    window.location.hash = '#profile'
    const retry = vi.fn()
    const failed = (retrying: boolean) => (
      <Profile authed myName={null} myNameFailed={{ retry, retrying }} />
    )
    const view = render(failed(false))
    await settle()
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t load your profile.')
    expect(noOne()).toBeNull()
    expect(loading()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
    /* and while that is out it says so, and a second press cannot throw the answer away */
    view.rerender(failed(true))
    const button = screen.getByRole('button', { name: 'Retrying…' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    /* a page that names somebody never needed it */
    answers.get_member_profile = [ok(CY)]
    await goTo('#profile?u=cy')
    expect(pagesRead()).toEqual(['get_member_profile:cy'])
    expect(screen.queryByText(/your profile/)).toBeNull()
  })

  it('an account with no handle is told so, and does not load for ever', async () => {
    window.location.hash = '#profile'
    render(<Profile authed myName={null} />)
    await settle()
    expect(noOne()).toBeTruthy()
    expect(loading()).toBeNull()
    expect(pagesRead()).toEqual([])
  })

  /* the read view is what `beforeEach` set as this member's choice, so only the address asks for it */
  it('opens in the editor when the address asks for it, named or not', async () => {
    answers.get_member_profile = [ok(ME)]
    for (const [hash, opens] of [
      ['#profile', false],
      ['#profile?edit=look', true],
      ['#profile?u=bo&edit=look', true],
    ] as const) {
      window.location.hash = hash
      /* ⚠️ let the change be announced before the page is there to hear it: a page that is arrived
         on hears nothing, and hearing it turns the editor on by another way */
      await new Promise((r) => setTimeout(r))
      const view = render(<Profile authed myName="bo" />)
      await settle()
      expect(editor(), hash).toBe(opens)
      view.unmount()
    }
  })

  /* ⚠️ THE PAGE STAYS MOUNTED HERE, which the test above cannot ask about: it went on remembering
     whose page it had opened last, so coming back to yours from Cy's gave the read view */
  it('and again each time you come back to it from somebody else’s', async () => {
    window.location.hash = '#profile'
    answers.get_member_profile = [ok(ME), ok(CY), ok(ME), ok(CY), ok(ME), ok(CY), ok(ME)]
    render(<Profile authed myName="bo" />)
    await settle()
    expect(editor()).toBe(false)
    await goTo('#profile?u=cy')
    await goTo('#profile?u=bo&edit=look')
    expect(editor()).toBe(true)
    /* it was the address that asked, so it is not carried to the next page, or to yours without it */
    await goTo('#profile?u=cy')
    expect(editor()).toBe(false)
    await goTo('#profile')
    expect(editor()).toBe(false)
    /* and a member whose page opens in the editor, which is how everybody's starts */
    localStorage.setItem('profile_open_in_edit_v1', 'edit')
    await goTo('#profile?u=cy')
    await goTo('#profile')
    expect(editor()).toBe(true)
    expect(pagesRead().map((p) => p.split(':')[1])).toEqual([
      'bo',
      'cy',
      'bo',
      'cy',
      'bo',
      'cy',
      'bo',
    ])
  })

  it('a name in the address wins, and taking it away comes back to you', async () => {
    window.location.hash = '#profile'
    answers.get_member_profile = [ok(ME), ok(CY), ok(ME)]
    render(<Profile authed myName="bo" />)
    await settle()
    await goTo('#profile?u=cy')
    await goTo('#profile')
    expect(pagesRead()).toEqual([
      'get_member_profile:bo',
      'get_member_profile:cy',
      'get_member_profile:bo',
    ])
  })

  it('follows a new handle, and a different member signing in over you', async () => {
    window.location.hash = '#profile'
    answers.get_member_profile = [ok(ME)]
    const view = render(<Profile authed myName="bo" />)
    await settle()
    view.rerender(<Profile authed myName="bobby" />) // renamed on the Account page
    await settle()
    /* useMe drops the old handle at once, and reads the new one */
    view.rerender(<Profile authed myName={null} myNameReading />)
    await settle()
    expect(loading()).toBeTruthy()
    expect(screen.queryByText('Bo')).toBeNull()
    view.rerender(<Profile authed myName="cy" />)
    await settle()
    expect(pagesRead()).toEqual([
      'get_member_profile:bo',
      'get_member_profile:bobby',
      'get_member_profile:cy',
    ])
  })

  /* on the canvas the Profile window stays open while another room is pressed, and App writes that
     room's name in the address */
  it('another room’s address leaves the page that is open alone', async () => {
    answers.get_member_profile = [ok(CY)]
    window.location.hash = '#profile?u=cy'
    render(<Profile authed myName="bo" />)
    await settle()
    await goTo('#chat')
    await goTo('#games?play=park')
    expect(pagesRead()).toEqual(['get_member_profile:cy'])
    expect(screen.getAllByText('Cy').length).toBeGreaterThan(0)
  })

  it('the demo and a window of its own are not yours', async () => {
    window.location.hash = '#profile?demo=1'
    answers.get_demo_profile = [ok({ ...CY, blocks: [] })]
    const demo = render(<Profile authed myName="bo" />)
    await settle()
    expect(pagesRead()).toEqual(['get_demo_profile:'])
    demo.unmount()
    asked.length = 0
    window.location.hash = '#profile'
    answers.get_member_profile = [ok(CY)]
    render(<Profile authed username="cy" myName="bo" />)
    await settle()
    expect(pagesRead()).toEqual(['get_member_profile:cy'])
  })

  /* ⚠️ A HANDLE LEFT OVER FROM A SESSION MUST NOT BE ASKED ABOUT WITHOUT ONE: it would try the
     published page of whoever used this browser last */
  it('signed out, it is the sign-in line, and nobody is asked about', async () => {
    window.location.hash = '#profile'
    render(<Profile authed={false} myName="bo" />)
    await settle()
    expect(screen.getByText(/Profiles are for members/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'sign in' }).getAttribute('href')).toBe('#signin')
    expect(asked).toEqual([])
  })
})

/* /profile?u=somebody can be tried by anybody, with any name. The server gives a page that is not
   published and a name nobody has the same null (docs/2026-09-15-a-page-you-can-link.sql), and the
   page must not tell them apart either, nor tell either from a call that failed. */
describe('a name a stranger tries', () => {
  it('reads the same whether there is no such member, no published page, or no answer', async () => {
    const said: string[] = []
    for (const [who, answer] of [
      ['nobody-has-this', ok(null)],
      ['bo', ok(null)],
      ['bo', refused],
    ] as const) {
      asked.length = 0
      window.location.hash = '#profile?u=' + who
      answers.get_public_profile = [answer]
      const view = render(<Profile authed={false} />)
      await settle()
      expect(asked).toEqual([{ fn: 'get_public_profile', args: { p_username: who } }])
      said.push(view.container.innerHTML)
      view.unmount()
    }
    expect(said[0]).toMatch(/This page is not published/)
    expect(new Set(said).size).toBe(1)
  })
})
