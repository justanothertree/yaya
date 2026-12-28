// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GALLERY_LIMIT, gallery, removeArt, saveArt } from '../draw/gallery'
import { paintSession } from '../draw/session'
import type { Stroke } from '../draw/strokes'

/**
 * The paper keeping still, asked of the room: what a wheel does and does not take, what + and -
 * do, and that hiding the tools changes nothing the paper's layout can see.
 *
 * ⚠️ NOTHING HERE MEASURES A PIXEL. happy-dom lays nothing out, so the paper's box is a fixture and
 * these are questions about events, classes and words. The stylesheet half is
 * scripts/paint-steady-css.test.mjs, and whether the paper really stays put is a question for a
 * browser.
 */

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

const { PaintRoom } = await import('./PaintRoom')

const VISITOR = { financeOn: true, authed: false, suspended: false }
const settle = () => new Promise((r) => setTimeout(r, 30))

/** the paper, somewhere that is not the corner of the screen */
const BOX = { left: 37, top: 90, width: 640, height: 400 }

const s = (x: number): Stroke => ({
  t: 'brush',
  c: '#336699',
  a: 0.8,
  w: 0.03,
  p: [x, 0.2, x + 0.1, 0.4],
})

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: BOX.left, y: BOX.top, width: BOX.width, height: BOX.height }),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
  for (const a of gallery()) removeArt(a.id)
})

const open = () => {
  const { container } = render(<PaintRoom viewer={VISITOR} />)
  const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T
  return {
    container,
    q,
    paper: q<HTMLCanvasElement>('canvas.paint-canvas'),
    readout: () => q('.paint-zoom .appearance-slider-val').textContent,
    line: () => q('.paint-wheel-hint').textContent,
  }
}

type Turn = { deltaY: number; ctrlKey?: boolean; metaKey?: boolean; at?: [number, number] }

/**
 * One wheel event, the way a browser sends it.
 *
 * ⚠️ happy-dom's WheelEvent TAKES ctrlKey AND THE POSITION AND DROPS THEM, so they are put on by
 * hand. Built the ordinary way every event here would be a plain wheel, and "Ctrl + wheel is
 * cancelled" would fail for a reason that has nothing to do with the room.
 */
const turned = ({ deltaY, ctrlKey = false, metaKey = false, at = [300, 200] }: Turn) => {
  const e = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
  for (const [k, v] of Object.entries({ ctrlKey, metaKey, clientX: at[0], clientY: at[1] }))
    Object.defineProperty(e, k, { value: v })
  return e
}
const wheel = (el: Element, t: Turn) => {
  const e = turned(t)
  act(() => {
    el.dispatchEvent(e)
  })
  return e
}

