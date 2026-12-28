// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The Tree of Life, rendered over the workbench's doubles: the real components, the real wrappers,
 * and src/dev/branchPreview.ts standing in for the writers. That double is held to the server's
 * own scenarios in branchPreview.test.ts, so what this file proves is the room's half: what it
 * shows, what it asks first, and what it never writes anywhere.
 */
vi.mock('../dev/previewMember', () => ({ previewMember: true, PREVIEW_ME: { id: 'preview-me' } }))

const { pvReseed, pvGoals, pvDayNotes } = await import('../dev/chroniclePreview')
const { pvBranchReset, pvBranchesMine, pvFile, pvFiledMine } = await import('../dev/branchPreview')
const { TreeOfLife, GLOW_MS } = await import('./TreeOfLife')

const branch = (name: string) => pvBranchesMine().find((b) => b.name === name)!
/**
 * the list's line for a branch (or the Root Bed's button), by its name rather than its glyphs
 * (CLAUDE.md §2). A branch's line sits inside its tree item, which is what takes the keyboard.
 */
const item = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.tree-side .tree-item')].find(
    (b) => b.querySelector('.tree-item-name')?.textContent === name,
  )!
const treeitem = (name: string) => item(name).closest<HTMLElement>('[role="treeitem"]')!
const inspector = () => screen.getByRole('region', { name: /./ })
/** open one of the panel's three folded parts */
const unfold = (title: string) =>
  fireEvent.click(within(inspector()).getByRole('button', { name: title }))
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))))

const mount = async () => {
  render(<TreeOfLife />)
  await screen.findByText('Your branches')
}
const pick = async (name: string) => {
  fireEvent.click(item(name))
  await screen.findByRole('heading', { level: 3, name })
}

