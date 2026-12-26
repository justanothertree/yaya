import { describe, expect, it } from 'vitest'
import {
  WHEEL_HINT,
  pressScale,
  wheelHintDue,
  wheelScale,
  wheelZooms,
  zoomAbout,
  zoomKey,
  type PaperView,
} from './paperZoom'

/**
 * How the paper zooms, asked without a browser.
 *
 * ⚠️ THE POSITIONS ARE WORKED OUT FROM THE SCREEN, not from the module's own sum. A view is drawn
 * by blowing up the part of the paper that starts at its corner, so a speck of paint lands
 * `(speck - corner) × scale` boards across. That is what a person sees, and it is the question.
 */
const BOARD = { w: 640, h: 400 }
/** where a speck of paint at a fraction of the paper is, in pixels of the board */
const seen = (v: PaperView, [px, py]: [number, number]) => ({
  x: (px - v.x) * v.scale * BOARD.w,
  y: (py - v.y) * v.scale * BOARD.h,
})

/** already zoomed in and pushed about, which is where every shortcut in the sums shows */
const LEANT_IN: PaperView = { scale: 3.7, x: 0.31, y: 0.22 }

const pixels = (deltaY: number) => ({ deltaY, deltaMode: 0 })

describe('one turn of the wheel', () => {
  it('a mouse notch is the same step whether the browser says 100px, 120px or 3 lines', () => {
    for (const notch of [pixels(-100), pixels(-120), { deltaY: -3, deltaMode: 1 }])
      expect(wheelScale(2, notch), JSON.stringify(notch)).toBeCloseTo(2.3, 6)
    for (const notch of [pixels(100), pixels(120), { deltaY: 3, deltaMode: 1 }])
      expect(wheelScale(2.3, notch), JSON.stringify(notch)).toBeCloseTo(2, 6)
  })

  it('a pinch of twenty small events ends near the size the fingers made it', () => {
    /* the browser says about -100 × ln(magnification), so these add up to very nearly double */
    let scale = 1
    for (let i = 0; i < 20; i++) scale = wheelScale(scale, pixels(-3.5))
    expect(scale).toBeGreaterThan(1.9)
    expect(scale).toBeLessThan(2.1)
  })

  it('a very slow pinch from the whole page still starts', () => {
    let scale = 1
    for (let i = 0; i < 40; i++) scale = wheelScale(scale, pixels(-0.3))
    expect(scale).toBeGreaterThan(1.1)
  })

  it('a sideways wheel, or one that says nothing, changes nothing', () => {
    expect(wheelScale(3.7, pixels(0))).toBe(3.7)
    expect(wheelScale(3.7, pixels(NaN))).toBe(3.7)
  })

  it('zooms with Ctrl or Cmd held and not without', () => {
    expect(wheelZooms({ ctrlKey: true, metaKey: false })).toBe(true)
    expect(wheelZooms({ ctrlKey: false, metaKey: true })).toBe(true)
    expect(wheelZooms({ ctrlKey: false, metaKey: false })).toBe(false)
  })
})

describe('one press of + or -', () => {
  it('seven in and seven out is the whole page again, exactly', () => {
    let scale = 1
    for (let i = 0; i < 7; i++) scale = pressScale(scale, 1)
    expect(scale).toBeGreaterThan(4)
    for (let i = 0; i < 7; i++) scale = pressScale(scale, -1)
    expect(scale).toBe(1)
  })

  it('as many notches out as in is the whole page again, exactly, however many', () => {
    /* ⚠️ exactly, because Fit asks `scale === 1`: a hair over it leaves the button lit beside a
       readout that already says 1.0×. And a sweep, because the rounding only sometimes lands high:
       the seven presses above come back to 1 by themselves. */
    for (let notches = 1; notches <= 17; notches++) {
      let scale = 1
      for (let i = 0; i < notches; i++) scale = wheelScale(scale, pixels(-100))
      expect(scale).toBeGreaterThan(1.1)
      for (let i = 0; i < notches; i++) scale = wheelScale(scale, pixels(100))
      expect(scale, `${notches} notches`).toBe(1)
    }
  })

  it('stops at the ends of the slider', () => {
    expect(pressScale(12, 1)).toBe(12)
    expect(pressScale(11.9, 1)).toBe(12)
    expect(pressScale(1, -1)).toBe(1)
  })
})

