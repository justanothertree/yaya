// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gallery, removeArt, saveArt } from '../draw/gallery'
import type { LayerOp } from '../draw/layerOps'
import { paintSession } from '../draw/session'
import type { Stroke } from '../draw/strokes'
import { drawParty } from '../party/draw'

/**
 * The questions the paint room asks, answered in the room itself.
 *
 * ⚠️ THE BROWSER'S OWN STOPPED EVERYTHING WHILE THEY WERE UP, and these do not. So what is asked
 * here is what that used to hide: whether the room's keys still act behind the question, whether
 * the menu it was asked from is still there, and whether the answer lands on the thing the
 * question was about after a friend has changed the page.
 */

/* the map maker asks on mount whether anybody is signed in, and a test has no Supabase to ask */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

const { PaintRoom } = await import('./PaintRoom')

const VISITOR = { financeOn: true, authed: false, suspended: false }
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)))

const line = (l: number, x: number, id?: string): Stroke => ({
  t: 'marker',
  c: '#336699',
  a: 0.8,
  w: 0.03,
  p: [x, 0.2, x + 0.1, 0.4],
  l,
  ...(id ? { id } : {}),
})

/** a page with three layers that have names, and a different number of strokes on each */
const PAGE = {
  strokes: [line(0, 0.1), line(1, 0.2), line(1, 0.3), line(1, 0.4), line(2, 0.5)],
  bg: '#203040',
  hidden: [],
  layerNames: ['body', 'wing', 'tail'],
}
const page = () => paintSession.restore()
const count = () => page()?.strokes.length ?? 0

/** what a friend does to the stack, the way it arrives */
let friend: (op: LayerOp) => Promise<void>

async function open(what: Parameters<typeof paintSession.keep>[0] = PAGE) {
  paintSession.keep(what)
  const heard = vi.spyOn(drawParty, 'setLayerHandler')
  const room = render(<PaintRoom viewer={VISITOR} />)
  const handler = heard.mock.calls.flatMap(([fn]) => fn ?? []).at(-1)!
  friend = (op) => act(async () => handler(op))
  await settle()
  return room
}

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const press = async (el: HTMLElement) => {
  el.focus()
  /* the menus listen for the press and the buttons for the click, so it is both */
  await act(async () => {
    fireEvent.pointerDown(el)
    fireEvent.click(el)
  })
}
const box = () => document.querySelector<HTMLElement>('.ask-box')
/** answer the question that is up, by the words on the button */
const answer = async (words: string) => {
  await press(within(box()!).getByRole('button', { name: words }))
  await settle()
}
const key = (k: string, over: object = {}) =>
  act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...over })
  })
const pick = (name: string) => press(screen.getByRole('button', { name, pressed: false }))

beforeEach(() => {
  /* a draft on this device would be offered back over the page */
  localStorage.clear()
})
afterEach(async () => {
  await act(async () => drawParty.setOn(false))
  cleanup()
  vi.restoreAllMocks()
  for (const a of gallery()) removeArt(a.id)
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
})

