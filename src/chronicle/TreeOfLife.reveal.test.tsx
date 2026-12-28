// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A branch's panel comes to the person who opened it: the real room over the workbench's doubles,
 * with a layout, because the thing that was wrong was a place on the screen.
 *
 * ⚠️ THE LAYOUT IS WRITTEN HERE, SINCE happy-dom HAS NONE: every box it reports is 0 × 0 at 0, where
 * nothing can be off the screen, which is how a panel two screens down passed every test there was.
 * It is one column, a phone's: the picture, the list with a line for each branch shown, and the
 * panel under it, `LINE` tall lines at a time, on a page that really moves when it is scrolled. What
 * a browser makes of the CSS is checked in browsers (OPEN-DECISIONS §48a).
 */
vi.mock('../dev/previewMember', () => ({ previewMember: true, PREVIEW_ME: { id: 'preview-me' } }))

const { pvReseed } = await import('../dev/chroniclePreview')
const { pvBranchReset, pvBranchSave, pvBranchesMine } = await import('../dev/branchPreview')
const { TreeOfLife } = await import('./TreeOfLife')
const { GIVEN } = await import('./treeReveal')

const NAV = 52
const BAR = 60
const SCREEN = 700
const PICTURE = 240
const LINE = 48
const PANEL = 1100
/** the panel's scroll margins, as treePanel.css writes them: what is pinned over the page */
const MARGINS = { scrollMarginTop: `${NAV}px`, scrollMarginBottom: `${BAR}px` }

let y = 0
/** beside the picture instead of under it: the picture does not move and the list is a short box */
let wide = false
const lines = () => [...document.querySelectorAll<HTMLElement>('.tree-side .tree-item')]
const listEnd = () => PICTURE + lines().length * LINE
const place = (el: Element): [top: number, height: number] => {
  if (el.closest('.tree-inspector')) return [listEnd() + 40, PANEL]
  if (el.classList.contains('tree-picture')) return [wide ? y + NAV : 0, PICTURE]
  const line = el.closest<HTMLElement>('.tree-side .tree-item')
  const i = line ? lines().indexOf(line) : -1
  return i < 0 ? [0, 0] : [PICTURE + i * LINE, LINE]
}
const topOf = (el: Element) => place(el)[0] - y
const panel = () => document.querySelector<HTMLElement>('.tree-inspector')!
const heading = () => panel().querySelector('h3')!
const row = (name: string) =>
  lines().find((el) => el.querySelector('.tree-item-name')?.textContent === name)!
const treeitem = (name: string) => row(name).closest<HTMLElement>('[role="treeitem"]')!
const onScreen = (el: Element) => topOf(el) >= NAV && topOf(el) < SCREEN - BAR
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))))
const limbs = () => [...document.querySelectorAll('.tree-canopy .tree-limb')]

/** what was scrolled: each a jump, never a glide the next measurement would have to wait for */
const how: unknown[] = []
const clamp = (to: number) => Math.max(0, Math.min(to, listEnd() + 40 + PANEL + 600 - SCREEN))

beforeEach(() => {
  pvReseed()
  pvBranchReset()
  window.location.hash = '#chronicle?view=tree'
  y = 0
  wide = false
  how.length = 0
  vi.stubGlobal('innerHeight', SCREEN)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [top, height] = place(this)
    return new DOMRect(0, top - y, 300, height)
  })
  vi.spyOn(window, 'scrollBy').mockImplementation(((to: ScrollToOptions) => {
    how.push(to.behavior)
    y = clamp(y + (to.top ?? 0))
  }) as typeof window.scrollBy)
  Element.prototype.scrollIntoView = function (this: Element, to) {
    const o = to as ScrollIntoViewOptions
    how.push(o.behavior)
    const [top, height] = place(this)
    y = clamp(o.block === 'center' ? top - (SCREEN - height) / 2 : top - NAV)
  }
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
    const css = real(el, pseudo)
    if (!el.classList.contains('tree-inspector')) return css
    return new Proxy(css, {
      get: (t, k) => (k in MARGINS ? MARGINS[k as keyof typeof MARGINS] : Reflect.get(t, k)),
    })
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** a tree with a long list: `n` branches more on the trunk, after the ones the workbench has */
const mount = async (n = 60) => {
  for (let i = 0; i < n; i++) pvBranchSave({ parent: null, name: `Spare ${i}`, sort: 50 + i })
  render(<TreeOfLife />)
  await screen.findByText('Your branches')
  expect(lines()).toHaveLength(pvBranchesMine().length + 1)
}
const tap = async (name: string) => {
  fireEvent.click(row(name))
  await settle()
}

