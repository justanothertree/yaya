// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The Certain friends chooser when the friends list cannot be read — rendered.
 *
 * `friendRoster` turned a failed `list_friends` into `friends: []` and kept it at module level
 * until a reload, so every chooser on the site then said "You haven’t added any friends yet, so
 * this is the same as Only me for now" — about items whose stored list DOES let friends see them
 * (Supabase failure audit, friendRoster.ts:66). A failure is said, with Retry, and is never kept
 * as an answer: the next chooser to open asks again.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

const QUILL = { username: 'quill', name: 'Quill', status: 'accepted', direction: 'out' }
/** a request, not a friend — `list_friends` sends both and the chooser offers only friends */
const PENDING = { username: 'marlow', name: 'Marlow', status: 'pending', direction: 'in' }
const NEAR = { id: 'c1', name: 'Nearest', members: [{ username: 'quill', name: 'Quill' }] }

/**
 * what each rpc answers, one entry per call, the last repeating; `'throw'` rejects instead, and a
 * promise is an answer still on its way
 */
let answers: Record<string, (Answer | 'throw' | Promise<Answer>)[]> = {}
const calls: string[] = []
type Heard = (event: string, session: { user: { id: string } } | null) => void
/** whoever listens to the session, and who is signed in when they start listening */
const sessionListeners: Heard[] = []
let signedIn = 'ann'
const fake = {
  rpc: (fn: string) => {
    calls.push(fn)
    const q = answers[fn] ?? [refused]
    const a = q.length > 1 ? q.shift()! : q[0]
    return a === 'throw' ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(a)
  },
  auth: {
    onAuthStateChange: (hear: Heard) => {
      sessionListeners.push(hear)
      hear('INITIAL_SESSION', { user: { id: signedIn } })
      return { data: { subscription: { unsubscribe: () => {} } } }
    },
  },
}
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => fake,
  getSupabaseClientOrNull: () => fake,
  isSessionDefinitelyDead: () => false,
}))
vi.mock('../dev/previewMember', () => ({ previewMember: false }))

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

/**
 * ⚠️ A FRESH COPY OF THE MODULES FOR EVERY TEST, because the roster is cached at module level on
 * purpose (one answer for twenty choosers) — and a test that inherits the last test's cache is
 * asking a question the server is never sent.
 */
let CertainChooser: typeof import('./CertainChooser').CertainChooser
let rosterChanged: typeof import('./friendRoster').rosterChanged
beforeEach(async () => {
  vi.resetModules()
  ;({ CertainChooser } = await import('./CertainChooser'))
  /* the same instance the chooser just loaded: the registry was reset once, above */
  ;({ rosterChanged } = await import('./friendRoster'))
  calls.length = 0
  sessionListeners.length = 0
  signedIn = 'ann'
  answers = { list_friends: [ok([QUILL, PENDING])], my_visibility_circles: [ok([NEAR])] }
})
afterEach(cleanup)

const chooser = (value: string[] = ['quill']) => (
  <CertainChooser value={value} onChange={() => {}} />
)
const NO_FRIENDS = /haven.t added any friends/

describe('a friends list that answered', () => {
  it('offers the friends, not the requests, and the circles', async () => {
    render(chooser())
    await settle()
    expect(screen.getByRole('button', { name: /Quill/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Marlow/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Nearest/ })).toBeTruthy()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
  })

  /* the honest empty state is still drawn — from an answer */
  it('with nobody on it says so: the same as Only me', async () => {
    answers.list_friends = [ok([PENDING])]
    render(chooser([]))
    await settle()
    expect(screen.getByText(NO_FRIENDS)).toBeTruthy()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
  })
})

