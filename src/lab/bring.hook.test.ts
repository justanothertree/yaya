// @vitest-environment happy-dom
/**
 * bring.ts: a toy put at the top of the screen stays there while the page under it is still
 * arriving, and is let go the moment somebody scrolls themselves (or after a short while).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SETTLE_MS, bring } from './bring'

/** a ResizeObserver the test can resize: the real one calls back once on observe, then on a change */
let resized: (() => void)[] = []
/** what is being watched, in the order it was asked for */
let watched: Element[] = []
class FakeObserver {
  private cb: () => void
  constructor(cb: () => void) {
    this.cb = cb
  }
  observe(what: Element) {
    watched.push(what)
    resized.push(this.cb)
    this.cb()
  }
  disconnect() {
    resized = resized.filter((c) => c !== this.cb)
  }
}
const grow = () => resized.forEach((cb) => cb())

let el: HTMLElement
let scrolled: ScrollIntoViewOptions[]
beforeEach(() => {
  vi.useFakeTimers()
  resized = []
  watched = []
  vi.stubGlobal('ResizeObserver', FakeObserver)
  el = document.createElement('p')
  document.body.append(el)
  scrolled = []
  el.scrollIntoView = (o?: boolean | ScrollIntoViewOptions) =>
    void scrolled.push(o as ScrollIntoViewOptions)
})
afterEach(() => {
  el.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('bringing a toy to the top of a page that is still arriving', () => {
  it('scrolls it to the top at once, the way it was asked', () => {
    vi.stubGlobal('ResizeObserver', undefined)
    bring(el, 'smooth', document.body)
    expect(scrolled).toEqual([{ block: 'start', behavior: 'smooth' }])
  })
  /* a pick scrolls before React has drawn it, so what the press changed is already on the page when
     the observer first answers: there is no second callback to wait for */
  it('puts it back on the observer’s first answer, which is after a pick has been drawn', () => {
    bring(el, 'auto', document.body)
    expect(scrolled).toHaveLength(2)
  })
  it('and each time the page changes size after that', () => {
    bring(el, 'smooth', document.body)
    /* the page and not the element: the element is a line of text and never changes size */
    expect(watched).toEqual([document.body])
    scrolled = []
    grow()
    grow()
    expect(scrolled).toEqual([
      { block: 'start', behavior: 'smooth' },
      { block: 'start', behavior: 'smooth' },
    ])
  })
  it('lets go as soon as somebody scrolls, presses or types, and never fights them', () => {
    for (const taken of ['touchstart', 'wheel', 'keydown', 'pointerdown']) {
      bring(el, 'auto', document.body)
      window.dispatchEvent(new Event(taken))
      scrolled = []
      grow()
      expect(scrolled, taken).toEqual([])
      expect(resized, taken).toEqual([])
    }
  })
  it('ends a smooth scroll where it has got to, and leaves one that is already over alone', () => {
    const to = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    bring(el, 'smooth', document.body)
    vi.stubGlobal('scrollY', 640)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))
    expect(to.mock.calls).toEqual([[{ top: 640, behavior: 'instant' }]])
    bring(el, 'auto', document.body)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))
    expect(to).toHaveBeenCalledTimes(1)
    to.mockRestore()
  })
  it('is not stopped by the key that asked for it being held down', () => {
    bring(el, 'smooth', document.body)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true }))
    scrolled = []
    grow()
    expect(scrolled).toHaveLength(1)
  })
  it('lets go after a while, so a page that changes later is left where it is', () => {
    bring(el, 'auto', document.body)
    vi.advanceTimersByTime(SETTLE_MS - 1)
    scrolled = []
    grow()
    expect(scrolled).toHaveLength(1)
    vi.advanceTimersByTime(1)
    grow()
    expect(scrolled).toHaveLength(1)
    expect(resized).toEqual([])
  })
  it('stops when told to, and stopping twice is harmless', () => {
    const stop = bring(el, 'auto', document.body)
    stop()
    stop()
    scrolled = []
    grow()
    expect(scrolled).toEqual([])
  })
})
