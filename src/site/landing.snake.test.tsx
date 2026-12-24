// @vitest-environment happy-dom
/**
 * The small snake on the front door, for a visitor who asked for less motion and for one who did
 * not.
 *
 * ⚠️ WHAT THIS IS FOR. Every other moving thing on the page already held still for somebody who
 * asked: the creatures, the bubbles, the strings. The snake never asked, so it was the one thing
 * still going on a page set to "reduce motion" (docs/OPEN-DECISIONS.md §43e has the reading). It
 * has no clock at all for them now, and a press moves it one square.
 *
 * ⚠️ HAPPY-DOM PAINTS NOTHING, so the canvas here is a pen that writes down what it was asked to
 * draw. A wipe starts a new picture and the head is the first square of it, which is the order
 * HomeSnake draws in. So where the snake is, is read off the board's own drawing: it lives in
 * refs that nothing outside the component can see, and a test that reached in for them would be
 * asking the code instead of the board.
 *
 * ⚠️ THE CLOCK IS THIS FILE'S, as in landing.live.test.tsx: `requestAnimationFrame` is a list and
 * `frames()` runs it. The cancel really cancels, or a loop the component tore down would go on
 * moving the snake here and read as a fix that does not work.
 *
 * ⚠️ AND THE APPLE IS ALWAYS IN THE FAR CORNER. `Math.random` answers the same thing every time,
 * so a snake playing itself sets off along its own row and how far it has got is a number.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { EvanCook } from '../sections/EvanCook'
import { setMotionReduced } from '../ui/motion'
import { picturesFetched } from './__fixtures__/pictures'
import { HomeSnake } from './HomeSnake'
import { TRY_THESE } from './tryThese'

/** the board's box on the page: nine rows of 20px, so 24 columns across, and on screen */
const BOARD = { left: 0, top: 100, width: 480, height: 180 }
const CELL = BOARD.height / 9
/** where a new game puts the head, heading right with two squares behind it */
const START = { x: 4, y: 5 }
/** where the apple lands when `Math.random` says 0.999: the last column of the last row */
const APPLE = { x: 23, y: 8 }

type Box = typeof BOARD
type Square = { x: number; y: number }

const rect = (b: Box): DOMRect => ({
  x: b.left,
  y: b.top,
  left: b.left,
  top: b.top,
  right: b.left + b.width,
  bottom: b.top + b.height,
  width: b.width,
  height: b.height,
  toJSON: () => ({}),
})

/** the squares of the picture now on the board, head first */
let picture: Square[] = []
/** how many times the board has been wiped and drawn */
let pictures = 0
let queue: Array<{ id: number; cb: FrameRequestCallback }> = []
let lastId = 0
let clock = 0
/** where the board is: a test moves it off screen, or narrows it */
let box: Box = BOARD
/** the board's own ResizeObserver callback, for a test to call */
let resized: null | (() => void) = null

/** a pen that writes down the squares it is asked for; the apple is an arc and is not kept */
const pen = {
  fillStyle: '',
  globalAlpha: 1,
  clearRect: () => {
    pictures++
    picture = []
  },
  beginPath: () => {},
  arc: () => {},
  fill: () => {},
  setTransform: () => {},
  fillRect: (x: number, y: number) => {
    picture.push({ x: Math.round((x - 1) / CELL), y: Math.round((y - 1) / CELL) })
  },
}

const answers = (reduced: boolean) => (q: string) => ({
  matches: reduced && /prefers-reduced-motion:\s*reduce/.test(q),
  media: q,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
})

/** a list for a clock, and a cancel that takes things off it */
function listClock() {
  queue = []
  lastId = 0
  clock = performance.now()
  const asked = vi.fn((cb: FrameRequestCallback) => {
    queue.push({ id: ++lastId, cb })
    return lastId
  })
  vi.stubGlobal('requestAnimationFrame', asked)
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queue = queue.filter((q) => q.id !== id)
  })
  return asked
}

/** a browser that can draw the board, knows where it is, and whose clock is `frames()` */
function browser({ reduced = false, at = BOARD } = {}) {
  picture = []
  pictures = 0
  box = at
  resized = null
  vi.stubGlobal('matchMedia', answers(reduced))
  vi.stubGlobal('devicePixelRatio', 1)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => rect(box))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        resized = cb
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(Math, 'random').mockReturnValue(0.999)
  return listClock()
}