describe('a friends list that failed', () => {
  it('is said, with Retry — never "you haven’t added any friends"', async () => {
    answers.list_friends = [refused, ok([QUILL])]
    render(chooser())
    await settle()
    expect(screen.queryByText(NO_FRIENDS)).toBeNull()
    const notice = screen.getByText(/Couldn.t load your friends/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
    expect(screen.getByRole('button', { name: /Quill/ })).toBeTruthy()
  })

  it('that threw is a failure too, not an empty list', async () => {
    answers.list_friends = ['throw']
    render(chooser())
    await settle()
    expect(screen.queryByText(NO_FRIENDS)).toBeNull()
    expect(screen.getByText(/Couldn.t load your friends/)).toBeTruthy()
  })

  /* the friends arrived and the circles did not: a roster with its circles quietly missing would
     drop "Fill from a circle" with no word, so the two are one answer */
  it('because its circles failed is said, not drawn without them', async () => {
    answers.my_visibility_circles = [refused]
    render(chooser())
    await settle()
    expect(screen.getByText(/Couldn.t load your friends/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Quill/ })).toBeNull()
  })

  it('is not kept: the next chooser to open asks again', async () => {
    answers.list_friends = [refused, ok([QUILL])]
    render(chooser())
    await settle()
    expect(screen.getByText(/Couldn.t load your friends/)).toBeTruthy()
    cleanup()
    render(chooser())
    await settle()
    expect(calls.filter((c) => c === 'list_friends')).toHaveLength(2)
    expect(screen.queryByText(NO_FRIENDS)).toBeNull()
    expect(screen.getByRole('button', { name: /Quill/ })).toBeTruthy()
  })

  /* the block editor mounts one chooser per block, and one Retry is one question for all of them */
  it('Retry on one chooser answers every chooser on the page', async () => {
    answers.list_friends = [refused, ok([QUILL])]
    render(
      <>
        {chooser()}
        {chooser([])}
      </>,
    )
    await settle()
    const notices = screen.getAllByText(/Couldn.t load your friends/)
    expect(notices).toHaveLength(2)
    expect(calls.filter((c) => c === 'list_friends')).toHaveLength(1)
    fireEvent.click(within(notices[0]).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
    expect(screen.getAllByRole('button', { name: /Quill/ })).toHaveLength(2)
  })

  it('an answer that arrived is kept: a second chooser does not ask again', async () => {
    render(chooser())
    await settle()
    cleanup()
    render(chooser())
    expect(screen.getByRole('button', { name: /Quill/ })).toBeTruthy()
    expect(calls.filter((c) => c === 'list_friends')).toHaveLength(1)
  })
})

/**
 * ⚠️ THE ROSTER BELONGS TO THE ACCOUNT THAT READ IT. The page outlives a session — nothing reloads
 * on a sign-out or on signing in as somebody else — and the roster is kept at module level, so it
 * was kept across accounts: the next member's chooser offered the last member's friends.
 */
describe('a different account', () => {
  const BRAMBLE = { username: 'bramble', name: 'Bramble', status: 'accepted', direction: 'out' }
  const say = (event: string, id: string | null) =>
    act(async () => {
      for (const hear of sessionListeners) hear(event, id ? { user: { id } } : null)
      for (let i = 0; i < 20; i++) await Promise.resolve()
    })
  const friendCalls = () => calls.filter((c) => c === 'list_friends').length

  it('signing in as somebody else drops the last member’s friends and asks for theirs', async () => {
    answers.list_friends = [ok([QUILL]), ok([BRAMBLE])]
    render(chooser([]))
    await settle()
    expect(screen.getByRole('button', { name: /Quill/ })).toBeTruthy()
    await say('SIGNED_IN', 'bo')
    expect(screen.queryByRole('button', { name: /Quill/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Bramble/ })).toBeTruthy()
    expect(friendCalls()).toBe(2)
  })

  it('signing out drops them, and asks nothing for nobody', async () => {
    render(chooser([]))
    await settle()
    await say('SIGNED_OUT', null)
    expect(screen.queryByRole('button', { name: /Quill/ })).toBeNull()
    expect(friendCalls()).toBe(1)
  })

  it('an answer still on its way for the last member is never drawn for the next', async () => {
    let answerAnn: (a: Answer) => void = () => {}
    answers.list_friends = [new Promise<Answer>((r) => (answerAnn = r)), ok([BRAMBLE])]
    render(chooser([]))
    await settle()
    await say('SIGNED_IN', 'bo')
    expect(screen.getByRole('button', { name: /Bramble/ })).toBeTruthy()
    answerAnn(ok([QUILL]))
    await settle()
    expect(screen.queryByRole('button', { name: /Quill/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Bramble/ })).toBeTruthy()
  })

  /* the auth library also says "no session" for a moment mid-refresh; that is nobody leaving */
  it('the same member refreshing, or a null session that is not a sign-out, keeps the answer', async () => {
    render(chooser([]))
    await settle()
    await say('TOKEN_REFRESHED', 'ann')
    await say('TOKEN_REFRESHED', null)
    expect(screen.getByRole('button', { name: /Quill/ })).toBeTruthy()
    expect(friendCalls()).toBe(1)
  })
})

/**
 * ⚠️ A CIRCLE IS COPIED WHEN IT IS PRESSED, SO THE COPY HAS TO BE OF THE CIRCLE AS IT IS NOW. The
 * roster is kept for twenty choosers, and nothing used to drop it while the same member stayed
 * signed in — so taking somebody out of a circle on Account and then pressing that circle in a
 * chooser put them back on a list, where the server keeps them because they are still a friend.
 * CirclesCard says `rosterChanged()` after every write that saved.
 */
describe('a circle that changed', () => {
  const MARLOW = { username: 'marlow', name: 'Marlow', status: 'accepted', direction: 'in' }
  /** before the edit: two in it */
  const NEAR_BEFORE = {
    ...NEAR,
    members: [
      { username: 'quill', name: 'Quill' },
      { username: 'marlow', name: 'Marlow' },
    ],
  }
  const circleCalls = () => calls.filter((c) => c === 'my_visibility_circles').length

  it('is read again, and a press fills from the circle as it is now', async () => {
    answers.list_friends = [ok([QUILL, MARLOW])]
    answers.my_visibility_circles = [ok([NEAR_BEFORE]), ok([NEAR])]
    const sent: string[][] = []
    render(<CertainChooser value={[]} onChange={(next) => sent.push(next)} />)
    await settle()
    expect(screen.getByRole('button', { name: /Nearest/ }).textContent).toBe('Nearest (2)')
    await act(async () => rosterChanged())
    await settle()
    /* the press first: marlow on this list is the grant the member had just taken back */
    fireEvent.click(screen.getByRole('button', { name: /Nearest/ }))
    expect(sent).toEqual([['quill']])
    expect(screen.getByRole('button', { name: /Nearest/ }).textContent).toBe('Nearest (1)')
    expect(circleCalls()).toBe(2)
  })

  it('with no chooser open, the next one to open asks rather than drawing the old circle', async () => {
    answers.list_friends = [ok([QUILL, MARLOW])]
    answers.my_visibility_circles = [ok([NEAR_BEFORE]), ok([NEAR])]
    render(chooser([]))
    await settle()
    cleanup()
    rosterChanged()
    expect(circleCalls()).toBe(1)
    render(chooser([]))
    await settle()
    expect(circleCalls()).toBe(2)
    expect(screen.getByRole('button', { name: /Nearest/ }).textContent).toBe('Nearest (1)')
  })

  it('an answer still on its way from before the change is never drawn', async () => {
    let answerOld: (a: Answer) => void = () => {}
    answers.list_friends = [ok([QUILL, MARLOW])]
    answers.my_visibility_circles = [new Promise<Answer>((r) => (answerOld = r)), ok([NEAR])]
    render(chooser([]))
    await settle()
    await act(async () => rosterChanged())
    await settle()
    expect(screen.getByRole('button', { name: /Nearest/ }).textContent).toBe('Nearest (1)')
    answerOld(ok([NEAR_BEFORE]))
    await settle()
    expect(screen.getByRole('button', { name: /Nearest/ }).textContent).toBe('Nearest (1)')
  })

  /**
   * ⚠️ `rosterChanged` REACHES ONLY THE PAGE THAT SAVED. Taking somebody out of a circle in another
   * tab, or on the phone while the desktop sat open, said nothing to this page, and its chooser
   * went on copying the circle as it was — a grant the member had just taken back. Coming back to
   * the page, or opening a chooser, is when an edit made elsewhere can have happened, so that is
   * when the roster is read again.
   *
   * The clock is stubbed, and the ages below are claims about the world rather than the constant:
   * ten seconds stands for a quick trip to Account and back, which must be read again; one second
   * is a single return's burst of events, which must be one question. A threshold of thirty seconds
   * fails the first, and that is the point of it.
   */
  describe('edited somewhere else', () => {
    let clock = 0
    beforeEach(() => {
      clock = 1_800_000_000_000
      vi.spyOn(Date, 'now').mockImplementation(() => clock)
    })
    afterEach(() => {
      Reflect.deleteProperty(document, 'visibilityState')
      vi.restoreAllMocks()
    })
    const friendCalls = () => calls.filter((c) => c === 'list_friends').length
    const nearest = () => screen.getByRole('button', { name: /Nearest/ }).textContent
    /** the window regaining focus, and nothing else */
    const focus = () =>
      act(async () => {
        window.dispatchEvent(new Event('focus'))
        for (let i = 0; i < 20; i++) await Promise.resolve()
      })
    /** the page coming back as a browser says it: the window regains focus and the tab shows */
    const comeBack = () =>
      act(async () => {
        window.dispatchEvent(new Event('focus'))
        document.dispatchEvent(new Event('visibilitychange'))
        for (let i = 0; i < 20; i++) await Promise.resolve()
      })
    const tab = (state: 'hidden' | 'visible') =>
      act(async () => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
        document.dispatchEvent(new Event('visibilitychange'))
        for (let i = 0; i < 20; i++) await Promise.resolve()
      })

    it('the window regaining focus reads it again, and a press fills from it as it is now', async () => {
      answers.list_friends = [ok([QUILL, MARLOW])]
      answers.my_visibility_circles = [ok([NEAR_BEFORE]), ok([NEAR])]
      const sent: string[][] = []
      render(<CertainChooser value={[]} onChange={(next) => sent.push(next)} />)
      await settle()
      expect(nearest()).toBe('Nearest (2)')
      clock += 10_000
      await focus()
      expect(friendCalls()).toBe(2)
      expect(circleCalls()).toBe(2)
      fireEvent.click(screen.getByRole('button', { name: /Nearest/ }))
      expect(sent).toEqual([['quill']])
      expect(nearest()).toBe('Nearest (1)')
    })

    /* a return fires both, in the same moment: one question, not two */
    it('focus and the tab showing together ask once', async () => {
      render(chooser([]))
      await settle()
      clock += 10_000
      await comeBack()
      expect(friendCalls()).toBe(2)
      expect(circleCalls()).toBe(2)
    })

    it('a tab shown again reads it again; a tab hidden does not', async () => {
      answers.list_friends = [ok([QUILL, MARLOW])]
      answers.my_visibility_circles = [ok([NEAR_BEFORE]), ok([NEAR])]
      render(chooser([]))
      await settle()
      clock += 10_000
      await tab('hidden')
      expect(circleCalls()).toBe(1)
      await tab('visible')
      expect(circleCalls()).toBe(2)
      expect(nearest()).toBe('Nearest (1)')
    })

    it('a return within a second of the last answer asks nothing', async () => {
      answers.list_friends = [ok([QUILL, MARLOW])]
      answers.my_visibility_circles = [ok([NEAR_BEFORE]), ok([NEAR])]
      render(chooser([]))
      await settle()
      clock += 1_000
      await comeBack()
      expect(circleCalls()).toBe(1)
    })

    it('with no chooser open, a return asks nothing', async () => {
      render(chooser([]))
      await settle()
      cleanup()
      clock += 10_000
      await comeBack()
      expect(circleCalls()).toBe(1)
    })

    /* the half that makes the line above safe: nobody was drawing the old answer, and the next
       chooser to open must not copy it. ⚠️ ASSERTED BEFORE THE ANSWER LANDS (found in review):
       the mount asks quietly, so the old circle is on screen for that round trip, and a test that
       settled first only ever saw the new one */
    it('the next chooser to open after an old answer asks, and copies nothing from it meanwhile', async () => {
      let answerNew: (a: Answer) => void = () => {}
      answers.list_friends = [ok([QUILL, MARLOW])]
      answers.my_visibility_circles = [
        ok([NEAR_BEFORE]),
        new Promise<Answer>((r) => (answerNew = r)),
      ]
      render(chooser([]))
      await settle()
      cleanup()
      clock += 10_000
      const sent: string[][] = []
      render(<CertainChooser value={[]} onChange={(next) => sent.push(next)} />)
      await settle()
      expect(circleCalls()).toBe(2)
      fireEvent.click(screen.getByRole('button', { name: /Nearest/ }))
      expect(sent).toEqual([])
      expect(screen.getByText(/Checking your circles/)).toBeTruthy()
      answerNew(ok([NEAR]))
      await settle()
      expect(nearest()).toBe('Nearest (1)')
      fireEvent.click(screen.getByRole('button', { name: /Nearest/ }))
      expect(sent).toEqual([['quill']])
      expect(screen.queryByText(/Checking your circles/)).toBeNull()
    })

    /* quietly: every chooser on the page flashing "Loading your friends…" at each tab switch would
       be the store's own noise, and the names are still the best there is until the new answer
       lands — but a circle is COPIED when pressed, so the old one is drawn and not pressable */
    it('keeps the old answer drawn while the new one is on its way, and copies no circle from it', async () => {
      let answerNew: (a: Answer) => void = () => {}
      answers.list_friends = [ok([QUILL, MARLOW])]
      answers.my_visibility_circles = [
        ok([NEAR_BEFORE]),
        new Promise<Answer>((r) => (answerNew = r)),
      ]
      const sent: string[][] = []
      render(<CertainChooser value={[]} onChange={(next) => sent.push(next)} />)
      await settle()
      clock += 10_000
      await comeBack()
      expect(circleCalls()).toBe(2)
      expect(screen.queryByText(/Loading your friends/)).toBeNull()
      expect(nearest()).toBe('Nearest (2)')
      /* the press in the round trip after coming back, which used to put marlow back */
      fireEvent.click(screen.getByRole('button', { name: /Nearest/ }))
      expect(sent).toEqual([])
      /* a name is not a copy: the friends themselves stay pressable */
      fireEvent.click(screen.getByRole('button', { name: 'Quill' }))
      expect(sent).toEqual([['quill']])
      answerNew(ok([NEAR]))
      await settle()
      expect(nearest()).toBe('Nearest (1)')
    })

    /* the answer was asked again because it was too old to copy a circle from; keeping it after
       the question failed would draw exactly the circle the question was for */
    it('a read again that fails is said, with Retry, not drawn over with the old circle', async () => {
      answers.list_friends = [ok([QUILL, MARLOW])]
      answers.my_visibility_circles = [ok([NEAR_BEFORE]), refused, ok([NEAR])]
      render(chooser([]))
      await settle()
      clock += 10_000
      await comeBack()
      expect(screen.queryByRole('button', { name: /Nearest/ })).toBeNull()
      const notice = screen.getByText(/Couldn.t load your friends/)
      fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
      await settle()
      expect(nearest()).toBe('Nearest (1)')
    })

    it('one still on its way when a circle is saved here never draws over the newer answer', async () => {
      let answerQuiet: (a: Answer) => void = () => {}
      answers.list_friends = [ok([QUILL, MARLOW])]
      answers.my_visibility_circles = [
        ok([NEAR_BEFORE]),
        new Promise<Answer>((r) => (answerQuiet = r)),
        ok([NEAR]),
      ]
      render(chooser([]))
      await settle()
      clock += 10_000
      await comeBack()
      await act(async () => rosterChanged())
      await settle()
      expect(nearest()).toBe('Nearest (1)')
      answerQuiet(ok([NEAR_BEFORE]))
      await settle()
      expect(nearest()).toBe('Nearest (1)')
    })
  })
})