beforeEach(() => {
  pvReseed()
  pvBranchReset()
  window.location.hash = '#chronicle?view=tree'
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(cleanup)

describe('what the tree shows', () => {
  it('every branch in the list, nested, and the picture saying how many', async () => {
    await mount()
    for (const b of pvBranchesMine()) expect(item(b.name)).toBeTruthy()
    const kids = item('Kids').closest('li')!
    expect(kids.parentElement!.closest('li')!.querySelector('.tree-item-name')!.textContent).toBe(
      'Family',
    )
    const picture = screen.getByRole('img')
    expect(picture.getAttribute('aria-label')).toMatch(
      new RegExp(`^Your tree: ${pvBranchesMine().length} branches, \\d+ things? in the Root Bed$`),
    )
    expect(picture.querySelectorAll('.tree-limb')).toHaveLength(pvBranchesMine().length)
  })

  it('the Root Bed counts what is not filed, and filing one takes it out', async () => {
    await mount()
    const before = Number(
      item('Root Bed').querySelector('.tree-item-meta')!.firstChild!.textContent,
    )
    expect(before).toBeGreaterThan(0)
    cleanup()
    const goal = pvGoals().find((g) => !g.done)!
    pvFile('goal', goal.id, branch('Work').id, true)
    await mount()
    expect(Number(item('Root Bed').querySelector('.tree-item-meta')!.firstChild!.textContent)).toBe(
      before - 1,
    )
    expect(item('Work').textContent).toMatch(/^Work1 filed/)
  })

  it('the filter strip counts one kind at a time, and says which is on', async () => {
    const goal = pvGoals().find((g) => !g.done)!
    pvFile('goal', goal.id, branch('Work').id, true)
    await mount()
    const goals = screen.getByRole('button', { name: 'Goals' })
    fireEvent.click(goals)
    expect(goals.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('false')
    expect(item('Work').textContent).toMatch(/^Work1 filed/)
    fireEvent.click(screen.getByRole('button', { name: 'Notes' }))
    expect(item('Work').textContent).toMatch(/^Work0 filed/)
  })

  it('picking a branch opens it, marks it current, and names what is filed there', async () => {
    const goal = pvGoals().find((g) => !g.done)!
    pvFile('goal', goal.id, branch('Work').id, true)
    await mount()
    await pick('Work')
    expect(treeitem('Work').getAttribute('aria-selected')).toBe('true')
    expect(treeitem('Music').getAttribute('aria-selected')).toBe('false')
    expect(within(inspector()).getByText(goal.title)).toBeTruthy()
    expect(within(inspector()).getByText('Private')).toBeTruthy()
  })
})

describe('the rules, said before anything is pressed', () => {
  it('a rename that would clash is greyed with the server’s sentence', async () => {
    await mount()
    await pick('Work')
    unfold('Name and words')
    const box = within(inspector()).getByLabelText('Name') as HTMLInputElement
    fireEvent.change(box, { target: { value: 'music' } })
    expect(
      within(inspector()).getByText('you already have a branch called music there'),
    ).toBeTruthy()
    expect(
      (within(inspector()).getByRole('button', { name: 'Rename' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    fireEvent.change(box, { target: { value: 'Job' } })
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Rename' }))
    await screen.findByRole('heading', { level: 3, name: 'Job' })
    expect(branch('Job')).toBeTruthy()
  })

  it('a branch inside a private one cannot be opened, and says why', async () => {
    await mount()
    await pick('Kids')
    const open = within(inspector()).getByRole('button', { name: 'Open it' }) as HTMLButtonElement
    expect(open.disabled).toBe(true)
    expect(open.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(open.getAttribute('aria-describedby')!)!.textContent).toMatch(
      /inside a private branch/,
    )
  })
})

describe('opening asks first; closing does not', () => {
  it('names how many things would start showing, and changes nothing until yes', async () => {
    const shared = pvGoals().find((g) => g.visibility !== 'private')!
    pvFile('goal', shared.id, branch('Health').id, false)
    await mount()
    await pick('Health')
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Open it' }))
    await within(inspector()).findByText(/^1 thing filed here would start showing/)
    expect(branch('Health').private).toBe(true)
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Keep it private' }))
    expect(branch('Health').private).toBe(true)

    fireEvent.click(within(inspector()).getByRole('button', { name: 'Open it' }))
    const ask = await within(inspector()).findByRole('group')
    fireEvent.click(within(ask).getByRole('button', { name: 'Open it' }))
    await within(inspector()).findByText('Open')
    expect(branch('Health').private).toBe(false)
    /* the branch inside stayed private, on screen as in the store */
    expect(item('Fitness').textContent).toMatch(/Private/)

    fireEvent.click(within(inspector()).getByRole('button', { name: 'Make it private' }))
    await within(inspector()).findByRole('button', { name: 'Open it' })
    expect(branch('Health').private).toBe(true)
  })
})

describe('words on a branch', () => {
  it('chips up to twenty, with a counter, and each one removable by name', async () => {
    await mount()
    await pick('Work')
    unfold('Name and words')
    const keywords = within(inspector()).getByLabelText('Keywords', {
      selector: 'input',
    }) as HTMLInputElement
    expect(within(inspector()).getByText('1 / 20')).toBeTruthy()
    for (let i = 2; i <= 20; i++) {
      fireEvent.change(keywords, { target: { value: `Word${i}` } })
      fireEvent.keyDown(keywords, { key: 'Enter' })
      await within(inspector()).findByText(`${i} / 20`)
    }
    expect(branch('Work').keywords).toHaveLength(20)
    /* lower case, as the server keeps them */
    expect(branch('Work').keywords).toContain('word2')
    expect(keywords.disabled).toBe(true)
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Remove meeting' }))
    await within(inspector()).findByText('19 / 20')
    expect(branch('Work').keywords).not.toContain('meeting')
  })
})

describe('planting', () => {
  it('goes to the Root Bed unless a branch is picked', async () => {
    await mount()
    fireEvent.change(screen.getByLabelText('A note on today'), {
      target: { value: 'a quiet morning' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Plant' }))
    await screen.findByText('Planted in the Root Bed.')
    expect(pvFiledMine()).toEqual([])
  })

  it('offers at most two branches as chips, files only on a tap, and files where it said', async () => {
    await mount()
    fireEvent.click(screen.getByLabelText('Day'))
    fireEvent.change(screen.getByLabelText('Something for today'), {
      target: { value: 'School run, then a nap' },
    })
    const hints = screen.getByText('Maybe:').parentElement!
    const chips = within(hints).getAllByRole('button')
    expect(chips.length).toBeGreaterThan(0)
    expect(chips.length).toBeLessThanOrEqual(2)
    expect(chips[0].textContent).toBe('Kids')
    const where = screen.getByLabelText('Where it grows') as HTMLSelectElement
    expect(where.value).toBe('')
    fireEvent.click(chips[0])
    expect(where.value).toBe(branch('Kids').id)
    fireEvent.click(screen.getByRole('button', { name: 'Plant' }))
    await screen.findByText('Planted in Kids.')
    const made = pvGoals().find((g) => g.title === 'School run, then a nap')!
    expect(made.scope).toBe('day')
    expect(pvFiledMine()).toEqual([{ kind: 'goal', id: made.id, branch: branch('Kids').id }])
  })

  it('a note is filed by its own id, read back after it is written', async () => {
    await mount()
    fireEvent.change(screen.getByLabelText('A note on today'), {
      target: { value: 'piano for twenty minutes' },
    })
    fireEvent.change(screen.getByLabelText('Where it grows'), {
      target: { value: branch('Music').id },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Plant' }))
    await screen.findByText('Planted in Music.')
    /* the double refuses a window over 400 days, as the server does: ask about this year */
    const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
    const note = pvDayNotes(
      day(Date.now() - 300 * 86_400_000),
      day(Date.now() + 2 * 86_400_000),
    ).find((n) => n.body === 'piano for twenty minutes')!
    expect(pvFiledMine()).toEqual([{ kind: 'note', id: note.id, branch: branch('Music').id }])
  })
})

describe('a branch that has just taken something', () => {
  const lit = () => {
    const limbs = [...screen.getByRole('img').querySelectorAll('.tree-limb')]
    const names = [
      ...document.querySelectorAll('.tree-side [role="treeitem"] .tree-item-name'),
    ].map((n) => n.textContent)
    expect(names).toHaveLength(limbs.length)
    return limbs.flatMap((l, i) => (l.querySelector('.tree-limb-glow') ? [names[i]] : []))
  }
  const plantIn = async (name: string, words: string) => {
    fireEvent.change(screen.getByLabelText('A note on today'), { target: { value: words } })
    fireEvent.change(screen.getByLabelText('Where it grows'), {
      target: { value: name ? branch(name).id : '' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Plant' }))
    await screen.findByText(name ? `Planted in ${name}.` : 'Planted in the Root Bed.')
    await settle()
  }

  it('is lit in the picture for a moment, and only it', async () => {
    await mount()
    expect(lit()).toEqual([])
    await plantIn('Music', 'piano for twenty minutes')
    expect(lit()).toEqual(['Music'])
    /* still lit most of the way through, and as it was once the moment is over */
    await act(async () => void (await new Promise((r) => setTimeout(r, GLOW_MS - 400))))
    expect(lit()).toEqual(['Music'])
    await act(async () => void (await new Promise((r) => setTimeout(r, 500))))
    expect(lit()).toEqual([])
  })

  it('the first load lights nothing, however full the tree already is', async () => {
    for (const g of pvGoals().filter((x) => !x.done)) pvFile('goal', g.id, branch('Work').id, true)
    await mount()
    await settle()
    expect(item('Work').textContent).toMatch(/^Work[1-9]\d* filed/)
    expect(lit()).toEqual([])
  })

  it('the filter strip changes no total, so it lights nothing; nor does a thing left in the Root Bed', async () => {
    const goal = pvGoals().find((g) => !g.done)!
    pvFile('goal', goal.id, branch('Work').id, true)
    await mount()
    for (const name of ['Goals', 'Notes', 'All']) {
      fireEvent.click(screen.getByRole('button', { name }))
      expect(lit(), name).toEqual([])
    }
    await plantIn('', 'a quiet morning')
    expect(lit()).toEqual([])
  })

  it('a second filing while the first is still lit lights its own branch, not both', async () => {
    const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
    await mount()
    await plantIn('Music', 'piano for twenty minutes')
    expect(lit()).toEqual(['Music'])
    /* late in the first one's moment, so the two moments end at plainly different times */
    await wait(GLOW_MS - 400)
    expect(lit()).toEqual(['Music'])
    await plantIn('Kids', 'school run in the rain')
    expect(lit()).toEqual(['Kids'])
    /* past the end of the first one's moment: the second has its own, not what was left of it */
    await wait(800)
    expect(lit()).toEqual(['Kids'])
    await wait(GLOW_MS - 600)
    expect(lit()).toEqual([])
  })
})

describe('growing and dropping', () => {
  it('a new branch on the trunk starts private and is picked', async () => {
    await mount()
    fireEvent.change(screen.getByLabelText('Name of the new branch'), {
      target: { value: 'Garden' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Grow it' }))
    await screen.findByRole('heading', { level: 3, name: 'Garden' })
    expect(branch('Garden')).toMatchObject({ parent: null, private: true })
  })

  it('a drop asks once, then sends focus back to the list', async () => {
    await mount()
    await pick('Music')
    unfold('Put it away')
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Drop' }))
    expect(within(inspector()).getByText(/^Drop Music\?/)).toBeTruthy()
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Drop it' }))
    await settle()
    await vi.waitFor(() => expect(pvBranchesMine().some((b) => b.name === 'Music')).toBe(false))
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('Your branches'))
  })

  it('a branch with branches inside cannot be dropped, and says why', async () => {
    await mount()
    await pick('Family')
    unfold('Put it away')
    const drop = within(inspector()).getByRole('button', { name: 'Drop' }) as HTMLButtonElement
    expect(drop.disabled).toBe(true)
    expect(document.getElementById(drop.getAttribute('aria-describedby')!)!.textContent).toBe(
      'it has branches inside it — move or drop them first',
    )
  })
})

describe('a branch’s name goes nowhere but the account', () => {
  it('not the address, the title, or the browser’s storage, after a whole visit', async () => {
    const title = document.title
    await mount()
    await pick('Kids')
    unfold('Name and words')
    fireEvent.change(within(inspector()).getByLabelText('Name'), {
      target: { value: 'Secret garden' },
    })
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Rename' }))
    await screen.findByRole('heading', { level: 3, name: 'Secret garden' })
    fireEvent.change(screen.getByLabelText('A note on today'), {
      target: { value: 'secret garden note' },
    })
    fireEvent.change(screen.getByLabelText('Where it grows'), {
      target: { value: branch('Secret garden').id },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Plant' }))
    await screen.findByText('Planted in Secret garden.')

    expect(window.location.hash).toBe('#chronicle?view=tree')
    expect(document.title).toBe(title)
    const stored = [localStorage, sessionStorage].flatMap((s) =>
      Array.from({ length: s.length }, (_, i) => `${s.key(i)}=${s.getItem(s.key(i)!)}`),
    )
    for (const name of pvBranchesMine().map((b) => b.name))
      expect(stored.filter((x) => x.toLowerCase().includes(name.toLowerCase()))).toEqual([])
  })
})
