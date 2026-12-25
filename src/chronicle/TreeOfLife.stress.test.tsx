// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { branchTree, flatten } from './branches'
import { stressTree } from './treeStress.fixture'

/**
 * The Tree of Life room over the biggest tree a member can have (treeStress.fixture.ts): 100
 * branches 4 deep, 1,250 things filed and 2,000 in the Root Bed.
 *
 * ⚠️ THE READS ARE THE FIXTURE AND EVERYTHING ELSE IS A RECORDER. The seven reads the room makes on
 * load answer from the fixture; the Supabase client underneath every other call is a proxy that
 * writes down whatever is asked of it and answers nothing. So "nothing is recorded" here is
 * measured: after every branch has been looked at, every filter pressed and the Root Bed paged
 * through, the recorder must be empty, and so must the address bar's change, history, the title
 * and storage. A visit is an RPC (useVisits), so it would be in the recorder too.
 */

const S = stressTree()
const calls: string[] = []
const recorder = (path: string): unknown =>
  new Proxy(() => {}, {
    get: (_t, key) => (key === 'then' ? undefined : recorder(`${path}.${String(key)}`)),
    apply: (_t, _this, args) => {
      calls.push(`${path}(${typeof args[0] === 'string' ? args[0] : ''})`)
      return recorder(path)
    },
  })

vi.mock('../finance/client', () => ({ getSupabaseClient: () => recorder('supabase') }))
vi.mock('../dev/previewMember', async (orig) => ({
  ...(await orig<typeof import('../dev/previewMember')>()),
  previewMember: false,
}))
vi.mock('./branchCloud', async (orig) => ({
  ...(await orig<typeof import('./branchCloud')>()),
  myBranches: async () => S.rows,
  myFilings: async () => S.filings,
}))
vi.mock('./cloud', async (orig) => ({
  ...(await orig<typeof import('./cloud')>()),
  myActivities: async () =>
    S.things
      .filter((t) => t.kind === 'activity')
      .map((t) => ({
        id: t.id,
        name: t.name,
        cat: 'free',
        colour: null,
        archived: false,
        auto: false,
        metric: null,
        visibility: t.wide ? 'friends' : 'private',
      })),
  myGoals: async () =>
    S.things
      .filter((t) => t.kind === 'goal')
      .map((t) => ({
        id: t.id,
        title: t.name,
        done: false,
        visibility: t.wide ? 'friends' : 'private',
      })),
  myRoutines: async () =>
    S.things
      .filter((t) => t.kind === 'routine')
      .map((t) => ({ id: t.id, name: t.name, steps: [] })),
  dayNotesBetween: async () => S.notes.map((n) => ({ ...n, at: `${n.on}T12:00:00.000Z` })),
  entriesBetween: async () => S.entries.map((e) => ({ ...e, end: null, notes: [], picture: null })),
}))

const { TreeOfLife } = await import('./TreeOfLife')

const nodes = flatten(branchTree(S.rows))
const shut = new Set(nodes.filter((n) => n.shut).map((n) => n.id))
const names = S.rows.map((r) => r.name)
const fetches = vi.fn()

const items = () => [...document.querySelectorAll<HTMLButtonElement>('.tree-side .tree-item')]
const itemFor = (name: string) =>
  items().find((b) => b.querySelector('.tree-item-name')?.textContent === name)!
const storage = () =>
  JSON.stringify([Object.entries({ ...localStorage }), Object.entries({ ...sessionStorage })])

beforeAll(() => {
  vi.stubGlobal('fetch', fetches)
})
afterAll(() => {
  vi.unstubAllGlobals()
})
afterEach(cleanup)

const mount = async () => {
  window.location.hash = '#chronicle?view=tree'
  document.title = 'Chronicle'
  render(<TreeOfLife />)
  await screen.findByText('Your branches')
}

