// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * What is filed on a branch, in the real room over the workbench's doubles: that the list never
 * disagrees with the question under it, and that Move and Unfile do what they say, ask before
 * anything shared changes hands, can be taken back, and never lose the keyboard.
 */
vi.mock('../dev/previewMember', () => ({ previewMember: true, PREVIEW_ME: { id: 'preview-me' } }))

const {
  pvReseed,
  pvGoals,
  pvSaveActivity,
  pvActivities,
  pvArchive,
  pvDropGoal,
  pvSaveGoal,
  pvShareGoal,
} = await import('../dev/chroniclePreview')
const {
  pvBranchReset,
  pvBranchesMine,
  pvBranchArchive,
  pvBranchDrop,
  pvBranchSetPrivate,
  pvFile,
  pvFiledMine,
} = await import('../dev/branchPreview')
const { TreeOfLife } = await import('./TreeOfLife')
const { FILED_PAGE } = await import('./TreeLeaves')

const branch = (name: string) => pvBranchesMine().find((b) => b.name === name)!
const filedIn = (id: string) => pvFiledMine().find((f) => f.id === id)?.branch ?? null
const item = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.tree-side .tree-item')].find(
    (b) => b.querySelector('.tree-item-name')?.textContent === name,
  )!
const panel = () => document.querySelector<HTMLElement>('.tree-inspector')!
const filed = () => panel().querySelector<HTMLElement>('.tree-filed')!
const rows = () => [...filed().querySelectorAll<HTMLElement>('.tree-filed-row')]
const row = (name: string) =>
  rows().find((r) => r.querySelector('.tree-filed-name')?.textContent === name)!
const button = (name: string | RegExp) =>
  within(filed()).getByRole('button', { name }) as HTMLButtonElement
/** open one of the panel's three folded parts */
const unfold = (title: string) =>
  fireEvent.click(within(panel()).getByRole('button', { name: title }))
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))))
/** a press from the keyboard: the button has the focus, and goes grey or goes away under it */
const press = async (el: HTMLElement) => {
  act(() => el.focus())
  fireEvent.click(el)
  await settle()
}
/**
 * What has the keyboard. ⚠️ happy-dom will focus anything it is asked to, where a browser focuses
 * nothing that has not said it can be, so a heading with its `tabIndex` lost passed every case here
 * and dropped the keyboard on the live page. What has it must be able to take it.
 */
const focused = () => {
  const on = document.activeElement as HTMLElement
  if (on !== document.body && !/^(BUTTON|SELECT|INPUT|TEXTAREA)$/.test(on.tagName))
    expect(on.hasAttribute('tabindex'), `${on.tagName} cannot take the focus`).toBe(true)
  return on
}

const open = async (name: string) => {
  render(<TreeOfLife />)
  await screen.findByText('Your branches')
  fireEvent.click(item(name))
  await screen.findByRole('heading', { level: 3, name })
}
const makeGoal = (title: string, shared = false) => {
  const r = pvSaveGoal({
    title,
    scope: 'day',
    anchor: '2026-12-20',
    every: null,
    target: null,
    unit: null,
  })
  if ('why' in r) throw new Error(r.why)
  if (shared) pvShareGoal(r.id, true)
  expect(pvGoals().find((g) => g.id === r.id)!.visibility !== 'private').toBe(shared)
  return r.id
}
const put = (kind: 'goal' | 'activity' | 'routine' | 'note', id: string, where: string) => {
  const r = pvFile(kind, id, branch(where).id, true)
  if ('why' in r || !r.ok) throw new Error(JSON.stringify(r))
}

/** a goal finished long ago and an activity put away since, each still shared with friends */
const FENCE = 'Finish the back fence, including the gate and the post by the shed'
let guitar = ''

beforeEach(() => {
  pvReseed()
  pvBranchReset()
  window.location.hash = '#chronicle?view=tree'
  const old = pvActivities().find((a) => a.archived)!
  pvSaveActivity(old.name, 'free', null, old.id, null, null, true)
  pvArchive(old.id, true)
  guitar = old.id
  const now = pvActivities().find((a) => a.id === guitar)!
  expect([now.archived, now.visibility !== 'private']).toEqual([true, true])
  const fence = pvGoals().find((g) => g.title === FENCE)!
  expect([fence.done, fence.every, fence.visibility !== 'private']).toEqual([true, null, true])
})
afterEach(cleanup)

