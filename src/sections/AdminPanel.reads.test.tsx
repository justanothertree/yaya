// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The admin panel when a read fails — rendered, not reasoned about. A member's features used to
 * come back {} on a failure, so every switch was drawn off and "saves immediately" sat beside a
 * value nobody had read; and bug reports' senders all became "a member" (Supabase failure audit,
 * AdminPanel.tsx:325 and :1279).
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

let answers: Record<string, (Answer | Promise<Answer>)[]> = {}
function next(key: string): Answer | Promise<Answer> {
  const q = answers[key] ?? [ok([])]
  return q.length > 1 ? q.shift()! : q[0]
}
/** a query builder that answers by table once awaited, whatever is chained on it */
function table(name: string) {
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'in', 'eq']) b[m] = () => b
  b.then = (res: (a: Answer) => unknown, rej?: (e: unknown) => unknown) =>
    Promise.resolve(next('from:' + name)).then(res, rej)
  return b
}
const fake = {
  rpc: (fn: string) => Promise.resolve(next(fn)),
  from: (name: string) => table(name),
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('../dev/previewMember', () => ({ previewMember: false }))

const { AdminPanel, BugsPanel } = await import('./AdminPanel')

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

const MEMBER = {
  user_id: 'u1',
  username: 'bo',
  display_name: 'Bo',
  first_name: 'Bo',
  email: 'bo@example.test',
  role: 'friend',
  created_at: '2026-01-01T00:00:00Z',
  suspended: false,
}
/** the members tab, then Bo's Edit */
async function openBo() {
  fireEvent.click(screen.getByRole('button', { name: /^Members/ }))
  await settle()
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  await settle()
}

beforeEach(() => {
  answers = {
    list_members: [ok([MEMBER])],
    admin_get_member: [ok([MEMBER])],
    admin_member_features: [ok([{ feature: 'finance', enabled: true }])],
    admin_attention: [ok({ integrity: 0, messages: 0, undecided: 0 })],
    'from:bug_report': [
      ok([
        { id: 'b1', body: 'it broke', created_at: '2026-11-30', handled: false, reporter: 'u1' },
      ]),
    ],
    'from:profiles': [ok([{ user_id: 'u1', username: 'bo' }])],
  }
})
afterEach(cleanup)

const finance = () => screen.queryByRole('checkbox', { name: /Finance/ }) as HTMLInputElement | null

describe('a member’s features', () => {
  it('answers: drawn as they are', async () => {
    render(<AdminPanel />)
    await settle()
    await openBo()
    expect(finance()?.checked).toBe(true)
  })

  it('a failed read is said, and no switch is drawn off over a value nobody read', async () => {
    answers.admin_member_features = [refused, ok([{ feature: 'finance', enabled: true }])]
    render(<AdminPanel />)
    await settle()
    await openBo()
    expect(finance()).toBeNull()
    const notice = screen.getByText(/Couldn.t load their features/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(finance()?.checked).toBe(true)
  })
})

describe('found in review', () => {
  const CY = { ...MEMBER, user_id: 'u2', username: 'cy', display_name: 'Cy', first_name: 'Cy' }

  /* openEdit reset nothing about features, and readFeatures took any answer: a Retry still out
     for one member landed on the next member's editor, beside "saves immediately" */
  it('a features read for a member you have left does not land on the next one', async () => {
    const boAgain = held()
    answers.list_members = [ok([MEMBER, CY])]
    answers.admin_get_member = [ok([MEMBER]), ok([CY])]
    answers.admin_member_features = [
      refused, // Bo's first read
      boAgain.p, // Bo's Retry, held
      ok([{ feature: 'finance', enabled: true }]), // Cy's
    ]
    render(<AdminPanel />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /^Members/ }))
    await settle()
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]) // Bo
    await settle()
    const notice = screen.getByText(/Couldn.t load their features/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Edit' })) // Cy — Bo's now reads Close
    await settle()
    expect(finance()?.checked).toBe(true)
    boAgain.release(ok([{ feature: 'finance', enabled: false }]))
    await settle()
    expect(finance()?.checked).toBe(true)
    expect(screen.queryByText(/their features/)).toBeNull()
  })
})

describe('found in the third review', () => {
  const CY = { ...MEMBER, user_id: 'u2', username: 'cy', display_name: 'Cy', first_name: 'Cy' }

  /* the reset when a member opens was hidden by that member's own read landing at once: held here,
     so the editor is looked at between being drawn and its features answering */
  it('opening the next member clears the last one’s failure before its own read lands', async () => {
    const cyFeatures = held()
    answers.list_members = [ok([MEMBER, CY])]
    answers.admin_get_member = [ok([MEMBER]), ok([CY])]
    answers.admin_member_features = [refused, held().p, cyFeatures.p]
    render(<AdminPanel />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /^Members/ }))
    await settle()
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]) // Bo: fails
    await settle()
    const notice = screen.getByText(/Couldn.t load their features/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' })) // still out
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Edit' })) // Cy, his read held
    await settle()
    expect(screen.queryByText(/their features/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retrying…' })).toBeNull()
    cyFeatures.release(ok([{ feature: 'finance', enabled: true }]))
    await settle()
    expect(finance()?.checked).toBe(true)
  })
})

describe('bug reports', () => {
  it('names the sender when the lookup answers', async () => {
    render(<BugsPanel onCount={() => {}} />)
    await settle()
    expect(screen.getByText('bo')).toBeTruthy()
  })

  it('a failed lookup is said, not every sender drawn as "a member"', async () => {
    answers['from:profiles'] = [refused, ok([{ user_id: 'u1', username: 'bo' }])]
    render(<BugsPanel onCount={() => {}} />)
    await settle()
    const notice = screen.getByText(/Couldn.t load who sent these/)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByText('bo')).toBeTruthy()
  })
})
