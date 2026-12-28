// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * How a branch's panel and the list beside it read: where the branch is, what is open and what is
 * folded, where a refusal is said, and where the keyboard is after each press. The real room over
 * the workbench's doubles, as TreeOfLife.test.tsx mounts it; what each press does to the account is
 * that file's, and what is filed on a branch is TreeLeaves.test.tsx's.
 */
vi.mock('../dev/previewMember', () => ({ previewMember: true, PREVIEW_ME: { id: 'preview-me' } }))

const { pvReseed, pvGoals, pvActivities } = await import('../dev/chroniclePreview')
const { pvBranchReset, pvBranchSave, pvBranchesMine, pvFile } = await import('../dev/branchPreview')
const { TreeOfLife } = await import('./TreeOfLife')
const { FIND_FROM } = await import('./TreeBranches')
const { SeasonMark } = await import('./TreeMarks')

const branch = (name: string) => pvBranchesMine().find((b) => b.name === name)!
const line = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.tree-side .tree-item')].find(
    (el) => el.querySelector('.tree-item-name')?.textContent === name,
  )!
const names = () =>
  [...document.querySelectorAll('[role="treeitem"] > .tree-item .tree-item-name')].map(
    (el) => el.textContent,
  )
const panel = () => screen.getByRole('region', { name: /./ })
const button = (name: string | RegExp, inside: HTMLElement = panel()) =>
  within(inside).getByRole('button', { name }) as HTMLButtonElement
/** a press by keyboard: the button has the focus, as it does for anybody who can lose it. A browser
    takes the focus off a button that is greyed; happy-dom leaves it, and will not let a greyed
    thing give it up either, so it is taken here with the button live for that one line */
const press = async (el: HTMLButtonElement) => {
  act(() => el.focus())
  fireEvent.click(el)
  if (el.disabled) {
    el.disabled = false
    act(() => el.blur())
    el.disabled = true
  }
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))))
}
/** the part of the panel under a heading */
const part = (title: string) =>
  within(panel())
    .getByRole('heading', { level: 4, name: title })
    .closest<HTMLElement>('.tree-part')!

const mount = async (name?: string) => {
  render(<TreeOfLife />)
  await screen.findByText('Your branches')
  if (!name) return
  fireEvent.click(line(name))
  await screen.findByRole('heading', { level: 3, name })
}

beforeEach(() => {
  pvReseed()
  pvBranchReset()
  window.location.hash = '#chronicle?view=tree'
})
afterEach(cleanup)

describe('where a branch is', () => {
  it('the branches above it, outermost first, each one a way there', async () => {
    const kids = branch('Kids').id
    pvBranchSave({ parent: kids, name: 'School' })
    await mount('School')
    expect(panel().querySelector('.tree-path')!.textContent).toBe('In Family › Kids')
    await press(button('Family'))
    expect(screen.getByRole('heading', { level: 3, name: 'Family' })).toBeTruthy()
    expect(panel().querySelector('.tree-path')!.textContent).toBe('On the trunk')
    /* the button that was pressed went with the old panel: the keyboard is on the new one's name */
    expect(document.activeElement?.textContent).toBe('Family')
  })

  it('what grows inside it, each one a way there too', async () => {
    await mount('Family')
    const inside = within(part('Branches inside')).getAllByRole('listitem')
    expect(inside.map((li) => li.textContent)).toEqual(['Kids'])
    await press(button('Kids'))
    expect(screen.getByRole('heading', { level: 3, name: 'Kids' })).toBe(document.activeElement)
    expect(within(part('Branches inside')).queryByRole('list')).toBeNull()
  })

  it('nothing offers to grow inside a branch as deep as they go', async () => {
    let parent = branch('Kids').id
    for (const name of ['Three', 'Four'])
      parent = (pvBranchSave({ parent, name }) as { id: string }).id
    await mount('Three')
    expect(part('Branches inside')).toBeTruthy()
    await press(button('Four'))
    expect(within(panel()).queryByRole('heading', { name: 'Branches inside' })).toBeNull()
  })

  it('what it is for is read at the top, not only in the box that changes it', async () => {
    pvBranchSave({ id: branch('Work').id, description: 'The day job,\nand nothing else' })
    await mount('Work')
    expect(panel().querySelector('.tree-about .tree-words')!.textContent).toBe(
      'The day job,\nand nothing else',
    )
    fireEvent.click(line('Music'))
    expect(panel().querySelector('.tree-words')).toBeNull()
  })
})

