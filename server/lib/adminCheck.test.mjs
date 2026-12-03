import { describe, expect, it } from 'vitest'
import { adminOf, refusalFor } from './adminCheck.mjs'

/**
 * The relay's admin gate, decided where it can be asked. `isAdmin` answered false for a 5xx, a
 * timeout and a thrown fetch exactly as for a real "not an admin", so every admin route told the
 * admin "admin only" during a Supabase blip — and ImportPanel parsed that body as the relay's
 * health and threw during render (docs/2026-11-27-supabase-failure-audit.md, ws-server.js:1156).
 * The rule is the one signIn.mjs keeps: only a real answer is believed.
 */
describe('adminOf — what is_admin answered', () => {
  it('a 2xx true is yes, a 2xx false is no', () => {
    expect(adminOf(200, true)).toBe('yes')
    expect(adminOf(200, false)).toBe('no')
  })

  it('a refused token is no', () => {
    expect(adminOf(401, null)).toBe('no')
    expect(adminOf(403, null)).toBe('no')
  })

  it('an outage, a timeout or a throw is unsure — never a no', () => {
    expect(adminOf(502, null)).toBe('unsure')
    expect(adminOf(503, null)).toBe('unsure')
    expect(adminOf(new Error('timeout'), null)).toBe('unsure')
  })

  it('a 2xx that is not a boolean is unsure: is_admin is an EXISTS and never answers null', () => {
    expect(adminOf(200, null)).toBe('unsure')
    expect(adminOf(200, 'true')).toBe('unsure')
  })
})

describe('refusalFor — what a door answers when it is not a yes', () => {
  it('a no is the door: 403, admin only', () => {
    expect(refusalFor('no')).toEqual({ status: 403, body: { error: 'admin only' } })
  })

  it('unsure is a question still open: 503, could not check', () => {
    expect(refusalFor('unsure')).toEqual({ status: 503, body: { error: 'could not check' } })
  })
})