describe('✕ Clear', () => {
  it('leaves the picture on a no, empties it on a yes, and one undo brings it back', async () => {
    await open()
    await press(button('✕ Clear'))
    expect(screen.getByRole('alertdialog', { name: 'Clear the whole picture?' })).toBe(box())
    expect(box()!.textContent).toContain('Undo brings the drawing back.')
    await answer('Keep it')
    expect([count(), page()?.bg]).toEqual([5, '#203040'])

    await press(button('✕ Clear'))
    await answer('Clear it')
    expect(count()).toBe(0)
    await press(button(/Undo/))
    await settle()
    expect([count(), page()?.bg, page()?.layerNames]).toEqual([5, '#203040', PAGE.layerNames])
  })

  it('promises back no more than Undo gives', async () => {
    /* ⚠️ A CREATURE, because a page of plain strokes comes back whole and proves nothing: Clear
       takes its name, its speed and the hit chosen for its tail as well, and saved again without
       them it replaces the one that was kept */
    await open({ ...PAGE, name: 'Rex', fps: 12, hits: { tail: 'spin' } })
    const before = JSON.stringify(page())
    await press(button('✕ Clear'))
    const saysAll = box()!.textContent!.includes('brings it back')
    await answer('Clear it')
    expect(count()).toBe(0)
    await press(button(/Undo/))
    await settle()
    expect(count()).toBe(5)
    const gotAll = JSON.stringify(page()) === before
    expect({ saysAll, gotAll }).not.toEqual({ saysAll: true, gotAll: false })
  })

  it('has the keyboard to itself while it is asking', async () => {
    await open()
    /* something to undo, and something caught that Delete would take */
    await press(button('+ layer'))
    await press(button(/Select/))
    await key('a', { ctrlKey: true })
    await press(button('✕ Clear'))
    for (const [k, over] of [
      ['Delete', {}],
      ['z', { ctrlKey: true }],
      ['i', {}],
    ] as const) {
      await key(k, over)
      /* and from the page behind it, where a room beside this one might send one */
      await act(async () => void fireEvent.keyDown(document.body, { key: k, ...over }))
    }
    await settle()
    expect(box()).not.toBeNull()
    expect(count()).toBe(5)
    expect(page()?.layerNames).toHaveLength(4)
    expect(button(/Copy a colour/).getAttribute('aria-pressed')).toBe('false')

    /* the control: with the question gone, the same three do what they do */
    await answer('Keep it')
    await key('Delete')
    await settle()
    expect(count()).toBe(0)
    await key('z', { ctrlKey: true })
    await settle()
    expect(count()).toBe(5)
    await key('i')
    expect(button(/Copy a colour/).getAttribute('aria-pressed')).toBe('true')
  })

  it('asks again when a friend starts drawing while it is up', async () => {
    await open()
    await press(button('✕ Clear'))
    await act(async () => drawParty.setOn(true))
    await answer('Clear it')
    /* that was a yes about your own page */
    expect(count()).toBe(5)
    expect(
      screen.getByRole('alertdialog', { name: 'Clear the whole picture for everyone drawing?' }),
    ).toBe(box())
    expect(box()!.textContent).not.toContain('Undo')
    await answer('Clear it')
    expect(box()).toBeNull()
    expect(count()).toBe(0)
  })
})

describe('deleting a layer', () => {
  it('says how much is on it, and takes that and nothing else', async () => {
    await open()
    await pick('wing')
    await press(button('Delete wing'))
    expect(screen.getByRole('alertdialog', { name: 'Delete wing and the 3 strokes on it?' })).toBe(
      box(),
    )
    await answer('Delete layer')
    expect(page()?.layerNames).toEqual(['body', 'tail'])
    expect(count()).toBe(2)
  })

  it('counts one stroke as one, and leaves the keyboard on a layer when the row goes', async () => {
    await open()
    await pick('tail')
    await press(button('Delete tail'))
    expect(box()!.textContent).toContain('Delete tail and the 1 stroke on it?')
    await answer('Keep it')
    expect(count()).toBe(5)

    await press(button('Delete tail'))
    await answer('Delete layer')
    expect(page()?.layerNames).toEqual(['body', 'wing'])
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'wing', pressed: true }))
  })

  it('promises Undo, except where the layer would come back switched off', async () => {
    const asked = async (hidden: number[]) => {
      const room = await open({ ...PAGE, hidden })
      await pick('wing')
      await press(button('Delete wing'))
      const promised = box()!.textContent!.includes('Undo brings it back.')
      await answer('Delete layer')
      await press(button(/Undo/))
      await settle()
      expect(page()?.layerNames).toEqual(PAGE.layerNames)
      const wingShows = !page()!.hidden.includes(1)
      room.unmount()
      return { promised, wingShows }
    }
    expect(await asked([])).toEqual({ promised: true, wingShows: true })
    /* the body off, under it: nothing moves */
    expect(await asked([0])).toEqual({ promised: true, wingShows: true })
    /* the tail off, over it: the switch moves down onto the layer Undo puts back */
    expect(await asked([2])).not.toEqual({ promised: true, wingShows: false })
  })

  it('does not delete whatever a friend has moved into its place', async () => {
    await open()
    await pick('wing')
    await press(button('Delete wing'))
    await friend({ k: 'move', i: 1, to: 2 })
    await answer('Delete layer')
    expect(page()?.layerNames).toEqual(['body', 'tail', 'wing'])
    expect(count()).toBe(5)
    expect(screen.getByText('The layers changed, so nothing was deleted.')).toBeTruthy()
  })
})

