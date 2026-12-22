// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The tree by keyboard alone, its outline, and its search: the real room over the workbench's
 * doubles, as TreeOfLife.test.tsx mounts it. The pure half (which key goes where) is
 * treeNav.test.ts; this is the wiring: focus really moving, one tab stop, the picture ringing where
 * the keyboard is, and none of it reaching the address or the browser's storage.
 */
vi.mock('../dev/previewMember', () => ({ previewMember: true, PREVIEW_ME: { id: 'preview-me' } }))

const { pvReseed } = await import('../dev/chroniclePreview')
const { pvBranchReset, pvBranchSave, pvBranchesMine } = await import('../dev/branchPreview')
const { TreeOfLife } = await import('./TreeOfLife')
const { FIND_FROM } = await import('./TreeBranches')

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))))
const tree = () => screen.getByRole('tree', { name: 'Your branches' })
const items = () => within(tree()).queryAllByRole('treeitem')
/** a branch's tree item by the name on its line, never by a glyph (CLAUDE.md §2) */
const treeitem = (name: string) =>
  items().find(
    (el) => el.querySelector(':scope > .tree-item .tree-item-name')?.textContent === name,
  )
const nameOf = (el: Element | null) =>
  el?.querySelector(':scope > .tree-item .tree-item-name')?.textContent ?? null
const press = async (key: string, on: Element = document.activeElement!) => {
  fireEvent.keyDown(on, { key })
  await settle()
}
const branchId = (name: string) => pvBranchesMine().find((b) => b.name === name)!.id
/** the picture's limb for a branch: the canopy draws limbs in the list's order */
const limbs = () => [...document.querySelectorAll('.tree-canopy .tree-limb')]

const mount = async () => {
  render(<TreeOfLife />)
  await screen.findByText('Your branches')
}
/** the list, as the keyboard first reaches it */
const enter = async () => {
  const first = items().find((el) => el.tabIndex === 0)!
  act(() => first.focus())
  await settle()
  return first
}

let hash = ''
let history = 0
beforeEach(() => {
  pvReseed()
  pvBranchReset()
  window.location.hash = '#chronicle?view=tree'
  localStorage.clear()
  sessionStorage.clear()
  hash = window.location.hash
  history = window.history.length
})
afterEach(() => {
  /* whatever a case pressed, no branch, search or view went anywhere but this page's memory */
  expect(window.location.hash).toBe(hash)
  expect(window.history.length).toBe(history)
  expect(localStorage.length).toBe(0)
  expect(sessionStorage.length).toBe(0)
  cleanup()
})

describe('the list is a tree view', () => {
  it('named, nested by level, with one tab stop and the parents saying whether they are open', async () => {
    await mount()
    expect(items()).toHaveLength(pvBranchesMine().length)
    expect(items().filter((el) => el.tabIndex === 0)).toHaveLength(1)
    expect(treeitem('Family')!.getAttribute('aria-level')).toBe('1')
    expect(treeitem('Kids')!.getAttribute('aria-level')).toBe('2')
    expect(treeitem('Family')!.getAttribute('aria-expanded')).toBe('true')
    expect(treeitem('Kids')!.hasAttribute('aria-expanded')).toBe(false)
    /* Kids sits in Family's own group, so a screen reader hears it inside Family */
    expect(treeitem('Kids')!.closest('[role="group"]')!.parentElement).toBe(treeitem('Family'))
    expect(treeitem('Work')!.getAttribute('aria-selected')).toBe('false')
  })
})

describe('by keyboard alone', () => {
  it('Down and Up move the focus, and the one tab stop moves with it', async () => {
    await mount()
    const first = await enter()
    expect(nameOf(first)).toBe('Family')
    await press('ArrowDown')
    expect(nameOf(document.activeElement)).toBe('Kids')
    await press('ArrowDown')
    expect(nameOf(document.activeElement)).toBe('Health')
    await press('ArrowUp')
    expect(nameOf(document.activeElement)).toBe('Kids')
    expect(items().filter((el) => el.tabIndex === 0)).toEqual([treeitem('Kids')])
    await press('End')
    expect(nameOf(document.activeElement)).toBe('Music')
    await press('Home')
    expect(nameOf(document.activeElement)).toBe('Family')
  })

  it('Left closes a branch and Right opens it again, then steps inside', async () => {
    await mount()
    await enter()
    await press('ArrowLeft')
    expect(treeitem('Family')!.getAttribute('aria-expanded')).toBe('false')
    expect(treeitem('Kids')).toBeUndefined()
    await press('ArrowDown')
    expect(nameOf(document.activeElement)).toBe('Health')
    await press('ArrowUp')
    await press('ArrowRight')
    expect(treeitem('Family')!.getAttribute('aria-expanded')).toBe('true')
    await press('ArrowRight')
    expect(nameOf(document.activeElement)).toBe('Kids')
    await press('ArrowLeft')
    expect(nameOf(document.activeElement)).toBe('Family')
  })

  it('Enter opens the branch in the inspector, and Space lets it go', async () => {
    await mount()
    await enter()
    await press('ArrowDown')
    await press('Enter')
    expect(treeitem('Kids')!.getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByRole('heading', { level: 3, name: 'Kids' })).toBeTruthy()
    /* the keyboard stays in the list, so the next branch is one arrow away */
    expect(nameOf(document.activeElement)).toBe('Kids')
    await press(' ')
    expect(treeitem('Kids')!.getAttribute('aria-selected')).toBe('false')
  })

  it('typing a name’s first letters moves to it', async () => {
    await mount()
    await enter()
    await press('w')
    expect(nameOf(document.activeElement)).toBe('Work')
    await press('m')
    expect(nameOf(document.activeElement)).toBe('Music')
    await press('f')
    expect(nameOf(document.activeElement)).toBe('Family')
    await press('f')
    expect(nameOf(document.activeElement)).toBe('Fitness')
  })

  it('the picture rings the limb the keyboard is on, and the pot for the Root Bed', async () => {
    await mount()
    await enter()
    await press('ArrowDown')
    const ringed = () => document.querySelectorAll('.tree-canopy .is-ring')
    expect(ringed()).toHaveLength(1)
    expect(ringed()[0]).toBe(limbs()[1])
    expect(ringed()[0].querySelector('.tree-limb-ring')).toBeTruthy()
    await press('ArrowDown')
    expect(ringed()[0]).toBe(limbs()[2])
    /* leaving the list takes the ring away; the Root Bed's button rings the pot */
    const bed = screen.getByRole('button', { name: /^Root Bed/ })
    act(() => bed.focus())
    await settle()
    expect(ringed()).toHaveLength(1)
    expect(ringed()[0].classList.contains('tree-pot')).toBe(true)
    act(() => bed.blur())
    await settle()
    expect(ringed()).toHaveLength(0)
  })

  it('picking a limb inside a closed branch opens the way to it in the list', async () => {
    await mount()
    await enter()
    await press('ArrowLeft')
    expect(treeitem('Kids')).toBeUndefined()
    fireEvent.click(limbs()[1])
    await settle()
    expect(treeitem('Kids')!.getAttribute('aria-selected')).toBe('true')
    expect(treeitem('Family')!.getAttribute('aria-expanded')).toBe('true')
    /* and closing it again, with Kids still open in the inspector, is allowed to stay closed */
    act(() => treeitem('Family')!.focus())
    await press('ArrowLeft')
    expect(treeitem('Family')!.getAttribute('aria-expanded')).toBe('false')
  })
})

