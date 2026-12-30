// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import css from '../index.css?raw'
import { setMotionReduced } from '../ui/motion'
import { useReveal } from './useReveal'

/**
 * Whether a room is there when it arrives, and whether anything is ever left invisible.
 *
 * ⚠️ WHAT A CLASS LOOKS LIKE IS THE STYLESHEET'S, so it is read there (below), and what is asked of
 * the page is the classes. That a room's opacity really is 1 in the first frame it is in was looked
 * at in a browser.
 */

const TALL = 800
/** where each section is on the screen, by id: its top. Anything not named is at the top. */
let tops: Record<string, number> = {}
/** the browser saying a section has come on to the screen */
let scrolledTo: (el: Element) => void = () => {}
let watched = new Set<Element>()

beforeEach(() => {
  vi.useFakeTimers()
  tops = {}
  watched = new Set()
  vi.stubGlobal('innerHeight', TALL)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, tops[this.id] ?? 60, 900, 500)
  })
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
        scrolledTo = (el) => watched.has(el) && cb([{ target: el, isIntersecting: true }])
      }
      observe(el: Element) {
        watched.add(el)
      }
      unobserve(el: Element) {
        watched.delete(el)
      }
      disconnect() {
        watched.clear()
      }
    },
  )
})
afterEach(() => {
  cleanup()
  setMotionReduced(false)
  localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** the site: one room at a time, as App has them, and the pass is run again for each */
function Site({ room, look = 'reveal', more }: { room: string; look?: string; more?: string }) {
  useReveal('.reveal', room)
  return (
    <main>
      <section key={room} id={room} className={look} />
      {more && <section id={more} className="reveal" />}
    </main>
  )
}
const classes = (id: string) => [...document.getElementById(id)!.classList].sort()
/** a mutation observer speaks in a microtask */
const settle = () => act(async () => void (await Promise.resolve()))

describe('a room on the screen when it arrives', () => {
  it('is there at once: shown, and with no entrance', () => {
    const { rerender } = render(<Site room="games" />)
    expect(classes('games')).toEqual(['reveal', 'reveal-in', 'reveal-now'])
    rerender(<Site room="feed" />)
    expect(classes('feed')).toEqual(['reveal', 'reveal-in', 'reveal-now'])
    /* nobody had to scroll, or wait */
    expect(watched.size).toBe(0)
  })

  it('and so is one whose code arrives after the page did', async () => {
    const { rerender } = render(<Site room="home" look="" />)
    rerender(<Site room="home" look="" more="circuit" />)
    await settle()
    expect(classes('circuit')).toEqual(['reveal', 'reveal-in', 'reveal-now'])
  })

  it('stays there when React writes its class again', async () => {
    const { rerender } = render(<Site room="games" />)
    rerender(<Site room="games" look="reveal is-busy" />)
    expect(classes('games')).toEqual(['is-busy', 'reveal'])
    await settle()
    expect(classes('games')).toEqual(['is-busy', 'reveal', 'reveal-in', 'reveal-now'])
  })

  /**
   * The pass that shows a room is not always the one still listening: a room shown as one ends is
   * met by the next with its class already on. That one passed it over without a note of it, so a
   * rewrite of the class after that left the room invisible for good.
   */
  it('and when the class is written again after another pass has begun', async () => {
    function Room({ pass, look }: { pass: number; look: string }) {
      useReveal('.reveal', pass)
      return <section id="games" className={look} />
    }
    const { rerender } = render(<Room pass={1} look="reveal" />)
    rerender(<Room pass={2} look="reveal" />)
    rerender(<Room pass={2} look="reveal is-busy" />)
    await settle()
    expect(classes('games')).toContain('reveal-in')
  })
})

describe('something still below the fold', () => {
  it('waits, and comes up with its entrance when it is scrolled to', () => {
    tops = { more: TALL + 300 }
    render(<Site room="games" more="more" />)
    expect(classes('more')).toEqual(['reveal'])
    const el = document.getElementById('more')!
    act(() => scrolledTo(el))
    expect(classes('more')).toEqual(['reveal', 'reveal-in'])
  })

  it('is shown in the end if the browser never says it was scrolled to', () => {
    tops = { more: TALL + 300 }
    render(<Site room="games" more="more" />)
    act(() => void vi.advanceTimersByTime(1500))
    expect(classes('more')).toContain('reveal-in')
  })

  it('does not wait at all for somebody who asked for less motion', () => {
    setMotionReduced(true)
    tops = { more: TALL + 300 }
    render(<Site room="games" more="more" />)
    expect(classes('more')).toContain('reveal-in')
  })
})

describe('what those classes look like', () => {
  /** every rule with exactly this selector, and where the first of them is in the file */
  const rule = (sel: string) => css.split(`\n${sel} {`)[1]?.split('\n}')[0] ?? ''
  const at = (sel: string) => css.indexOf(`\n${sel} {`)

  it('one is seen, and the other takes the fade away', () => {
    expect(rule('.reveal')).toMatch(/opacity: 0/)
    expect(rule('.reveal')).toMatch(/transition:/)
    expect(rule('.reveal.reveal-in')).toMatch(/opacity: 1/)
    expect(rule('.reveal.reveal-now')).toMatch(/transition: none/)
    /* two classes against one, so it wins wherever it is; after it as well, so it reads that way */
    expect(at('.reveal.reveal-now')).toBeGreaterThan(at('.reveal'))
  })
})