describe('the list and the questions agree about what is filed', () => {
  it('a finished goal and an archived activity are listed, and Open it names the same two', async () => {
    put('goal', 'pv-g11', 'Work')
    put('activity', guitar, 'Work')
    await open('Work')
    expect(within(filed()).queryByText('Nothing yet.')).toBeNull()
    expect(row(FENCE).textContent).toContain('Finished')
    expect(row('Guitar').textContent).toContain('Archived')
    /* the number beside the branch leaves them out, so the panel says why it lists two */
    expect(item('Work').textContent).toMatch(/^Work0 filed/)
    expect(filed().textContent).toContain(
      'Finished and archived things are not in the number beside a branch.',
    )
    fireEvent.click(within(panel()).getByRole('button', { name: 'Open it' }))
    const ask = await within(panel()).findByRole('group')
    expect(ask.textContent).toContain(
      `2 things filed here would start showing to the people their own settings name: ${FENCE} and Guitar. Open it?`,
    )
    expect(rows()).toHaveLength(2)
  })

  it('and so does Drop', async () => {
    put('activity', guitar, 'Work')
    await open('Work')
    unfold('Put it away')
    fireEvent.click(within(panel()).getByRole('button', { name: 'Drop' }))
    fireEvent.click(within(panel()).getByRole('button', { name: 'Drop it' }))
    await within(panel()).findByText(
      /^1 thing in it would start showing to the people their own settings name: Guitar\. Drop it anyway\?$/,
    )
    expect(branch('Work')).toBeTruthy()
  })

  it('a branch with nothing in it still says so, and has nothing to press', async () => {
    await open('Work')
    expect(filed().textContent).toBe('Filed hereNothing yet.')
    expect(within(filed()).queryAllByRole('button')).toEqual([])
  })

  it('the filter strip hides rows and says what it hid, never “Nothing yet.”', async () => {
    put('goal', 'pv-g11', 'Work')
    put('goal', 'pv-g2', 'Work')
    put('activity', guitar, 'Work')
    await open('Work')
    expect(rows()).toHaveLength(3)
    expect(filed().textContent).not.toMatch(/filed here/)
    fireEvent.click(screen.getByRole('button', { name: 'Notes' }))
    expect(rows()).toEqual([])
    expect(filed().textContent).toBe('Filed hereNo notes here. 3 other things are filed here.')
    fireEvent.click(screen.getByRole('button', { name: 'Goals' }))
    expect(rows()).toHaveLength(2)
    expect(filed().textContent).toContain(
      'Only goals are showing. 1 other thing is filed here too.',
    )
    /* the question is still about all of it */
    fireEvent.click(within(panel()).getByRole('button', { name: 'Open it' }))
    expect((await within(panel()).findByRole('group')).textContent).toContain(`${FENCE} and Guitar`)
  })

  it('says Shared only where the branch lets it be', async () => {
    const run = makeGoal('Run', true)
    put('goal', run, 'Work')
    await open('Work')
    expect(row('Run').textContent).not.toContain('Shared')
    cleanup()
    pvBranchSetPrivate(branch('Work').id, false, true)
    await open('Work')
    expect(row('Run').textContent).toContain('Shared')
  })
})