describe('the outline', () => {
  it('is the picture in words: no picture, and each branch’s season and what is filed said', async () => {
    await mount()
    expect(screen.getByRole('img')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Outline' }))
    await settle()
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByRole('button', { name: 'Outline' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    const more = treeitem('Work')!.querySelector('.tree-item-more')!.textContent!
    expect(more).toMatch(
      /^(nothing filed|\d+ (note|goal|routine|activit)).*\. (Spring|Summer|Autumn|Winter): /,
    )
    /* the season is said once, on screen, not a second time for a screen reader */
    expect(
      treeitem('Work')!.querySelector(':scope > .tree-item .sr-only:last-child')?.textContent,
    ).not.toMatch(/Spring|Summer|Autumn|Winter/)
    /* the keyboard works the same without the picture */
    await enter()
    await press('End')
    expect(nameOf(document.activeElement)).toBe('Music')
    fireEvent.click(screen.getByRole('button', { name: 'Picture' }))
    await settle()
    expect(screen.getByRole('img')).toBeTruthy()
  })
})

describe('finding a branch', () => {
  /** enough branches for the search box to be worth its row */
  const grow = () => {
    for (let i = pvBranchesMine().length; i < FIND_FROM; i++)
      pvBranchSave({ parent: null, name: `Spare ${i}`, keywords: ['spare'] })
  }

  it('is not offered while the list is short enough to be its own search', async () => {
    expect(pvBranchesMine().length).toBeLessThan(FIND_FROM)
    await mount()
    expect(screen.queryByRole('searchbox', { name: 'Find a branch' })).toBeNull()
  })

  it('narrows the list to the matches and what is above them, and dims the rest of the picture', async () => {
    grow()
    await mount()
    const box = screen.getByRole('searchbox', { name: 'Find a branch' })
    fireEvent.change(box, { target: { value: 'fit' } })
    await settle()
    expect(items().map(nameOf)).toEqual(['Health', 'Fitness'])
    expect(screen.getByRole('status').textContent).toBe('1 branch')
    const faint = document.querySelectorAll('.tree-canopy .tree-limb.is-faint')
    expect(faint).toHaveLength(pvBranchesMine().length - 1)
    expect([...limbs()].filter((l) => !l.classList.contains('is-faint'))).toHaveLength(1)
    /* a word the branch was given finds it too, and a count is all that is read aloud */
    fireEvent.change(box, { target: { value: 'piano' } })
    await settle()
    expect(items().map(nameOf)).toEqual(['Music'])
    fireEvent.change(box, { target: { value: 'zzz' } })
    await settle()
    expect(items()).toHaveLength(0)
    expect(screen.getByRole('status').textContent).toBe('No branch has that in its name or words')
    expect(screen.getByRole('status').textContent).not.toMatch(/Music|Fitness/)
  })

  it('Enter jumps: the best match opens and the keyboard lands on it; Escape clears', async () => {
    grow()
    await mount()
    const box = screen.getByRole('searchbox', { name: 'Find a branch' })
    act(() => box.focus())
    fireEvent.change(box, { target: { value: 'kid' } })
    await settle()
    await press('Enter', box)
    expect(treeitem('Kids')!.getAttribute('aria-selected')).toBe('true')
    expect(nameOf(document.activeElement)).toBe('Kids')
    expect(await screen.findByRole('heading', { level: 3, name: 'Kids' })).toBeTruthy()
    await press('Escape', box)
    expect((box as HTMLInputElement).value).toBe('')
    expect(items()).toHaveLength(pvBranchesMine().length)
    expect(document.querySelectorAll('.tree-canopy .is-faint')).toHaveLength(0)
    /* Down from the box steps into the list without opening anything */
    act(() => box.focus())
    await press('ArrowDown', box)
    expect(document.activeElement).toBe(items()[0])
    expect(treeitem('Kids')!.getAttribute('aria-selected')).toBe('true')
    expect(branchId('Kids')).toBeTruthy()
  })
})
