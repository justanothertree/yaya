import { describe, expect, it } from 'vitest'
import { resetIn, whoIn } from './resetLink'

const b64 = (o: unknown) =>
  btoa(unescape(encodeURIComponent(JSON.stringify(o))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const token = (claims: object) => `${b64({ alg: 'HS256' })}.${b64(claims)}.c2ln`
const ACCESS = token({ sub: 'u1', session_id: 's1', name: 'Zoë ÿÿÿ' })
const at = (rest: string) => resetIn(`https://evancook.dev/${rest}`)
const left = (type: string, access = ACCESS) =>
  `#access_token=${access}&expires_in=3600&refresh_token=r1&token_type=bearer&type=${type}`

describe('what a reset email leaves in the address', () => {
  it('is a link, whose session it says, when it worked', () => {
    expect(at(`?reset=1${left('recovery')}`)).toEqual({
      link: { uid: 'u1', sid: 's1', access: ACCESS, refresh: 'r1' },
    })
  })
  it('is a link by our own mark alone, and by the server’s word alone', () => {
    expect(at(`?reset=1${left('magiclink')}`)?.link?.uid).toBe('u1')
    expect(at(left('recovery'))?.link?.uid).toBe('u1')
  })
  it('is a spent link when our mark is there and no session is', () => {
    expect(at('?reset=1#error=access_denied&error_code=otp_expired')).toEqual({ link: null })
    expect(at('?reset=1')).toEqual({ link: null })
    expect(at(`?reset=1${left('recovery', 'not-a-token')}`)).toEqual({ link: null })
    expect(at(`?reset=1#access_token=${ACCESS}`)).toEqual({ link: null })
  })
  it('is nothing to do with any other way in', () => {
    for (const other of [
      '',
      '#feed',
      '#account-settings',
      '#chat?reset=1',
      '?reset=0',
      '#error=access_denied&error_code=otp_expired',
      left('magiclink'),
      left('signup'),
      left('invite'),
      left('email_change'),
    ])
      expect(at(other), other).toBeNull()
  })
})

describe('who a token is for', () => {
  it('reads the member and the session, whatever else is in it', () => {
    expect(whoIn(ACCESS)).toEqual({ uid: 'u1', sid: 's1' })
    expect(whoIn(token({ sub: 'u1' }))).toEqual({ uid: 'u1', sid: null })
  })
  it('is nobody when it cannot be read', () => {
    for (const bad of ['', 'a', 'a.b.c', token({}), token({ sub: 7 })])
      expect(whoIn(bad), bad).toBeNull()
  })
})
