import { describe, expect, it } from 'vitest'
import { mayEditBoard, readWho, type Who } from './boardAccess'

const me: Who = { state: 'signed-in', uid: 'me' }
const base = { isAdmin: false }

describe('who may edit a board', () => {
  it('your own board, signed in', () => {
    expect(mayEditBoard({ ...base, who: me, owner: 'me' })).toBe(true)
  })

  it('not somebody else’s, unless you are an admin', () => {
    expect(mayEditBoard({ ...base, who: me, owner: 'them' })).toBe(false)
    expect(mayEditBoard({ who: me, isAdmin: true, owner: 'them' })).toBe(true)
  })

  it('any board in the signed-out sandbox', () => {
    expect(mayEditBoard({ ...base, who: { state: 'signed-out' }, owner: 'them' })).toBe(true)
  })

  it('nobody’s, when the session could not be read — that is not the sandbox', () => {
    expect(mayEditBoard({ ...base, who: { state: 'unknown' }, owner: 'them' })).toBe(false)
  })

  it('nobody’s while the session has not answered yet — including the moment after Retry', () => {
    /* found in review: Retry put the board back to "not answered", which the old rule read as the
       sandbox, so every board was editable for as long as the refresh kept retrying (~30s) */
    expect(mayEditBoard({ ...base, who: { state: 'pending' }, owner: 'them' })).toBe(false)
  })
})

describe('reading who is signed in (found in the second review, 29 Nov 2026)', () => {
  const client = (getSession: () => Promise<unknown>) =>
    ({ auth: { getSession } }) as unknown as Parameters<typeof readWho>[0]

  it('a session read that REJECTS is unknown — with its Retry — never pending for ever', async () => {
    /* auth-js rethrows a full localStorage or a throwing auth listener out of getSession; pending
       is locked and draws nothing, so the board went dead with no word and no Retry */
    expect(await readWho(client(() => Promise.reject(new Error('QuotaExceededError'))))).toEqual({
      state: 'unknown',
    })
  })

  it('a session is signed in, none is signed out, an error is unknown', async () => {
    const res =
      (session: unknown, error: unknown = null) =>
      () =>
        Promise.resolve({ data: { session }, error })
    expect(await readWho(client(res({ user: { id: 'me' } })))).toEqual({
      state: 'signed-in',
      uid: 'me',
    })
    expect(await readWho(client(res(null)))).toEqual({ state: 'signed-out' })
    expect(await readWho(client(res(null, { message: 'x' })))).toEqual({ state: 'unknown' })
  })
})
