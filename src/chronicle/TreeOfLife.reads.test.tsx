// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The tree when the account does not answer. A failed read of the branches or the filings is said,
 * with Retry, and no tree is drawn from it: a bare trunk would invite somebody to grow a second
 * tree over the first. The other reads only name things and colour seasons, so their failing
 * leaves the tree standing.
 */
type Answer = { data: unknown; error: unknown }
const refused: Answer = { data: null, error: { message: 'upstream timeout' } }
const ok = (data: unknown): Answer => ({ data, error: null })

const ROW = {
  id: 'b1',
  parent: null,
  name: 'Garden',
  description: '',
  keywords: [],
  synonyms: [],
  rootWords: [],
  private: true,
  hidden: true,
  sort: 0,
  colour: null,
  archived: false,
  filed: { activities: 0, goals: 0, routines: 0, notes: 0 },
}

let answers: Record<string, Answer> = {}
const fake = { rpc: (fn: string) => Promise.resolve(answers[fn] ?? refused) }
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => fake,
  getSupabaseClientOrNull: () => null,
}))
vi.mock('../dev/previewMember', () => ({ previewMember: false }))

const { TreeOfLife } = await import('./TreeOfLife')

/** the list's entry for a branch, not the option of the same name in the composer's picker */
const listed = (name: string) =>
  screen.queryAllByText(name).find((el) => el.classList.contains('tree-item-name')) ?? null

beforeEach(() => {
  answers = {}
})
afterEach(cleanup)

describe('a failed read', () => {
  it('of everything: said, with Retry, and nothing drawn', async () => {
    render(<TreeOfLife />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Couldn’t load your tree\./)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.queryByText('Your branches')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Plant' })).toBeNull()
  })

  it('of the filings alone is still a failure: the tree would draw everything unfiled', async () => {
    answers = { chronicle_branches_mine: ok([ROW]) }
    render(<TreeOfLife />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Couldn’t load your tree\./)
    expect(listed('Garden')).toBeNull()
  })

  it('Retry draws the tree once it answers', async () => {
    render(<TreeOfLife />)
    await screen.findByRole('alert')
    answers = { chronicle_branches_mine: ok([ROW]), chronicle_filed_mine: ok([]) }
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Your branches')
    expect(listed('Garden')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('of the names and seasons alone leaves the tree standing', async () => {
    answers = { chronicle_branches_mine: ok([ROW]), chronicle_filed_mine: ok([]) }
    render(<TreeOfLife />)
    await screen.findByText('Your branches')
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Your tree: 1 branch, 0 things in the Root Bed',
    )
  })

  it('a row with its privacy missing is drawn private', async () => {
    const bare = Object.fromEntries(
      Object.entries(ROW).filter(([k]) => k !== 'private' && k !== 'hidden'),
    )
    answers = { chronicle_branches_mine: ok([bare]), chronicle_filed_mine: ok([]) }
    render(<TreeOfLife />)
    await screen.findByText('Your branches')
    expect(listed('Garden')!.closest('.tree-item')!.textContent).toMatch(/Private/)
  })
})