describe('the folds', () => {
  const FOLDS = ['Name and words', 'Where it grows', 'Put it away']

  it('three, shut when the panel opens, and what is in them is out of reach until then', async () => {
    await mount('Work')
    const shut = within(panel())
      .getAllByRole('button')
      .filter((b) => b.closest('h4'))
    expect(shut.map((b) => b.textContent)).toEqual(FOLDS)
    for (const b of shut) {
      expect(b.getAttribute('aria-expanded')).toBe('false')
      expect(document.getElementById(b.getAttribute('aria-controls')!)!.hidden).toBe(true)
    }
    expect(within(panel()).queryByRole('button', { name: 'Rename' })).toBeNull()
    expect(within(panel()).queryByRole('button', { name: 'Drop' })).toBeNull()
    await press(button('Name and words'))
    expect(button('Name and words').getAttribute('aria-expanded')).toBe('true')
    expect(button('Rename')).toBeTruthy()
    expect(within(panel()).queryByRole('button', { name: 'Drop' })).toBeNull()
  })

  it('stay as they were left from one branch to the next, and keep a word half typed', async () => {
    await mount('Work')
    await press(button('Name and words'))
    const word = () => within(panel()).getByLabelText('Keywords', { selector: 'input' })
    fireEvent.change(word(), { target: { value: 'invoi' } })
    await press(button('Name and words'))
    await press(button('Name and words'))
    expect((word() as HTMLInputElement).value).toBe('invoi')
    fireEvent.click(line('Music'))
    expect(button('Rename')).toBeTruthy()
    expect((within(panel()).getByLabelText('Name') as HTMLInputElement).value).toBe('Music')
  })
})

describe('two fields, saved apart', () => {
  it('saving one keeps what is half written in the other, and another branch starts clean', async () => {
    pvBranchSave({ id: branch('Work').id, description: 'The day job' })
    await mount('Work')
    await press(button('Name and words'))
    const field = (label: string) =>
      within(panel()).getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement
    const write = (label: string, value: string) =>
      fireEvent.change(field(label), { target: { value } })

    write('What it is for', 'The day job, and the side one')
    write('Name', 'Jobs')
    await press(button('Rename'))
    expect(screen.getByRole('heading', { level: 3, name: 'Jobs' })).toBeTruthy()
    expect(field('What it is for').value).toBe('The day job, and the side one')

    write('Name', 'Jobs and more')
    await press(button('Save'))
    expect(branch('Jobs').description).toBe('The day job, and the side one')
    expect(field('Name').value).toBe('Jobs and more')

    fireEvent.change(within(panel()).getByPlaceholderText('New branch inside'), {
      target: { value: 'Half' },
    })
    fireEvent.click(line('Music'))
    expect(field('Name').value).toBe('Music')
    expect(field('What it is for').value).toBe('')
    expect(
      (within(panel()).getByPlaceholderText('New branch inside') as HTMLInputElement).value,
    ).toBe('')
  })
})

describe('a refusal is said where the press was', () => {
  it('in the part it is about, and only there', async () => {
    await mount('Work')
    await press(button('Name and words'))
    /* another tab takes the name between this one reading the tree and pressing Rename */
    pvBranchSave({ parent: null, name: 'Job' })
    fireEvent.change(within(panel()).getByLabelText('Name'), { target: { value: 'Job' } })
    await press(button('Rename'))
    const said = await within(panel()).findAllByRole('alert')
    expect(said.map((a) => a.textContent)).toEqual(['you already have a branch called Job there'])
    expect(part('Name and words').contains(said[0])).toBe(true)
  })
})