describe('Unfile', () => {
  it('takes it back to the Root Bed at once, says so, and keeps the keyboard', async () => {
    const id = makeGoal('Sweep')
    put('goal', id, 'Work')
    await open('Work')
    await press(button('Unfile Sweep'))
    expect(filedIn(id)).toBeNull()
    expect(row('Sweep')).toBeUndefined()
    expect(within(filed()).getByRole('status').textContent).toBe('Sweep is in the Root Bed.')
    expect(focused().textContent).toBe('Filed here')
  })

  it('can be put back, once, and the line then says where it is', async () => {
    const id = makeGoal('Sweep')
    put('goal', id, 'Work')
    await open('Work')
    await press(button('Unfile Sweep'))
    await press(button('Put it back'))
    expect(filedIn(id)).toBe(branch('Work').id)
    expect(row('Sweep')).toBeTruthy()
    expect(within(filed()).getByRole('status').textContent).toBe('Sweep is back here.')
    expect(within(filed()).queryByRole('button', { name: 'Put it back' })).toBeNull()
    expect(focused().textContent).toBe('Filed here')
  })

  it('does not promise the Root Bed to a thing the Root Bed never lists', async () => {
    pvShareGoal('pv-g11', false)
    put('goal', 'pv-g11', 'Work')
    await open('Work')
    await press(button(`Unfile ${FENCE}`))
    expect(within(filed()).getByRole('status').textContent).toBe(`${FENCE} is out of this branch.`)
    await press(button('Put it back'))
    expect(filedIn('pv-g11')).toBe(branch('Work').id)
  })

  it('asks before a shared thing leaves a private branch, and changes nothing until yes', async () => {
    const id = makeGoal('Run', true)
    put('goal', id, 'Work')
    await open('Work')
    await press(button('Unfile Run'))
    const ask = within(row('Run')).getByRole('group')
    expect(ask.textContent).toMatch(
      /^Run would start showing to the people its own setting names\. Unfile it\?/,
    )
    expect(focused().textContent).toMatch(/Unfile it\?$/)
    expect(filedIn(id)).toBe(branch('Work').id)
    /* nothing else in the list can be pressed under an open question */
    expect(button('Move Run').disabled).toBe(true)

    await press(within(ask).getByRole('button', { name: 'Leave it' }))
    expect(within(filed()).queryByRole('group')).toBeNull()
    expect(filedIn(id)).toBe(branch('Work').id)
    expect(focused()).toBe(button('Unfile Run'))

    await press(button('Unfile Run'))
    await press(within(filed()).getByRole('button', { name: 'Unfile it' }))
    expect(filedIn(id)).toBeNull()
    expect(focused().textContent).toBe('Filed here')
    /* back in is only hiding again, which nobody is asked about */
    await press(button('Put it back'))
    expect(filedIn(id)).toBe(branch('Work').id)
  })

  it('Escape answers no', async () => {
    const id = makeGoal('Run', true)
    put('goal', id, 'Work')
    await open('Work')
    await press(button('Unfile Run'))
    fireEvent.keyDown(focused(), { key: 'Escape' })
    await settle()
    expect(within(filed()).queryByRole('group')).toBeNull()
    expect(filedIn(id)).toBe(branch('Work').id)
    expect(focused()).toBe(button('Unfile Run'))
  })

  it('from an archived branch is not offered back, because it could not go', async () => {
    const id = makeGoal('Sweep')
    put('goal', id, 'Work')
    pvBranchArchive(branch('Work').id, true)
    await open('Work')
    await press(button('Unfile Sweep'))
    expect(filedIn(id)).toBeNull()
    expect(within(filed()).queryByRole('button', { name: 'Put it back' })).toBeNull()
  })
})

