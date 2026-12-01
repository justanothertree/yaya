// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The call on a profile page when a read fails — rendered, not reasoned about. Each read used to
 * take `data` and draw a failure as an answer: no call (the owner offered Start while theirs was
 * open; a visitor shown nothing), nobody invited ("this call is just you"), nothing at all for a
 * session that failed, and a call announcing its caller as "You" (Supabase failure audit,
 * ProfileCall.tsx:49-64). The voice session is a stand-in that records what it was asked to join.
 */

type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

let answers: Record<string, (Answer | Promise<Answer>)[]> = {}
let session: 'ok' | 'fail' = 'ok'
function next(fn: string): Answer | Promise<Answer> {
  const q = answers[fn] ?? [ok([])]
  return q.length > 1 ? q.shift()! : q[0]
}

const fake = {
  auth: {
    getSession: async () =>
      session === 'ok'
        ? { data: { session: { user: { id: 'me-1' } } }, error: null }
        : { data: { session: null }, error: { name: 'AuthRetryableFetchError' } },
  },
  rpc: (fn: string) => Promise.resolve(next(fn)),
}
const joined: unknown[][] = []

vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('./voiceSession', () => ({
  voiceSession: { join: (...a: unknown[]) => (joined.push(a), Promise.resolve()), leave() {} },
}))
vi.mock('./useVoiceSession', () => ({
  useVoiceSession: () => ({ inCall: false, joining: false, roomId: null }),
}))

const { ProfileCall } = await import('./ProfileCall')

