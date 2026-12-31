// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/**
 * A picture on somebody's page as the column it is in changes width.
 *
 * Drawing it sets the canvas's height, which is the height of the very box being watched, so doing
 * that inside the observer's own callback is "ResizeObserver loop completed with undelivered
 * notifications" in the console, once a frame. The same shape as instrument/Panel.beside.test.tsx.
 */

/** how many times the picture has been painted */
let painted = 0
vi.mock('../draw/strokes', async (original) => ({
  ...(await original<typeof import('../draw/strokes')>()),
  paintDrawing: () => void painted++,
}))
const { ArtBlock } = await import('./ProfileArt')

let deliver: () => void = () => {}
let frames: Array<FrameRequestCallback | null> = []
const runFrames = () => {
  const due = frames
  frames = []
  for (const f of due) f?.(0)
}
/** the column's width */
let wide = 300

beforeEach(() => {
  frames = []
  wide = 300
  painted = 0
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        deliver = cb
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    if (id > 0) frames[id - 1] = null
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => wide)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => new Proxy({}, { get: () => () => undefined, set: () => true }) as never,
  )
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const line = { t: 'brush', c: '#ffffff', a: 1, w: 0.02, p: [0.5, 0.1, 0.5, 0.9] }
/** three wide by two tall, so its height says which width it was drawn at */
const open = () =>
  render(<ArtBlock cfg={{ art: [{ v: 1, name: 'A line', ratio: 1.5, strokes: [line] }] }} />)
const size = () => {
  /* the canvas's own, and not its style: the style need not say how tall it is */
  const { width, height } = document.querySelector<HTMLCanvasElement>('.profile-art canvas')!
  return `${width} by ${height}`
}

it('is the size it was until the observer has finished, and the new one on the next frame', () => {
  open()
  expect(size()).toBe('300 by 200')
  wide = 240
  deliver()
  expect(size()).toBe('300 by 200')
  runFrames()
  expect(size()).toBe('240 by 160')
})

it('is drawn once a frame however often it is told, and not at all for its own new height', () => {
  open()
  wide = 270
  deliver()
  wide = 240
  deliver()
  wide = 210
  deliver()
  painted = 0
  runFrames()
  expect(painted).toBe(1)
  expect(size()).toBe('210 by 140')
  /* the box is shorter now, and the observer says so */
  deliver()
  runFrames()
  expect(painted).toBe(1)
})

it('is not drawn after it has left the page', () => {
  const page = open()
  wide = 240
  deliver()
  painted = 0
  page.unmount()
  runFrames()
  expect(painted).toBe(0)
})
