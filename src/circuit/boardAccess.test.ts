import { describe, expect, it } from 'vitest'
import { mayEditBoard, type Who } from './boardAccess'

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