/** an answer the test releases when it chooses */
function held() {
  let release!: (a: Answer) => void
  const p = new Promise<Answer>((r) => (release = r))
  return { p, release }
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

const OPEN = { room_id: 'pr1', audience: 'friends', is_owner: true, open_since: '2026-11-30' }
const PRIVATE = { ...OPEN, audience: 'private' }
const THEIRS = { ...OPEN, is_owner: false }

beforeEach(() => {
  session = 'ok'
  joined.length = 0
  answers = {
    get_profile_room: [ok([])],
    list_profile_room_invites: [ok([])],
    get_my_profile: [ok([{ first_name: 'Ada', username: 'ada1' }])],
  }
})
afterEach(cleanup)

describe('everything answers', () => {
  it('your page with no call offers to start one', async () => {
    render(<ProfileCall username="ada1" displayName="Ada" isMe />)
    await settle()
    expect(screen.getByText(/Start a call on your own page/)).toBeTruthy()
  })

  it('somebody’s page with no call you may see shows nothing', async () => {
    const { container } = render(<ProfileCall username="bo" displayName="Bo" isMe={false} />)
    await settle()
    expect(container.textContent).toBe('')
  })
})

describe('your call, when a read fails', () => {
  it('a failed room read is said, never "Start a call" over a call that may be open', async () => {
    answers.get_profile_room = [refused, ok([OPEN])]
    render(<ProfileCall username="ada1" displayName="Ada" isMe />)
    await settle()
    expect(screen.queryByText(/Start a call/)).toBeNull()
    expect(screen.getByText(/Couldn.t load your call/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByRole('button', { name: /Close/ })).toBeTruthy()
  })

  it('a failed guest list is said, never "nobody is invited yet"', async () => {
    answers.get_profile_room = [ok([PRIVATE])]
    answers.list_profile_room_invites = [refused, ok([{ username: 'bo', name: 'Bo' }])]
    render(<ProfileCall username="ada1" displayName="Ada" isMe />)
    await settle()
    expect(screen.queryByText(/nobody is invited yet/)).toBeNull()
    const notice = screen.getByText(/Couldn.t load who.s invited/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText('Bo')).toBeTruthy()
  })

  it('a failed session read is said, never nothing at all', async () => {
    session = 'fail'
    render(<ProfileCall username="ada1" displayName="Ada" isMe />)
    await settle()
    expect(screen.getByText(/Couldn.t load your call/)).toBeTruthy()
    session = 'ok'
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText(/Start a call on your own page/)).toBeTruthy()
  })
})

describe('a reload that fails after the call had loaded', () => {
  /* the card keeps the call it had — its Leave and Close are how you get out — and says the
     reload failed, rather than swapping the whole card for the notice */
  it('keeps the call on screen and says it could not reload', async () => {
    answers.get_profile_room = [ok([OPEN]), refused]
    answers.close_profile_room = [{ data: null, error: { message: 'busy' } }]
    answers.uninvite_from_profile_room = [ok(null)]
    render(<ProfileCall username="ada1" displayName="Ada" isMe />)
    await settle()
    answers.invite_to_profile_room = [ok(null)]
    const box = screen.getByPlaceholderText('username')
    fireEvent.change(box, { target: { value: 'cy' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await settle()
    expect(screen.getByRole('button', { name: /Close/ })).toBeTruthy()
    expect(screen.getByText(/Couldn.t load your call/)).toBeTruthy()
  })
})

describe('somebody’s call, when a read fails', () => {
  it('a failed room read is said, never nothing', async () => {
    answers.get_profile_room = [refused]
    render(<ProfileCall username="bo" displayName="Bo" isMe={false} />)
    await settle()
    expect(screen.getByText(/Couldn.t load Bo.s call/)).toBeTruthy()
  })

  it('a failed name holds Join rather than announcing you as "You"', async () => {
    answers.get_profile_room = [ok([THEIRS])]
    answers.get_my_profile = [refused, ok([{ first_name: 'Ada', username: 'ada1' }])]
    render(<ProfileCall username="bo" displayName="Bo" isMe={false} />)
    await settle()
    const join = screen.getByRole('button', { name: /Join call/ }) as HTMLButtonElement
    expect(join.disabled).toBe(true)
    const notice = screen.getByText(/Couldn.t load your name for calls/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    const ready = screen.getByRole('button', { name: /Join call/ }) as HTMLButtonElement
    expect(ready.disabled).toBe(false)
    fireEvent.click(ready)
    expect(joined[0]?.[3]).toBe('Ada')
  })
})

describe('found in review', () => {
  /* the card draws nothing until the room has answered: with Start on screen meanwhile, one press
     of "Open to friends" — an upsert of the audience — would widen an invite-only call */
  it('offers no Start while the room read is still out', async () => {
    answers.get_profile_room = [held().p]
    render(<ProfileCall username="ada1" displayName="Ada" isMe />)
    await settle()
    expect(screen.queryByText(/Start a call/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Open to friends/ })).toBeNull()
  })

  /* each load takes a number and only the latest may land: a Retry still out when Close's own
     reload lands must not put the call back on screen */
  it('an older load landing last does not put back a call that was closed', async () => {
    const retried = held()
    answers.get_profile_room = [ok([OPEN]), refused, retried.p, ok([])]
    answers.invite_to_profile_room = [ok(null)]
    answers.close_profile_room = [ok(null)]
    render(<ProfileCall username="ada1" displayName="Ada" isMe />)
    await settle()
    const box = screen.getByPlaceholderText('username')
    fireEvent.change(box, { target: { value: 'cy' } })
    fireEvent.keyDown(box, { key: 'Enter' }) // its reload fails
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })) // held
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Close/ })) // its reload: no call
    await settle()
    expect(screen.getByText(/Start a call on your own page/)).toBeTruthy()
    retried.release(ok([OPEN])) // older, from before the close
    await settle()
    expect(screen.getByText(/Start a call on your own page/)).toBeTruthy()
  })
})

describe('found in the second review', () => {
  /* load() checks its number twice — after the room and after the guest list — and only the first
     was ever made to fail: an older guest list landing last would drop an invite from the only
     place it can be undone */
  it('an older guest list landing last does not replace a newer one', async () => {
    const older = held()
    answers.get_profile_room = [ok([PRIVATE])]
    answers.list_profile_room_invites = [
      ok([]),
      older.p, // the first invite's reload
      ok([
        { username: 'cy', name: 'Cy' },
        { username: 'dee', name: 'Dee' },
      ]), // the second invite's reload, which lands first
    ]
    answers.invite_to_profile_room = [ok(null)]
    render(<ProfileCall username="ada1" displayName="Ada" isMe />)
    await settle()
    const box = screen.getByPlaceholderText('username')
    fireEvent.change(box, { target: { value: 'cy' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await settle()
    fireEvent.change(box, { target: { value: 'dee' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await settle()
    expect(screen.getByText('Dee')).toBeTruthy()
    older.release(ok([{ username: 'cy', name: 'Cy' }]))
    await settle()
    expect(screen.getByText('Dee')).toBeTruthy()
  })
})
