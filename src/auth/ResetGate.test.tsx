// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A password-reset link, from the address it arrives with to the site opening.
 *
 * ⚠️ THE REAL SUPABASE LIBRARY, AND ONLY THE SERVER PRETENDED. The fault this replaces was the
 * library emptying the address after the site had read it, and every test that stood a mock in for
 * the library was green about it for three and a half months.
 *
 * Each case is a new page: the address is read once, as the modules load, so they are loaded again.
 */
const env = vi.hoisted(() => ({ on: true }))
vi.mock('../finance/env', () => ({
  hasFinanceSupabaseEnv: () => env.on,
  getFinanceEnv: () => {
    if (!env.on) throw new Error('Missing Supabase env.')
    return { supabaseUrl: 'https://supabase.test', supabaseAnonKey: 'fake' }
  },
}))

const KEY = 'sb-supabase-auth-token'
const OWED = 'auth.reset.owed.v1'
const ANN = { id: 'ann', email: 'ann@example.test', password: 'forgotten' }
const BO = { id: 'bo', email: 'bo@example.test', password: 'bobobobo' }

const b64 = (o: unknown) =>
  btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'))
type Said = { status: number; body: unknown }

let members: Record<string, typeof ANN>
let live: Map<string, string>
/** how many times each sign-in has been renewed: an old token for it is not taken */
let turns: Map<string, number>
let asked: string[]
/** set to have the server say this to a new password, whatever it is */
let answer: Said | 'nothing' | null
let down: boolean
/** set to have something in front of the server answer with a page of its own */
let webPage: boolean
/** the calls that are never answered, by how they start */
let stuck: string | null
/** and how many of those are answered first */
let stuckAfter: number
/** what every call waits for before its answer arrives. ⚠️ It is done by then, as a real one is */
let held: Promise<void> | null
/** how many of those are answered at once, first */
let heldAfter: number
/** and only the calls that start like this, when it is set */
let heldOnly: string | null
/** the calls the page stopped waiting for */
let givenUp: string[]
let made = 0
/** what was written down as owed each time the server was asked who a link is for */
let owedWhenAsked: (string | null)[]

/** the server's own clock, for when the browser's is wrong */
const serverNow = Date.now.bind(Date)
function sessionFor(who: typeof ANN, left = 3600, sid = `s${++made}`) {
  live.set(sid, who.id)
  const exp = Math.floor(serverNow() / 1000) + left
  const turn = (turns.get(sid) ?? 0) + 1
  turns.set(sid, turn)
  return {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: who.id, session_id: sid, exp })}.c2ln`,
    refresh_token: `r-${sid}-${turn}`,
    expires_in: 3600,
    expires_at: exp,
    token_type: 'bearer',
    user: { id: who.id, email: who.email, aud: 'authenticated' },
  }
}
const sidOf = (s: { refresh_token: string }) => s.refresh_token.split('-')[1]
const linkFor = (who: typeof ANN, type = 'recovery', query = '?reset=1', left = 3600) => {
  const s = sessionFor(who, left)
  return `${query}#access_token=${s.access_token}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer&type=${type}`
}
const SPENT = '?reset=1#error=access_denied&error_code=otp_expired&error_description=Email+link'

async function server(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const name = `${init?.method ?? 'GET'} ${new URL(String(input)).pathname.replace('/auth/v1/', '')}`
  const said = await deal(input, init)
  if (!held || (heldOnly && !name.startsWith(heldOnly)) || heldAfter-- > 0) return said
  const gone = new Promise<never>((_, no) =>
    init?.signal?.addEventListener('abort', () => {
      givenUp.push(name)
      no(new DOMException('', 'AbortError'))
    }),
  )
  return Promise.race([held.then(() => said), gone])
}
async function deal(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const method = init?.method ?? 'GET'
  const path = url.pathname.replace('/auth/v1/', '')
  asked.push(`${method} ${path}${url.search}`)
  const say = (status: number, body: unknown) =>
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' },
    })
  if (down) throw new TypeError('Failed to fetch')
  if (webPage) return new Response('<!DOCTYPE html><title>Blocked</title>', { status: 403 })
  if (stuck && `${method} ${path}`.startsWith(stuck) && stuckAfter-- <= 0)
    return new Promise(() => {})
  const token = new Headers(init?.headers).get('authorization')?.split(' ')[1] ?? ''
  const claims = JSON.parse(unb64(token.split('.')[1] ?? '') || '{}') as { session_id?: string }
  const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, string>
  const sid = claims.session_id ?? ''
  const me = live.has(sid) ? members[live.get(sid)!] : undefined
  if (path === 'user') {
    if (!me) return say(403, { code: 'session_not_found', message: 'Session not found' })
    const user = { id: me.id, email: me.email, aud: 'authenticated' }
    if (method === 'GET') {
      owedWhenAsked.push(globalThis.localStorage?.getItem(OWED) ?? null)
      return say(200, user)
    }
    if (answer && answer !== 'nothing') return say(answer.status, answer.body)
    if (body.password === me.password)
      return say(422, { code: 'same_password', message: 'New password should be different' })
    me.password = body.password
    if (answer === 'nothing') throw new TypeError('Failed to fetch')
    for (const [k, who] of live) if (who === me.id && k !== sid) live.delete(k)
    return say(200, user)
  }
  if (path === 'token' && url.searchParams.get('grant_type') === 'password') {
    const who = Object.values(members).find(
      (m) => m.email === body.email && m.password === body.password,
    )
    return who
      ? say(200, sessionFor(who))
      : say(400, { code: 'invalid_credentials', message: 'Invalid login credentials' })
  }
  if (path === 'token') {
    const [, old, turn] = (body.refresh_token ?? '').split('-')
    return live.has(old) && Number(turn) === turns.get(old)
      ? say(200, sessionFor(members[live.get(old)!], 3600, old))
      : say(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' })
  }
  if (path === 'logout') {
    for (const [k, who] of live)
      if (url.searchParams.get('scope') === 'local' ? k === sid : who === me?.id) live.delete(k)
    return say(204, null)
  }
  return say(200, {})
}

