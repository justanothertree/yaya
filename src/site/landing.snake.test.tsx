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
 * ⚠️ AND WHAT ELSE IS HERE, since the review of that fix. The scratch pad beside the snake, which
 * asked once and kept the answer, so it went on drawing by itself when the setting was turned on
 * with the page open. The words under every tile that says its picture is moving. And the whole
 * page coming to rest when the switch is flipped, with nobody rendering it again.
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
import { HomeScribble } from './HomeScribble'
import { HomeSnake } from './HomeSnake'
import { HomeViz } from './HomeViz'
import { padInk, SNAKE_ON_DARK, SNAKE_ON_LIGHT } from './toyInk'
import { TRY_THESE } from './tryThese'

/**
 * The board's box on the page: nine rows of 20px, so 24 columns across, and on screen.
 *
 * ⚠️ TEN SQUARES IN FROM THE PAGE'S LEFT EDGE, NOT AT IT. At `left: 0` a tap measured from the
 * page and one measured from the board are the same number, so forgetting the board's own edge
 * showed nowhere. And a little in is not enough: the first tap below is four squares straight
 * above the head, so the stray distance across has to beat four squares before the snake turns
 * the wrong way.
 */
const BOARD = { left: 200, top: 100, width: 480, height: 180 }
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

/** how much line the picture now on the scratch pad holds: the segments it was asked to draw */
let inked = 0
/** what the picture now on the board was painted with: each square, head first */
let paints: string[] = []
/** and each round thing (the snake's apple, a dot on the pad) and each line (the pad's) */
let dots: string[] = []
let inks: string[] = []
/** where each of the pad's lines goes, and the one being drawn */
let lines: Square[][] = []
let line: Square[] = []

/**
 * A pen that writes down the squares it is asked for, and what each was painted with; the apple
 * is an arc, and only its paint is kept. The scratch pad draws lines, not squares, and for those
 * it counts the segments and keeps each line's ink and where it goes.
 */
