// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { paintSession } from '../draw/session'
import type { Stroke } from '../draw/strokes'
import { drawParty } from '../party/draw'

/**
 * Colour in the paint room: the code box, the two rows of swatches and the I key, wired to the
 * brush, the paper and the people drawing with you. What a code means, which colours are listed and
 * which keys count are asked of their own files; this asks that the room uses the answers.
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

const line = (c: string, x: number): Stroke => ({
  t: 'marker',
  c,
  a: 0.8,
  w: 0.03,
  p: [x, 0.2, x + 0.1, 0.4],
})

async function open(inWindow = false) {
  paintSession.keep({
    strokes: [line('#336699', 0.1), line('#AA3377', 0.3)],
    bg: '#203040',
    hidden: [],
    layerNames: [],
  })
  render(
    <InCanvasWindow.Provider value={{ inWindow, paneId: null }}>
      <PaintRoom viewer={VISITOR} />
    </InCanvasWindow.Provider>,
  )
  await settle()
}

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const click = (el: HTMLElement) => act(async () => void fireEvent.click(el))
const fold = (name: string) => button(name).closest<HTMLElement>('.paint-fold')!
const chip = (name: string) =>
  fold(name).querySelector<HTMLElement>('.paint-fold-chip')!.style.background
const code = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
const type = (el: HTMLInputElement, text: string) => {
  for (let i = 1; i <= text.length; i++)
    fireEvent.change(el, { target: { value: text.slice(0, i) } })
}
/** the swatches in one of the two rows, by what each is called */
const row = (name: string) => {
  const group = screen.queryByRole('group', { name })
  return group && within(group).getAllByRole('button')
}
const names = (name: string) => row(name)?.map((b) => b.getAttribute('aria-label')) ?? null
const dropper = () => button(/Copy a colour/)
const armed = () => dropper().getAttribute('aria-pressed') === 'true'
const key = (el: Element, k: string, over: object = {}) =>
  act(async () => void fireEvent.keyDown(el, { key: k, ...over }))

/** one line across the page, with the pointer a person's mouse sends */
async function draw(from = 40, to = 200) {
  const board = document.querySelector<HTMLElement>('.paint-canvas')!
  const at = (x: number) => ({ clientX: x, clientY: 90, pointerId: 1, isPrimary: true, button: 0 })
  await act(async () => {
    fireEvent.pointerDown(board, at(from))
    fireEvent.pointerMove(board, at((from + to) / 2))
    fireEvent.pointerMove(board, at(to))
    fireEvent.pointerUp(board, at(to))
  })
  await settle()
}

beforeEach(() => {
  localStorage.clear()
  /* a page the size of a phone's: happy-dom lays nothing out, so every box is 0 by 0 */
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 200))
})
afterEach(async () => {
  await act(async () => drawParty.setOn(false))
  cleanup()
  vi.restoreAllMocks()
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
})

describe('a code in Any colour', () => {
  it('loads the brush, and what is drawn next is that colour', async () => {
    await open()
    await click(button('Any colour'))
    type(code('Colour code'), 'ff88')
    expect(chip('Any colour')).not.toBe('#ff8800')
    type(code('Colour code'), '#FF8800')
    expect(chip('Any colour')).toBe('#ff8800')
    /* the paper is somebody else's box */
    expect(chip('Paper')).toBe('#203040')
    await draw()
    expect(paintSession.restore()?.strokes.at(-1)?.c).toBe('#ff8800')
  })

  it('is empty for a brush with no plain colour in it', async () => {
    await open()
    await click(button(/rainbow/i))
    await click(button('Any colour'))
    expect(code('Colour code').value).toBe('')
  })
})

describe('the colours to press', () => {
  it('lists what the drawing is made of, and says which one is loaded', async () => {
    await open()
    await click(button('Any colour'))
    /* nothing drawn yet by this person, so there is no Recent to show */
    expect(names('Recent')).toBeNull()
    expect(names('In this drawing')).toEqual(['#203040', '#336699', '#aa3377'])
    await click(row('In this drawing')![2])
    expect(chip('Any colour')).toBe('#aa3377')
    expect(row('In this drawing')!.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true',
    ])
    /* pressed one after another, so it stays open */
    expect(code('Colour code').value).toBe('#aa3377')
  })

  it('remembers what was drawn with, not what was tried or rubbed out', async () => {
    await open()
    await click(button('Any colour'))
    type(code('Colour code'), '123456')
    type(code('Colour code'), '654321')
    expect(names('Recent')).toBeNull()
    /* and pressing the paper folds the box away, so it is opened again to look */
    await draw()
    await click(button('Any colour'))
    expect(names('Recent')).toEqual(['#654321'])

    type(code('Colour code'), 'c0ffee')
    await click(button(/Eraser/))
    await draw(60, 240)
    expect(paintSession.restore()?.strokes.at(-1)?.t).toBe('eraser')
    await click(button('Any colour'))
    expect(names('Recent')).toEqual(['#654321'])
    /* and it is there next time, on this browser */
    expect(JSON.parse(localStorage.getItem('paint_recent_v1')!)).toEqual(['#654321'])
  })

  it('changes the paper from the Paper box, for everybody drawing', async () => {
    localStorage.setItem('paint_recent_v1', JSON.stringify(['#ff8800', '#00aa55']))
    await open()
    const told = vi.spyOn(drawParty, 'paper')
    const loaded = chip('Any colour')
    await click(button('Paper'))
    expect(code('Paper code').value).toBe('#203040')
    expect(names('Recent')).toEqual(['#ff8800', '#00aa55'])
    await click(row('Recent')![1])
    expect(chip('Paper')).toBe('#00aa55')
    expect(chip('Any colour')).toBe(loaded)
    type(code('Paper code'), 'abcdef')
    await click(button('None'))
    expect(code('Paper code').value).toBe('')
    expect(told.mock.calls).toEqual([['#00aa55'], ['#abcdef'], [null]])
  })
})

describe('the I key', () => {
  it('arms Copy a colour with the focus still on Size, and Escape puts it down', async () => {
    await open()
    const size = screen.getByRole('slider', { name: /Size/ })
    size.focus()
    await key(size, 'i')
    expect(armed()).toBe(true)
    expect(screen.getByText('Choose a spot on the picture to copy its colour.')).toBeTruthy()
    await key(size, 'Escape')
    expect(armed()).toBe(false)
    /* the same key both ways */
    await key(document.body, 'i')
    await key(document.body, 'i')
    expect(armed()).toBe(false)
  })

  it('is a letter in the code box, and somebody else’s key in a canvas window', async () => {
    await open()
    await click(button('Any colour'))
    await key(code('Colour code'), 'i')
    expect(armed()).toBe(false)
    expect(dropper().getAttribute('aria-keyshortcuts')).toBe('I')
    cleanup()

    await open(true)
    await key(document.body, 'i')
    expect(armed()).toBe(false)
    expect(dropper().getAttribute('aria-keyshortcuts')).toBeNull()
  })

  it('gives Escape to an open gallery first', async () => {
    await open()
    await key(document.body, 'i')
    await click(button(/Gallery/))
    expect(document.querySelector('.paint-gallery')).not.toBeNull()
    await key(document.body, 'Escape')
    expect(document.querySelector('.paint-gallery')).toBeNull()
    expect(armed()).toBe(true)
    await key(document.body, 'Escape')
    expect(armed()).toBe(false)
  })
})