describe('a branch opened from the list', () => {
  it('its panel comes to the top of the screen, and the keyboard to its name', async () => {
    await mount()
    expect(row('Work')).toBeTruthy()
    await tap('Work')
    expect(heading().textContent).toBe('Work')
    expect(topOf(panel())).toBe(NAV)
    expect(onScreen(row('Work'))).toBe(false)
    expect(document.activeElement).toBe(heading())
    expect(how).not.toContain('smooth')
    expect(how.every((b) => b === 'instant')).toBe(true)
  })

  it('the Root Bed’s does too, whose heading nothing else had made focusable', async () => {
    await mount()
    await tap('Root Bed')
    expect(heading().textContent).toBe('Root Bed')
    expect(topOf(panel())).toBe(NAV)
    expect(document.activeElement).toBe(heading())
    /* asked of the attribute: happy-dom focuses anything, and a browser would not have */
    expect(heading().getAttribute('tabindex')).toBe('-1')
  })

  it('with the line still on the screen the page moves the least it can, and the keyboard stays', async () => {
    await mount(3)
    act(() => treeitem('Work').focus())
    fireEvent.keyDown(treeitem('Work'), { key: 'Enter' })
    await settle()
    expect(heading().textContent).toBe('Work')
    expect(y).toBeGreaterThan(0)
    expect(onScreen(panel())).toBe(true)
    expect(topOf(panel())).toBeGreaterThan(NAV)
    /* the share it is given is counted above the bottom bar, which would otherwise cover it */
    expect(SCREEN - BAR - topOf(panel())).toBeCloseTo((SCREEN - BAR - NAV) * GIVEN, 5)
    expect(onScreen(row('Work'))).toBe(true)
    expect(document.activeElement).toBe(treeitem('Work'))
  })

  it('Enter in the search box opens it even when it was open already', async () => {
    await mount()
    await tap('Work')
    y = 0
    const box = screen.getByRole('searchbox', { name: 'Find a branch' })
    fireEvent.change(box, { target: { value: 'work' } })
    await settle()
    y = 0
    fireEvent.keyDown(box, { key: 'Enter' })
    await settle()
    expect(treeitem('Work').getAttribute('aria-selected')).toBe('true')
    expect(onScreen(panel())).toBe(true)
  })
})

describe('the way back', () => {
  it('to the line it was opened from, with the keyboard on it and the branch still open', async () => {
    await mount()
    await tap('Work')
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }))
    expect(onScreen(row('Work'))).toBe(true)
    expect(document.activeElement).toBe(treeitem('Work'))
    expect(treeitem('Work').getAttribute('aria-selected')).toBe('true')
  })

  it('pressing that line again asks for the panel; it lets go only of a panel that can be seen', async () => {
    await mount()
    await tap('Work')
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }))
    expect(onScreen(panel())).toBe(false)
    await tap('Work')
    expect(heading().textContent).toBe('Work')
    expect(topOf(panel())).toBe(NAV)
    /* and with both on the screen, a second press is how a branch is let go, as it always was */
    cleanup()
    y = 0
    pvBranchReset()
    await mount(0)
    await tap('Work')
    expect(onScreen(panel())).toBe(true)
    await tap('Work')
    expect(treeitem('Work').getAttribute('aria-selected')).toBe('false')
    expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull()
  })

  it('to the picture for a branch opened there, unless the picture has been put away', async () => {
    await mount()
    y = 0
    fireEvent.click(limbs()[4])
    await settle()
    expect(topOf(panel())).toBe(NAV)
    fireEvent.click(screen.getByRole('button', { name: 'Back to the picture' }))
    expect(topOf(document.querySelector('.tree-picture')!)).toBe(0)
    /* the keyboard has no place in the picture: it goes to the same branch's line */
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Outline' }))
    await settle()
    expect(screen.queryByRole('button', { name: 'Back to the picture' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Back to the list' })).toBeTruthy()
  })

  it('to the top of the list when the branch’s own line is not in it', async () => {
    await mount()
    await tap('Kids')
    act(() => treeitem('Family').focus())
    fireEvent.keyDown(treeitem('Family'), { key: 'ArrowLeft' })
    expect(row('Kids')).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }))
    expect(document.activeElement?.textContent).toBe('Your branches')
  })
})

