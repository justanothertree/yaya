// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The Root Bed's triage, in the real room over the workbench's doubles. What it must never do is
 * move something nobody chose, or hide something shared from the people who see it without saying
 * so first.
 */
vi.mock('../dev/previewMember', () => ({ previewMember: true, PREVIEW_ME: { id: 'preview-me' } }))
/* the real suggester, counted: what the room ASKS about is the cost, not what it draws */
vi.mock('./branchSuggest', async (real) => {
  const m = await real<typeof import('./branchSuggest')>()
  return { ...m, suggestBranches: vi.fn(m.suggestBranches) }
})

const { pvReseed, pvGoals, pvSaveActivity, pvActivities, pvSaveRoutine } = await import(
  '../dev/chroniclePreview'
)
const {
  pvBranchReset,
  pvBranchesMine,
  pvBranchArchive,
  pvFiledMine,
  pvBranchSave,
  pvBranchSetPrivate,
} = await import('../dev/branchPreview')
const { TreeOfLife } = await import('./TreeOfLife')
const { suggestBranches } = await import('./branchSuggest')

const branch = (name: string) => pvBranchesMine().find((b) => b.name === name)!
const filedIn = (kind: string, id: string) =>
  pvFiledMine().find((f) => f.kind === kind && f.id === id)?.branch ?? null
const bed = () => screen.getByRole('region', { name: 'Root Bed' })
const where = (name: string) =>
  within(bed()).getByRole('combobox', { name: `Where ${name} grows` }) as HTMLSelectElement
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))))

/** the Root Bed, every page of it unless `all` is false */
const open = async (all = true) => {
  render(<TreeOfLife />)
  await screen.findByText('Your branches')
  const item = screen
    .getAllByRole('button')
    .find((b) => b.querySelector('.tree-item-name')?.textContent === 'Root Bed')!
  fireEvent.click(item)
  await screen.findByRole('region', { name: 'Root Bed' })
  if (all) {
    let more: HTMLElement | null
    while ((more = within(bed()).queryByRole('button', { name: /^Show \d+ more$/ })))
      fireEvent.click(more)
  }
}
const fileButton = () => within(bed()).getByRole('button', { name: /^File \d+$/ })

/** an activity only its owner sees, and one shared with friends, each matching no branch's words */
let quiet = ''
let shared = ''

beforeEach(() => {
  pvReseed()
  pvBranchReset()
  window.location.hash = '#chronicle?view=tree'
  localStorage.clear()
  sessionStorage.clear()
  const made = (name: string, share: boolean) => {
    const r = pvSaveActivity(name, 'free', null, undefined, null, null)
    if ('why' in r) throw new Error(r.why)
    /* shared the way the activity editor shares: the same save, given the id */
    if (share) pvSaveActivity(name, 'free', null, r.id, null, null, true)
    expect(pvActivities().find((x) => x.id === r.id)!.visibility !== 'private').toBe(share)
    return r.id
  }
  quiet = made('Triage quiet thing', false)
  shared = made('Triage shared thing', true)
})
afterEach(cleanup)

