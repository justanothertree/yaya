import { describe, expect, it } from 'vitest'
import { read, sessionOf, settled } from './read'

/**
 * #471's bug class, as a type: supabase-js 2.x does not throw. A failed call RESOLVES as
 * `{ data: null, error, status }`, and 91 sites read that `null` as an answer — no friends, no
 * guests, not published — and told a member something false about their own data. `read()` is the
 * one place that decides what counts as an answer, so a caller cannot get `[]` out of a failure
 * without writing the word `ok`. Each case below is a shape supabase-js actually returns.
 */
const fail = (status: number, message = 'nope') => ({ data: null, error: { message }, status })

describe('read: only a real answer is believed', () => {
  it('an answer is the data', async () => {
    expect(await read(Promise.resolve({ data: [1, 2], error: null, status: 200 }))).toEqual({
      ok: true,
      data: [1, 2],
    })
  })

  it('an empty list is an answer — nothing is wrong with having none', async () => {
    expect(await read(Promise.resolve({ data: [], error: null, status: 200 }))).toEqual({
      ok: true,
      data: [],
    })
  })

  it('false is an answer, not a missing one', async () => {
    expect(await read(Promise.resolve({ data: false, error: null, status: 200 }))).toEqual({
      ok: true,
      data: false,
    })
  })

  it('an error is a failure, never data — whatever `data` happens to hold', async () => {
    const r = await read(Promise.resolve(fail(400, 'bad input')))
    expect(r).toEqual({ ok: false, why: 'bad input', transient: false })
  })

  it('says which failures are worth asking again: offline, signed-out-for-a-moment, timeouts, limits, the server', async () => {
    for (const s of [0, 401, 408, 429, 500, 503])
      expect(await read(Promise.resolve(fail(s)))).toMatchObject({ ok: false, transient: true })
    for (const s of [400, 403, 404, 409])
      expect(await read(Promise.resolve(fail(s)))).toMatchObject({ ok: false, transient: false })
  })

  it('a promise that rejects is a failure worth asking again, not a throw', async () => {
    const r = await read(Promise.reject(new Error('Failed to fetch')))
    expect(r).toEqual({ ok: false, why: 'Failed to fetch', transient: true })
  })

  it('no data and no error is a failure, unless the caller says what "nothing" means', async () => {
    const nothing = { data: null, error: null, status: 200 }
    expect(await read(Promise.resolve(nothing))).toMatchObject({ ok: false })
    /* .maybeSingle(): no row is a real answer, and the caller names it */
    expect(await read(Promise.resolve(nothing), { none: 'no row' })).toEqual({
      ok: true,
      data: 'no row',
    })
  })
})

describe('sessionOf: could not ask is not signed out', () => {
  const user = { id: 'u1' }
  it('a session is signed in', () => {
    expect(sessionOf({ data: { session: { user } }, error: null })).toEqual({
      state: 'signed-in',
      user,
    })
  })

  it('no session and no error is signed out', () => {
    expect(sessionOf({ data: { session: null }, error: null })).toEqual({ state: 'signed-out' })
  })

  it('an error — a refresh that failed on the network — is unknown, never signed out', () => {
    expect(sessionOf({ data: { session: null }, error: { message: 'fetch failed' } })).toEqual({
      state: 'unknown',
    })
  })

  it('getUser has the same shape one level up, and is read the same way', () => {
    expect(sessionOf({ data: { user }, error: null })).toEqual({ state: 'signed-in', user })
    expect(sessionOf({ data: { user: null }, error: { message: 'x', status: 500 } })).toEqual({
      state: 'unknown',
    })
  })
})

describe('found in review, 29 Nov 2026', () => {
  it('settled: a load whose promise rejects is a failed read, never one that never answers', async () => {
    expect(await settled(Promise.reject(new Error('lock timed out')))).toMatchObject({ ok: false })
    expect(await settled(Promise.resolve({ ok: true as const, data: 1 }))).toEqual({
      ok: true,
      data: 1,
    })
  })

  it('sessionOf: getUser with no session at all is signed out, not unknown', () => {
    const missing = Object.assign(new Error('Auth session missing!'), {
      name: 'AuthSessionMissingError',
    })
    expect(sessionOf({ data: { user: null }, error: missing })).toEqual({ state: 'signed-out' })
  })
})
