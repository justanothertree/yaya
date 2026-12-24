// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { whenFollowed } from '../nav/followHere'
import { saveToLibrary } from '../audio/library'
import { saveArt } from '../draw/gallery'
import { savePreset } from '../audio/vizPresets'
import { savePet } from '../pets/pets'
import { recordWin } from '../park/records'
import { noteNotKept } from '../library/notKept'
import css from '../index.css?raw'

/**
 * Two Account cards when their read fails — rendered, not reasoned about. Your details used to
 * vanish as if you were not a member, and your circuits said "You're not in a circuit yet"
 * (Supabase failure audit, AccountSettings.tsx:270 and :891).
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

/* a Promise stands for a read still out — it answers when the test releases it */
let answers: Record<string, (Answer | Promise<Answer>)[]> = {}
function next(fn: string): Answer | Promise<Answer> {
  const q = answers[fn] ?? [ok([])]
  return q.length > 1 ? q.shift()! : q[0]
}
/* ⚠️ WHAT WAS ASKED, not only what was answered (found in review): a fake that dropped the
   arguments could not tell "make it members-only" from a button that asked to publish */
let calls: Array<{ fn: string; args?: Record<string, unknown> }> = []
const fake = {
  rpc: (fn: string, args?: Record<string, unknown>) => {
    calls.push({ fn, args })
    return Promise.resolve(next(fn))
  },
}

vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('../dev/previewMember', () => ({
  previewMember: false,
  PREVIEW_ME: { id: 'x', username: 'x', email: 'x' },
  PREVIEW_GROUPS: [],
}))
/* the whole Account page, for the link to your page: signed in, with the network stood in */
vi.mock('../finance/env', () => ({ hasFinanceSupabaseEnv: () => true }))
vi.mock('../finance/auth', () => ({
  cameFromPasswordReset: () => false,
  getSessionUser: () => Promise.resolve({ id: 'u1', email: 'ada@example.test' }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  peekPersistedUserId: () => 'u1',
  signOut: vi.fn(),
  updateUserEmail: vi.fn(),
  updateUserPassword: vi.fn(),
}))

const { AccountSettings, MemberProfileCard, CircuitsCard, PublishCard } = await import(
  './AccountSettings'
)

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })

const ME = {
  username: 'ada1',
  first_name: 'Ada',
  middle_name: null,
  last_name: 'L',
  email: 'ada@example.test',
  phone: null,
  birthday: null,
  address: null,
  venmo: null,
  cashapp: null,
  zelle: null,
}

beforeEach(() => {
  /* an account the publish switch is for, unless a test says otherwise — see 'who your page is open to' */
  answers = { get_my_profile: [ok([ME])], my_circuits: [ok([])], may_i_publish_a_page: [ok(true)] }
  calls = []
})
afterEach(cleanup)