/** ticks up once for each time the site itself is put on the page */
let mounted = 0
/** Open the site at an address, in this browser. */
async function open(at: string) {
  vi.resetModules()
  window.history.replaceState(null, '', `/${at}`)
  const React = await import('react')
  const t = await import('@testing-library/react')
  const { ResetGate } = await import('./ResetGate')
  const auth = await import('../finance/auth')
  function Site() {
    React.useEffect(() => {
      mounted++
    }, [])
    return React.createElement('nav', null, 'the site')
  }
  t.render(
    React.createElement(
      React.StrictMode,
      null,
      React.createElement(ResetGate, null, React.createElement(Site)),
    ),
  )
  const s = t.screen
  const says = (name: string) =>
    t.waitFor(() => expect(s.getByRole('heading', { level: 1 }).textContent).toBe(name), {
      timeout: 8000,
    })
  const press = (name: string) => t.fireEvent.click(s.getByRole('button', { name }))
  return {
    ...t,
    auth,
    says,
    press,
    site: () => t.waitFor(() => expect(s.queryByText('the site')).toBeTruthy()),
    covered: () => !!document.querySelector('dialog'),
    save(first: string, second = first) {
      t.fireEvent.change(s.getByLabelText('New password, at least 8 characters'), {
        target: { value: first },
      })
      t.fireEvent.change(s.getByLabelText('The same again'), { target: { value: second } })
      press('Save password')
    },
    alert: () => s.findByRole('alert').then((e) => e.textContent),
    /* what another tab of the same browser does, as this one hears it */
    elsewhere(change: () => void) {
      change()
      t.act(() => void window.dispatchEvent(new StorageEvent('storage', { key: null })))
    },
  }
}
let page: Awaited<ReturnType<typeof open>> | null = null
const visit = async (at: string) => {
  page?.cleanup()
  return (page = await open(at))
}

const owes = (who: typeof ANN, sid: string, more = {}) =>
  localStorage.setItem(OWED, JSON.stringify([{ uid: who.id, sid, ...more }]))
/** the five and the twenty seconds the page waits, a hundred times sooner */
function hurry() {
  const wait = globalThis.setTimeout
  vi.stubGlobal('setTimeout', (f: () => void, ms?: number, ...a: []) =>
    wait(f, ms === 5000 || ms === 20_000 ? ms / 100 : ms, ...a),
  )
}

const CHOOSE = 'Choose a new password'
const SAVED = 'Your password is saved'
const RUN_OUT = 'This link has run out'

beforeEach(() => {
  members = { ann: { ...ANN }, bo: { ...BO } }
  live = new Map()
  turns = new Map()
  asked = []
  answer = null
  down = false
  webPage = false
  stuck = null
  stuckAfter = 0
  held = null
  heldAfter = 0
  heldOnly = null
  givenUp = []
  owedWhenAsked = []
  mounted = 0
  localStorage.clear()
  env.on = true
  /* one process stands in for many pages, and they would hear each other over this */
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.stubGlobal('fetch', vi.fn(server))
})
afterEach(() => {
  page?.cleanup()
  page = null
  vi.unstubAllGlobals()
})

describe('a reset link that works', () => {
  it('asks for a new password, with no site on the page and no session in the address', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    expect(p.screen.queryByText('the site')).toBeNull()
    expect(mounted).toBe(0)
    expect(window.location.search + window.location.hash).toBe('')
    /* whose password it is, so a link somebody else sent you can be told */
    expect(p.screen.getByText(ANN.email)).toBeTruthy()
  })

  it('saves it once it is typed twice, says so, and then the site opens', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    p.save('short')
    expect(await p.alert()).toBe('Password must be at least 8 characters.')
    p.save('longenough1', 'longenough2')
    expect(await p.alert()).toBe('Passwords do not match.')
    expect(members.ann.password).toBe(ANN.password)
    p.save('longenough1')
    await p.says(SAVED)
    expect(members.ann.password).toBe('longenough1')
    expect(mounted).toBe(0)
    p.press('Go to the site')
    await p.site()
    expect(p.covered()).toBe(false)
    /* and the next visit is an ordinary one */
    const q = await visit('')
    await q.site()
    expect(q.covered()).toBe(false)
  })

  it('leaves the sign-in this browser holds exactly as it was', async () => {
    /* half an hour old, and the save acts as if it were new */
    const p = await visit(linkFor(ANN, 'recovery', '?reset=1', 1800))
    await p.says(CHOOSE)
    const was = localStorage.getItem(KEY)
    expect(was).toContain(ANN.email)
    p.save('longenough1')
    await p.says(SAVED)
    expect(localStorage.getItem(KEY)).toBe(was)
  })

  it('still asks after a reload, whatever room the address names', async () => {
    await (await visit(linkFor(ANN))).says(CHOOSE)
    for (const at of ['', '#feed', '#paint']) {
      const p = await visit(at)
      await p.says(CHOOSE)
      expect(p.screen.queryByText('the site')).toBeNull()
    }
  })

  it('works when it was sent from the dashboard, with none of our own marks on it', async () => {
    await (await visit(linkFor(ANN, 'recovery', ''))).says(CHOOSE)
  })

  it('asks for the password of whoever it was sent to, not of whoever was signed in', async () => {
    localStorage.setItem(KEY, JSON.stringify(sessionFor(BO)))
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    p.save('longenough1')
    await p.says(SAVED)
    expect([members.ann.password, members.bo.password]).toEqual(['longenough1', BO.password])
  })
})

