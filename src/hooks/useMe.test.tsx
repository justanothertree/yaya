// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Who the menu thinks you are, and what it does when you rename yourself.
 *
 * ⚠️ A RENAME WAS HANDED THE NEW HANDLE AND THREW IT AWAY. The Account page's handle row calls
 * back with the name `rename_my_handle` just confirmed, and the app's answer was only to read your
 * profile again. That read can fail — a 504, a dropped connection — and a failed read leaves the
 * handle as it was, so the menu's My profile went on opening `#profile?u=<the handle you gave
 * up>`, which is "No member named …" about your own page, and leaving Account and coming back
 * built View my page from the old one too. The menu says a failed read only where My profile
 * would be, and the stale handle kept My profile there, so nothing said anything was wrong.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

let answers: (Answer | Promise<Answer>)[] = []
let asked = 0
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string) => {
      if (fn !== 'get_my_profile') throw new Error('unexpected rpc ' + fn)
      asked++
      return Promise.resolve(answers.length > 1 ? answers.shift()! : answers[0])
    },
  }),
}))
vi.mock('../finance/env', () => ({ hasFinanceSupabaseEnv: () => true }))
/* whose session the browser holds, and whoever is listening for it changing */
type Who = { id: string; email: string }
const ADA_SESSION: Who = { id: 'u1', email: 'ada@example.test' }
const BOB_SESSION: Who = { id: 'u2', email: 'bob@example.test' }
let session: Who = ADA_SESSION
let listeners: ((event: string, s: { user: Who } | null) => void)[] = []
vi.mock('../finance/auth', () => ({
  getSessionUser: () => Promise.resolve(session),
  onAuthStateChange: (cb: (event: string, s: { user: Who } | null) => void) => {
    listeners.push(cb)
    return {
      data: {
        subscription: { unsubscribe: () => (listeners = listeners.filter((l) => l !== cb)) },
      },
    }
  },
}))
/** the session changes as supabase-js says so to every open tab: the store first, then the event */
const becomes = (who: Who, event = 'SIGNED_IN') =>
  act(() => {
    session = who
    for (const l of listeners) l(event, { user: who })
  })
vi.mock('../dev/previewMember', () => ({
  previewMember: false,
  PREVIEW_ME: { id: 'x', name: 'x', username: 'x', email: 'x' },
}))

const { useMe } = await import('./useMe')
const { finishSignup, forgetFinished } = await import('../auth/finishSignup')
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })

const ADA = { username: 'ada1', first_name: 'Ada', last_name: 'L' }
const BOB = { username: 'bob7', first_name: 'Bob', last_name: 'K' }

/* a hook left mounted keeps listening, and the signup listeners live in a module that outlasts it */
afterEach(cleanup)

beforeEach(() => {
  answers = [ok([ADA])]
  asked = 0
  session = ADA_SESSION
  listeners = []
})

describe('useMe', () => {
  it('reads your handle and your name', async () => {
    const h = renderHook(() => useMe(true))
    await settle()
    expect(h.result.current.me).toEqual({
      name: 'Ada L',
      email: 'ada@example.test',
      username: 'ada1',
    })
    expect(h.result.current.failed).toBe(false)
  })

  /* a plain #profile is your own page, so the page asks whether to wait for your handle, to say it
     could not be read, or to say there is none: three answers, and `username` is null for each */
  it('says whether your handle is still being read, was not read, or is not there', async () => {
    const says = (h: { result: { current: ReturnType<typeof useMe> } }) => ({
      reading: h.result.current.reading,
      failed: h.result.current.failed,
      username: h.result.current.me.username,
    })
    let release!: (a: Answer) => void
    answers = [new Promise<Answer>((r) => (release = r)), refused, ok([ADA])]
    const h = renderHook(({ authed }) => useMe(authed), { initialProps: { authed: true } })
    /* from the first render, before anything has been asked */
    expect(says(h)).toEqual({ reading: true, failed: false, username: null })
    await settle()
    expect(asked).toBe(1)
    expect(says(h)).toEqual({ reading: true, failed: false, username: null })
    release(refused)
    await settle()
    expect(says(h)).toEqual({ reading: false, failed: true, username: null })
    expect(h.result.current.retrying).toBe(false)
    /* the failure stays said while it is asked again, and is said again if that fails too */
    act(() => h.result.current.retry())
    expect(says(h)).toEqual({ reading: false, failed: true, username: null })
    expect(h.result.current.retrying).toBe(true)
    await settle()
    expect(says(h)).toEqual({ reading: false, failed: true, username: null })
    expect(h.result.current.retrying).toBe(false)
    act(() => h.result.current.retry())
    expect(h.result.current.retrying).toBe(true)
    await settle()
    expect(h.result.current.retrying).toBe(false)
    expect(asked).toBe(3)
    expect(says(h)).toEqual({ reading: false, failed: false, username: 'ada1' })
    /* signed out there is nothing to wait for, and signing in starts again */
    answers = [ok([])]
    h.rerender({ authed: false })
    expect(says(h)).toEqual({ reading: false, failed: false, username: null })
    h.rerender({ authed: true })
    expect(says(h)).toEqual({ reading: true, failed: false, username: null })
    /* ⚠️ an account with no profile is an answer: waited on, its page would load for ever */
    await settle()
    expect(asked).toBe(4)
    expect(says(h)).toEqual({ reading: false, failed: false, username: null })
  })

  it('a profile with no handle on it is an answer as well', async () => {
    answers = [ok([{ username: null, first_name: 'Ada', last_name: null }])]
    const h = renderHook(() => useMe(true))
    await settle()
    expect(h.result.current).toMatchObject({ reading: false, me: { name: 'Ada', username: null } })
  })

  it('a rename is taken at once: a re-read that fails still leaves the new handle', async () => {
    answers = [ok([ADA]), refused]
    const h = renderHook(() => useMe(true))
    await settle()
    expect(h.result.current.me.username).toBe('ada1')

    act(() => h.result.current.renamed('ada2'))
    await settle()
    /* the premise: the re-read was made, and it is the one that failed */
    expect(asked).toBe(2)
    expect(h.result.current.failed).toBe(true)
    expect(h.result.current.me).toEqual({
      name: 'Ada L',
      email: 'ada@example.test',
      username: 'ada2',
    })
  })

  it('with no name on your profile the greeting is your handle, and it follows the rename', async () => {
    answers = [ok([{ username: 'ada1', first_name: null, last_name: null }]), refused]
    const h = renderHook(() => useMe(true))
    await settle()
    expect(h.result.current.me.name).toBe('ada1')

    act(() => h.result.current.renamed('ada2'))
    await settle()
    expect(h.result.current.failed).toBe(true)
    expect(h.result.current.me).toMatchObject({ name: 'ada2', username: 'ada2' })
  })

  it('a re-read that answers is still believed, name and all', async () => {
    answers = [ok([ADA]), ok([{ username: 'ada2', first_name: 'Ada', last_name: 'Lovelace' }])]
    const h = renderHook(() => useMe(true))
    await settle()

    act(() => h.result.current.renamed('ada2'))
    await settle()
    expect(asked).toBe(2)
    expect(h.result.current.failed).toBe(false)
    expect(h.result.current.me).toMatchObject({ name: 'Ada Lovelace', username: 'ada2' })
  })

  /* the risk the fix itself brings: a handle set by hand can be put back by a read that was
     already out when the rename landed, and answers with the handle as it was before it */
  it('a read still out when you rename cannot put the old handle back', async () => {
    let release!: (a: Answer) => void
    answers = [new Promise<Answer>((r) => (release = r)), refused]
    const h = renderHook(() => useMe(true))
    await settle()
    expect(asked).toBe(1)

    act(() => h.result.current.renamed('ada2'))
    await settle()
    expect(asked).toBe(2)
    release(ok([ADA]))
    await settle()
    expect(h.result.current.me.username).toBe('ada2')
  })
})

/**
 * ⚠️ ANOTHER MEMBER'S SESSION CAN REPLACE YOURS WITH NO SIGN-OUT BETWEEN, and the hook read you
 * once per sign-in. Member B opening a password-reset link on a computer where member A still has a
 * tab open: supabase-js saves B's session over A's and tells every open tab — `PASSWORD_RECOVERY`
 * or `SIGNED_IN`, never `SIGNED_OUT`. The app was signed in before and is signed in after, so
 * `authed` never moved and nothing asked again: the menu greeted A, and My profile and View my page
 * opened A's page, while every call underneath went out as B.
 */
describe('useMe, when the session becomes somebody else', () => {
  it('reads the new member, and shows nothing of the old one while it does', async () => {
    let release!: (a: Answer) => void
    answers = [ok([ADA]), new Promise<Answer>((r) => (release = r))]
    const h = renderHook(() => useMe(true))
    await settle()
    expect(h.result.current.me.username).toBe('ada1')

    becomes(BOB_SESSION, 'PASSWORD_RECOVERY')
    await settle()
    /* the premise: B's read went out, and has not answered */
    expect(asked).toBe(2)
    expect(h.result.current.me.username).not.toBe('ada1')
    expect(h.result.current.me.name).not.toBe('Ada L')
    expect(h.result.current.reading).toBe(true)

    release(ok([BOB]))
    await settle()
    expect(h.result.current.me).toEqual({
      name: 'Bob K',
      email: 'bob@example.test',
      username: 'bob7',
    })
  })

  it('a read of the old member still out when the session changes cannot land', async () => {
    let release!: (a: Answer) => void
    answers = [new Promise<Answer>((r) => (release = r)), ok([BOB])]
    const h = renderHook(() => useMe(true))
    await settle()
    expect(asked).toBe(1)

    becomes(BOB_SESSION)
    await settle()
    expect(asked).toBe(2)
    release(ok([ADA]))
    await settle()
    expect(h.result.current.me.username).toBe('bob7')
  })

  /* the cost the fix could bring: every load emits the session it already has, and a token
     refresh emits it again an hour later — neither is a new member, so neither is a new read */
  it('the same member’s own events read nothing again', async () => {
    const h = renderHook(() => useMe(true))
    await settle()
    becomes(ADA_SESSION, 'INITIAL_SESSION')
    becomes(ADA_SESSION, 'TOKEN_REFRESHED')
    becomes(ADA_SESSION, 'SIGNED_IN')
    await settle()
    expect(asked).toBe(1)
    expect(h.result.current.me.username).toBe('ada1')
  })
})

/**
 * ⚠️ A NEW MEMBER'S PROFILE APPEARS AFTER THE MENU HAS READ IT. App starts finishing the invite on
 * the first sign-in and does not wait (`void finishSignup(...)`), so the menu's read can reach the
 * database before `complete_member_signup` has written the row and hear "no profile". Every auth
 * event after that is the same user, which reads nothing again (above), so "My profile" was missing
 * from the menu until a reload. Driven through the real `finishSignup`, as App runs it.
 */
describe('useMe, on the sign-in that finishes joining', () => {
  type Fake = Parameters<typeof finishSignup>[0]
  /** the database as `finishSignup` sees it: no profile, until the redemption writes one */
  const joining = () => {
    let profile = false
    return {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: profile ? { user_id: 'u1' } : null, error: null }),
          }),
        }),
      }),
      rpc: (fn: string) => {
        if (fn === 'complete_member_signup') profile = true
        return Promise.resolve({ data: null, error: null })
      },
      auth: { updateUser: () => Promise.resolve({ data: {}, error: null }) },
    } as unknown as Fake
  }
  const PENDING = { token: 't0k3n', username: 'ada1', displayName: 'Ada L', email: null }
  const finish = (id: string) =>
    act(async () => {
      await finishSignup(joining(), { id }, PENDING)
    })

  beforeEach(() => forgetFinished())

  it('reads the profile again once joining is finished, and My profile appears', async () => {
    answers = [ok([]), ok([ADA])]
    const h = renderHook(() => useMe(true))
    await settle()
    /* the premise: the first read found no profile, and the user's own events do not ask again */
    expect(h.result.current.me.username).toBe(null)
    becomes(ADA_SESSION, 'SIGNED_IN')
    becomes(ADA_SESSION, 'USER_UPDATED')
    await settle()
    expect(asked).toBe(1)

    await finish('u1')
    await settle()
    expect(asked).toBe(2)
    expect(h.result.current.me).toEqual({
      name: 'Ada L',
      email: 'ada@example.test',
      username: 'ada1',
    })
  })

  /* ⚠️ a late "no profile" would change nothing (a read with no row leaves the menu as it is), so
     the late answer that can do harm is a FAILED one: it would say the read failed beside a
     profile that was read */
  it('a read still out when joining finishes cannot land after the answer', async () => {
    let release!: (a: Answer) => void
    answers = [new Promise<Answer>((r) => (release = r)), ok([ADA])]
    const h = renderHook(() => useMe(true))
    await settle()
    expect(asked).toBe(1)

    await finish('u1')
    await settle()
    expect(asked).toBe(2)
    expect(h.result.current.me.username).toBe('ada1')
    release(refused)
    await settle()
    expect(h.result.current.failed).toBe(false)
    expect(h.result.current.me.username).toBe('ada1')
  })

  it('another account finishing, or an answer handed out again, reads nothing', async () => {
    const h = renderHook(() => useMe(true))
    await settle()
    expect(asked).toBe(1)

    await finish('u2')
    await settle()
    expect(asked).toBe(1)

    await finish('u1')
    await settle()
    expect(asked).toBe(2)
    /* the same account asked again is answered from what this page kept: no run, no read */
    await finish('u1')
    await settle()
    expect(asked).toBe(2)
    expect(h.result.current.me.username).toBe('ada1')
  })
})
