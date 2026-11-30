import { describe, expect, it } from 'vitest'
import { mayEditBoard } from './boardAccess'

const base = { sessionFailed: false, uid: 'me' as string | null | undefined, isAdmin: false }

describe('who may edit a board', () => {
  it('your own board, signed in', () => {
    expect(mayEditBoard({ ...base, owner: 'me' })).toBe(true)
  })

  it('not somebody else’s, unless you are an admin', () => {
    expect(mayEditBoard({ ...base, owner: 'them' })).toBe(false)
    expect(mayEditBoard({ ...base, isAdmin: true, owner: 'them' })).toBe(true)
  })

  it('any board in the signed-out sandbox', () => {
    expect(mayEditBoard({ ...base, uid: null, owner: 'them' })).toBe(true)
  })

  it('nobody’s, when the session could not be read — that is not the sandbox', () => {
    expect(mayEditBoard({ ...base, sessionFailed: true, uid: undefined, owner: 'them' })).toBe(
      false,
    )
    expect(mayEditBoard({ ...base, sessionFailed: true, uid: null, owner: 'them' })).toBe(false)
  })
})