describe('Move', () => {
  it('offers every other branch that takes things, and moves only on Move it', async () => {
    const id = makeGoal('Sweep')
    put('goal', id, 'Work')
    pvBranchArchive(branch('Health').id, true)
    await open('Work')
    expect(button('Move Sweep').getAttribute('aria-expanded')).toBe('false')
    await press(button('Move Sweep'))
    expect(button('Move Sweep').getAttribute('aria-expanded')).toBe('true')
    const list = within(filed()).getByRole('combobox', {
      name: 'Where to move Sweep',
    }) as HTMLSelectElement
    expect(focused()).toBe(list)
    /* Health is archived, Fitness is inside it, and Work is where it is */
    expect([...list.options].map((o) => o.textContent)).toEqual([
      'Move to…',
      'Family',
      '– Kids',
      'Music',
    ])
    expect(button('Move it').disabled).toBe(true)
    fireEvent.change(list, { target: { value: branch('Kids').id } })
    expect(filedIn(id)).toBe(branch('Work').id)
    await press(button('Move it'))
    expect(filedIn(id)).toBe(branch('Kids').id)
    expect(within(filed()).getByRole('status').textContent).toBe('Sweep is in Kids.')
    expect(focused().textContent).toBe('Filed here')
    await press(button('Put it back'))
    expect(filedIn(id)).toBe(branch('Work').id)
  })

  it('Cancel, Escape and a second press each close the list and keep the place', async () => {
    const id = makeGoal('Sweep')
    put('goal', id, 'Work')
    await open('Work')
    const list = () => within(filed()).queryByRole('combobox')
    await press(button('Move Sweep'))
    await press(button('Cancel'))
    expect(list()).toBeNull()
    expect(focused()).toBe(button('Move Sweep'))
    await press(button('Move Sweep'))
    fireEvent.keyDown(focused(), { key: 'Escape' })
    await settle()
    expect(list()).toBeNull()
    expect(focused()).toBe(button('Move Sweep'))
    await press(button('Move Sweep'))
    await press(button('Move Sweep'))
    expect(list()).toBeNull()
    expect(filedIn(id)).toBe(branch('Work').id)
  })

  it('one row at a time, and a new row starts with nothing chosen', async () => {
    put('goal', makeGoal('Sweep'), 'Work')
    put('goal', makeGoal('Dust'), 'Work')
    await open('Work')
    await press(button('Move Sweep'))
    fireEvent.change(within(filed()).getByRole('combobox'), {
      target: { value: branch('Kids').id },
    })
    await press(button('Move Dust'))
    const lists = within(filed()).getAllByRole('combobox') as HTMLSelectElement[]
    expect(lists).toHaveLength(1)
    expect(lists[0].getAttribute('aria-label')).toBe('Where to move Dust')
    expect(lists[0].value).toBe('')
  })

  /** Work open, Music private, and a goal friends see in Work */
  const sharedInOpen = async () => {
    const id = makeGoal('Run', true)
    put('goal', id, 'Work')
    pvBranchSetPrivate(branch('Work').id, false, true)
    await open('Work')
    await press(button('Move Run'))
    fireEvent.change(within(filed()).getByRole('combobox'), {
      target: { value: branch('Music').id },
    })
    await press(button('Move it'))
    return id
  }

  it('asks before a private branch hides a shared thing, which the server would just do', async () => {
    const id = await sharedInOpen()
    const ask = within(row('Run')).getByRole('group')
    expect(ask.textContent).toMatch(
      /^Run is shared now\. A private branch hides it from the people who see it\. Move it\?/,
    )
    expect(filedIn(id)).toBe(branch('Work').id)
    await press(within(ask).getByRole('button', { name: 'Leave it' }))
    expect(focused()).toBe(button('Move Run'))
    expect(filedIn(id)).toBe(branch('Work').id)
  })

  it('a thing that is only yours goes from an open branch to a private one unasked', async () => {
    const id = makeGoal('Sweep')
    put('goal', id, 'Work')
    pvBranchSetPrivate(branch('Work').id, false, true)
    await open('Work')
    await press(button('Move Sweep'))
    fireEvent.change(within(filed()).getByRole('combobox'), {
      target: { value: branch('Music').id },
    })
    await press(button('Move it'))
    expect(within(filed()).queryByRole('group')).toBeNull()
    expect(filedIn(id)).toBe(branch('Music').id)
  })

  it('a yes to that moves it, and taking it back out is the server’s question', async () => {
    const id = await sharedInOpen()
    await press(within(filed()).getByRole('button', { name: 'Move it' }))
    expect(filedIn(id)).toBe(branch('Music').id)
    await press(button('Put it back'))
    /* it is in no row now, so the question is at the top of the list */
    const ask = within(filed()).getByRole('group')
    expect(ask.textContent).toMatch(/^Run would start showing .* Put it back\?/)
    expect(filedIn(id)).toBe(branch('Music').id)
    await press(within(ask).getByRole('button', { name: 'Put it back' }))
    expect(filedIn(id)).toBe(branch('Work').id)
    expect(within(filed()).getByRole('status').textContent).toBe('Run is back here.')
  })

  it('a yes to hiding is not a yes to showing', async () => {
    const id = await sharedInOpen()
    /* meanwhile, in another tab, the two branches change places */
    pvBranchSetPrivate(branch('Work').id, true, false)
    pvBranchSetPrivate(branch('Music').id, false, true)
    await press(within(filed()).getByRole('button', { name: 'Move it' }))
    expect(filedIn(id)).toBe(branch('Work').id)
    expect(within(filed()).getByRole('group').textContent).toMatch(/^Run would start showing/)
  })

  it('is greyed with its reason when there is nowhere else', async () => {
    put('goal', makeGoal('Sweep'), 'Work')
    for (const name of ['Kids', 'Family', 'Fitness', 'Health', 'Music'])
      pvBranchDrop(branch(name).id, true)
    await open('Work')
    expect(button('Move Sweep').disabled).toBe(true)
    expect(
      document.getElementById(button('Move Sweep').getAttribute('aria-describedby')!)!.textContent,
    ).toBe('There is no other branch to move things to.')
    expect(button('Unfile Sweep').disabled).toBe(false)
  })
})