describe('the ways round it that were found in review', () => {
  it('closing the page while it is signing in is not one: it is owed before that', async () => {
    const at = linkFor(ANN)
    await (await visit(at)).says(CHOOSE)
    /* asked about first, and then signed in with, which is the last of these and not before */
    expect(owedWhenAsked).toHaveLength(2)
    expect(owedWhenAsked[1]).toContain(ANN.id)
  })

  it('closing the page while it is signing out is not one', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    stuck = 'POST logout'
    p.press('Not now, sign out')
    await p.waitFor(() => expect(asked.some((a) => a.startsWith('POST logout'))).toBe(true))
    /* and the other tabs are told, or the sign-in ending would look to them like a link run out */
    expect(localStorage.getItem(OWED)).toContain('leaving')
    stuck = null
    await (await visit('')).says(CHOOSE)
    expect(mounted).toBe(0)
  })

  it('a second link that is never answered does not let the first one go', async () => {
    await (await visit(linkFor(ANN))).says(CHOOSE)
    stuck = 'GET user'
    await (await visit(linkFor(BO))).says('Opening your link…')
    stuck = null
    await (await visit('#feed')).says(CHOOSE)
    expect(mounted).toBe(0)
  })

  it('nor does one closed just as it is signing in, when both are written down', async () => {
    await (await visit(linkFor(ANN))).says(CHOOSE)
    const before = owedWhenAsked.length
    stuck = 'GET user'
    stuckAfter = 1
    const p = await visit(linkFor(BO))
    /* asked about, and then signed in with, which is the one that gets no answer */
    await p.waitFor(() => expect(localStorage.getItem(OWED)).toContain(BO.id))
    expect(owedWhenAsked.length).toBe(before + 1)
    stuck = null
    const q = await visit('#feed')
    await q.says(CHOOSE)
    expect(q.screen.getByText(ANN.email)).toBeTruthy()
  })

  it('nor does going on without waiting for it', async () => {
    await (await visit(linkFor(ANN))).says(CHOOSE)
    hurry()
    stuck = 'GET user'
    const p = await visit(linkFor(BO))
    p.fireEvent.click(await p.screen.findByRole('button', { name: 'Go to the site' }))
    await p.says(CHOOSE)
    expect(mounted).toBe(0)
  })

  it('a link that is never taken is not written down, so a pile of them lets nothing go', async () => {
    await (await visit(linkFor(ANN))).says(CHOOSE)
    const was = localStorage.getItem(OWED)
    for (let i = 0; i < 6; i++) {
      const at = linkFor(BO)
      live.delete(`s${made}`)
      await (await visit(at)).says(CHOOSE)
    }
    expect(localStorage.getItem(OWED)).toBe(was)
  })

  it('nor is one taken that could not be written down, when the sign-in could be kept', async () => {
    localStorage.setItem(KEY, JSON.stringify(sessionFor(BO)))
    const was = localStorage.getItem(KEY)
    const real = localStorage
    vi.stubGlobal(
      'localStorage',
      new Proxy(real, {
        get(_, k) {
          if (k !== 'setItem') {
            const v: unknown = Reflect.get(real, k)
            return typeof v === 'function' ? v.bind(real) : v
          }
          return (key: string, v: string) => {
            if (key === OWED) throw new DOMException('full', 'QuotaExceededError')
            real.setItem(key, v)
          }
        },
      }),
    )
    const p = await visit(linkFor(ANN))
    await p.says('Your link could not be checked')
    expect(real.getItem(KEY)).toBe(was)
  })

  it('nor is a browser with nowhere to keep anything', async () => {
    vi.stubGlobal('localStorage', undefined)
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    expect(p.screen.getByText(ANN.email)).toBeTruthy()
    expect(p.screen.queryByText('the site')).toBeNull()
    p.save('longenough1')
    await p.says(SAVED)
    expect(members.ann.password).toBe('longenough1')
    p.press('Go to the site')
    await p.site()
  })

  it('a second Escape or Back does not close it', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    const box = document.querySelector('dialog')!
    box.close()
    await p.waitFor(() => expect(box.open).toBe(true))
  })

  it('a second link that is no good does not either, and its address is not read again', async () => {
    await (await visit(linkFor(ANN))).says(CHOOSE)
    const p = await visit(SPENT)
    await p.says(CHOOSE)
    expect(window.location.search + window.location.hash).toBe('')
    p.elsewhere(() => localStorage.removeItem(OWED))
    await p.site()
    const q = await visit(window.location.pathname.slice(1) + window.location.search)
    await q.site()
    expect(q.covered()).toBe(false)
  })

  it('saving here settles this one, and not a link another tab is opening', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    const mine = JSON.parse(localStorage.getItem(OWED)!) as unknown[]
    localStorage.setItem(OWED, JSON.stringify([...mine, { uid: BO.id, sid: 'theirs' }]))
    p.save('longenough1')
    await p.says(SAVED)
    expect(JSON.parse(localStorage.getItem(OWED)!)).toEqual([{ uid: BO.id, sid: 'theirs' }])
  })

  it('never changes the password of somebody else who is signed in here by now', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    /* without a word to this tab, as a full or a wiped storage does it */
    localStorage.setItem(KEY, JSON.stringify(sessionFor(BO)))
    p.save('longenough1')
    expect(await p.alert()).toBe('That was not saved. Reload this page and try again.')
    expect([members.ann.password, members.bo.password]).toEqual([ANN.password, BO.password])
  })
})