describe('where the keyboard is after a press', () => {
  const on = () => document.activeElement as HTMLElement
  const shared = () => {
    const goal = pvGoals().find((g) => g.visibility !== 'private')!
    pvFile('goal', goal.id, branch('Health').id, false)
  }

  it('opening a branch: on the question, back on the button for no, on the heading for yes', async () => {
    shared()
    await mount('Health')
    await press(button('Open it'))
    expect(on().textContent).toMatch(/^1 thing filed here would start showing/)
    await press(button('Keep it private'))
    expect(on()).toBe(button('Open it'))
    await press(button('Open it'))
    await press(button('Open it', within(panel()).getByRole('group')))
    expect(branch('Health').private).toBe(false)
    expect(on().textContent).toBe('Who sees it')
    await press(button('Make it private'))
    expect(branch('Health').private).toBe(true)
    expect(on().textContent).toBe('Who sees it')
  })

  it('dropping one: on the question, and back on Drop for no', async () => {
    await mount('Music')
    await press(button('Put it away'))
    await press(button('Drop'))
    expect(on().textContent).toMatch(/^Drop Music\?/)
    await press(button('Keep it'))
    expect(on()).toBe(button('Drop'))
  })

  it('archiving: on the same button, which now brings it back', async () => {
    await mount('Music')
    await press(button('Put it away'))
    await press(button('Archive'))
    expect(on()).toBe(button('Bring it back'))
  })

  it('saving from a field leaves it in the field', async () => {
    await mount('Work')
    await press(button('Name and words'))
    const name = within(panel()).getByLabelText('Name') as HTMLInputElement
    act(() => name.focus())
    fireEvent.change(name, { target: { value: 'Job' } })
    fireEvent.submit(name.form!)
    await screen.findByRole('heading', { level: 3, name: 'Job' })
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))))
    expect(on()).toBe(name)
  })

  it('and somebody who has gone to another part of the page is left there', async () => {
    await mount('Health')
    const elsewhere = screen.getByRole('button', { name: 'Goals' })
    fireEvent.click(button('Open it'))
    act(() => elsewhere.focus())
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))))
    expect(on()).toBe(elsewhere)
  })
})

describe('the list', () => {
  const grow = (n: number) => {
    for (let i = pvBranchesMine().length; i < n; i++)
      pvBranchSave({ parent: branch('Work').id, name: `Spare ${i}` })
  }

  it('closes to the branches on the trunk and opens again, once it is long enough to need it', async () => {
    await mount()
    expect(screen.queryByRole('button', { name: 'Close all' })).toBeNull()
    cleanup()
    grow(FIND_FROM)
    await mount()
    const all = names()
    const trunk = pvBranchesMine().filter((b) => b.parent == null)
    await press(button('Close all', document.body))
    expect(names().sort()).toEqual(trunk.map((b) => b.name).sort())
    /* a branch opened by hand is one more to close, not a list that is already closed */
    fireEvent.click(line('Work').querySelector('.tree-twisty')!)
    expect(screen.queryByRole('button', { name: 'Open all' })).toBeNull()
    await press(button('Close all', document.body))
    await press(button('Open all', document.body))
    expect(names()).toEqual(all)
    /* a search shows what it found whatever is closed, so there is nothing for it to do */
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'spare' } })
    expect((screen.getByRole('button', { name: 'Close all' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
  })

  it('says what the Root Bed’s number is, and marks what is Open and what is put away', async () => {
    pvBranchSave({ parent: null, name: 'Shed' })
    await mount()
    expect(line('Root Bed').querySelector('.tree-item-meta')!.textContent).toMatch(
      /^\d+ not filed$/,
    )
    expect(line('Work').querySelector('.tree-open')).toBeNull()
    fireEvent.click(line('Shed'))
    await press(button('Open it'))
    expect(line('Shed').querySelector('.tree-open')!.textContent).toBe('Open')
    await press(button('Put it away'))
    await press(button('Archive'))
    expect(line('Shed').classList.contains('is-away')).toBe(true)
    expect(line('Shed').textContent).toMatch(/Archived$|Archived\./)
  })
})

describe('a season drawn beside a name', () => {
  it('is a different shape in each of the four, whatever colour it is, and says nothing twice', () => {
    const drawn = (['spring', 'summer', 'autumn', 'winter'] as const).map((season) => {
      const { container } = render(<SeasonMark season={season} />)
      const svg = container.querySelector('svg')!
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.classList.contains(`is-${season}`)).toBe(true)
      return svg.innerHTML
    })
    expect(new Set(drawn).size).toBe(4)
  })

  it('is the branch’s own, in the list and in its panel', async () => {
    for (const a of pvActivities()) pvFile('activity', a.id, branch('Music').id, true)
    await mount('Music')
    const mark = (el: Element) => el.querySelector('.tree-mark')!.getAttribute('class')
    const season = panel().querySelector('.tree-season')!
    expect(season.textContent).toMatch(/^Summer/)
    expect(mark(season)).toBe('tree-mark is-summer')
    expect(mark(line('Music'))).toBe('tree-mark is-summer')
    expect(mark(line('Work'))).toBe('tree-mark is-spring')
  })
})
