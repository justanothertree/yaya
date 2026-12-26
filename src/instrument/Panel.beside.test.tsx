// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Panel } from './Panel'

/**
 * The side panel makes room for itself by moving the page's padding, and watches the visuals to
 * know when to do it again. Moving it resizes the visuals, so doing that inside the observer's own
 * callback is "ResizeObserver loop completed with undelivered notifications" in the console.
 */

let deliver: () => void = () => {}
let frames: Array<FrameRequestCallback | null> = []
const runFrames = () => {
  const due = frames
  frames = []
  for (const f of due) f?.(0)
}

beforeEach(() => {
  frames = []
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
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  document.body.innerHTML =
    '<main><div class="inst-wrap"><div class="inst-theatre"></div></div></main>'
})
afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

const open = () => {
  const view = render(
    <Panel title="Beat" onClose={() => {}}>
      notes
    </Panel>,
  )
  const main = document.querySelector('main')!
  /* 600px of the room under the panel, so there is a padding to write */
  document.querySelector('.inst-wrap')!.getBoundingClientRect = () => ({ right: 1200 }) as DOMRect
  document.querySelector('.inst-panel')!.getBoundingClientRect = () => ({ left: 600 }) as DOMRect
  main.style.paddingRight = '1px'
  return { view, main }
}

it('leaves the page alone until the observer has finished delivering', () => {
  const { main } = open()
  deliver()
  expect(main.style.paddingRight).toBe('1px')
  runFrames()
  expect(main.style.paddingRight).toBe('616px')
})

it('several deliveries in a frame are one fit', () => {
  open()
  deliver()
  deliver()
  deliver()
  expect(frames.filter(Boolean)).toHaveLength(1)
})

it('a panel closed before the frame does not push the page over after it', () => {
  const { view, main } = open()
  deliver()
  view.unmount()
  runFrames()
  expect(main.style.paddingRight).toBe('')
})