describe('the wheel over the paper', () => {
  it('a plain one is left for the page, and zooms nothing', () => {
    const { paper, readout } = open()
    const heard = vi.fn()
    window.addEventListener('wheel', heard)
    const e = wheel(paper, { deltaY: 100 })
    const up = wheel(paper, { deltaY: -100 })
    window.removeEventListener('wheel', heard)
    expect(e.defaultPrevented).toBe(false)
    expect(up.defaultPrevented).toBe(false)
    expect(heard).toHaveBeenCalledTimes(2)
    expect(readout()).toBe('1.0×')
  })

  for (const held of ['ctrlKey', 'metaKey'] as const)
    it(`${held === 'ctrlKey' ? 'Ctrl' : 'Cmd'} and the wheel zooms, and nobody else hears it`, () => {
      const { paper, readout, q } = open()
      const probe = turned({ deltaY: -100, [held]: true })
      expect(probe[held], 'the made-up event must carry the key').toBe(true)
      expect(probe.clientX).toBe(300)

      const heard = vi.fn()
      q('.paint-board').addEventListener('wheel', heard)
      const e = wheel(paper, { deltaY: -100, [held]: true })
      expect(e.defaultPrevented).toBe(true)
      expect(heard).not.toHaveBeenCalled()
      /* one notch is 1.15 */
      expect(['1.1×', '1.2×']).toContain(readout())
    })

  it('is still taken at both ends, or the browser would zoom the site instead', () => {
    const { paper, readout } = open()
    expect(wheel(paper, { deltaY: 100, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(readout()).toBe('1.0×')
    for (let i = 0; i < 25; i++) wheel(paper, { deltaY: -100, ctrlKey: true })
    expect(readout()).toBe('12.0×')
    expect(wheel(paper, { deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(readout()).toBe('12.0×')
  })

  it('Ctrl and the wheel beside the paper is the browser’s', () => {
    const { q } = open()
    for (const beside of ['.paint-tools-panel', '.paint-shape-row'])
      expect(wheel(q(beside), { deltaY: -100, ctrlKey: true }).defaultPrevented, beside).toBe(false)
  })

  it('a pinch that arrives all at once is not cut down to its last event', () => {
    const { paper, readout } = open()
    /* twenty events before React gets to render once, as a trackpad sends them */
    act(() => {
      for (let i = 0; i < 20; i++) paper.dispatchEvent(turned({ deltaY: -3.5, ctrlKey: true }))
    })
    expect(readout()).toBe('2.0×')
  })

  it('what is under the pointer is still under it afterwards', () => {
    const { paper } = open()
    /* a mark at the same place on the SCREEN before and after: if the paper under the pointer
       stayed put, both marks start at the same place on the PAPER */
    const mark = ([clientX, clientY]: [number, number]) => {
      const at = { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1 }
      fireEvent.pointerDown(paper, { ...at, clientX, clientY })
      fireEvent.pointerMove(paper, { ...at, clientX: clientX + 9, clientY: clientY + 7 })
      fireEvent.pointerUp(paper, { ...at, clientX: clientX + 9, clientY: clientY + 7 })
      const p = paintSession.restore()!.strokes.at(-1)!.p
      return [p[0], p[1]]
    }
    const first: [number, number] = [523, 171]
    const second: [number, number] = [164, 402]
    const was = mark(first)
    /* 523 is 486px into a 640px paper, and 171 is 81px down a 400px one */
    expect(was[0]).toBeCloseTo(486 / 640, 5)
    expect(was[1]).toBeCloseTo(81 / 400, 5)
    for (let i = 0; i < 6; i++) wheel(paper, { deltaY: -100, ctrlKey: true, at: first })
    const now = mark(first)
    expect(now[0]).toBeCloseTo(was[0], 5)
    expect(now[1]).toBeCloseTo(was[1], 5)

    /* and again from a view that is already zoomed and pushed over, on the way out */
    const then = mark(second)
    for (let i = 0; i < 2; i++) wheel(paper, { deltaY: 100, ctrlKey: true, at: second })
    const after = mark(second)
    expect(after[0]).toBeCloseTo(then[0], 5)
    expect(after[1]).toBeCloseTo(then[1], 5)
  })
})

describe('+ and -', () => {
  it('three in is 2.0×, three out is the whole page, and Fit is off again', () => {
    const { readout } = open()
    const fit = screen.getByRole<HTMLButtonElement>('button', { name: '⤢ Fit' })
    fireEvent.keyDown(document.body, { key: '+' })
    expect(readout()).toBe('1.3×')
    fireEvent.keyDown(document.body, { key: '=' })
    fireEvent.keyDown(document.body, { key: '+' })
    expect(readout()).toBe('2.0×')
    expect(fit.disabled).toBe(false)
    for (const key of ['-', '_', '-']) fireEvent.keyDown(document.body, { key })
    expect(readout()).toBe('1.0×')
    expect(fit.disabled).toBe(true)
  })

  it('with Ctrl or Cmd they are left to the browser', () => {
    const { readout } = open()
    /* fireEvent answers false when something cancelled it */
    for (const held of [{ ctrlKey: true }, { metaKey: true }])
      for (const key of ['+', '=', '-'])
        expect(fireEvent.keyDown(document.body, { key, ...held }), key).toBe(true)
    expect(readout()).toBe('1.0×')
  })

  it('while words are being written, + goes in the words', () => {
    const { paper, readout, q } = open()
    fireEvent.click(q('.paint-tool-open'))
    fireEvent.click(within(q('.paint-tools')).getByRole('button', { name: /Text/ }))
    const at = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 200, clientY: 200 }
    fireEvent.pointerDown(paper, at)
    fireEvent.pointerUp(paper, at)
    const words = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'The words to put on the picture',
    })
    /* not cancelled, so the browser goes on to type it */
    expect(fireEvent.keyDown(words, { key: '+' })).toBe(true)
    fireEvent.change(words, { target: { value: '2+2' } })
    expect(words.value).toBe('2+2')
    expect(readout()).toBe('1.0×')
  })

  it('does nothing while the map maker has the room', async () => {
    const { container, readout } = open()
    fireEvent.click(screen.getByRole('button', { name: /Make a map/ }))
    await act(settle)
    expect(container.querySelector('.paint-wrap')?.classList.contains('is-mapping')).toBe(true)
    expect(fireEvent.keyDown(document.body, { key: '+' })).toBe(true)
    expect(readout()).toBe('1.0×')
    fireEvent.click(screen.getByRole('button', { name: /Close the map maker/ }))
    /* the control: the same key with the paper back */
    expect(fireEvent.keyDown(document.body, { key: '+' })).toBe(false)
    expect(readout()).toBe('1.3×')
  })
})

describe('the zoom buttons', () => {
  it('are called what they do, work, and are off at their ends', () => {
    const { readout } = open()
    const group = within(screen.getByRole('group', { name: 'Zoom' }))
    const out = group.getByRole<HTMLButtonElement>('button', { name: 'Zoom out' })
    const into = group.getByRole<HTMLButtonElement>('button', { name: 'Zoom in' })
    expect(out.disabled).toBe(true)
    expect(into.disabled).toBe(false)
    fireEvent.click(into)
    expect(readout()).toBe('1.3×')
    expect(out.disabled).toBe(false)
    for (let i = 0; i < 12; i++) fireEvent.click(into)
    expect(readout()).toBe('12.0×')
    expect(into.disabled).toBe(true)
    fireEvent.click(out)
    expect(readout()).toBe('9.6×')
  })

  it('the slider keeps its name, and no longer says to spin the wheel', () => {
    const { container, readout } = open()
    fireEvent.change(screen.getByRole('slider', { name: /Zoom/ }), { target: { value: '3.5' } })
    expect(readout()).toBe('3.5×')
    expect(container.querySelector('[title*="wheel"]')).toBeNull()
  })
})

describe('hiding the tools', () => {
  it('changes nothing the paper is laid out by', () => {
    paintSession.keep({ strokes: [s(0.3)], bg: '#fafafa', hidden: [], layerNames: [], ratio: 1.4 })
    const { q } = open()
    const wrap = q('.paint-wrap')
    const board = () => [q('.paint-board').className, q('.paint-board').getAttribute('style')]
    const before = board()
    /* the paper has a colour and a shape, so there is something in both to lose */
    expect(before[0]).toContain('has-shape')
    expect(before[1]).toContain('1.4')

    fireEvent.click(screen.getByRole('button', { name: '⌃ Tools' }))
    expect(wrap.classList.contains('tools-away')).toBe(true)
    expect(wrap.classList.contains('tools-hidden')).toBe(false)
    expect(board()).toEqual(before)

    fireEvent.click(screen.getByRole('button', { name: '⌄ Tools' }))
    expect(wrap.classList.contains('tools-away')).toBe(false)
    expect(wrap.classList.contains('tools-hidden')).toBe(false)
    expect(board()).toEqual(before)
  })
})

describe('the line about the wheel', () => {
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

  it('shows on the first plain wheel, goes after four seconds, and does not come back', () => {
    vi.useFakeTimers()
    const { paper, line } = open()
    expect(line()).toBe('')
    wheel(paper, { deltaY: 100 })
    expect(line()).toMatch(/Ctrl.*scroll to zoom/)
    wait(3900)
    expect(line()).not.toBe('')
    wait(200)
    expect(line()).toBe('')
    wheel(paper, { deltaY: 100 })
    expect(line()).toBe('')
  })

  it('goes the moment somebody zooms, and never shows on that device again', () => {
    const { paper, line } = open()
    wheel(paper, { deltaY: 100 })
    expect(line()).not.toBe('')
    wheel(paper, { deltaY: -100, ctrlKey: true })
    expect(line()).toBe('')

    /* the next visit */
    cleanup()
    const again = open()
    wheel(again.paper, { deltaY: 100 })
    expect(again.line()).toBe('')
  })

  it('is on the page before it has anything to say, so it can be read out', () => {
    open()
    expect(document.querySelector('.paint-board > .paint-wheel-hint[role="status"]')).toBeTruthy()
  })
})

describe('Download, lying over the tools', () => {
  const twoStrokes = () =>
    paintSession.keep({ strokes: [s(0.1), s(0.5)], bg: null, hidden: [], layerNames: [] })

  it('Escape closes it and leaves what is selected caught', () => {
    twoStrokes()
    const { q } = open()
    fireEvent.click(screen.getByRole('button', { name: '⬚ Select' }))
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true })
    expect(screen.getByText('2 picked')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    expect(q('.paint-save')).toBeTruthy()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(q('.paint-save')).toBeNull()
    expect(screen.getByText('2 picked')).toBeTruthy()

    /* the control: with nothing on top the same key does let go of it */
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByText('2 picked')).toBeNull()
  })

  it('gives way to the minion guide and to the question it asks first, which open underneath it', () => {
    twoStrokes()
    const { q } = open()
    const asked = () => screen.queryByRole('button', { name: 'Keep drawing' })
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    fireEvent.click(screen.getByRole('button', { name: /Make a minion/ }))
    expect(asked()).toBeTruthy()
    expect(q('.paint-save')).toBeNull()
    /* and it can still be opened while the question is up, until the answer opens the guide */
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    expect(q('.paint-save')).toBeTruthy()
    expect(asked()).toBeTruthy()
    fireEvent.click(asked()!)
    expect(q('.paint-pet-guide')).toBeTruthy()
    expect(q('.paint-save')).toBeNull()
    /* or while the guide is */
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    expect(q('.paint-save')).toBeTruthy()
    expect(q('.paint-pet-guide')).toBeTruthy()
  })

  /** no room for one more, so the next Keep is refused and the room has to say why */
  const fillGallery = () => {
    for (let i = 0; i < GALLERY_LIMIT.items; i++)
      expect(
        saveArt({ v: 1, name: `kept ${i}`, ratio: 1.6, bg: null, strokes: [s(0.1)] }),
      ).toBeTruthy()
  }
  /** ⬇ Keep, and a name for it */
  const keepAnother = async () => {
    fireEvent.click(screen.getByRole('button', { name: '⬇ Keep' }))
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'one too many' } })
      fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    })
  }
  const FULL = 'Your gallery is full'

  it('gives way to a line the room has to say, which is said underneath it', async () => {
    fillGallery()
    twoStrokes()
    const { q } = open()
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    await keepAnother()
    /* the line is in the tools, which is what the panel lies over */
    expect(q('.paint-tools-panel').textContent).toContain(FULL)
    expect(q('.paint-save')).toBeNull()
  })

  it('and a line going away again closes nothing opened since', async () => {
    vi.useFakeTimers()
    fillGallery()
    twoStrokes()
    const { q } = open()
    /* with the guide up, which is one of the things that closes it */
    fireEvent.click(screen.getByRole('button', { name: /Make a minion/ }))
    await keepAnother()
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    expect(q('.paint-tools-panel').textContent).toContain(FULL)
    expect(q('.paint-save')).toBeTruthy()
    act(() => void vi.advanceTimersByTime(9100))
    expect(q('.paint-tools-panel').textContent).not.toContain(FULL)
    expect(q('.paint-pet-guide')).toBeTruthy()
    expect(q('.paint-save')).toBeTruthy()
  })

  it('Escape closes it from its own speed slider too, and only it hears that press', () => {
    twoStrokes()
    const { q } = open()
    fireEvent.click(screen.getByRole('button', { name: '⬚ Select' }))
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true })
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    const panel = within(q('.paint-save'))
    fireEvent.click(panel.getByRole('button', { name: /Replay/ }))
    /* ⚠️ THE SLIDER IS THE TARGET, as it is in a browser after a drag. Every key the room listens for
       is dropped when it comes from an input, so a press sent to the page cannot see this. */
    const speed = panel.getByRole('slider', { name: /Strokes a second/ })

    const heard = vi.fn()
    window.addEventListener('keydown', heard)
    fireEvent.keyDown(speed, { key: 'ArrowRight' })
    expect(heard, 'any other key goes on as it was').toHaveBeenCalledTimes(1)
    expect(q('.paint-save')).toBeTruthy()
    fireEvent.keyDown(speed, { key: 'Escape' })
    window.removeEventListener('keydown', heard)

    expect(q('.paint-save')).toBeNull()
    expect(heard).toHaveBeenCalledTimes(1)
    expect(screen.getByText('2 picked')).toBeTruthy()
  })
})
