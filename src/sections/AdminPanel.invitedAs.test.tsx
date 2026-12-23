// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Admin → Members says who each account was invited FOR — the label typed into "Who's this for?"
 * when the link was made. A display name is optional now, so `@pixelfox` with no name is an
 * ordinary member, and that label is the admin's only record of who it is. Rendered, because the
 * join is between two reads the panel already makes and nothing else would notice it break.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })

let answers: Record<string, Answer> = {}
const fake = {
  rpc: (fn: string) => Promise.resolve(answers[fn] ?? ok([])),
  from: () => {
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'order', 'in', 'eq']) b[m] = () => b
    b.then = (res: (a: Answer) => unknown) => Promise.resolve(ok([])).then(res)
    return b
  },
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('../dev/previewMember', () => ({ previewMember: false }))

const { AdminPanel } = await import('./AdminPanel')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

const member = (user_id: string, username: string, display_name: string) => ({
  user_id,
  username,
  display_name,
  email: `${username}@example.test`,
  role: 'friend',
  created_at: '2026-01-01T00:00:00Z',
  suspended: false,
})
const invite = (id: string, label: string | null, accepted_username: string | null) => ({
  id,
  token: 'tok-' + id,
  class: 'friend',
  label,
  used_at: accepted_username ? '2026-01-02T00:00:00Z' : null,
  created_at: '2026-01-01T00:00:00Z',
  accepted_username,
  expires_at: null,
  state: accepted_username ? 'used' : 'live',
})

/* PixelFox left the display name blank, so list_members fell back to the email's local part */
const FOX = member('u-fox', 'PixelFox', 'pixelfox')
const BO = member('u-bo', 'bo', 'Bo')
const NEW = member('u-new', 'lone', 'Lone')

beforeEach(() => {
  answers = {
    list_members: ok([FOX, BO, NEW]),
    list_invites: ok([
      invite('i1', 'Sam from work', 'pixelfox'),
      invite('i2', 'Bo', 'bo'),
      invite('i3', 'Not yet used', null),
    ]),
    admin_attention: ok({ integrity: 0, messages: 0, undecided: 0 }),
  }
})
afterEach(cleanup)

/** the members tab, and one member's row */
async function members() {
  render(<AdminPanel />)
  await settle()
  fireEvent.click(screen.getByRole('button', { name: /^Members \(/ }))
  await settle()
}
const rowOf = (handle: string) =>
  screen.getByText(handle).closest('.admin-member-row') as HTMLElement
async function edit(handle: string, as: typeof FOX) {
  answers.admin_get_member = ok([
    { ...as, first_name: null, last_name: null, relation: null, phone: null },
  ])
  fireEvent.click(within(rowOf(handle)).getByRole('button', { name: 'Edit' }))
  await settle()
}

describe('Admin → Members, who each account was invited for', () => {
  it('names the invite beside a member whose name does not already say it', async () => {
    await members()
    expect(within(rowOf('@PixelFox')).getByText(/· for Sam from work/)).toBeTruthy()
    /* the same word twice is noise */
    expect(within(rowOf('@bo')).queryByText(/· for/)).toBeNull()
    /* nobody's invite is somebody else's */
    expect(within(rowOf('@lone')).queryByText(/· for/)).toBeNull()
    /* an unused link names nobody */
    expect(screen.queryByText(/· for Not yet used/)).toBeNull()
  })

  it('shows the label read-only in the edit card, and says so when there is none', async () => {
    await members()
    await edit('@PixelFox', FOX)
    const card = screen.getByText(/Who.s this for\?/).closest('p') as HTMLElement
    expect(card.textContent).toContain('Sam from work')
    /* read-only: nothing in the card edits it */
    expect(screen.queryByDisplayValue('Sam from work')).toBeNull()

    fireEvent.click(within(rowOf('@PixelFox')).getByRole('button', { name: 'Close' }))
    await settle()
    await edit('@bo', BO)
    expect(
      (screen.getByText(/Who.s this for\?/).closest('p') as HTMLElement).textContent,
    ).toContain('Bo')

    fireEvent.click(within(rowOf('@bo')).getByRole('button', { name: 'Close' }))
    await settle()
    await edit('@lone', NEW)
    expect(screen.getByText(/No invite label on record/)).toBeTruthy()
  })
})