describe('whose password it is', () => {
  it('is said again when another link is opened in another tab, on an empty form', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    const field = () =>
      p.screen.getByLabelText<HTMLInputElement>('New password, at least 8 characters')
    p.fireEvent.change(field(), { target: { value: 'annsnewpass1' } })
    const s = sessionFor(BO)
    p.elsewhere(() => {
      localStorage.setItem(KEY, JSON.stringify(s))
      localStorage.setItem(
        OWED,
        JSON.stringify([
          { uid: BO.id, sid: sidOf(s) },
          ...(JSON.parse(localStorage.getItem(OWED)!) as unknown[]),
        ]),
      )
    })
    await p.waitFor(() => expect(p.screen.getByText(BO.email)).toBeTruthy())
    expect(p.screen.queryByText(ANN.email)).toBeNull()
    expect(field().value).toBe('')
    /* what a password manager files it under */
    expect(document.querySelector<HTMLInputElement>('[name=username]')!.value).toBe(BO.email)
    p.save('bosnewpass1')
    await p.says(SAVED)
    expect([members.ann.password, members.bo.password]).toEqual([ANN.password, 'bosnewpass1'])
  })

  it('is the one on the page, even when this tab never heard of the other', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    const s = sessionFor(BO)
    localStorage.setItem(KEY, JSON.stringify(s))
    const mine = JSON.parse(localStorage.getItem(OWED)!) as unknown[]
    localStorage.setItem(OWED, JSON.stringify([{ uid: BO.id, sid: sidOf(s) }, ...mine]))
    p.save('annsnewpass1')
    expect(await p.alert()).toBe('That was not saved. Reload this page and try again.')
    expect([members.ann.password, members.bo.password]).toEqual([ANN.password, BO.password])
    /* and "Not now" ends nobody else's sign-in: it says who is here instead */
    p.press('Not now, sign out')
    await p.waitFor(() => expect(p.screen.getByText(BO.email)).toBeTruthy())
    expect([...live.keys()]).toContain(sidOf(s))
  })

  it('a link they went on without signs nobody in when it is answered at last', async () => {
    hurry()
    let answerNow = () => {}
    held = new Promise((ok) => (answerNow = ok))
    heldOnly = 'GET user'
    const p = await visit(linkFor(ANN))
    p.fireEvent.click(await p.screen.findByRole('button', { name: 'Sign in' }))
    await p.site()
    await p.act(() => p.auth.signInWithPassword(BO.email, BO.password))
    answerNow()
    await p.act(() => new Promise((ok) => setTimeout(ok, 50)))
    expect(p.covered()).toBe(false)
    expect(localStorage.getItem(KEY)).toContain(BO.email)
    expect(localStorage.getItem(OWED)).toBeNull()
  })

  it('and once it is signing in there is no going on without it, until it has given up', async () => {
    const wait = globalThis.setTimeout
    const long: (() => void)[] = []
    vi.stubGlobal('setTimeout', (f: () => void, ms?: number, ...a: []) =>
      ms === 20_000 ? long.push(f) : wait(f, ms === 5000 ? 50 : ms, ...a),
    )
    let answerNow = () => {}
    held = new Promise((ok) => (answerNow = ok))
    heldOnly = 'GET user'
    /* asked about, and then signed in with, which is the one that is slow */
    heldAfter = 1
    const p = await visit(linkFor(ANN))
    await p.screen.findByText('This is taking longer than it should.')
    expect(p.screen.queryByRole('button')).toBeNull()
    /* ⚠️ but nobody is left there */
    p.act(() => long.forEach((f) => f()))
    await p.says('Your link could not be checked')
    p.press('Sign in')
    await p.site()
    /* and when it is answered after all, it is asked for like any other */
    answerNow()
    await p.says(CHOOSE)
  })

  it('a page that says it is saved is not about whoever signs in next', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    p.save('longenough1')
    await p.says(SAVED)
    await p.act(() => p.auth.signOut('local'))
    await p.waitFor(() => expect(p.screen.getByText('Use it to sign in.')).toBeTruthy())
    await p.act(() => p.auth.signInWithPassword(BO.email, BO.password))
    await p.site()
    expect(p.covered()).toBe(false)
  })

  it('nobody is called signed in when their sign-in turns out to be over', async () => {
    localStorage.setItem(KEY, JSON.stringify(sessionFor(ANN, -60)))
    live.clear()
    const p = await visit(SPENT)
    await p.says(RUN_OUT)
    await p.waitFor(() => expect(localStorage.getItem(KEY)).toBeNull())
    await p.screen.findByRole('button', { name: 'Sign in' })
    expect(p.screen.queryByText(ANN.email)).toBeNull()
  })

  it.each([
    ['', () => {}],
    [', where nothing is kept', () => void vi.stubGlobal('localStorage', undefined)],
  ])('nor when the link’s is over and ending it here gets no answer%s', async (_, first) => {
    first()
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    hurry()
    live.clear()
    stuck = 'POST logout'
    p.save('longenough1')
    await p.says(RUN_OUT)
    expect(globalThis.localStorage?.getItem(KEY) ?? null).toBeNull()
    expect(p.screen.queryByText(ANN.email)).toBeNull()
    expect(p.screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
  })
})