const pen = {
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  globalAlpha: 1,
  clearRect: () => {
    pictures++
    picture = []
    inked = 0
    paints = []
    dots = []
    inks = []
    lines = []
  },
  beginPath: () => {},
  arc: () => {},
  fill: () => {
    dots.push(pen.fillStyle)
  },
  moveTo: (x: number, y: number) => {
    line = [{ x, y }]
  },
  lineTo: (x: number, y: number) => {
    inked++
    line.push({ x, y })
  },
  stroke: () => {
    inks.push(pen.strokeStyle)
    lines.push(line)
  },
  setTransform: () => {},
  fillRect: (x: number, y: number) => {
    picture.push({ x: Math.round((x - 1) / CELL), y: Math.round((y - 1) / CELL) })
    paints.push(pen.fillStyle)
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

/**
 * A list for a clock, and a cancel that takes things off it.
 *
 * ⚠️ ONE CLOCK FOR THE TOYS AND THE TESTS. The toys ask the time as they are drawn, and this file
 * read the real one once, a moment before: whatever really passed in between was taken off the
 * frames a test plays. With the machine away for a third of a second there, three tests here said
 * the snake had not moved (tried by making it wait, 25 Dec 2026).
 */
function listClock() {
  queue = []
  lastId = 0
  clock = 10_000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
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
  inked = 0
  paints = []
  dots = []
  inks = []
  lines = []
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
/** where one square of the board is on the page */
const at = (x: number, y: number) => ({
  clientX: BOARD.left + (x + 0.5) * CELL,
  clientY: BOARD.top + (y + 0.5) * CELL,
  pointerId: 1,
})
/** a finger landing on one square: what the browser says before it knows a tap from a scroll */
const touch = (x: number, y: number) => fireEvent.pointerDown(board(), at(x, y))
/**
 * A tap that is a tap: down, up, and the click the browser makes of the two.
 *
 * ⚠️ ALL THREE, as landing.live.test.tsx sends for the bubbles. This used to be the pointerdown
 * alone, and a test that sends only that cannot tell a board that waits for the tap from one
 * that moves a square for every thumb that starts a scroll on it.
 */
const tap = (x: number, y: number) => {
  touch(x, y)
  fireEvent.pointerUp(board(), at(x, y))
  fireEvent.click(board(), at(x, y))
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
  /* the site's own motion switch, which two tests below turn on */
  document.documentElement.removeAttribute('data-motion')
  /* and the page's ground, which the tests about paint set */
  document.documentElement.style.removeProperty('--bg')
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

  /* ⚠️ THE THREE BELOW ARE THE OTHER HALF OF EVERY RULE FURTHER DOWN. "One square for one press"
     is a rule for a board with no clock. Nothing pressed or touched this one, so the same rule
     could have been applied to everybody (a square for each press on top of the loop's own) and
     every test in this file stayed green. Up, not down: the wall is three squares below. */
  it('turns for an arrow key and leaves the moving to the clock: nothing jumps at the press', () => {
    browser()
    render(<HomeSnake />)
    const before = pictures
    press('ArrowUp')
    expect(head()).toEqual(START)
    expect(pictures).toBe(before)
    frames(0.5)
    expect(head().x).toBe(START.x)
    expect(head().y).toBeLessThan(START.y)
  })

  it('turns for a key that is being held as well: with a clock, a repeat is only a turn', () => {
    browser()
    render(<HomeSnake />)
    press('ArrowUp', { repeat: true })
    frames(0.5)
    expect(head().x).toBe(START.x)
    expect(head().y).toBeLessThan(START.y)
  })

  it('turns at the touch, without waiting for the finger to lift', () => {
    browser()
    render(<HomeSnake />)
    touch(4, 1)
    frames(0.5)
    expect(head().x).toBe(START.x)
    expect(head().y).toBeLessThan(START.y)
  })

  it('and the click that ends that tap is not a second turn', () => {
    browser()
    render(<HomeSnake />)
    /* up and to the right by the same distance, and up is the turn it takes */
    touch(8, 1)
    frames(0.4)
    const climbing = head()
    expect(climbing.x).toBe(START.x)
    expect(climbing.y).toBeLessThan(START.y)
    /* the finger lifts where it landed. By now that square is further across than it is up, so
       a board that also steered on the click would turn right here */
    fireEvent.pointerUp(board(), at(8, 1))
    fireEvent.click(board(), at(8, 1))
    frames(0.14)
    expect(head().x).toBe(START.x)
    expect(head().y).toBeLessThan(climbing.y)
  })

  it.each([
    ['the right button', { button: 2 }],
    ['the main one with Ctrl held, which is a right click on a Mac', { ctrlKey: true }],
  ])('keeps going where it was going for %s, which is the browser’s', (_what, more) => {
    browser()
    render(<HomeSnake />)
    fireEvent.pointerDown(board(), { ...at(4, 1), ...more })
    frames(0.5)
    expect(head().y).toBe(START.y)
    expect(head().x).toBeGreaterThan(START.x)
  })

  it('cannot be folded back onto itself by two turns inside one square', () => {
    browser()
    render(<HomeSnake />)
    frames(0.5)
    const was = head()
    /* walked off its first square, so "started over" and "did not move" are different squares */
    expect(was.y).toBe(START.y)
    expect(was.x).toBeGreaterThan(START.x)
    /* ⚠️ UP, THEN LEFT, BEFORE THE CLOCK HAS MOVED IT. Heading right, each is a fair turn from
       the one before, and together they point the head at its own neck. That is how anybody
       turns a snake round, and the board used to start over under them for it. */
    press('ArrowUp')
    press('ArrowLeft')
    frames(0.14)
    /* it went up from where it was. Started over, it would be back at the left on its own row */
    expect(head().x).toBe(was.x)
    expect(head().y).toBeLessThan(was.y)
    expect(picture.length).toBe(3)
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

  it('turns round in two presses, a square each: what is "straight back" follows the head', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    press('ArrowUp')
    expect(head()).toEqual({ x: 4, y: 4 })
    /* left was straight back a press ago. It is a fair turn now that the head is going up */
    press('ArrowLeft')
    expect(head()).toEqual({ x: 3, y: 4 })
    /* and right is the one refused now, where it was the way the snake was going */
    press('ArrowRight')
    expect(head()).toEqual({ x: 3, y: 4 })
    press('ArrowDown')
    expect(head()).toEqual({ x: 3, y: 5 })
    expect(picture.length).toBe(3)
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

  it('waits for the tap to be a tap: a finger that lands and scrolls away moves nothing', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    const before = pictures
    /* the board is a band the whole width of a phone, and a thumb crosses it on the way down the
       page. The browser says "pointerdown" for that before it knows it is a scroll, and takes
       it back with a cancel; no click ever follows. */
    touch(4, 1)
    fireEvent.pointerMove(board(), at(4, 3))
    fireEvent.pointerCancel(board(), at(4, 3))
    expect(head()).toEqual(START)
    expect(pictures).toBe(before)
    /* nor for the right button, or for the end of a drag that began somewhere else: each of them
       comes up over the board, and no click follows */
    fireEvent.pointerDown(board(), { ...at(4, 1), button: 2 })
    fireEvent.pointerUp(board(), { ...at(4, 1), button: 2 })
    fireEvent.contextMenu(board(), at(4, 1))
    fireEvent.pointerUp(board(), at(4, 1))
    expect(head()).toEqual(START)
    expect(pictures).toBe(before)
  })

  it('measures a tap from where its squares start, on a board with a strip left over', () => {
    /* 490 wide is still 24 squares of 20, centred, so the squares start 5px in. The head's
       middle is then 95px across the board and 110px down it. This tap is at 113 and 90: 18px
       to the right of the head and 20px above it, so up is further and up is the turn. Read
       without the 5px it is 23 to the right, and the snake would go across instead. */
    browser({ reduced: true, at: { ...BOARD, width: 490 } })
    render(<HomeSnake />)
    const there = { clientX: BOARD.left + 113, clientY: BOARD.top + 90, pointerId: 1 }
    fireEvent.pointerDown(board(), there)
    fireEvent.pointerUp(board(), there)
    fireEvent.click(board(), there)
    expect(head()).toEqual({ x: 4, y: 4 })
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

  it('does nothing for a press that would turn it back on itself, and keeps the key all the same', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    const heard = vi.fn()
    document.body.addEventListener('keydown', heard)
    const before = pictures
    /* refused as a move and still the board's key: left and right are the two the page changes
       rooms on, so a refused one that got through would leave the page */
    expect(press('ArrowLeft')).toBe(false)
    expect(heard).not.toHaveBeenCalled()
    expect(head()).toEqual(START)
    expect(pictures).toBe(before)
    document.body.removeEventListener('keydown', heard)
  })

  it.each(['altKey', 'ctrlKey', 'metaKey'] as const)(
    'leaves the browser its own shortcuts: an arrow with %s held is not the board’s',
    (held) => {
      browser({ reduced: true })
      render(<HomeSnake />)
      const heard = vi.fn()
      document.body.addEventListener('keydown', heard)
      const before = pictures
      /* `true` is "nobody called preventDefault": Alt+Left is Back, Cmd+Up is the top of the page */
      expect(press('ArrowDown', { [held]: true })).toBe(true)
      expect(heard).toHaveBeenCalledTimes(1)
      expect(head()).toEqual(START)
      expect(pictures).toBe(before)
      document.body.removeEventListener('keydown', heard)
    },
  )

  it('starts over when it is walked into the wall', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    for (let n = 0; n < 5; n++) press('ArrowUp')
    expect(head()).toEqual({ x: 4, y: 0 })
    press('ArrowUp')
    expect(head()).toEqual(START)
    /* and it is a new game, heading right: down was straight back for the one that just ended */
    press('ArrowDown')
    expect(head()).toEqual({ x: 4, y: 6 })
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

  it('is drawn again where it was when its box changes size, with no clock to do it', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    expect(resized).not.toBeNull()
    /* walked off its first square, so "drawn again" and "started over" are different pictures */
    press('ArrowDown')
    const before = pictures
    /* a little wider and still 24 squares across: the same game, where it was */
    box = { ...BOARD, width: 490 }
    act(() => resized?.())
    expect(pictures).toBeGreaterThan(before)
    expect(head()).toEqual({ x: 4, y: 6 })
    expect(picture.length).toBe(3)
  })

  it('and starts over, drawn, when the new size has a different number of squares across', () => {
    browser({ reduced: true })
    render(<HomeSnake />)
    press('ArrowDown')
    const before = pictures
    /* 18 squares across: a snake or an apple could be past the new edge, so it is a new game */
    box = { ...BOARD, width: 360 }
    act(() => resized?.())
    expect(pictures).toBeGreaterThan(before)
    expect(head()).toEqual(START)
    expect(picture.length).toBe(3)
  })
})

describe.each([
  ['with motion allowed', false],
  ['under less motion', true],
])('the board and the keyboard, %s', (_name, reduced) => {
  it('is a stop on the way through with Tab: its name tells people to press an arrow key', () => {
    browser({ reduced })
    render(<HomeSnake />)
    expect(board().tabIndex).toBe(0)
    expect(board().getAttribute('aria-label')).toMatch(/arrow key/)
  })

  it('takes the keyboard when it is pressed, and leaves the page where it is', () => {
    /* ⚠️ FOCUS BRINGS WHAT IT LANDS ON INTO VIEW, unless it is asked not to. A finger that came down
       on a board half off the screen, which is how a good many scrolls start, had the page jump
       up to 86px under it (Chrome and Safari's engine, 25 Dec 2026). */
    browser({ reduced })
    const focused = vi.spyOn(HTMLElement.prototype, 'focus')
    render(<HomeSnake />)
    tap(4, 1)
    expect(document.activeElement).toBe(board())
    expect(focused).toHaveBeenCalledTimes(1)
    expect(focused.mock.calls[0][0]).toEqual({ preventScroll: true })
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

  it('and it plays itself again from there once motion is allowed', () => {
    const asked = browser()
    render(<HomeSnake />)
    /* a second of playing first, so "on from where it stopped" and "a new game" are not the
       same square */
    frames(1)
    act(() => setMotionReduced(true))
    const calls = asked.mock.calls.length
    const where = head()
    expect(where.x).toBeGreaterThan(START.x + 5)
    act(() => setMotionReduced(false))
    expect(asked.mock.calls.length).toBeGreaterThan(calls)
    frames(0.3)
    /* further along the same row: a new game would be back near the left edge */
    expect(head().y).toBe(where.y)
    expect(head().x).toBeGreaterThan(where.x)
    expect(board().getAttribute('aria-label')).toContain('playing itself')
  })
})

describe('the scratch pad beside it, which draws by itself too', () => {
  /* ⚠️ THE PAD ASKED ONCE, AND KEPT THE ANSWER. Loaded with less motion already asked for it was
     still, and has been since it was written. Asked for with the page open, it went on drawing
     lines of its own for as long as it stayed in view, beside a snake that had just stopped: the
     frame already asked for belonged to the old answer, and asks for itself again by name. */
  it('draws by itself when left alone with motion allowed, or the next two are about nothing', () => {
    browser()
    render(<HomeScribble />)
    frames(3)
    expect(inked).toBeGreaterThan(10)
  })

  it('stops drawing for itself when less motion is asked for, lets its ink fade and comes to rest', () => {
    const asked = browser()
    render(<HomeScribble />)
    frames(3)
    const then = inked
    expect(then).toBeGreaterThan(10)
    act(() => setMotionReduced(true))
    frames(1)
    /* not a point more: what is on the pad is left to fade, as ink always does */
    expect(inked).toBeLessThanOrEqual(then)
    /* seven seconds is how long ink takes to go */
    frames(8)
    expect(inked).toBe(0)
    const calls = asked.mock.calls.length
    frames(3)
    expect(asked.mock.calls.length).toBe(calls)
    expect(queue.length).toBe(0)
  })

  it('and draws for itself again once motion is allowed, without being scrolled away first', () => {
    browser()
    /* the site's own switch, already on when the page comes up */
    setMotionReduced(true)
    render(<HomeScribble />)
    frames(3)
    expect(inked).toBe(0)
    act(() => setMotionReduced(false))
    frames(3)
    expect(inked).toBeGreaterThan(10)
  })
})

describe('the scratch pad under a hand', () => {
  /* ⚠️ THERE WAS ONE YES OR NO FOR THE WHOLE PAD, and every movement went on the end of the newest
     line, whoever made it. Two fingers drew bars back and forth between them, right across the
     middle where neither had been, and lifting one stopped the other (two touches in Chrome,
     25 Dec 2026). A child uses two hands, and a palm on the glass is a second finger.

     Under less motion, so that nothing on the pad is the pad's own. */
  const pad = () => document.querySelector('canvas.hag-pad') as HTMLCanvasElement
  /** a finger on the pad, `x` and `y` in from its own corner */
  const finger = (
    what: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel' | 'lostPointerCapture',
    id: number,
    x: number,
    y: number,
    more: PointerEventInit = {},
  ) =>
    fireEvent[what](pad(), {
      pointerId: id,
      clientX: BOARD.left + x,
      clientY: BOARD.top + y,
      button: 0,
      buttons: what === 'pointerDown' || what === 'pointerMove' ? 1 : 0,
      ...more,
    })
  function paper() {
    browser({ reduced: true })
    render(<HomeScribble />)
    frames(0.1)
    expect(lines).toEqual([])
    expect(dots).toEqual([])
  }

  it('draws a line for each finger, where that finger went and nowhere else', () => {
    paper()
    finger('pointerDown', 1, 20, 10)
    finger('pointerDown', 2, 440, 10)
    for (let n = 1; n <= 10; n++) {
      finger('pointerMove', 1, 20, 10 + n * 10)
      finger('pointerMove', 2, 440, 10 + n * 10)
    }
    frames(0.05)
    expect(lines.length).toBe(2)
    expect(lines.map((l) => [...new Set(l.map((p) => p.x))])).toEqual([[20], [440]])
    expect(lines.map((l) => l.length)).toEqual([11, 11])
    /* and each in a colour of its own */
    expect(new Set(inks).size).toBe(2)
  })

  it.each(['pointerUp', 'pointerCancel', 'lostPointerCapture'] as const)(
    'and lifting one leaves the other drawing (%s)',
    (leaves) => {
      paper()
      finger('pointerDown', 1, 20, 10)
      finger('pointerDown', 2, 440, 10)
      finger('pointerMove', 1, 20, 60)
      finger('pointerMove', 2, 440, 60)
      finger(leaves, 1, 20, 60)
      /* one that has left draws nothing more, and the one that is there goes on */
      finger('pointerMove', 1, 20, 90)
      finger('pointerMove', 2, 440, 90)
      frames(0.05)
      expect(lines.map((l) => l.map((p) => p.y))).toEqual([
        [10, 60],
        [10, 60, 90],
      ])
    },
  )

  it('keeps a line for as long as the finger is on it, and lets it go once it is off', () => {
    paper()
    finger('pointerDown', 1, 20, 10)
    finger('pointerMove', 1, 60, 40)
    /* ink takes seven seconds to go, and this finger rests for nine */
    frames(9)
    expect(lines.length).toBe(1)
    finger('pointerMove', 1, 100, 70)
    frames(0.05)
    /* the same line, gone on with: not a new one, and not on the end of another */
    expect(lines.map((l) => l.map((p) => p.x))).toEqual([[20, 60, 100]])
    finger('pointerUp', 1, 100, 70)
    frames(1)
    expect(lines.length).toBe(1)
    frames(8)
    expect(lines).toEqual([])
    expect(queue.length).toBe(0)
  })

  it('and it goes from when the finger left, not from when it last moved', () => {
    paper()
    finger('pointerDown', 1, 20, 10)
    finger('pointerMove', 1, 60, 40)
    frames(9)
    finger('pointerUp', 1, 60, 40)
    /* a line last touched nine seconds ago would be gone by the next picture */
    frames(3)
    expect(lines.length).toBe(1)
    frames(5)
    expect(lines).toEqual([])
  })

  it('leaves the pad to the hand that is on it, and for a while after', () => {
    /* motion allowed, so left alone it would be drawing: see the first test about the pad */
    browser()
    render(<HomeScribble />)
    frames(0.1)
    finger('pointerDown', 1, 20, 10)
    finger('pointerMove', 1, 60, 40)
    frames(9)
    expect(lines.map((l) => l.map((p) => p.x))).toEqual([[20, 60]])
    finger('pointerUp', 1, 60, 40)
    frames(5)
    expect(lines.map((l) => l.map((p) => p.x))).toEqual([[20, 60]])
    /* and then it is the pad's again */
    frames(3)
    expect(inked).toBeGreaterThan(10)
  })

  it('lets go of a line whose finger left without a word, once another is the first on the glass', () => {
    paper()
    const first = { isPrimary: true, pointerType: 'touch' }
    finger('pointerDown', 5, 20, 10, first)
    finger('pointerMove', 5, 20, 60)
    /* as far as anybody knows it is resting there, so it does not fade */
    frames(9)
    expect(lines.map((l) => l[0].x)).toEqual([20])
    finger('pointerDown', 6, 440, 10, first)
    finger('pointerMove', 6, 440, 60)
    finger('pointerUp', 6, 440, 60)
    frames(0.05)
    expect(lines.map((l) => l[0].x)).toEqual([440])
    /* and the pad comes to rest, which it never did with that line on it */
    frames(9)
    expect(lines).toEqual([])
    expect(queue.length).toBe(0)
  })

  it('and keeps the line of a pen when a hand comes to rest beside it', () => {
    /* a browser calls each of them the first of its kind, so the hand is a first as well, and the
       pen's line ended where it had got to */
    paper()
    finger('pointerDown', 5, 20, 10, { isPrimary: true, pointerType: 'pen' })
    finger('pointerMove', 5, 20, 40)
    finger('pointerDown', 6, 440, 90, { isPrimary: true, pointerType: 'touch' })
    finger('pointerMove', 5, 20, 90)
    frames(0.05)
    expect(lines.map((l) => l.map((p) => p.y))).toEqual([[10, 40, 90]])
    /* nor does it fade while the pen is down, and it does once the pen is up */
    frames(9)
    expect(lines.length).toBe(1)
    finger('pointerUp', 5, 20, 90)
    finger('pointerUp', 6, 440, 90)
    frames(9)
    expect(lines).toEqual([])
  })

  it('and draws nothing behind a mouse that is moving with nothing pressed', () => {
    paper()
    finger('pointerDown', 1, 20, 10)
    finger('pointerMove', 1, 20, 60)
    finger('pointerMove', 1, 200, 60, { buttons: 0 })
    finger('pointerMove', 1, 300, 60, { buttons: 0 })
    frames(0.05)
    expect(lines.map((l) => l.map((p) => p.x))).toEqual([[20, 20]])
    /* it has let go, so the line fades like any other */
    frames(9)
    expect(queue.length).toBe(0)
  })

  it('makes room by dropping a line nobody is holding, and never one somebody is', () => {
    paper()
    /* one drawn and left, one under a resting finger, and a third that never stops */
    finger('pointerDown', 1, 20, 10)
    finger('pointerMove', 1, 20, 90)
    finger('pointerUp', 1, 20, 90)
    finger('pointerDown', 2, 440, 10)
    finger('pointerMove', 2, 440, 90)
    finger('pointerDown', 3, 200, 10)
    frames(0.05)
    expect(lines.map((l) => l[0].x)).toEqual([20, 440])
    /* the pad keeps 1500 points, so that a long session is not a slower and slower one */
    for (let n = 0; n < 1600; n++) finger('pointerMove', 3, 200, 10 + (n % 100))
    frames(0.05)
    expect(lines.map((l) => l[0].x)).toEqual([440, 200])
    finger('pointerMove', 2, 440, 120)
    frames(0.05)
    expect(lines[0].map((p) => p.y)).toEqual([10, 90, 120])
  })

  it.each([
    ['the right button', { button: 2 }],
    ['the main one with Ctrl held, which is a right click on a Mac', { ctrlKey: true }],
  ])('draws nothing for %s, or for the mouse that moves on after it', (_what, more) => {
    /* on a Mac and on Linux the menu opens on the way down and the page is never told it came up,
       so the pen went on drawing behind a mouse with nothing pressed */
    paper()
    finger('pointerDown', 1, 20, 10, more)
    finger('pointerMove', 1, 200, 80)
    frames(0.1)
    expect(lines).toEqual([])
    expect(dots).toEqual([])
    /* and the pad still says what it is for: nothing has been drawn on it */
    expect(document.querySelector('.hag-pad-hint')).not.toBeNull()
    finger('pointerDown', 1, 20, 10)
    finger('pointerMove', 1, 200, 80)
    frames(0.1)
    expect(lines.length).toBe(1)
    expect(document.querySelector('.hag-pad-hint')).toBeNull()
  })
})

describe('what the two are painted with, on the page they are on', () => {
  /* ⚠️ BOTH WERE PAINTED FOR A DARK PAGE AND FOR NO OTHER. On the light one, which a first visit
     from a browser set to light gets, the pad's yellow was the colour of the pad and the snake's
     head was its faintest square (toyInk.ts has the figures; landing.contrast.test.tsx works out
     which paints read on which ground). What is asked here is the other half: that each toy uses
     the set for the page it is ON, and takes up the other when the page changes.

     The page's ground is the theme's `--bg`, written on <html> the way a palette somebody made
     is. The colours are the light, dark and alt themes' own, value for value. */
  const WHITE = '#ffffff'
  const DARK = '#08080f'
  const ALT = '#0a0a12'
  const ground = (bg: string) => document.documentElement.style.setProperty('--bg', bg)
  /** let whoever is watching the page hear that it changed */
  const heard = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))))
  const pad = () => document.querySelector('canvas.hag-pad') as HTMLCanvasElement
  const everyHue = (light: boolean) => Array.from({ length: 360 }, (_, hue) => padInk(hue, light))

  it('are two different sets, or nothing below could tell them apart', () => {
    expect(SNAKE_ON_LIGHT.head).not.toBe(SNAKE_ON_DARK.head)
    expect(SNAKE_ON_LIGHT.body).not.toBe(SNAKE_ON_DARK.body)
    expect(everyHue(true).filter((ink) => everyHue(false).includes(ink))).toEqual([])
  })

  it('paints the snake as it always was on a dark page, and on a page that says nothing', () => {
    browser({ reduced: true })
    const { unmount } = render(<HomeSnake />)
    expect(paints).toEqual([SNAKE_ON_DARK.head, SNAKE_ON_DARK.body, SNAKE_ON_DARK.body])
    expect(dots).toEqual([SNAKE_ON_DARK.apple])
    unmount()
    ground(DARK)
    render(<HomeSnake />)
    expect(paints).toEqual([SNAKE_ON_DARK.head, SNAKE_ON_DARK.body, SNAKE_ON_DARK.body])
  })

  it('and in the darker set on a light page, from its first picture', () => {
    browser({ reduced: true })
    ground(WHITE)
    render(<HomeSnake />)
    expect(paints).toEqual([SNAKE_ON_LIGHT.head, SNAKE_ON_LIGHT.body, SNAKE_ON_LIGHT.body])
    expect(dots).toEqual([SNAKE_ON_LIGHT.apple])
  })

  it('paints it again when the theme changes, where it was, with no clock to do it', async () => {
    browser({ reduced: true })
    ground(DARK)
    render(<HomeSnake />)
    board().focus()
    press('ArrowUp')
    const was = head()
    expect(was).toEqual({ x: START.x, y: START.y - 1 })
    const drawn = pictures
    ground(WHITE)
    await heard()
    expect(paints).toEqual([SNAKE_ON_LIGHT.head, SNAKE_ON_LIGHT.body, SNAKE_ON_LIGHT.body])
    /* one new picture of the same game: nothing moved and nothing started over */
    expect(pictures).toBe(drawn + 1)
    expect(head()).toEqual(was)
    ground(DARK)
    await heard()
    expect(paints[0]).toBe(SNAKE_ON_DARK.head)
    expect(pictures).toBe(drawn + 2)
  })

  it('hears a theme change by its name as well, which is how the three built-in ones arrive', async () => {
    /* the app writes `data-theme` on <html>, and the sheet turns the name into colours */
    const sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent = `[data-theme='dark'] { --bg: ${DARK}; } [data-theme='light'] { --bg: ${WHITE}; }`
    try {
      browser({ reduced: true })
      document.documentElement.setAttribute('data-theme', 'dark')
      render(<HomeSnake />)
      expect(paints[0]).toBe(SNAKE_ON_DARK.head)
      document.documentElement.setAttribute('data-theme', 'light')
      await heard()
      expect(paints[0]).toBe(SNAKE_ON_LIGHT.head)
    } finally {
      sheet.remove()
      document.documentElement.removeAttribute('data-theme')
    }
  })

  it('and not for a change that leaves the page on the same side, or once it has gone', async () => {
    browser({ reduced: true })
    ground(DARK)
    const { unmount } = render(<HomeSnake />)
    const drawn = pictures
    /* dark to alt: another theme, and the same paints */
    ground(ALT)
    await heard()
    expect(pictures).toBe(drawn)
    unmount()
    ground(WHITE)
    await heard()
    expect(pictures).toBe(drawn)
  })

  it('stops listening for the page when it goes: one listener each while up, none after', () => {
    /* ⚠️ COUNTED, BECAUSE NOTHING ELSE SHOWS IT. A toy that has gone has no canvas, so a listener
       left behind paints nothing and every other case here passes with it (found by planting
       exactly that, 24 Dec 2026). It would still be called on every theme change for as long as
       the tab is open, holding the toy it belonged to. */
    const Real = MutationObserver
    let listening = 0
    vi.stubGlobal(
      'MutationObserver',
      class extends Real {
        observe(...how: Parameters<MutationObserver['observe']>) {
          listening++
          super.observe(...how)
        }
        disconnect() {
          listening--
          super.disconnect()
        }
      },
    )
    browser({ reduced: true })
    const snake = render(<HomeSnake />)
    expect(listening).toBe(1)
    const pad = render(<HomeScribble />)
    expect(listening).toBe(2)
    /* and the bars under the hero's keys, which take the theme's colour the same way */
    const bars = render(<HomeViz />)
    expect(listening).toBe(3)
    snake.unmount()
    expect(listening).toBe(2)
    pad.unmount()
    expect(listening).toBe(1)
    bars.unmount()
    expect(listening).toBe(0)
  })

  it('inks the pad for the page it is on, and ink already down changes with the page', async () => {
    browser()
    ground(WHITE)
    render(<HomeScribble />)
    frames(3)
    expect(inks.length).toBeGreaterThan(0)
    expect(inks.filter((ink) => !everyHue(true).includes(ink))).toEqual([])
    /* the line it is part-way through keeps its hue and takes the other page's mix */
    ground(DARK)
    await heard()
    frames(0.1)
    expect(inks.length).toBeGreaterThan(0)
    expect(inks.filter((ink) => !everyHue(false).includes(ink))).toEqual([])
  })

  it('and a dot from one careful tap is inked the same way', () => {
    browser({ reduced: true })
    ground(WHITE)
    render(<HomeScribble />)
    frames(0.1)
    fireEvent.pointerDown(pad(), {
      clientX: BOARD.left + 40,
      clientY: BOARD.top + 40,
      pointerId: 1,
    })
    fireEvent.pointerUp(pad(), { clientX: BOARD.left + 40, clientY: BOARD.top + 40, pointerId: 1 })
    frames(0.1)
    expect(dots.length).toBe(1)
    expect(everyHue(true)).toContain(dots[0])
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

/**
 * The whole front door, every canvas drawable and everything on screen.
 *
 * ⚠️ AND EVERY BOX WITH A SIZE, which happy-dom does not give one. The hero's strings take theirs
 * from the band they lie in and neither draw nor run without it, so until 25 Dec 2026 "the whole
 * front door" below was the front door without its strings (landing.hero.test.tsx is about them).
 *
 * ⚠️ AND NOBODY RENDERS IT AGAIN. The app does when the answer about motion changes, and this used
 * to borrow the app's two lines for it, because the strings asked only as they were rendered. In
 * canvas mode the app keeps each window's contents as they were made, so that was one page of the
 * two people have. Everything here hears the change for itself now, or is inside something that
 * does.
 */
function page({ reduced = false } = {}) {
  vi.stubGlobal('matchMedia', answers(reduced))
  vi.stubGlobal('requestIdleCallback', (run: () => void) => {
    run()
    return 0
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(anything as never)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(BOARD))
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(BOARD.width)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(BOARD.height)
  const asked = listClock()
  const { container } = render(<EvanCook />)
  return { asked, text: () => (container.textContent ?? '').replace(/\s+/g, ' ') }
}

describe('the tiles whose words say their picture is moving', () => {
  /* the page as a visitor has it a second after it is up: its pictures fetched */
  beforeAll(picturesFetched)
  /** what a line says when its picture moves by itself */
  const MOVING = /cycling|playing itself/
  const movers = TRY_THESE.filter((t) => MOVING.test(t.line))
  const snake = TRY_THESE.find((t) => t.live === 'snake')

  it('are the snake and the profile page, each with a second thing to say', () => {
    /* ⚠️ BOTH, or this is about nothing. The snake got its second sentence with the fix, and
       "Four of the looks, cycling." went on being said over one look holding still. */
    expect(movers.map((t) => t.live).sort()).toEqual(['profile', 'snake'])
    for (const t of movers) {
      expect(t.lineStill, t.title).toBeTruthy()
      expect(t.lineStill, t.title).not.toMatch(MOVING)
    }
  })

  it('say what is true for each visitor, and nothing on the page says otherwise', () => {
    const moving = page()
    for (const t of movers) {
      expect(moving.text(), t.title).toContain(t.line)
      expect(moving.text(), t.title).not.toContain(t.lineStill)
    }
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    const still = page({ reduced: true })
    for (const t of movers) {
      expect(still.text(), t.title).toContain(t.lineStill)
      expect(still.text(), t.title).not.toContain(t.line)
    }
    expect(still.text()).not.toMatch(MOVING)
  })

  it('does not promise the arrow keys before the board has been tapped', () => {
    /* until the board has focus the arrow keys are the site's, and left and right change rooms */
    expect(snake?.lineStill).toContain('Once you have tapped it, the arrow keys work too.')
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

  it('and comes to rest when less motion is asked for with the page open', () => {
    const { asked } = page()
    /* long enough for the scratch pad to have started a line of its own */
    frames(3)
    act(() => setMotionReduced(true))
    /* ink takes seven seconds to fade, and nothing on the page is slower to settle */
    frames(10)
    const calls = asked.mock.calls.length
    frames(3)
    expect(asked.mock.calls.length).toBe(calls)
    expect(queue.length).toBe(0)
  })
})