/** let `seconds` pass on the page's clock, a sixtieth at a time */
function frames(seconds: number) {
  act(() => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      clock += 1000 / 60
      const due = queue
      queue = []
      for (const q of due) q.cb(clock)
    }
  })
}

const board = () => document.querySelector('canvas.hag-board') as HTMLCanvasElement
const head = () => picture[0]
const press = (key: string, more: KeyboardEventInit = {}) =>
  fireEvent.keyDown(board(), { key, ...more })
/** a finger on one square of the board */
const tap = (x: number, y: number) =>
  fireEvent.pointerDown(board(), {
    clientX: BOARD.left + (x + 0.5) * CELL,
    clientY: BOARD.top + (y + 0.5) * CELL,
    pointerId: 1,
  })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
  /* the site's own motion switch, which two tests below turn on */
  document.documentElement.removeAttribute('data-motion')
})

describe('the small snake, with motion allowed', () => {
  it('is drawn where this file thinks it is, or nothing below means anything', () => {
    browser()
    render(<HomeSnake />)
    expect(head()).toEqual(START)
    expect(picture.length).toBe(3)
  })

  it('plays itself as soon as it is on screen', () => {
    const asked = browser()
    render(<HomeSnake />)
    expect(asked).toHaveBeenCalled()
    frames(1)
    /* about eight steps a second, along its own row toward the apple */
    expect(head().y).toBe(START.y)
    expect(head().x).toBeGreaterThan(START.x + 5)
  })

  it('waits while it is off screen, and one look a second is what starts it', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const asked = browser({ at: { ...BOARD, top: 5000 } })
    render(<HomeSnake />)
    expect(asked).not.toHaveBeenCalled()
    box = BOARD
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(asked).toHaveBeenCalled()
  })

  it('says it is playing itself', () => {
    browser()
    render(<HomeSnake />)
    expect(board().getAttribute('aria-label')).toContain('playing itself')
  })
})

describe('the small snake, for somebody who asked for less motion', () => {
  it('starts no clock at all: on screen, and however long it is left', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const asked = browser({ reduced: true })
    render(<HomeSnake />)
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    frames(10)
    expect(asked).not.toHaveBeenCalled()
    expect(head()).toEqual(START)
  })

  it('is a picture of a snake, not an empty box', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    expect(pictures).toBeGreaterThan(0)
    expect(picture.length).toBe(3)
  })

  it('moves one square for one press of an arrow key', () => {
    const asked = browser({ reduced: true })
    render(<HomeSnake />)
    press('ArrowDown')
    expect(head()).toEqual({ x: 4, y: 6 })
    press('ArrowDown')
    expect(head()).toEqual({ x: 4, y: 7 })
    press('ArrowRight')
    expect(head()).toEqual({ x: 5, y: 7 })
    /* it moved, it did not grow */
    expect(picture.length).toBe(3)
    expect(asked).not.toHaveBeenCalled()
  })

  it('and one square for a tap, toward where the finger was', () => {
    const asked = browser({ reduced: true })
    render(<HomeSnake />)
    tap(4, 1)
    expect(head()).toEqual({ x: 4, y: 4 })
    tap(20, 4)
    expect(head()).toEqual({ x: 5, y: 4 })
    expect(asked).not.toHaveBeenCalled()
  })

  it('turns for a tap behind it, one square, since straight back is not a move', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    /* heading right, tapped far to the left and a little above: up is what is left */
    tap(0, 4)
    expect(head()).toEqual({ x: 4, y: 4 })
    expect(picture.length).toBe(3)
  })

  it('does not run away on a key that is held down', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    press('ArrowDown')
    for (let n = 0; n < 6; n++) press('ArrowDown', { repeat: true })
    expect(head()).toEqual({ x: 4, y: 6 })
  })

  it('keeps the arrow keys from the page all the same, a held one included', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    const heard = vi.fn()
    document.body.addEventListener('keydown', heard)
    /* `false` is "somebody called preventDefault": the page pages between rooms on these keys */
    expect(press('ArrowDown')).toBe(false)
    expect(press('ArrowDown', { repeat: true })).toBe(false)
    expect(heard).not.toHaveBeenCalled()
    document.body.removeEventListener('keydown', heard)
  })

  it('does nothing for a press that would turn it back on itself', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    const before = pictures
    press('ArrowLeft')
    expect(head()).toEqual(START)
    expect(pictures).toBe(before)
  })

  it('starts over when it is walked into the wall', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    for (let n = 0; n < 5; n++) press('ArrowUp')
    expect(head()).toEqual({ x: 4, y: 0 })
    press('ArrowUp')
    expect(head()).toEqual(START)
  })

  it('is still the game, a square at a time: walked onto the apple, it grows', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    for (let x = START.x; x < APPLE.x; x++) press('ArrowRight')
    for (let y = START.y; y < APPLE.y; y++) press('ArrowDown')
    expect(head()).toEqual(APPLE)
    expect(picture.length).toBe(4)
  })

  it('says how to play in words that are true for them', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    const label = board().getAttribute('aria-label') ?? ''
    expect(label).toContain('one square')
    expect(label).not.toContain('playing itself')
  })

  it('is drawn again when its box changes size, with no clock to do it', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    expect(resized).not.toBeNull()
    const before = pictures
    box = { ...BOARD, width: 360 }
    act(() => resized?.())
    expect(pictures).toBeGreaterThan(before)
    expect(picture.length).toBe(3)
  })
})