describe('an answer that comes late', () => {
  /** a save that has been given up on, with its answer still to come */
  async function gaveUp() {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    hurry()
    let answerNow = () => {}
    held = new Promise((ok) => (answerNow = ok))
    heldOnly = 'PUT user'
    p.save('longenough1')
    expect(await p.alert()).toMatch(/^No answer/)
    return { p, answerNow }
  }

  it('still counts, when it is that the password was saved', async () => {
    const { p, answerNow } = await gaveUp()
    answerNow()
    await p.says(SAVED)
    expect(members.ann.password).toBe('longenough1')
    expect(localStorage.getItem(OWED)).toBeNull()
  })

  it('does not sign anybody in again who has signed out', async () => {
    const { p, answerNow } = await gaveUp()
    p.press('Not now, sign out')
    await p.site()
    expect(givenUp).toEqual(['PUT user'])
    answerNow()
    await p.act(() => new Promise((ok) => setTimeout(ok, 50)))
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(window.location.hash).toBe('#signin')
  })

  it('is the sign-out they asked for, and not a link that has run out', async () => {
    for (const then of ['nothing', 'saved'] as const) {
      const p = await visit(linkFor(ANN))
      await p.says(CHOOSE)
      const wait = globalThis.setTimeout
      /* ⚠️ the site listens too, and the library waits for everybody before it says it is done */
      p.auth.onAuthStateChange(() => new Promise((ok) => wait(ok, 50)) as never)
      hurry()
      let answerNow = () => {}
      held = new Promise((ok) => (answerNow = ok))
      heldOnly = 'POST logout'
      p.press('Not now, sign out')
      expect(await p.alert()).toMatch(/^No answer, so you are still signed in/)
      vi.stubGlobal('setTimeout', wait)
      if (then === 'saved') {
        /* ⚠️ the stand-in has ended that sign-in already, and a real one may not have yet */
        live.set(`s${made}`, ANN.id)
        p.save('longenough1')
        await p.says(SAVED)
      }
      answerNow()
      if (then === 'nothing') {
        await p.site()
        expect(window.location.hash).toBe('#signin')
      } else await p.waitFor(() => expect(p.screen.getByText('Use it to sign in.')).toBeTruthy())
      expect(localStorage.getItem(KEY)).toBeNull()
      expect(localStorage.getItem(OWED)).toBeNull()
      held = null
    }
  })

  /** a sign-out that has been given up on, with its answer still to come */
  async function stillIn() {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    const wait = globalThis.setTimeout
    hurry()
    let answerNow = () => {}
    held = new Promise((ok) => (answerNow = ok))
    heldOnly = 'POST logout'
    p.press('Not now, sign out')
    expect(await p.alert()).toMatch(/^No answer, so you are still signed in/)
    vi.stubGlobal('setTimeout', wait)
    /* ⚠️ the stand-in has ended that sign-in already, and a real one may not have yet */
    live.set(`s${made}`, ANN.id)
    return { p, answerNow }
  }
  const signedOut = async (p: Awaited<ReturnType<typeof visit>>) => {
    await p.site()
    expect(p.covered()).toBe(false)
    expect(window.location.hash).toBe('#signin')
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(localStorage.getItem(OWED)).toBeNull()
  }

  it('and so it is when they have pressed it again, without waiting for that one too', async () => {
    const { p, answerNow } = await stillIn()
    stuck = 'POST logout'
    p.press('Not now, sign out')
    await p.waitFor(() => expect(asked.filter((a) => a.startsWith('POST logout'))).toHaveLength(2))
    answerNow()
    await signedOut(p)
  })

  it('and when the second press failed at once', async () => {
    const { p, answerNow } = await stillIn()
    down = true
    p.press('Not now, sign out')
    await p.waitFor(() => expect(asked.filter((a) => a.startsWith('POST logout'))).toHaveLength(2))
    await p.waitFor(async () => expect(await p.alert()).toMatch(/^No answer, so you are still/))
    answerNow()
    await signedOut(p)
  })

  it('and when it is done in another tab instead', async () => {
    const { p } = await stillIn()
    p.elsewhere(() => {
      localStorage.removeItem(KEY)
      localStorage.removeItem(OWED)
    })
    await signedOut(p)
  })

  it('and not before the sign-in has gone from this browser, whatever another tab says', async () => {
    const heard: ((e: unknown) => void)[] = []
    class Channel {
      addEventListener(_: string, f: (e: unknown) => void) {
        heard.push(f)
      }
      postMessage() {}
      close() {}
    }
    vi.stubGlobal('BroadcastChannel', Channel)
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    stuck = 'POST logout'
    p.press('Not now, sign out')
    await p.waitFor(() => expect(asked.some((a) => a.startsWith('POST logout'))).toBe(true))
    expect(heard.length).toBeGreaterThan(0)
    await p.act(async () => {
      for (const f of heard) f({ data: { event: 'SIGNED_OUT', session: null } })
      await new Promise((ok) => setTimeout(ok, 50))
    })
    /* ⚠️ the site would start here with that sign-in still to be read, and take them for a member */
    expect(p.covered()).toBe(true)
    expect(mounted).toBe(0)
    p.elsewhere(() => {
      localStorage.removeItem(KEY)
      localStorage.removeItem(OWED)
    })
    await signedOut(p)
  })

  it('but a sign-in that ends with nobody having pressed it is a link run out', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    p.elsewhere(() => localStorage.removeItem(KEY))
    await p.says(RUN_OUT)
    /* and so is one that somebody else had pressed it for */
    const { p: q } = await stillIn()
    const bo = sessionFor(BO)
    q.elsewhere(() => {
      owes(BO, sidOf(bo))
      localStorage.setItem(KEY, JSON.stringify(bo))
    })
    await q.waitFor(() => expect(q.screen.getByText(BO.email)).toBeTruthy())
    q.elsewhere(() => localStorage.removeItem(KEY))
    await q.says(RUN_OUT)
  })

  it('but a password on its way is answered first, saved or not', async () => {
    for (const ends of ['saved', 'refused', 'over'] as const) {
      const { p, answerNow } = await stillIn()
      let saveNow = () => {}
      const logout = held!
      held = new Promise((ok) => (saveNow = ok))
      heldOnly = 'PUT user'
      if (ends === 'refused')
        answer = { status: 422, body: { code: 'weak_password', message: 'No.' } }
      if (ends === 'over') live.clear()
      p.save('longenough1')
      await p.waitFor(() => expect(asked.some((a) => a.startsWith('PUT user'))).toBe(true))
      answerNow()
      await p.act(() => logout)
      await p.waitFor(() => expect(localStorage.getItem(KEY)).toBeNull())
      await p.act(() => new Promise((ok) => setTimeout(ok, 50)))
      /* still waiting, and not at Sign in with nothing said about the password */
      await p.says(CHOOSE)
      expect(p.screen.getByText('One moment…')).toBeTruthy()
      saveNow()
      if (ends === 'refused') await signedOut(p)
      else await p.says(ends === 'saved' ? SAVED : RUN_OUT)
      if (ends === 'saved') expect(p.screen.getByText('Use it to sign in.')).toBeTruthy()
      expect(localStorage.getItem(OWED)).toBeNull()
      held = null
      heldOnly = null
      answer = null
      asked = []
    }
  })

  it('and not when it is another person’s, who the page has moved on from', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    let saveNow = () => {}
    held = new Promise((ok) => (saveNow = ok))
    heldOnly = 'PUT user'
    p.save('longenough1')
    await p.waitFor(() => expect(asked.some((a) => a.startsWith('PUT user'))).toBe(true))
    const bo = sessionFor(BO)
    p.elsewhere(() => {
      owes(BO, sidOf(bo))
      localStorage.setItem(KEY, JSON.stringify(bo))
    })
    await p.waitFor(() => expect(p.screen.getByText(BO.email)).toBeTruthy())
    p.elsewhere(() => {
      owes(BO, sidOf(bo), { leaving: true })
      localStorage.removeItem(KEY)
    })
    await p.site()
    expect(p.covered()).toBe(false)
    await p.act(async () => saveNow())
    expect(p.covered()).toBe(false)
  })

  it('is a link that signed them in after this had given up on it', async () => {
    const wait = globalThis.setTimeout
    hurry()
    let answerNow = () => {}
    held = new Promise((ok) => (answerNow = ok))
    /* asked who it is for, and then signed in with, and it is the second that is slow */
    heldAfter = 1
    const p = await visit(linkFor(ANN))
    await p.says('Your link could not be checked')
    vi.stubGlobal('setTimeout', wait)
    answerNow()
    await p.says(CHOOSE)
    p.save('longenough1')
    await p.says(SAVED)
  })

  it('a sign-out that is never answered gives the form back, and still asks', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    hurry()
    stuck = 'POST logout'
    const out = p.screen.getByRole('button', { name: 'Not now, sign out' })
    p.press('Not now, sign out')
    /* a browser drops the focus of a button that is switched off, and happy-dom keeps it */
    out.blur()
    expect(await p.alert()).toBe('No answer, so you are still signed in. Try again.')
    expect(document.activeElement).toBe(out)
    expect(out).toHaveProperty('disabled', false)
    /* ⚠️ and it is not left down as leaving, or the sign-in ending later would say nothing */
    expect(localStorage.getItem(OWED)).not.toContain('leaving')
  })

  it('a password saved in another tab while it waited is not asked for here', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    hurry()
    stuck = 'POST logout'
    p.press('Not now, sign out')
    p.elsewhere(() => localStorage.removeItem(OWED))
    await p.site()
    expect(p.covered()).toBe(false)
    expect(localStorage.getItem(OWED)).toBeNull()
  })
})

