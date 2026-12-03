// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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
vi.mock('../finance/auth', () => ({
  getSessionUser: () => Promise.resolve({ id: 'u1', email: 'ada@example.test' }),
}))
vi.mock('../dev/previewMember', () => ({
  previewMember: false,
  PREVIEW_ME: { id: 'x', name: 'x', username: 'x', email: 'x' },
}))

const { useMe } = await import('./useMe')
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })

const ADA = { username: 'ada1', first_name: 'Ada', last_name: 'L' }

beforeEach(() => {
  answers = [ok([ADA])]
  asked = 0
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
