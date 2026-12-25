// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The pop-out window's own gestures. The Visualiser inside it is left out: this is about the bar,
 * the grip, and what ends a drag.
 */
let given: { besideKeys?: boolean; startOn?: string | null } = {}
vi.mock('../sections/AudioVisualizer', () => ({
  AudioVisualizer: (p: typeof given) => {
    given = p
    return null
  },
}))

const { VizFloat } = await import('./VizFloat')
const { MIN_H, MIN_W, vizFloat } = await import('./floatingViz')

const at = () => {
  const { x, y, w, h } = vizFloat.get()
  return { x, y, w, h }
}
const bar = () => document.querySelector('.vizwin-bar')!
const grip = () => document.querySelector('.vizwin-grip')!
/** a mouse's main button going down, or its move with that button held */
const mouse = (clientX: number, clientY: number, more: object = {}) => ({
  pointerId: 1,
  pointerType: 'mouse',
  button: 0,
  buttons: 1,
  clientX,
  clientY,
  ...more,
})

beforeEach(() => {
  localStorage.clear()
  act(() => {
    vizFloat.open()
    vizFloat.place({ x: 300, y: 200, w: 420, h: 340 })
  })
  render(<VizFloat />)
})
afterEach(() => {
  cleanup()
  act(() => vizFloat.close())
})

describe('the pop-out Visualiser window', () => {
  it('moves by its bar for as long as the button is down, and no longer', () => {
    fireEvent.pointerDown(bar(), mouse(320, 210))
    fireEvent.pointerMove(bar(), mouse(270, 180))
    expect(at()).toMatchObject({ x: 250, y: 170 })
    fireEvent.pointerUp(bar(), mouse(270, 180, { buttons: 0 }))
    fireEvent.pointerMove(bar(), mouse(100, 100))
    expect(at()).toMatchObject({ x: 250, y: 170 })
  })

  it('is not picked up by a right-click, whose menu takes the pointerup with it', () => {
    fireEvent.pointerDown(bar(), mouse(320, 210, { button: 2, buttons: 2 }))
    /* the right button still down, as it is when no menu opens */
    fireEvent.pointerMove(bar(), mouse(120, 110, { buttons: 2 }))
    expect(at()).toMatchObject({ x: 300, y: 200 })
  })

  it('stops following a mouse that was let go of somewhere else', () => {
    fireEvent.pointerDown(bar(), mouse(320, 210))
    /* no pointerup reached the bar; the next thing it hears is a move with nothing held */
    fireEvent.pointerMove(bar(), mouse(120, 110, { buttons: 0 }))
    expect(at()).toMatchObject({ x: 300, y: 200 })
    fireEvent.pointerMove(bar(), mouse(120, 110))
    expect(at()).toMatchObject({ x: 300, y: 200 })
  })

  it('stops when the browser takes the pointer away', () => {
    fireEvent.pointerDown(bar(), mouse(320, 210))
    fireEvent.lostPointerCapture(bar(), { pointerId: 1 })
    fireEvent.pointerMove(bar(), mouse(120, 110))
    expect(at()).toMatchObject({ x: 300, y: 200 })
  })

  it("is one finger's to move: a second on the grip changes nothing", () => {
    const finger = (id: number, x: number, y: number) => ({
      pointerId: id,
      pointerType: 'touch',
      button: 0,
      buttons: 1,
      clientX: x,
      clientY: y,
    })
    fireEvent.pointerDown(bar(), finger(4, 320, 210))
    fireEvent.pointerDown(grip(), finger(5, 700, 520))
    fireEvent.pointerMove(grip(), finger(5, 760, 580))
    expect(at()).toMatchObject({ x: 300, y: 200, w: 420, h: 340 })
    fireEvent.pointerUp(grip(), { ...finger(5, 760, 580), buttons: 0 })
    fireEvent.pointerMove(bar(), finger(4, 340, 230))
    expect(at()).toMatchObject({ x: 320, y: 220, w: 420, h: 340 })
  })

  it('resizes by its grip and never under its smallest size', () => {
    fireEvent.pointerDown(grip(), mouse(720, 540))
    fireEvent.pointerMove(grip(), mouse(760, 560))
    expect(at()).toMatchObject({ x: 300, y: 200, w: 460, h: 360 })
    fireEvent.pointerMove(grip(), mouse(0, 0))
    expect(at()).toMatchObject({ w: MIN_W, h: MIN_H })
  })

  it('still moves when the browser refuses the capture, and reports no error', () => {
    const refuse = vi.spyOn(HTMLElement.prototype, 'setPointerCapture').mockImplementation(() => {
      throw new DOMException('no such pointer', 'NotFoundError')
    })
    /* React hands an event handler's throw to the window and the console, not to the caller */
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const thrown: Event[] = []
    const hear = (e: Event) => {
      thrown.push(e)
      e.preventDefault()
    }
    window.addEventListener('error', hear)
    try {
      fireEvent.pointerDown(bar(), mouse(320, 210, { pointerId: 99 }))
      fireEvent.pointerMove(bar(), mouse(330, 220, { pointerId: 99 }))
      expect(at()).toMatchObject({ x: 310, y: 210 })
      expect(thrown.length + said.mock.calls.length).toBe(0)
    } finally {
      window.removeEventListener('error', hear)
      said.mockRestore()
      refuse.mockRestore()
    }
  })

  it('knows whether it was popped out of the Instrument, and only for as long as it is open', async () => {
    await vi.waitFor(() => expect(given).toEqual({ besideKeys: false, startOn: null }))
    act(() => vizFloat.close())
    vizFloat.panelWatches('music')
    act(() => vizFloat.open(true))
    /* the panel goes as the window comes */
    vizFloat.panelWatches(null)
    await vi.waitFor(() => expect(given).toEqual({ besideKeys: true, startOn: 'music' }))
    /* already up: a second press opens nothing and changes nothing */
    act(() => vizFloat.open())
    expect(vizFloat.get().besideKeys).toBe(true)
    act(() => vizFloat.settle())
    expect(localStorage.getItem('viz_float_v1')).not.toContain('besideKeys')
    act(() => vizFloat.close())
    act(() => vizFloat.open())
    await vi.waitFor(() => expect(given).toEqual({ besideKeys: false, startOn: null }))
  })
})