describe('the room at the ceiling', () => {
  it('Down alone walks the keyboard through all 100 branches, ringing each limb once', async () => {
    await mount()
    const tree = screen.getByRole('tree', { name: 'Your branches' })
    const first = tree.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')!
    act(() => first.focus())
    const limbs = [...document.querySelectorAll('.tree-canopy .tree-limb')]
    const rung = new Set<number>()
    for (let i = 0; i < nodes.length; i++) {
      const at = document.activeElement as HTMLElement
      /* the list goes in the tree's own order, branch by branch, archived and private included */
      expect(at.querySelector(':scope > .tree-item .tree-item-name')!.textContent).toBe(
        nodes[i].name,
      )
      const ringed = document.querySelectorAll('.tree-canopy .tree-limb.is-ring')
      expect(ringed).toHaveLength(1)
      rung.add(limbs.indexOf(ringed[0]))
      fireEvent.keyDown(at, { key: 'ArrowDown' })
    }
    expect(rung.size).toBe(100)
    expect(rung.has(-1)).toBe(false)
    /* End and Home reach the ends of a 4-deep tree in one press each */
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(document.activeElement).toBe(first)
  })

  it('lists all 100 branches nested 4 deep, and draws 100 limbs with no name on them', async () => {
    await mount()
    for (const n of nodes) expect(itemFor(n.name), n.name).toBeTruthy()
    const deepest = Math.max(
      ...items().map((b) => {
        let d = 0
        for (let el: Element | null = b; el; el = el.parentElement)
          if (el.tagName === 'UL' && el.classList.contains('tree-list')) d++
        return d
      }),
    )
    expect(deepest).toBe(4)
    const picture = screen.getByRole('img')
    expect(picture.querySelectorAll('.tree-limb')).toHaveLength(100)
    expect(picture.getAttribute('aria-label')).toBe(
      'Your tree: 100 branches, 2000 things in the Root Bed',
    )
    /* the only words in the picture are the Root Bed's count */
    expect(picture.querySelectorAll('text')).toHaveLength(1)
    expect(picture.textContent).toBe('99+')
    for (const n of names) expect(picture.innerHTML.includes(n)).toBe(false)
    for (const l of picture.querySelectorAll('.tree-limb'))
      expect(l.querySelectorAll('.tree-leaf').length).toBeLessThanOrEqual(9)
  })

  it('every branch at or below a private one says Private, archived ones included', async () => {
    await mount()
    let archivedPrivate = 0
    for (const r of S.rows) {
      const meta = itemFor(r.name).querySelector('.tree-item-meta')!.textContent!
      expect(meta, r.name).toContain(r.hidden ? 'Private' : 'Open')
      if (r.archived) expect(meta).toContain('Archived')
      if (r.archived && r.hidden) archivedPrivate++
    }
    expect(archivedPrivate).toBeGreaterThan(0)
  })
})

describe('looking at all of it writes nothing anywhere', () => {
  it('every branch picked, every filter pressed, the Root Bed paged through: no call, no trace', async () => {
    await mount()
    const before = { hash: location.hash, history: history.length, title: document.title }
    const stored = storage()
    calls.length = 0
    fetches.mockClear()

    for (const n of nodes) {
      act(() => fireEvent.click(itemFor(n.name)))
      expect(screen.getByRole('heading', { level: 3, name: n.name })).toBeTruthy()
    }
    const limbs = [...document.querySelectorAll('.tree-limb')]
    for (const l of limbs.filter((_, i) => i % 7 === 0)) act(() => fireEvent.click(l))
    for (const f of document.querySelectorAll<HTMLButtonElement>('.tree-filters button'))
      act(() => fireEvent.click(f))
    act(() => fireEvent.click(itemFor('Root Bed')))
    await screen.findByText(/^Use the suggestions/)
    for (let i = 0; i < 4; i++)
      act(() =>
        fireEvent.click(
          [...document.querySelectorAll('button')].find((b) =>
            /^Show \d+ more/.test(b.textContent ?? ''),
          )!,
        ),
      )
    act(() =>
      fireEvent.click(
        [...document.querySelectorAll('button')].find((b) =>
          /^Use the suggestions/.test(b.textContent ?? ''),
        )!,
      ),
    )
    expect(document.querySelectorAll('.tree-triage-row')).toHaveLength(100)

    expect(calls).toEqual([])
    expect(fetches).not.toHaveBeenCalled()
    expect(location.hash).toBe(before.hash)
    expect(history.length).toBe(before.history)
    expect(document.title).toBe(before.title)
    expect(storage()).toBe(stored)
    for (const r of S.rows) {
      expect(location.href.includes(r.id)).toBe(false)
      expect(storage().includes(r.name) || storage().includes(r.id)).toBe(false)
    }
  }, 60_000)

  it('the Root Bed never offers a branch that is put away, on any of its hundred rows', async () => {
    await mount()
    act(() => fireEvent.click(itemFor('Root Bed')))
    await screen.findByText(/^Use the suggestions/)
    for (let i = 0; i < 4; i++)
      act(() =>
        fireEvent.click(
          [...document.querySelectorAll('button')].find((b) =>
            /^Show \d+ more/.test(b.textContent ?? ''),
          )!,
        ),
      )
    const offered = new Set(
      [...document.querySelectorAll<HTMLOptionElement>('.tree-triage-list option')].map(
        (o) => o.value,
      ),
    )
    expect(offered.size).toBe(1 + nodes.length - shut.size)
    expect([...offered].filter((id) => shut.has(id))).toEqual([])
    const hinted = [...document.querySelectorAll<HTMLButtonElement>('.tree-hint')]
    expect(hinted.length).toBeGreaterThan(50)
    for (const h of hinted)
      expect(
        [...shut].some((id) => h.textContent === `Maybe: ${S.rows.find((r) => r.id === id)!.name}`),
      ).toBe(false)
  }, 60_000)
})