describe('nobody is left stuck or signed out by it', () => {
  it('a link that is not answered has a way on, for somebody signed in and for anybody else', async () => {
    hurry()
    stuck = 'GET user'
    const p = await visit(linkFor(ANN))
    p.fireEvent.click(await p.screen.findByRole('button', { name: 'Sign in' }))
    await p.site()
    expect(window.location.search + window.location.hash).toBe('#signin')
    stuck = null
    down = true
    localStorage.setItem(KEY, JSON.stringify(sessionFor(BO)))
    const q = await visit(linkFor(ANN))
    await q.says('Your link could not be checked')
    q.press('Go to the site')
    await q.site()
    expect(q.covered()).toBe(false)
  })

  it.each([
    ['an hour old', -60],
    ['still in date', 3600],
  ])('a dead link %s leaves whoever is signed in signed in', async (_, left) => {
    const at = linkFor(ANN, 'recovery', '?reset=1', left)
    live.clear()
    localStorage.setItem(KEY, JSON.stringify(sessionFor(BO)))
    const p = await visit(at)
    await p.says(RUN_OUT)
    expect(p.screen.getByText(BO.email)).toBeTruthy()
    expect(localStorage.getItem(KEY)).toContain(BO.email)
    /* and it is not asked about again */
    expect(window.location.search + window.location.hash).toBe('?reset=1')
  })

  it('a link an hour old that still works is opened', async () => {
    await (await visit(linkFor(ANN, 'recovery', '?reset=1', -60))).says(CHOOSE)
    /* ⚠️ renewed once: the server will not renew it twice */
    expect(asked.filter((a) => a.startsWith('POST token'))).toHaveLength(1)
    /* and nothing else of the asking is kept */
    expect(Object.keys(localStorage).sort()).toEqual([OWED, KEY].sort())
  })

  it('a clock that is an hour fast does not cost anybody their sign-in', async () => {
    const real = serverNow
    vi.spyOn(Date, 'now').mockImplementation(() => real() + 65 * 60_000)
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    p.save('longenough1')
    await p.says(SAVED)
    /* ⚠️ what the site holds is the newest there is. A renewal made where the site cannot see it
       leaves it with one the server has done with, and it is signed out at the next one. */
    const held = JSON.parse(localStorage.getItem(KEY)!) as { refresh_token: string }
    expect(held.refresh_token).toBe(`r-s${made}-${turns.get(`s${made}`)}`)
    vi.mocked(Date.now).mockRestore()
  })

  it('a save that is never answered gives the form back', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    hurry()
    stuck = 'PUT user'
    p.screen.getByRole('button', { name: 'Save password' }).focus()
    p.save('longenough1')
    expect(await p.alert()).toMatch(/^No answer/)
    const field = p.screen.getByLabelText<HTMLInputElement>('New password, at least 8 characters')
    expect(field.disabled).toBe(false)
    expect(document.activeElement).toBe(field)
  })

  it('signing out of a sign-in that has gone already is signing out', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    /* ended on the server, and out of date here, so the library is refused before it can ask */
    live.clear()
    const s = JSON.parse(localStorage.getItem(KEY)!) as { expires_at: number }
    localStorage.setItem(KEY, JSON.stringify({ ...s, expires_at: 1 }))
    p.press('Not now, sign out')
    await p.site()
    expect(window.location.hash).toBe('#signin')
    expect(localStorage.getItem(OWED)).toBeNull()
  })

  it('goes on to the room that was asked for, once the password is saved', async () => {
    await (await visit(linkFor(ANN))).says(CHOOSE)
    const p = await visit('#chat?room=r1')
    await p.says(CHOOSE)
    p.save('longenough1')
    await p.says(SAVED)
    p.press('Go to the site')
    await p.site()
    expect(window.location.hash).toBe('#chat?room=r1')
  })
})