describe('a limb pressed in the picture', () => {
  it('opens the way to it in the same draw, so the panel is not pushed down again', async () => {
    await mount(30)
    act(() => treeitem('Family').focus())
    fireEvent.keyDown(treeitem('Family'), { key: 'ArrowLeft' })
    await settle()
    const before = lines().length
    expect(row('Kids')).toBeUndefined()
    /* the picture draws Kids whether or not the list has it: second, after the Family it is in */
    fireEvent.click(limbs()[1])
    await settle()
    expect(heading().textContent).toBe('Kids')
    expect(lines().length).toBeGreaterThan(before)
    expect(topOf(panel())).toBe(NAV)
  })

  it('beside the panel, stays where it is and so does the keyboard', async () => {
    wide = true
    await mount(4)
    act(() => treeitem('Family').focus())
    fireEvent.click(limbs()[3])
    await settle()
    expect(onScreen(panel())).toBe(true)
    expect(document.activeElement).toBe(treeitem('Family'))
  })
})

describe('a list in a box of its own, beside the picture', () => {
  it('brings the line of a limb pressed in the picture into the box, moving only the box', async () => {
    wide = true
    await mount(20)
    const list = screen.getByRole('tree')
    let inBox = 0
    /* a box five lines tall, which scrolls: the lines in it move with it */
    Object.defineProperty(list, 'clientHeight', { value: 5 * LINE })
    Object.defineProperty(list, 'scrollHeight', { value: lines().length * LINE })
    Object.defineProperty(list, 'scrollTop', {
      get: () => inBox,
      set: (to: number) => (inBox = to),
    })
    const boxTop = PICTURE + LINE
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      const [top, height] = this === list ? [boxTop, 5 * LINE] : place(this)
      const moved = this !== list && list.contains(this) ? inBox : 0
      return new DOMRect(0, top - y - moved, 300, height)
    })
    const seen = () => {
      const line = document.querySelector('[aria-selected="true"] > .tree-item')!
      const [b, l] = [list.getBoundingClientRect(), line.getBoundingClientRect()]
      return l.top >= b.top && l.bottom <= b.bottom
    }
    fireEvent.click(limbs()[18])
    await settle()
    expect(inBox).toBeGreaterThan(0)
    expect(seen()).toBe(true)
    fireEvent.click(limbs()[1])
    await settle()
    expect(seen()).toBe(true)
    /* one that is in it already leaves the box alone */
    const still = inBox
    fireEvent.click(limbs()[2])
    await settle()
    expect(inBox).toBe(still)
  })
})

describe('a branch grown from the panel', () => {
  it.each([
    ['its line far up a long list', 60],
    ['its line on the screen as well', 0],
  ])('inside another: the new one opens and its name takes the keyboard, %s', async (_, n) => {
    await mount(n)
    await tap('Work')
    if (n) y += 700
    fireEvent.change(screen.getByLabelText('New branch inside Work'), {
      target: { value: 'Emails' },
    })
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Grow it' }).find((b) => panel().contains(b))!,
    )
    await vi.waitFor(() => expect(heading().textContent).toBe('Emails'))
    expect(onScreen(panel())).toBe(true)
    expect(onScreen(row('Emails'))).toBe(n === 0)
    expect(document.activeElement).toBe(heading())
  })
})
