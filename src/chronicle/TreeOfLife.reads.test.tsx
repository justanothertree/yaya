// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
/** a call the connection dropped under: supabase-js can throw as well as answer an error */
let dropped = ''
const fake = {
  rpc: (fn: string) =>
    fn === dropped
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve(answers[fn] ?? refused),
}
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
  dropped = ''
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

describe('a branch’s own list when its names did not load', () => {
  const FILED = [
    { kind: 'activity', id: 'a1', branch: 'b1' },
    { kind: 'goal', id: 'g1', branch: 'b1' },
    { kind: 'note', id: 'n1', branch: 'b1' },
  ]
  const open = async () => {
    render(<TreeOfLife />)
    await screen.findByText('Your branches')
    fireEvent.click(listed('Garden')!)
    await screen.findByRole('heading', { level: 3, name: 'Garden' })
    return document.querySelector<HTMLElement>('.tree-filed')!
  }

  it('still lists every filing, and offers nothing for one it cannot name', async () => {
    answers = {
      chronicle_branches_mine: ok([ROW]),
      chronicle_filed_mine: ok(FILED),
      chronicle_activities_mine: ok([{ id: 'a1', name: 'Digging', cat: 'free' }]),
    }
    const list = await open()
    expect(list.textContent).not.toContain('Nothing yet.')
    const rows = [...list.querySelectorAll('.tree-filed-row')].map((r) => r.textContent)
    expect(rows).toEqual([
      /* a day note older than the room reads is never named, and is still yours to take out */
      'Note A day noteMoveUnfile',
      'Goal A goalIts name did not load.',
      'Activity DiggingMoveUnfile',
    ])
  })

  it('a dropped connection under Unfile is said, and the button comes back with the keyboard', async () => {
    answers = {
      chronicle_branches_mine: ok([ROW]),
      chronicle_filed_mine: ok([FILED[0]]),
      chronicle_activities_mine: ok([{ id: 'a1', name: 'Digging', cat: 'free' }]),
    }
    dropped = 'chronicle_file'
    const list = await open()
    const unfile = within(list).getByRole('button', { name: 'Unfile Digging' }) as HTMLButtonElement
    act(() => unfile.focus())
    fireEvent.click(unfile)
    expect((await within(list).findByRole('alert')).textContent).toBe(
      'that did not move — check your connection',
    )
    await vi.waitFor(() => expect(unfile.disabled).toBe(false))
    expect(document.activeElement).toBe(unfile)
    expect(within(list).queryByRole('button', { name: 'Put it back' })).toBeNull()
  })
})