describe('what is heard', () => {
  it('each screen has a heading of its own, and it is moved to', async () => {
    let answerNow = () => {}
    held = new Promise((ok) => (answerNow = ok))
    const at = linkFor(ANN)
    live.clear()
    const p = await visit(at)
    await p.says('Opening your link…')
    const first = p.screen.getByRole('heading', { level: 1 })
    await p.waitFor(() => expect(document.activeElement).toBe(first))
    answerNow()
    await p.says(RUN_OUT)
    const second = p.screen.getByRole('heading', { level: 1 })
    await p.waitFor(() => expect(document.activeElement).toBe(second))
    expect(second).not.toBe(first)
  })

  it('“sent” is said by a line that was there before it, and no connection in plain words', async () => {
    const p = await visit(SPENT)
    await p.says(RUN_OUT)
    const line = p.screen.getByRole('status')
    expect(line.textContent).toBe('')
    p.fireEvent.change(p.screen.getByLabelText('Email'), { target: { value: ANN.email } })
    down = true
    p.press('Send a new link')
    expect(await p.alert()).toBe('No answer. Check your connection and try again.')
    /* ⚠️ back in the field, which was switched off while it waited */
    expect(document.activeElement).toBe(p.screen.getByLabelText('Email'))
    down = false
    webPage = true
    p.press('Send a new link')
    await p.waitFor(() => expect(asked.filter((a) => a.startsWith('POST recover'))).toHaveLength(2))
    expect(await p.alert()).toBe('No answer. Check your connection and try again.')
    webPage = false
    p.press('Send a new link')
    await p.waitFor(() => expect(line.textContent).toContain('on its way'))
    expect(document.activeElement).toBe(line)
  })
})

describe('a tab with the site already open', () => {
  it('has the page over it as a real dialog, and its own keys are not the site’s', async () => {
    const modal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
    const s = sessionFor(ANN)
    localStorage.setItem(KEY, JSON.stringify(s))
    const p = await visit('#paint')
    await p.site()
    const heard = vi.fn()
    window.addEventListener('keydown', heard)
    p.elsewhere(() => owes(ANN, sidOf(s)))
    await p.says(CHOOSE)
    expect(modal).toHaveBeenCalled()
    p.fireEvent.keyDown(p.screen.getByLabelText('The same again'), { key: 'ArrowRight' })
    window.removeEventListener('keydown', heard)
    expect(heard).not.toHaveBeenCalled()
  })

  it('opens again when the sign-out was asked for in another tab, and says nothing ran out', async () => {
    const s = sessionFor(ANN)
    localStorage.setItem(KEY, JSON.stringify(s))
    const p = await visit('#paint')
    await p.site()
    p.elsewhere(() => owes(ANN, sidOf(s)))
    await p.says(CHOOSE)
    owes(ANN, sidOf(s), { leaving: true })
    await p.act(() => p.auth.signOut('local'))
    await p.waitFor(() => expect(p.covered()).toBe(false))
  })

  it('is asked when the browser brings a page back that it had put away', async () => {
    const s = sessionFor(ANN)
    localStorage.setItem(KEY, JSON.stringify(s))
    const p = await visit('#paint')
    await p.site()
    owes(ANN, sidOf(s))
    p.act(() => void window.dispatchEvent(new Event('pageshow')))
    await p.says(CHOOSE)
  })

  it('is covered and not cleared, and uncovered when the password is saved', async () => {
    localStorage.setItem(KEY, JSON.stringify(sessionFor(ANN)))
    const p = await visit('#paint')
    await p.site()
    const before = mounted
    const s = sessionFor(ANN)
    p.elsewhere(() => {
      localStorage.setItem(KEY, JSON.stringify(s))
      owes(ANN, sidOf(s))
    })
    await p.says(CHOOSE)
    expect(p.screen.queryByText('the site')).toBeTruthy()
    expect(document.querySelector('dialog')?.open).toBe(true)
    p.elsewhere(() => localStorage.removeItem(OWED))
    await p.waitFor(() => expect(p.covered()).toBe(false))
    expect(mounted).toBe(before)
    expect(window.location.hash).toBe('#paint')
  })

  it('is given back as it was when the link runs out, and not sent to Sign in', async () => {
    const s = sessionFor(ANN)
    localStorage.setItem(KEY, JSON.stringify(s))
    const p = await visit('#paint')
    await p.site()
    p.elsewhere(() => owes(ANN, sidOf(s)))
    await p.says(CHOOSE)
    live.clear()
    p.save('longenough1')
    await p.says(RUN_OUT)
    p.press('Go to the site')
    await p.waitFor(() => expect(p.covered()).toBe(false))
    expect(window.location.hash).toBe('#paint')
  })
})

