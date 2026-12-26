import { describe, expect, it } from 'vitest'
import { inView } from './inView'

/**
 * Whether a box is somewhere it could be looked at — the window, and the box that scrolls inside
 * it.
 *
 * ⚠️ THE NUMBERS ARE A PHONE WITH THE MINION GUIDE OPEN, not values that happen to fit the sum:
 * a window 800px tall, the guide occupying y 384 to 800 of it and scrolling inside itself, and a
 * 76px strip that starts at the guide's top. Every case is that strip somewhere a finger could
 * have put it.
 */
const PHONE = 800
const GUIDE = { top: 384, bottom: 800 }
const strip = (top: number, width = 76) => ({ top, bottom: top + 76, width })

describe('whether a box can be seen', () => {
  it('is seen at the top of the guide it lives in', () => {
    expect(inView(strip(400), PHONE, GUIDE)).toBe(true)
  })

  /* ⚠️ the case a window-only check gets wrong: the strip has been scrolled up out of the guide,
     and y 300 to 376 is still comfortably on the screen — under the paper */
  it('is not seen once it has scrolled out of the guide, though it is still inside the window', () => {
    expect(inView(strip(300), PHONE, GUIDE)).toBe(false)
    /* the same box with nothing clipping it is simply on screen */
    expect(inView(strip(300), PHONE)).toBe(true)
    expect(inView(strip(300), PHONE, null)).toBe(true)
    /* and out of the other end: a short guide higher up the screen, the strip below its bottom
       edge and still above the window's */
    expect(inView(strip(450), PHONE, { top: 100, bottom: 400 })).toBe(false)
    expect(inView(strip(450), PHONE)).toBe(true)
  })

  it('touching the edge is not showing: one pixel past it is', () => {
    /* its bottom edge exactly on the guide's top */
    expect(inView(strip(GUIDE.top - 76), PHONE, GUIDE)).toBe(false)
    expect(inView(strip(GUIDE.top - 75), PHONE, GUIDE)).toBe(true)
    /* and the same at the bottom of the window */
    expect(inView(strip(PHONE), PHONE, GUIDE)).toBe(false)
    expect(inView(strip(PHONE - 1), PHONE, GUIDE)).toBe(true)
  })

  it('a box with no width is not seen, wherever it is', () => {
    expect(inView(strip(400, 0), PHONE, GUIDE)).toBe(false)
    expect(inView(strip(400, 0), PHONE)).toBe(false)
  })

  it('is not seen below the fold, and a guide taller than the window does not change that', () => {
    const tall = { top: 384, bottom: 1400 }
    expect(inView(strip(900), PHONE, tall)).toBe(false)
    expect(inView(strip(900), PHONE)).toBe(false)
    /* nor above it, with the page scrolled so the guide starts off the top of the screen */
    expect(inView(strip(-120), PHONE, { top: -200, bottom: 300 })).toBe(false)
    expect(inView(strip(-40), PHONE, { top: -200, bottom: 300 })).toBe(true)
  })
})