describe('asking for less motion while the snake is playing', () => {
  it('stops it where it is, and from then on a press is one square', () => {
    const asked = browser()
    render(<HomeSnake />)
    frames(0.5)
    const where = head()
    expect(where.x).toBeGreaterThan(START.x)
    /* the site's own switch, flipped with the page open */
    act(() => setMotionReduced(true))
    const calls = asked.mock.calls.length
    frames(3)
    expect(head()).toEqual(where)
    expect(asked.mock.calls.length).toBe(calls)
    press('ArrowDown')
    expect(head()).toEqual({ x: where.x, y: where.y + 1 })
    expect(board().getAttribute('aria-label')).toContain('one square')
  })

  it('and it plays itself again once motion is allowed', () => {
    const asked = browser()
    render(<HomeSnake />)
    act(() => setMotionReduced(true))
    const calls = asked.mock.calls.length
    const where = head()
    act(() => setMotionReduced(false))
    expect(asked.mock.calls.length).toBeGreaterThan(calls)
    frames(1)
    expect(head()).not.toEqual(where)
    expect(board().getAttribute('aria-label')).toContain('playing itself')
  })
})

/** a 2D context that accepts anything: the whole page draws on it, and nothing here reads it */
const anything: unknown = new Proxy(function () {}, {
  get: (_t, key) => {
    if (key === Symbol.toPrimitive) return () => 0
    if (key === 'canvas') return document.createElement('canvas')
    if (key === 'createImageData')
      return (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      })
    return anything
  },
  set: () => true,
  apply: () => anything,
})

/** the whole front door, every canvas drawable and everything on screen */
function page({ reduced = false } = {}) {
  vi.stubGlobal('matchMedia', answers(reduced))
  vi.stubGlobal('requestIdleCallback', (run: () => void) => {
    run()
    return 0
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(anything as never)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(BOARD))
  const asked = listClock()
  const { container } = render(<EvanCook />)
  return { asked, text: () => (container.textContent ?? '').replace(/\s+/g, ' ') }
}

describe('the snake’s tile on the page', () => {
  /* the page as a visitor has it a second after it is up: its pictures fetched */
  beforeAll(picturesFetched)
  const snake = TRY_THESE.find((t) => t.live === 'snake')

  it('has two things to say, or this is about nothing', () => {
    expect(snake?.line).toContain('playing itself')
    expect(snake?.lineStill).toBeTruthy()
    expect(snake?.lineStill).not.toContain('playing itself')
  })

  it('says how to play in words that are true for each visitor', () => {
    const moving = page()
    expect(moving.text()).toContain(snake?.line)
    expect(moving.text()).not.toContain(snake?.lineStill)
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    const still = page({ reduced: true })
    expect(still.text()).toContain(snake?.lineStill)
    expect(still.text()).not.toContain(snake?.line)
  })
})

describe('the whole front door, a second after it is up', () => {
  beforeAll(picturesFetched)

  it('is still asking for frames when motion is allowed, or the next test is about nothing', () => {
    const { asked } = page()
    frames(1)
    const calls = asked.mock.calls.length
    frames(1)
    expect(asked.mock.calls.length).toBeGreaterThan(calls)
  })

  it('asks for none at all when less motion was asked for', () => {
    const { asked } = page({ reduced: true })
    frames(1)
    const calls = asked.mock.calls.length
    frames(3)
    /* nothing is running: whoever asked in the first second, nobody asks again */
    expect(asked.mock.calls.length).toBe(calls)
    expect(queue.length).toBe(0)
  })
})