describe('your info', () => {
  it('answers: the card', async () => {
    render(<MemberProfileCard canFinance={false} />)
    await settle()
    expect(screen.getByText('Your info')).toBeTruthy()
  })

  it('a failed read is said, with Retry — not a card that vanished', async () => {
    answers.get_my_profile = [refused, ok([ME])]
    render(<MemberProfileCard canFinance={false} />)
    await settle()
    expect(screen.getByText(/Couldn.t load your info/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText('Your info')).toBeTruthy()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
  })

  it('no profile row at all is a real "not a member yet": nothing to show', async () => {
    answers.get_my_profile = [ok([])]
    const { container } = render(<MemberProfileCard canFinance={false} />)
    await settle()
    expect(container.textContent).toBe('')
  })
})

describe('your circuits', () => {
  it('none is said as none', async () => {
    render(<CircuitsCard />)
    await settle()
    expect(screen.getByText(/You’re not in a circuit yet/)).toBeTruthy()
  })

  it('a failed read is said, never "not in a circuit yet"', async () => {
    answers.my_circuits = [
      refused,
      ok([{ id: 'c1', name: 'Tuesday crew', role: 'member', member_count: 3, is_owner: false }]),
    ]
    render(<CircuitsCard />)
    await settle()
    expect(screen.queryByText(/not in a circuit yet/)).toBeNull()
    expect(screen.getByText(/Couldn.t load your circuits/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText('Tuesday crew')).toBeTruthy()
  })

  /* ⚠️ A CIRCUIT'S NAME HAS NO LENGTH LIMIT AND NEEDS NO SPACE, and its owner picks it for
     everybody in it. Unbreakable, it set the least width of the page's one column, and every card
     on Account ran off a phone's right edge. `anywhere` and not `break-word`: only `anywhere`
     lowers the least width a column is sized from. happy-dom lays nothing out, so the rule is
     asked here and the width is the Browser pane's question at 320px. */
  it('lets a long circuit name with no spaces break, rather than widen the page', async () => {
    const name = 'TheCookFamilyFantasyLeague2026Season'.repeat(2)
    answers.my_circuits = [
      ok([{ id: 'g1', name, role: 'member', member_count: 2, is_owner: false, nickname: null }]),
    ]
    render(<CircuitsCard />)
    await settle()
    expect(screen.getByText(name).style.overflowWrap).toBe('anywhere')
  })
})

/**
 * The way to your own page, from the card about publishing it.
 *
 * ⚠️ THE CARD TOLD YOU TO OPEN YOUR PAGE AND HAD NO WAY TO. "Open your own page signed out, or
 * in a private window" sat on the Your page card, and nothing on the whole Account page linked
 * there — PublishCard reads only whether the page is published, so it never knew whose page it
 * was. It is handed the handle now, the same one the menu's My profile uses.
 *
 * ⚠️ AND THE LINK DOES NOT WAIT FOR THE PUBLISH READ. The card drew nothing while that read was
 * out, and none of the card's states — out, failed, members-only, published, or a switch that is
 * not yours to use — has anything to do with whether your page exists, so the door is asked for
 * in every one of them.
 */
describe('your page', () => {
  const link = () => screen.getByRole('link', { name: /view my page/i }).getAttribute('href')

  it('links to your own page while it is members-only', async () => {
    answers.get_my_public_page = [ok(false)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.getByRole('button', { name: /publish my page/i })).toBeTruthy()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('and once it is published', async () => {
    answers.get_my_public_page = [ok(true)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.getByRole('button', { name: /members-only/i })).toBeTruthy()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('and before the publish read has answered', () => {
    answers.get_my_public_page = [ok(false)]
    /* no settle: the read is still out, which is the state the card used to draw nothing in */
    render(<PublishCard username="ada1" />)
    expect(screen.queryByRole('button', { name: /publish my page/i })).toBeNull()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('and when the publish read failed', async () => {
    answers.get_my_public_page = [refused]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.queryByRole('button', { name: /publish my page/i })).toBeNull()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('and when the switch is not yours to use', async () => {
    answers.get_my_public_page = [ok(false)]
    answers.may_i_publish_a_page = [ok(false)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.getByText(/Pages can.t be opened to people without an account yet/)).toBeTruthy()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('a handle is written into the link as a fragment value, not as more of the fragment', async () => {
    answers.get_my_public_page = [ok(false)]
    render(<PublishCard username="a&b c" />)
    await settle()
    expect(link()).toBe('#profile?u=a%26b%20c')
  })

  /* ⚠️ ON THE CANVAS THE BAR GOES STALE: Account and your page are windows side by side, and the
     bar still says `#profile?u=ada1` from the last press — a plain link to that is no navigation at
     all, so a closed or off-screen page window stayed where it was. Asked through followHere, App
     hears every press, the way it hears a nav tab (see PaintNote.test.tsx for the same walk). */
  it('asks App to bring your page forward on every press, wherever the address bar stands', async () => {
    answers.get_my_public_page = [ok(false)]
    render(<PublishCard username="ada1" />)
    await settle()
    for (const from of ['#account', '#profile?u=ada1']) {
      window.location.hash = from
      await new Promise((r) => setTimeout(r, 20))
      const asked: string[] = []
      const off = whenFollowed((to) => asked.push(to + ' ' + window.location.hash))
      fireEvent.click(screen.getByRole('link', { name: /view my page/i }))
      off()
      expect([from, asked]).toEqual([from, ['profile #profile?u=ada1']])
    }
  })

  it('no handle yet: no link to nowhere', async () => {
    answers.get_my_public_page = [ok(false)]
    render(<PublishCard username={null} />)
    await settle()
    expect(screen.getByRole('button', { name: /publish my page/i })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /view my page/i })).toBeNull()
  })

  /**
   * ⚠️ THE LINK STOOD WHERE THE PUBLISH BUTTON WAS ABOUT TO BE. While the read was out the card was
   * the heading and the link; when it answered "members only", the sentence and the switch row
   * went in BETWEEN them, so the link moved down and Publish my page took its place. On a wide
   * screen the sentence is one line, and by the stylesheet's sizes the button covered the lower
   * part of where the link had been — a press meant for View my page, landing as a slow read
   * answered, published the page, and every block marked "Anyone" was open to anyone with the link.
   *
   * So the question is about ORDER, which is the one thing here that decides it: the card is a
   * single column with nothing reordered or lifted out of the flow, so whatever is drawn before the
   * link is what is above it. Nothing may be added there when the read answers — then the link
   * cannot move, and the switch can only arrive below it. Pixels are the Browser pane's question;
   * happy-dom lays nothing out.
   */
  it.each([
    ['members-only', false, true, /publish my page/i],
    ['published', true, true, /members-only/i],
    /* the way back, on a card whose switch is not yours to use — it answers in the same place */
    ['switched on, for an account that may not publish', true, false, /make it members-only/i],
  ])(
    'the publish read answering %s adds nothing above the link, so the switch lands below it',
    async (_state, on, may, button) => {
      let release!: (a: Answer) => void
      answers.get_my_public_page = [new Promise<Answer>((r) => (release = r))]
      answers.may_i_publish_a_page = [ok(may)]
      const { container } = render(<PublishCard username="ada1" />)
      await settle()
      const door = () => screen.getByRole('link', { name: /view my page/i })
      /* everything drawn before the link that is not the card holding it */
      const above = () =>
        [...container.querySelectorAll('*')]
          .filter((el) => !el.contains(door()))
          .filter((el) => el.compareDocumentPosition(door()) & Node.DOCUMENT_POSITION_FOLLOWING)
          .map((el) => el.outerHTML)
      const before = above()
      expect(before.length).toBeGreaterThan(0)

      release(ok(on))
      await settle()
      const sw = screen.getByRole('button', { name: button })
      expect(above()).toEqual(before)
      expect(sw.compareDocumentPosition(door()) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    },
  )
})

/**
 * The same link, asked of the whole Account page rather than of the card handed a handle by hand.
 *
 * ⚠️ EVERY CASE ABOVE PASSES THE HANDLE IN DIRECTLY, so they say the card CAN draw the door and
 * nothing about whether the page gives it a handle to draw it with. Dropping that one prop would
 * have brought back the missing link with all of them green — and the last of them reading a
 * dropped prop as "no handle yet".
 *
 * ⚠️ AND A RENAME ON THIS PAGE IS THE LIKELIEST WAY TO MAKE THE HANDLE STALE. The handle row sits
 * three cards above, and the app read your handle at sign-in and never again — so a link built
 * from that alone went to `#profile?u=<the handle you just gave up>`, which is "No member named …"
 * about your own page. The page follows a rename itself, and tells the app the new handle so the
 * menu's My profile follows too — what the app does with it, a failed read after it included, is
 * asked in src/hooks/useMe.test.tsx.
 */
describe('the Account page', () => {
  const link = () => screen.getByRole('link', { name: /view my page/i }).getAttribute('href')

  it('gives the card your handle, so the link is to your page', async () => {
    answers.get_my_public_page = [ok(false)]
    render(<AccountSettings canFinance={false} username="ada1" onRenamed={vi.fn()} />)
    await settle()
    expect(link()).toBe('#profile?u=ada1')
  })

  it('and after you rename yourself on it, the link is to the new handle — and the app is told', async () => {
    answers.get_my_public_page = [ok(false)]
    answers.rename_my_handle = [ok('ada2')]
    const told = vi.fn()
    render(<AccountSettings canFinance={false} username="ada1" onRenamed={told} />)
    await settle()
    expect(link()).toBe('#profile?u=ada1')

    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Your handle' }), {
      target: { value: 'ada2' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await settle()

    expect(screen.getByText('@ada2')).toBeTruthy()
    expect(link()).toBe('#profile?u=ada2')
    expect(told).toHaveBeenCalledWith('ada2')
  })

  /* ⚠️ AN EMAIL ADDRESS IS ONE UNBREAKABLE RUN — neither '.' nor '@' is a place a line may break
     — so a long sign-in email did to the page what a long circuit name did. The rule is on the
     address itself; how wide it is drawn is the Browser pane's question, as above. */
  it('lets the email you are signed in as break, rather than widen the page', async () => {
    render(<AccountSettings canFinance={false} username="ada1" onRenamed={vi.fn()} />)
    await settle()
    const email = screen.getByText('ada@example.test')
    expect(email.parentElement?.textContent).toBe('Signed in as ada@example.test')
    expect(email.style.overflowWrap).toBe('anywhere')
  })
})

/**
 * "Your page" — the switch that decides whether a link works for strangers. ⚠️ `get_public_profile`
 * serves a page only while `may_publish_a_page` admits its owner, which today is the admin alone,
 * and nothing on the card asked: every member was offered "Publish my page", told "Your page is
 * live", and shown "● Live to anyone with the link" about a page a stranger could not open.
 */
describe('who your page is open to', () => {
  const NOT_YET = /Pages can.t be opened to people without an account yet/

  it('a member who may not publish is not offered it, and is told why in one line', async () => {
    answers.get_my_public_page = [ok(false)]
    answers.may_i_publish_a_page = [ok(false)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.getByText(NOT_YET)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Publish my page' })).toBeNull()
    expect(screen.queryByText(/“Anyone” starts meaning anyone at all/)).toBeNull()
  })

  /* the dead switch was pressed by somebody: the way back stays, and nothing says it is live */
  it('a page already switched on is not called live, and can be switched back', async () => {
    answers.get_my_public_page = [ok(true)]
    answers.may_i_publish_a_page = [ok(false)]
    answers.set_my_public_page = [ok(false)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.queryByText('● Live to anyone with the link')).toBeNull()
    expect(screen.queryByText(/Anyone with the link can open your page/)).toBeNull()
    expect(screen.getByText(NOT_YET)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Make it members-only' }))
    await settle()
    expect(calls.filter((c) => c.fn === 'set_my_public_page').map((c) => c.args)).toEqual([
      { p_on: false },
    ])
    expect(screen.queryByRole('button', { name: 'Make it members-only' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Publish my page' })).toBeNull()
  })

  it('an account that may publish keeps the switch', async () => {
    answers.get_my_public_page = [ok(false)]
    answers.may_i_publish_a_page = [ok(true)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.getByRole('button', { name: 'Publish my page' })).toBeTruthy()
    expect(screen.queryByText(NOT_YET)).toBeNull()
  })

  it('and its published page says so', async () => {
    answers.get_my_public_page = [ok(true)]
    answers.may_i_publish_a_page = [ok(true)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.getByText('● Live to anyone with the link')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Make it members-only' })).toBeTruthy()
    /* found in review: get_public_profile hands a stranger the name, the Snake best and the film
       count with no setting asked, so "only what you set to Anyone" understated it */
    const says = screen.getByText(/Anyone with the link can open your page/).textContent ?? ''
    expect(says).not.toMatch(/only what you set/)
    expect(says).toMatch(/name/)
    expect(says).toMatch(/Snake best/)
    expect(says).toMatch(/films/)
    /* found in the second review: and member_since, which the page heads with "member since" */
    expect(says).toMatch(/when you joined/)
  })

  /* ⚠️ never "may publish" from a read that failed, and never a card that silently vanished */
  it('a failed read is said, with Retry — not the switch, and not nothing', async () => {
    answers.get_my_public_page = [ok(false)]
    answers.may_i_publish_a_page = [refused, ok(true)]
    render(<PublishCard username="ada1" />)
    await settle()
    expect(screen.getByText(/Couldn.t load who your page is open to/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Publish my page' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Publish my page' })).toBeTruthy()
  })
})

/**
 * What the account does not have, as the Account page says it.
 *
 * ⚠️ A LINE CAN OUTLIVE ITS ITEM. The sync reads the library once and awaits each send, so a
 * picture deleted while it ran is still answered for — and this page printed every entry it was
 * given, where Paint had always asked its own gallery first. "In this browser, not on your
 * account" about something deleted is false twice. The page covers every kind, so every kind is
 * put here, beside one of each that is gone.
 *
 * Last in the file on purpose: the stores are module state, and a park record cannot be deleted.
 */
describe('what the account does not have', () => {
  const pic = (name: string) => ({
    v: 1 as const,
    name,
    ratio: 1,
    bg: null,
    strokes: [{ t: 'brush' as const, c: '#7c3f4a', a: 1, w: 0.04, p: [0.1, 0.9, 0.9, 0.1] }],
  })
  const tune = (name: string) => ({
    v: 1,
    name,
    bpm: 96,
    bars: 1,
    layers: [
      {
        instrument: 'pad',
        muted: false,
        len: 2,
        fx: {},
        events: [
          { t: 0, midi: 64, on: true },
          { t: 0.5, midi: 64, on: false },
        ],
      },
    ],
  })
  const lines = () => [...document.querySelectorAll('.backup-off')].map((p) => p.textContent)

  it('names what is still in this browser, of every kind — and nothing that has gone', async () => {
    expect(saveToLibrary('song', tune('Reel') as never)).not.toBeNull()
    expect(saveToLibrary('loop', tune('Groove') as never)).not.toBeNull()
    expect(saveArt(pic('Dawn'))).not.toBeNull()
    savePreset('Neon', { hue: 200, glow: 0.4 })
    expect(savePet('Rex', pic('Rex'))).not.toBeNull()
    recordWin('Boss', 30, 1)
    /* the gone ones first, so a page that does not ask would name them before anything else —
       and a minion called Dawn, which a drawing called Dawn is not */
    const gone = [
      ['song', 'Old song'],
      ['loop', 'Old loop'],
      ['art', 'Old drawing'],
      ['look', 'Old look'],
      ['pet', 'Old minion'],
      ['pet', 'Dawn'],
    ]
    const here = [
      ['song', 'Reel'],
      ['loop', 'Groove'],
      ['art', 'Dawn'],
      ['look', 'Neon'],
      ['pet', 'Rex'],
      ['wins', 'park'],
    ]
    for (const [kind, name] of [...gone, ...here]) noteNotKept(kind, name, 'too-big', 'u1')

    render(<AccountSettings canFinance={false} username="ada1" onRenamed={vi.fn()} />)
    await settle()
    expect(lines()).toEqual([
      'In this browser, not on your account — too big: song “Reel”, loop “Groove”, drawing “Dawn”, look “Neon”, minion “Rex”, park records “park”.',
    ])
  })

  /* ⚠️ A NAME MAY BE 60 CHARACTERS WITH NO SPACE, and these lines repeat names in full — so they
     must break inside one, or they run past the card's edge on a phone. happy-dom lays nothing
     out: the rule is asked here, and the width is the Browser pane's question at 375px. */
  it('can break inside a long name, rather than run past the card', () => {
    const rule = css.match(/(?:^|\n)\.backup-off\s*\{([^}]*)\}/)
    expect(rule, 'no .backup-off rule in index.css').not.toBeNull()
    expect(rule![1]).toMatch(/overflow-wrap:\s*anywhere/)
  })
})