describe('what the account will not do, and where the keyboard is left', () => {
  it('a thing dropped in another tab is said, and the list catches up', async () => {
    const id = makeGoal('Sweep')
    put('goal', id, 'Work')
    await open('Work')
    pvDropGoal(id)
    await press(button('Unfile Sweep'))
    expect(within(filed()).getByRole('alert').textContent).toBe('no such goal to file')
    expect(within(filed()).queryByRole('button', { name: 'Put it back' })).toBeNull()
    expect(rows()).toEqual([])
    /* its own button went with it, so the keyboard goes to the top of the list */
    expect(focused().textContent).toBe('Filed here')
  })

  it('somebody who has gone elsewhere is not pulled back', async () => {
    put('goal', makeGoal('Sweep'), 'Work')
    await open('Work')
    act(() => button('Unfile Sweep').focus())
    fireEvent.click(button('Unfile Sweep'))
    const note = screen.getByLabelText('A note on today')
    act(() => note.focus())
    await settle()
    expect(row('Sweep')).toBeUndefined()
    expect(focused()).toBe(note)
  })

  it('a click in Safari, which leaves the focus on the page around the list, is not elsewhere', async () => {
    put('goal', makeGoal('Sweep'), 'Work')
    const main = document.body.appendChild(document.createElement('main'))
    main.tabIndex = -1
    render(<TreeOfLife />, { container: main })
    await screen.findByText('Your branches')
    fireEvent.click(item('Work'))
    await screen.findByRole('heading', { level: 3, name: 'Work' })
    act(() => main.focus())
    expect(focused()).toBe(main)
    fireEvent.click(button('Unfile Sweep'))
    await settle()
    expect(focused().textContent).toBe('Filed here')
    main.remove()
  })

  it('another branch is another list: nothing half made crosses over', async () => {
    put('goal', makeGoal('Sweep'), 'Work')
    put('goal', makeGoal('Dust'), 'Music')
    await open('Work')
    await press(button('Unfile Sweep'))
    expect(button('Put it back')).toBeTruthy()
    fireEvent.click(item('Music'))
    await screen.findByRole('heading', { level: 3, name: 'Music' })
    expect(within(filed()).queryByRole('button', { name: 'Put it back' })).toBeNull()
    expect(within(filed()).queryByRole('status')).toBeNull()
  })

  it('a long list comes a page at a time, and the last page takes the keyboard with it', async () => {
    const n = FILED_PAGE * 2 + 3
    for (let i = 0; i < n; i++) put('goal', makeGoal(`Job ${String(i).padStart(2, '0')}`), 'Work')
    await open('Work')
    expect(rows()).toHaveLength(FILED_PAGE)
    await press(button(`Show ${FILED_PAGE} more`))
    expect(rows()).toHaveLength(FILED_PAGE * 2)
    expect(focused()).toBe(button('Show 3 more'))
    await press(button('Show 3 more'))
    expect(rows()).toHaveLength(n)
    expect(focused()).toBe(within(rows()[FILED_PAGE * 2]).getByRole('button', { name: /^Unfile/ }))
  })
})