describe('a reset link that has run out', () => {
  it('says why, and sends a new one that comes back here', async () => {
    const p = await visit(SPENT)
    await p.says(RUN_OUT)
    expect(mounted).toBe(0)
    p.press('Send a new link')
    expect(await p.alert()).toBe('Enter your email address first.')
    p.fireEvent.change(p.screen.getByLabelText('Email'), { target: { value: ANN.email } })
    p.press('Send a new link')
    await p.screen.findByText(/a reset link is on its way/)
    const sent = asked.find((a) => a.startsWith('POST recover'))!
    expect(decodeURIComponent(sent)).toMatch(/\/\?reset=1$/)
    p.press('Sign in')
    await p.site()
    expect(window.location.search + window.location.hash).toBe('#signin')
  })

  it('says so to somebody who is signed in too, and leaves them signed in', async () => {
    localStorage.setItem(KEY, JSON.stringify(sessionFor(ANN)))
    const p = await visit(SPENT)
    await p.says(RUN_OUT)
    expect(p.screen.getByText(ANN.email)).toBeTruthy()
    p.press('Go to the site')
    await p.site()
    expect(localStorage.getItem(KEY)).toBeTruthy()
  })

  it('does not get anybody out of a password they already owe', async () => {
    await (await visit(linkFor(ANN))).says(CHOOSE)
    await (await visit(SPENT)).says(CHOOSE)
  })

  it('is what a link opened a second time is, once its session has been ended', async () => {
    const at = linkFor(ANN)
    live.clear()
    const p = await visit(at)
    await p.says(RUN_OUT)
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})

describe('when the server does not answer', () => {
  it('keeps the link and tries again, and never calls it run out', async () => {
    down = true
    const p = await visit(linkFor(ANN))
    await p.says('Your link could not be checked')
    expect(mounted).toBe(0)
    down = false
    p.press('Try again')
    await p.says(CHOOSE)
  }, 20_000)

  it('does not say a password was saved, or that it was not', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    answer = { status: 500, body: { code: 'unexpected_failure', message: 'Database error' } }
    p.save('longenough1')
    expect(await p.alert()).toBe('No answer, so it may not have been saved. Try again.')
  })

  it('knows a password that was saved when the answer was lost', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    answer = 'nothing'
    p.save('longenough1')
    expect(await p.alert()).toMatch(/^No answer/)
    answer = null
    p.save('longenough1')
    await p.says(SAVED)
  }, 20_000)

  it('and when the page was closed before there was any answer', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    held = new Promise(() => {})
    heldOnly = 'PUT user'
    p.save('longenough1')
    await p.waitFor(() => expect(members.ann.password).toBe('longenough1'))
    held = null
    const q = await visit('')
    await q.says(CHOOSE)
    q.save('longenough1')
    await q.says(SAVED)
  })

  it('and when another tab was refused one while this waited', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    answer = 'nothing'
    p.save('longenough1')
    /* ⚠️ one mark for the two of them, and the refusal there takes it away */
    owes(ANN, `s${made}`)
    expect(await p.alert()).toMatch(/^No answer/)
    answer = null
    p.save('longenough1')
    await p.says(SAVED)
  }, 20_000)

  it('but one that was refused was not sent for all that', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    for (let i = 0; i < 2; i++) {
      p.save(ANN.password)
      await p.waitFor(async () => expect(await p.alert()).toMatch(/^That is your password already/))
      expect(localStorage.getItem(OWED)).not.toContain('sent')
    }
    answer = { status: 422, body: { code: 'weak_password', message: 'Known to be easy to guess.' } }
    p.save('password1')
    await p.waitFor(async () => expect(await p.alert()).toBe('Known to be easy to guess.'))
    answer = null
    p.save(ANN.password)
    await p.waitFor(async () => expect(await p.alert()).toMatch(/^That is your password already/))
  })

  it('and knows it after a reload, or another password tried in between', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    answer = 'nothing'
    p.save('longenough1')
    expect(await p.alert()).toMatch(/^No answer/)
    answer = { status: 422, body: { code: 'weak_password', message: 'Known to be easy to guess.' } }
    p.save('password1')
    await p.waitFor(async () => expect(await p.alert()).toBe('Known to be easy to guess.'))
    answer = null
    const q = await visit('')
    await q.says(CHOOSE)
    q.save('longenough1')
    await q.says(SAVED)
  }, 20_000)
})

describe('when the server says no', () => {
  it('says the password is the one they have', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    p.save(ANN.password)
    expect(await p.alert()).toMatch(/^That is your password already/)
    expect(p.covered()).toBe(true)
  })

  it('shows its own words for a password it will not have', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    answer = { status: 422, body: { code: 'weak_password', message: 'Known to be easy to guess.' } }
    p.save('password1')
    expect(await p.alert()).toBe('Known to be easy to guess.')
  })

  it('calls the link run out when its sign-in was ended meanwhile, and signs out here', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    live.clear()
    p.save('longenough1')
    await p.says(RUN_OUT)
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(members.ann.password).toBe(ANN.password)
  })
})

describe('not now', () => {
  it('signs out here only, and signing in the ordinary way owes nothing', async () => {
    const other = sessionFor(ANN)
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    p.press('Not now, sign out')
    await p.site()
    expect(window.location.hash).toBe('#signin')
    expect(localStorage.getItem(KEY)).toBeNull()
    /* their phone stays signed in */
    expect([...live.keys()]).toContain(sidOf(other))
    await p.act(() => p.auth.signInWithPassword(ANN.email, ANN.password))
    expect(p.covered()).toBe(false)
    const q = await visit('')
    await q.site()
    expect(q.covered()).toBe(false)
  })

  it('is owed by that sign-in only, and not by the next one of the same member', async () => {
    owes(ANN, 'an-earlier-one')
    localStorage.setItem(KEY, JSON.stringify(sessionFor(ANN)))
    const p = await visit('')
    await p.site()
    expect(p.covered()).toBe(false)
  })

  it('is not a way past it when signing out fails', async () => {
    const p = await visit(linkFor(ANN))
    await p.says(CHOOSE)
    down = true
    p.press('Not now, sign out')
    expect(await p.alert()).toBe('No answer, so you are still signed in. Try again.')
    expect(mounted).toBe(0)
    down = false
    await (await visit('')).says(CHOOSE)
  }, 20_000)
})

describe('every other way in is as it was', () => {
  it.each(['magiclink', 'signup', 'invite', 'email_change'])('a %s link signs in', async (type) => {
    const p = await visit(linkFor(ANN, type, ''))
    await p.site()
    await p.waitFor(() => expect(localStorage.getItem(KEY)).toBeTruthy())
    expect(p.covered()).toBe(false)
  })

  it.each(['', '#feed', '#signin', '#error=access_denied&error_code=otp_expired'])(
    'opening %j asks nothing',
    async (at) => {
      const p = await visit(at)
      await p.site()
      expect(p.covered()).toBe(false)
      expect(asked).toEqual([])
    },
  )

  it('the ordinary sign-out is still everywhere', async () => {
    localStorage.setItem(KEY, JSON.stringify(sessionFor(ANN)))
    const p = await visit('')
    await p.site()
    await p.act(() => p.auth.signOut())
    expect(asked).toContain('POST logout?scope=global')
  })

  it('a build with no sign-in at all opens, even at a reset address', async () => {
    env.on = false
    const p = await visit(linkFor(ANN))
    await p.site()
    expect(p.covered()).toBe(false)
  })
})