describe('renaming a layer', () => {
  const field = () => within(box()!).getByLabelText<HTMLInputElement>('Name')
  const type = (to: string) => fireEvent.change(field(), { target: { value: to } })

  it('offers its name and the words that do something, and takes a new one', async () => {
    await open()
    await pick('wing')
    await press(button('Rename wing'))
    expect(field().value).toBe('wing')
    /* a part of a creature and a place on a map: a name decides both */
    expect(box()!.textContent).toMatch(/antenna.*Minions.*hedge.*map/)
    type('  left wing ')
    await answer('Rename')
    expect(page()?.layerNames).toEqual(['body', 'left wing', 'tail'])
  })

  it('takes the name off when it is emptied, and leaves it alone on Cancel or Escape', async () => {
    await open()
    await pick('wing')
    await press(button('Rename wing'))
    type('')
    await answer('Cancel')
    expect(page()?.layerNames[1]).toBe('wing')
    await press(button('Rename wing'))
    type('')
    await key('Escape')
    await settle()
    expect(box()).toBeNull()
    expect(page()?.layerNames[1]).toBe('wing')

    await press(button('Rename wing'))
    type('')
    await answer('Rename')
    expect(page()?.layerNames[1]).toBe('')
    expect(button('Rename Layer 2')).toBeTruthy()
  })

  it('does not name whatever a friend has moved into its place', async () => {
    await open()
    await pick('wing')
    await press(button('Rename wing'))
    await friend({ k: 'remove', i: 0 })
    type('fin')
    await answer('Rename')
    expect(page()?.layerNames).toEqual(['wing', 'tail'])
    expect(screen.getByText('The layers changed, so nothing was renamed.')).toBeTruthy()
  })
})

describe('the gallery', () => {
  const FOX = { v: 1 as const, ratio: 1.6, bg: null, strokes: [line(0, 0.6)] }
  const menu = () => document.querySelector<HTMLElement>('.paint-gallery-anchor')!
  const names = () => [...menu().querySelectorAll('.paint-gallery-name')].map((n) => n.textContent)

  it('stays open behind the question, and keeps the keyboard when the row goes', async () => {
    saveArt({ ...FOX, name: 'fox' })
    saveArt({ ...FOX, name: 'owl' })
    await open()
    await press(button(/Gallery · 2/))
    /* it says ✕ on screen, so a screen reader needs to be told which picture it is about */
    const cross = () => within(menu()).getByRole('button', { name: 'Delete “fox”' })
    await press(cross())
    expect(screen.getByRole('alertdialog', { name: 'Delete “fox”?' })).toBe(box())
    await answer('Keep it')
    expect(names().sort()).toEqual(['fox', 'owl'])
    expect(document.activeElement).toBe(cross())

    await press(cross())
    await answer('Delete')
    expect(names()).toEqual(['owl'])
    expect(document.activeElement).toBe(button(/Gallery · 1/))
  })

  it('keeps the picture as it is when the name is given, not as it was when it was asked', async () => {
    await open()
    await press(button('⬇ Keep'))
    const field = within(box()!).getByLabelText('Name')
    await friend({ k: 'name', i: 0, name: 'trunk' })
    fireEvent.change(field, { target: { value: 'elephant' } })
    await answer('Keep it')
    expect(gallery().find((a) => a.name === 'elephant')?.art.layers).toEqual([
      'trunk',
      'wing',
      'tail',
    ])
    expect(screen.getByText('Kept “elephant”')).toBeTruthy()
    /* and nothing on the page is unsaved, so leaving it asks nothing */
    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)
    expect(leaving.defaultPrevented).toBe(false)
  })
})