describe('zooming about a point', () => {
  const spots: Array<[string, number, number]> = [
    ['top left', 0, 0],
    ['top right', 640, 0],
    ['bottom left', 0, 400],
    ['bottom right', 640, 400],
    ['off centre', 150, 310],
  ]
  for (const [name, x, y] of spots)
    for (const next of [5.5, 3])
      it(`the paint under the pointer stays under it: ${name}, 3.7 to ${next}`, () => {
        /* the speck the pointer is on, read back off the screen */
        const speck: [number, number] = [
          LEANT_IN.x + x / (LEANT_IN.scale * BOARD.w),
          LEANT_IN.y + y / (LEANT_IN.scale * BOARD.h),
        ]
        expect(seen(LEANT_IN, speck).x).toBeCloseTo(x, 6)
        const after = seen(zoomAbout(LEANT_IN, x / BOARD.w, y / BOARD.h, next), speck)
        expect(after.x).toBeCloseTo(x, 6)
        expect(after.y).toBeCloseTo(y, 6)
      })

  it('never shows past the paper, on any side', () => {
    /* leaning into each corner of the paper and zooming out from the opposite side of the board,
       which is what pulls the view hardest over the edge */
    const at = 1 - 1 / 3.7
    for (const [x, y, fx, fy] of [
      [0, 0, 1, 1],
      [at, 0, 0, 1],
      [0, at, 1, 0],
      [at, at, 0, 0],
    ]) {
      const v = zoomAbout({ scale: 3.7, x, y }, fx, fy, 1.6)
      const topLeft = seen(v, [0, 0])
      const bottomRight = seen(v, [1, 1])
      const said = `from ${x}, ${y}`
      expect(topLeft.x, said).toBeLessThanOrEqual(1e-6)
      expect(topLeft.y, said).toBeLessThanOrEqual(1e-6)
      expect(bottomRight.x, said).toBeGreaterThanOrEqual(BOARD.w - 1e-6)
      expect(bottomRight.y, said).toBeGreaterThanOrEqual(BOARD.h - 1e-6)
    }
  })

  it('all the way out is the whole page, wherever the pointer was', () => {
    expect(zoomAbout(LEANT_IN, 0.9, 0.1, 1)).toEqual({ scale: 1, x: 0, y: 0 })
  })

  it('at the stop the paper does not slide', () => {
    const far: PaperView = { scale: 12, x: 0.413, y: 0.077 }
    expect(zoomAbout(far, 0.83, 0.17, wheelScale(far.scale, pixels(-120)))).toEqual(far)
  })

  it('a pointer on the border counts as the edge of the paper', () => {
    expect(zoomAbout(LEANT_IN, 1.2, -0.1, 5)).toEqual(zoomAbout(LEANT_IN, 1, 0, 5))
  })

  it('a view that was already past the edge is put back', () => {
    const v = zoomAbout({ scale: 2, x: 0.9, y: -0.2 }, 0.5, 0.5, 2)
    expect(v).toEqual({ scale: 2, x: 0.5, y: 0 })
  })
})

describe('the keys', () => {
  const press = (key: string, held: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey', true>> = {}) =>
    zoomKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...held })

  it('+ and = go in, - and _ go out', () => {
    expect(['+', '=', '-', '_'].map((k) => press(k))).toEqual([1, 1, -1, -1])
  })

  it("with Ctrl, Cmd or Alt held they are the browser's own", () => {
    for (const held of ['ctrlKey', 'metaKey', 'altKey'] as const)
      expect(
        ['+', '=', '-', '_'].map((k) => press(k, { [held]: true })),
        held,
      ).toEqual([0, 0, 0, 0])
  })

  it('no other key zooms', () => {
    expect(['0', 'a', 'Enter', 'Escape', 'ArrowUp', ' '].map((k) => press(k))).toEqual([
      0, 0, 0, 0, 0, 0,
    ])
  })
})

describe('the line about the wheel', () => {
  it('is due once, and never after it has been learned', () => {
    expect(wheelHintDue({ learned: false, shownThisVisit: false })).toBe(true)
    expect(wheelHintDue({ learned: false, shownThisVisit: true })).toBe(false)
    expect(wheelHintDue({ learned: true, shownThisVisit: false })).toBe(false)
  })

  it('names both keyboards, and the way in without a wheel', () => {
    for (const word of ['Ctrl', '⌘', 'scroll', '+', '-']) expect(WHEEL_HINT).toContain(word)
  })
})