describe('nothing moves until File', () => {
  it('choosing a branch files nothing; File files it and says so', async () => {
    await open()
    fireEvent.change(where('Triage quiet thing'), { target: { value: branch('Work').id } })
    await settle()
    expect(filedIn('activity', quiet)).toBe(null)
    expect(fileButton().textContent).toBe('File 1')
    fireEvent.click(fileButton())
    await screen.findByText('Filed 1.')
    expect(filedIn('activity', quiet)).toBe(branch('Work').id)
    expect(within(bed()).queryByText('Triage quiet thing')).toBeNull()
  })

  it('a suggestion is offered, and only a tap uses it', async () => {
    const r = pvSaveRoutine('Morning gym circuit', [])
    if ('why' in r) throw new Error(r.why)
    await open()
    const hint = within(bed()).getByRole('button', {
      name: 'File Morning gym circuit in Fitness',
    })
    expect(hint.textContent).toBe('Maybe: Fitness')
    expect(where('Morning gym circuit').value).toBe('')
    expect(filedIn('routine', r.id)).toBe(null)
    fireEvent.click(hint)
    expect(where('Morning gym circuit').value).toBe(branch('Fitness').id)
    expect(filedIn('routine', r.id)).toBe(null)
    fireEvent.click(fileButton())
    await screen.findByText('Filed 1.')
    expect(filedIn('routine', r.id)).toBe(branch('Fitness').id)
  })

  it('"Use the suggestions" fills every suggested choice at once, and still files nothing', async () => {
    const a = pvSaveRoutine('Piano scales', [])
    const b = pvSaveRoutine('Doctor follow up', [])
    if ('why' in a || 'why' in b) throw new Error('seed')
    await open()
    fireEvent.click(within(bed()).getByRole('button', { name: /^Use the suggestions \(\d+\)$/ }))
    expect(where('Piano scales').value).toBe(branch('Music').id)
    expect(where('Doctor follow up').value).toBe(branch('Health').id)
    expect(filedIn('routine', a.id)).toBe(null)
    expect(filedIn('routine', b.id)).toBe(null)
  })

  it('Clear forgets every choice', async () => {
    await open()
    fireEvent.change(where('Triage quiet thing'), { target: { value: branch('Work').id } })
    fireEvent.click(within(bed()).getByRole('button', { name: 'Clear' }))
    expect(where('Triage quiet thing').value).toBe('')
    expect(fileButton().textContent).toBe('File 0')
    expect((fileButton() as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('a shared thing going into a private branch', () => {
  it('is held for a yes while the rest are filed; Leave it keeps it where it was', async () => {
    await open()
    expect(within(bed()).getAllByText('Shared').length).toBeGreaterThan(0)
    fireEvent.change(where('Triage quiet thing'), { target: { value: branch('Work').id } })
    fireEvent.change(where('Triage shared thing'), { target: { value: branch('Work').id } })
    fireEvent.click(fileButton())
    const ask = await within(bed()).findByRole('group')
    expect(ask.textContent).toMatch(
      /^Triage shared thing is shared now\. Filing it in a private branch hides it from the people who see it\. File it\?/,
    )
    expect(filedIn('activity', quiet)).toBe(branch('Work').id)
    expect(filedIn('activity', shared)).toBe(null)
    /* the focus moves in an effect, which on a busy machine is after the question is on the page */
    await waitFor(() =>
      expect(document.activeElement?.id).toBe(ask.getAttribute('aria-labelledby')),
    )
    /* the other controls wait for the answer */
    expect((where('Triage shared thing') as HTMLSelectElement).disabled).toBe(true)
    fireEvent.click(within(ask).getByRole('button', { name: 'Leave it' }))
    await screen.findByText('Left 1 in the Root Bed.')
    expect(filedIn('activity', shared)).toBe(null)
    expect(where('Triage shared thing').value).toBe('')
  })

  it('File it files it, and its own level is untouched', async () => {
    await open()
    fireEvent.change(where('Triage shared thing'), { target: { value: branch('Kids').id } })
    fireEvent.click(fileButton())
    const ask = await within(bed()).findByRole('group')
    expect(filedIn('activity', shared)).toBe(null)
    fireEvent.click(within(ask).getByRole('button', { name: 'File it' }))
    await screen.findByText('Filed 1.')
    expect(filedIn('activity', shared)).toBe(branch('Kids').id)
    expect(pvActivities().find((a) => a.id === shared)!.visibility).toBe('friends')
  })

  it('into an open branch is not asked about, because nothing is hidden', async () => {
    const r = pvBranchSave({ parent: null, name: 'Out loud' })
    if ('why' in r) throw new Error(r.why)
    pvBranchSetPrivate(r.id, false, true)
    await open()
    fireEvent.change(where('Triage shared thing'), { target: { value: r.id } })
    fireEvent.click(fileButton())
    await screen.findByText('Filed 1.')
    expect(within(bed()).queryByRole('group')).toBeNull()
    expect(filedIn('activity', shared)).toBe(r.id)
  })

  it('counts several at once', async () => {
    const goal = pvGoals().find((g) => !g.done && g.visibility !== 'private')!
    await open()
    fireEvent.change(where('Triage shared thing'), { target: { value: branch('Work').id } })
    fireEvent.change(where(goal.title), { target: { value: branch('Work').id } })
    fireEvent.click(fileButton())
    const ask = await within(bed()).findByRole('group')
    expect(ask.textContent).toMatch(/^2 of these are shared now\./)
    fireEvent.click(within(ask).getByRole('button', { name: 'File them' }))
    await screen.findByText('Filed 2.')
  })
})

describe('when a filing is refused', () => {
  /* the Root Bed lists routines before activities, so the refused one is filed FIRST: a batch that
     stopped at the first refusal would leave the activity behind */
  it('says why, files the rest, and keeps the refused one chosen', async () => {
    const r = pvSaveRoutine('Triage routine', [])
    if ('why' in r) throw new Error(r.why)
    await open()
    fireEvent.change(where('Triage routine'), { target: { value: branch('Music').id } })
    fireEvent.change(where('Triage quiet thing'), { target: { value: branch('Work').id } })
    /* archived in another tab after this one loaded */
    pvBranchArchive(branch('Music').id, true)
    fireEvent.click(fileButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/^Filed 1\. 1 thing could not be: /)
    expect(filedIn('activity', quiet)).toBe(branch('Work').id)
    expect(filedIn('routine', r.id)).toBe(null)
  })
})

describe('a long Root Bed', () => {
  it('shows twenty at a time, and works out suggestions only for those', async () => {
    vi.mocked(suggestBranches).mockClear()
    for (let i = 0; i < 24; i++) pvSaveRoutine(`Bulk ${String(i).padStart(2, '0')}`, [])
    pvSaveRoutine('Bulk gym 24', [])
    await open(false)
    const rows = () => within(bed()).getAllByRole('combobox').length
    expect(rows()).toBe(20)
    /* a suggestion is worked out only for a row on screen: measured, the whole of a long Root Bed
       against a full tree froze the tab for seconds (TreeTriage.tsx). The composer asks about its
       own empty box, which is not a thing in the bed. */
    const asked = () =>
      new Set(
        vi
          .mocked(suggestBranches)
          .mock.calls.map(([text]) => text)
          .filter(Boolean),
      )
    expect(asked().size).toBeLessThanOrEqual(20)
    expect(asked().has('Bulk gym 24')).toBe(false)
    let more: HTMLElement | null
    while ((more = within(bed()).queryByRole('button', { name: /^Show \d+ more$/ })))
      fireEvent.click(more)
    expect(rows()).toBeGreaterThan(20)
    expect(within(bed()).getByRole('button', { name: 'File Bulk gym 24 in Fitness' })).toBeTruthy()
  })
})

describe('privacy', () => {
  it('puts no branch name or thing in the address or in storage', async () => {
    await open()
    fireEvent.change(where('Triage quiet thing'), { target: { value: branch('Work').id } })
    fireEvent.click(fileButton())
    await screen.findByText('Filed 1.')
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
    for (const s of ['Work', 'Triage', branch('Work').id, quiet]) {
      expect(window.location.href).not.toContain(s)
      expect(stored).not.toContain(s)
    }
  })
})
