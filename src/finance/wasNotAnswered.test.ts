import { describe, expect, it } from 'vitest'
import { wasNotAnswered } from './client'

/* The names and the statuses are the ones @supabase/auth-js gives its errors. */
describe('told no, or not told', () => {
  it.each([
    ['a wrong password', { name: 'AuthApiError', status: 400 }],
    ['a session that has gone', { name: 'AuthApiError', status: 403 }],
    ['a password it will not have', { name: 'AuthWeakPasswordError', status: 422 }],
    ['nobody signed in', { name: 'AuthSessionMissingError', status: 400 }],
    ['no error', null],
  ])('%s is an answer', (_, e) => expect(wasNotAnswered(e)).toBe(false))

  it.each([
    ['no connection', { name: 'AuthRetryableFetchError', status: 0 }],
    ['a server that fell over', { name: 'AuthApiError', status: 500 }],
    ['one that is away', { name: 'AuthRetryableFetchError', status: 503 }],
    ['one that has had enough', { name: 'AuthApiError', status: 429 }],
    ['one that took too long', { name: 'AuthApiError', status: 408 }],
    ['one asked twice at once', { name: 'AuthApiError', status: 409, code: 'conflict' }],
    ['a page of something else', { name: 'AuthUnknownError', message: "Unexpected token '<'" }],
    ['a browser with no room to keep it', new DOMException('full', 'QuotaExceededError')],
  ])('%s is not', (_, e) => expect(wasNotAnswered(e)).toBe(true))
})
