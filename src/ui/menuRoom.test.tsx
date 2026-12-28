// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import css from '../index.css?raw'
import { menuRoom, useMenuRoom, USABLE } from './menuRoom'

/**
 * Whether a menu stays where it can be seen, asked at every scroll position rather than at the one
 * the room opens on — which is the one position the old rule was right about.
 */

/** the numbers read off the page: the row under Paint's board, in the window that showed the fault */
const SCREENS = [
  { name: '1280x600', h: 600, nav: 59, pinned: 0, row: 34, from: 547, to: 361 },
  { name: '1280x800', h: 800, nav: 59, pinned: 0, row: 34, from: 754, to: 555 },
  { name: '360x800', h: 800, nav: 52, pinned: 60, row: 130, from: 740, to: 90 },
  { name: '820x600', h: 600, nav: 55, pinned: 66, row: 80, from: 500, to: 60 },
]

describe('menuRoom', () => {
  it('never puts any of the menu under the nav or off the bottom, wherever the page is scrolled', () => {
    for (const s of SCREENS)
      for (const want of [48, 200, 372, 480]) {
        let now: 'above' | 'below' | undefined
        for (let top = s.from; top >= s.to; top -= 7) {
          const got = menuRoom({
            rowTop: top,
            rowBottom: top + s.row,
            viewTop: s.nav,
            viewBottom: s.h - s.pinned,
            want,
            now,
          })
          now = got.side
          const tall = Math.min(want, got.max)
          const y0 = got.side === 'above' ? top - 6 - tall : top + s.row + 6
          expect(y0, `${s.name} want ${want} row at ${top}`).toBeGreaterThanOrEqual(s.nav)
          expect(y0 + tall, `${s.name} want ${want} row at ${top}`).toBeLessThanOrEqual(
            s.h - s.pinned,
          )
        }
      }
  })

  it('opens upwards when the menu fits there, even with more room below', () => {
    const got = menuRoom({ rowTop: 300, rowBottom: 330, viewTop: 60, viewBottom: 800, want: 200 })
    expect(got.side).toBe('above')
  })

  it('opens on the roomier side when it fits on neither', () => {
    const at = (rowTop: number) =>
      menuRoom({ rowTop, rowBottom: rowTop + 30, viewTop: 60, viewBottom: 800, want: 480 }).side
    expect(at(700)).toBe('above')
    expect(at(120)).toBe('below')
  })

  it('stays on the side it opened on while that side is still usable', () => {
    const at = (rowTop: number, now?: 'above' | 'below') =>
      menuRoom({ rowTop, rowBottom: rowTop + 30, viewTop: 60, viewBottom: 800, want: 480, now })
        .side
    /* room for 280 above and 464 below: a fresh menu opens below, an open one is left alone */
    expect(at(346)).toBe('below')
    expect(at(346, 'above')).toBe('above')
    /* …until what is left is too little to read */
    expect(at(60 + 6 + USABLE - 1, 'above')).toBe('below')
  })

  it('keeps a height when the row has been scrolled off the screen', () => {
    const got = menuRoom({ rowTop: -90, rowBottom: -60, viewTop: 60, viewBottom: 61, want: 480 })
    expect(got.max).toBeGreaterThan(0)
  })
})

describe('useMenuRoom', () => {
  /* the test page has no layout, so it is told what the menu hangs from before the menu opens */
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get(this: HTMLElement) {
        return this.closest('.row')
      },
    })
  })
  afterAll(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent')
  })
  afterEach(() => {
    cleanup()
    document.documentElement.removeAttribute('style')
  })

  function Room({ open, n }: { open: boolean; n: number }) {
    const at = useRef<HTMLSpanElement>(null)
    useMenuRoom(open, at, '.menu', n, '.savebar')
    return (
      <div className="row">
        <span ref={at}>{open && <div className="menu" />}</span>
        <div className="savebar" style={{ position: 'fixed' }} />
      </div>
    )
  }

  /** the browser's part: where the row is now, and how tall the menu wants to be */
  function stand(root: HTMLElement, at: { row: number; want: number; savebar?: number }) {
    const row = root.querySelector<HTMLElement>('.row')!
    row.getBoundingClientRect = () => new DOMRect(0, at.row, 300, 40)
    Object.defineProperty(row, 'offsetWidth', { value: 300, configurable: true })
    root.querySelector('.savebar')!.getBoundingClientRect = () =>
      new DOMRect(0, at.savebar ?? 5000, 300, 60)
    const menu = root.querySelector<HTMLElement>('.menu')
    if (menu) Object.defineProperty(menu, 'offsetHeight', { value: at.want, configurable: true })
    return menu
  }

  const scroll = (from: Element) => act(() => void from.dispatchEvent(new Event('scroll')))
  const room = (m: HTMLElement | null) => m!.style.getPropertyValue('--menu-room')

  it('follows the row as the page, or a box inside it, scrolls', () => {
    document.documentElement.style.setProperty('--nav-h', '60px')
    const { container } = render(<Room open n={1} />)
    const h = window.innerHeight
    const menu = stand(container, { row: h - 50, want: 400 })
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(menu!.dataset.side).toBe('above')
    expect(room(menu)).toBe(`${h - 50 - 6 - 60}px`)
    /* a scroll inside the page never bubbles, so this only arrives if it is caught going down */
    stand(container, { row: 100, want: 400 })
    scroll(container)
    expect(menu!.dataset.side).toBe('below')
    expect(room(menu)).toBe(`${h - 140 - 6}px`)
  })

  it('stops above a bar the room pins to the bottom, and above the phone bar', () => {
    const { container } = render(<Room open n={1} />)
    const h = window.innerHeight
    document.documentElement.style.setProperty('--mnav-h', '66px')
    const menu = stand(container, { row: 100, want: 400 })
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(room(menu)).toBe(`${h - 66 - 140 - 6}px`)
    stand(container, { row: 100, want: 400, savebar: h - 126 })
    scroll(container)
    expect(room(menu)).toBe(`${h - 126 - 140 - 6}px`)
  })
})

describe("Paint's gallery uses the answer", () => {
  const rule = (sel: string) => css.split(`\n${sel} {`)[1]?.split('\n}')[0] ?? ''
  it('is no taller than the room there is, and hangs below when told to', () => {
    expect(rule('.paint-gallery')).toMatch(/max-height:[^;]*var\(--menu-room/)
    expect(rule(".paint-gallery[data-side='below']")).toMatch(/bottom: auto;\s*top: calc\(100%/)
  })
})
