// @vitest-environment happy-dom
/**
 * The two things on the front door a visitor can play with, driven the way a visitor drives them:
 * a press on a button, a finger on the sky, a keyboard that only has Tab and Enter, and a browser
 * that has been asked for less motion.
 *
 * ⚠️ HAPPY-DOM PAINTS NOTHING, so no pixel is read here. What is asked is what a person could
 * check without looking at the canvas: what a button says and whether it says it is pressed, what
 * the picture's label says, the number under the sky, and whether a clock was ever started.
 * That the bubbles look like bubbles and the wing really vanishes was looked at in the Browser
 * pane (docs/2026-12-22-landing-front-door.md).
 *
 * ⚠️ THE CLOCK IS THIS FILE'S. `requestAnimationFrame` is replaced by a list, and `frames()` runs
 * what is on it with a time of its own — so "a second later" is sixty calls, not a wait.
 *
 * ⚠️ AND A CREATURE IS DRAWN AT ONCE HERE. On the page a minion waits for an idle moment before
 * it is measured and painted (inTurn.ts; landing.boot.test.tsx holds that order). This file is
 * about what the toys do once they are there, so its browser is always idle: the moment is now.
 * It has to be every test's, not only the ones that paint — the queue is one list for the page,
 * and a test that left it waiting on a real timer would leave the next test's creature waiting
 * behind it.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { POP_TIME } from '../gpu/bubbles'
import { EvanCook } from '../sections/EvanCook'
import { setMotionReduced } from '../ui/motion'
import { picturesFetched } from './__fixtures__/pictures'
import { COMPANY, MOST, SKY_BUBBLES, TAKEN_BACK } from './bubbleToy'
import { HomeBubbles } from './HomeBubbles'
import { MinionParts } from './MinionParts'
import { LAB, LOOP } from './showcase'

/**
 * A 2D context that accepts anything. Two things it answers properly, because the page does sums
 * with them: a number where one is wanted (a transform's `a` is multiplied), and real pixels for
 * `createImageData`, which a bubble's picture is written into a hundred thousand bytes at a time.
 */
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
  set: (_t, key, value) => {
    /* the one thing kept: how opaque each stroke was painted, which is how a layer is hidden */
    if (key === 'globalAlpha') alphas.push(value as number)
    return true
  },
  apply: () => anything,
})
/** every `globalAlpha` the page has set on a canvas since this was last emptied */
const alphas: number[] = []

/** the sky's box on the page: 300 by 160, at (20, 40) */
const SKY = { left: 20, top: 40, width: 300, height: 160 }
const rect = (top = SKY.top): DOMRect => ({
  x: SKY.left,
  y: top,
  left: SKY.left,
  top,
  right: SKY.left + SKY.width,
  bottom: top + SKY.height,
  width: SKY.width,
  height: SKY.height,
  toJSON: () => ({}),
})

let queue: { id: number; cb: FrameRequestCallback }[] = []
let lastId = 0
let clock = 0

/** a browser that can draw, measures the sky as SKY, and whose clock is `frames()` */
function browser({ reduced = false, top = SKY.top } = {}) {
  queue = []
  clock = performance.now()
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: reduced && /prefers-reduced-motion:\s*reduce/.test(q),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(anything as never)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(top))
  const asked = vi.fn((cb: FrameRequestCallback) => {
    queue.push({ id: ++lastId, cb })
    return lastId
  })
  vi.stubGlobal('requestAnimationFrame', asked)
  /* ⚠️ A CANCEL THAT CANCELS. A no-op here leaves every loop the page has torn down still
     running in the test, painting the drawing it was started with — which read as a rubbed-out
     wing that never came back, and was this file's fault rather than the page's. */
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queue = queue.filter((q) => q.id !== id)
  })
  return asked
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

const sky = () => document.querySelector('canvas.home-lab-sky') as HTMLCanvasElement
const inTheAir = () => Number(/(\d+) in the air/.exec(document.body.textContent ?? '')?.[1])
/** a point in the sky, given as a share of it, as the page's own coordinates */
const at = (fx: number, fy: number) => ({
  clientX: SKY.left + fx * SKY.width,
  clientY: SKY.top + fy * SKY.height,
  pointerId: 1,
})
const bubbles = () =>
  render(
    <HomeBubbles
      label={LAB.sky}
      emptyLabel={LAB.skyEmpty}
      tryIt={LAB.tryIt}
      tryStill={LAB.tryStill}
    />,
  )

/* the page as a visitor has it a second after it is up: its pictures fetched (the second before
   is landing.pictures.test.tsx's) */
beforeAll(picturesFetched)
beforeAll(() => {
  /* React's first root pays for a listener of its own; let it, before anything is counted */
  render(<span />)
  cleanup()
})
beforeEach(() => {
  vi.stubGlobal('requestIdleCallback', (run: () => void) => {
    run()
    return 0
  })
})
afterEach(() => {
  alphas.length = 0
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  /* the site's own motion switch, which one test below turns on */
  document.documentElement.removeAttribute('data-motion')
})

describe('the minion’s layers are switches', () => {
  const names = ['tail wags', 'wing flaps', 'ear twitches', 'eye blinks']

  it('offers the four parts whose motion can be seen, each saying it is drawn', () => {
    render(<MinionParts />)
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual(names)
    for (const b of buttons) expect(b.getAttribute('aria-pressed')).toBe('true')
  })

  it('rubs a part out when it is pressed, and says so on the picture', () => {
    render(<MinionParts />)
    const picture = () => document.querySelector('canvas')!.getAttribute('aria-label')
    expect(picture()).toBe('A sample minion: a small green creature with a pink wing')
    const wing = screen.getByRole('button', { name: 'wing flaps' })
    fireEvent.click(wing)
    expect(wing.getAttribute('aria-pressed')).toBe('false')
    expect(picture()).toBe('A sample minion with no wing')
    /* the others are as they were */
    expect(screen.getByRole('button', { name: 'tail wags' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  it('hands the painter that layer in invisible ink, and only then', () => {
    /* the label and the button are words about the picture; this is the picture. Every stroke is
       painted at its own opacity, so a hidden layer is the only thing painted at none. */
    browser()
    render(<MinionParts />)
    frames(0.1)
    expect(alphas.length).toBeGreaterThan(0)
    expect(alphas.filter((a) => a === 0).length).toBe(0)
    alphas.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'wing flaps' }))
    frames(0.1)
    expect(alphas.filter((a) => a === 0).length).toBeGreaterThan(0)
    alphas.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'wing flaps' }))
    frames(0.1)
    expect(alphas.length).toBeGreaterThan(0)
    expect(alphas.filter((a) => a === 0).length).toBe(0)
  })

  it('draws it back on the second press', () => {
    render(<MinionParts />)
    const wing = screen.getByRole('button', { name: 'wing flaps' })
    fireEvent.click(wing)
    fireEvent.click(wing)
    expect(wing.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('canvas')!.getAttribute('aria-label')).toBe(
      'A sample minion: a small green creature with a pink wing',
    )
  })

  it('names what is missing in the drawing’s order, however they were pressed', () => {
    render(<MinionParts />)
    fireEvent.click(screen.getByRole('button', { name: 'eye blinks' }))
    fireEvent.click(screen.getByRole('button', { name: 'tail wags' }))
    fireEvent.click(screen.getByRole('button', { name: 'wing flaps' }))
    expect(document.querySelector('canvas')!.getAttribute('aria-label')).toBe(
      'A sample minion with no tail, wing and eye',
    )
  })

  it('is worked by a keyboard with nothing added: real buttons, in the tab order', () => {
    render(<MinionParts />)
    for (const b of screen.getAllByRole('button')) {
      /* a <button> answers Enter and Space itself; a div with a click handler would not */
      expect(b.tagName).toBe('BUTTON')
      expect(b.getAttribute('type')).toBe('button')
      expect(b.hasAttribute('tabindex')).toBe(false)
      expect(b.hasAttribute('disabled')).toBe(false)
    }
    /* and the group says what pressing one does, for somebody who cannot see it happen */
    expect(screen.getByRole('group').getAttribute('aria-label')).toMatch(/rub it out/)
  })

  it('still switches under reduced motion: the picture changes, it just does not move', () => {
    const asked = browser({ reduced: true })
    render(<MinionParts />)
    fireEvent.click(screen.getByRole('button', { name: 'wing flaps' }))
    expect(document.querySelector('canvas')!.getAttribute('aria-label')).toBe(
      'A sample minion with no wing',
    )
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('the bubbles, with a finger', () => {
  it('start as the six the picture always had', () => {
    browser()
    bubbles()
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
  })

  it('blow a new one where open sky is pressed, and it stays once let go', () => {
    browser()
    bubbles()
    /* the bottom-right corner: none of the six reaches it */
    fireEvent.pointerDown(sky(), at(0.97, 0.92))
    frames(0.3)
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
    fireEvent.pointerUp(sky(), at(0.97, 0.92))
    frames(0.2)
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
  })

  it('pop the one that is pressed, once its burst has played', () => {
    browser()
    bubbles()
    const first = SKY_BUBBLES[0]
    fireEvent.pointerDown(sky(), at(first.x, first.y))
    fireEvent.pointerUp(sky(), at(first.x, first.y))
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length - 1)
  })

  it('take back the bubble a scrolling thumb started', () => {
    browser()
    bubbles()
    fireEvent.pointerDown(sky(), at(0.97, 0.92))
    frames(TAKEN_BACK / 2)
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
    /* the browser claims the touch for a scroll: the press ends with a cancel, not an up */
    fireEvent.pointerCancel(sky(), at(0.97, 0.6))
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
    /* and nothing is left on a finger nobody has: "Pop one" leaves a held bubble alone, so a
       stranded one would be the one still there after six presses */
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (let i = 0; i < SKY_BUBBLES.length; i++) fireEvent.click(pop)
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(0)
  })

  it('make whole again the bubble a scrolling thumb landed on', () => {
    browser()
    bubbles()
    const first = SKY_BUBBLES[0]
    fireEvent.pointerDown(sky(), at(first.x, first.y))
    frames(TAKEN_BACK / 2)
    /* it is bursting: the press was told to the sky before anybody knew it was a scroll */
    expect(inTheAir()).toBe(SKY_BUBBLES.length - 1)
    fireEvent.pointerCancel(sky(), at(first.x, first.y - 0.4))
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
  })

  it('keep a bubble that was being held, when the browser takes the touch away later', () => {
    browser()
    bubbles()
    fireEvent.pointerDown(sky(), at(0.97, 0.92))
    /* held for longer than a scroll takes to declare itself: this one was being played with */
    frames(TAKEN_BACK + 0.15)
    fireEvent.pointerCancel(sky(), at(0.97, 0.6))
    frames(0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
    /* and it was let go, not left on the finger: seven presses clear the sky */
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (let i = 0; i < SKY_BUBBLES.length + 1; i++) fireEvent.click(pop)
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(0)
  })

  it('leave a burst that has finished alone: a bubble does not come back from nowhere', () => {
    browser()
    bubbles()
    const first = SKY_BUBBLES[0]
    fireEvent.pointerDown(sky(), at(first.x, first.y))
    frames(POP_TIME + 0.1)
    fireEvent.pointerCancel(sky(), at(first.x, first.y - 0.4))
    frames(0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length - 1)
  })

  it('answer only the finger that started the press', () => {
    browser()
    bubbles()
    const one = (fx: number, fy: number) => ({ ...at(fx, fy), pointerId: 1 })
    const two = (fx: number, fy: number) => ({ ...at(fx, fy), pointerId: 2 })
    fireEvent.pointerDown(sky(), one(0.97, 0.92))
    frames(0.1)
    /* a second finger: the first one's bubble is let go, and a new one is on the second */
    fireEvent.pointerDown(sky(), two(0.03, 0.06))
    frames(0.1)
    /* the first finger wanders off across the sky and lifts. Neither is the second's business. */
    fireEvent.pointerMove(sky(), one(0.5, 0.95))
    fireEvent.pointerUp(sky(), one(0.5, 0.95))
    frames(0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 2)
    /* still held: "Pop one" leaves a bubble on a finger alone, so with every other one popped
       it is the one left */
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (let i = 0; i < SKY_BUBBLES.length + 2; i++) fireEvent.click(pop)
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(1)
    /* and still where the second finger put it, not where the first one went: once it is let
       go, a tap in that corner lands on it and bursts it — a tap on empty sky would blow another */
    fireEvent.pointerUp(sky(), two(0.03, 0.06))
    fireEvent.pointerDown(sky(), one(0.03, 0.06))
    fireEvent.pointerUp(sky(), one(0.03, 0.06))
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(0)
  })

  it('do one thing for one tap: the click that follows a press is not a second press', () => {
    browser()
    bubbles()
    /* a tap is three events to a browser. The first two blew a bubble and let it go; a click
       that pressed the sky again would land on that very bubble and burst it. */
    const spot = at(0.97, 0.92)
    fireEvent.pointerDown(sky(), spot)
    fireEvent.pointerUp(sky(), spot)
    fireEvent.click(sky(), spot)
    frames(0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
  })

  it.each([
    ['the right button', { button: 2 }],
    ['the middle one', { button: 1 }],
    ['the main one with Ctrl held, which is a right click on a Mac', { ctrlKey: true }],
  ])('are not played with %s: that press is the browser’s', (_what, press) => {
    browser()
    bubbles()
    const first = SKY_BUBBLES[0]
    fireEvent.pointerDown(sky(), { ...at(first.x, first.y), ...press })
    fireEvent.pointerUp(sky(), { ...at(first.x, first.y), ...press })
    fireEvent.pointerDown(sky(), { ...at(0.97, 0.92), ...press })
    fireEvent.pointerUp(sky(), { ...at(0.97, 0.92), ...press })
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
    /* the control: the same two presses with the main button burst one and blow one */
    fireEvent.pointerDown(sky(), { ...at(first.x, first.y), button: 0 })
    fireEvent.pointerUp(sky(), { ...at(first.x, first.y), button: 0 })
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length - 1)
  })

  it('let go of a bubble whose finger never lifted, when the next press comes', () => {
    browser()
    bubbles()
    /* a second finger, or a browser that refused the capture: a press with no up after it */
    fireEvent.pointerDown(sky(), at(0.97, 0.92))
    frames(0.1)
    fireEvent.pointerDown(sky(), at(0.03, 0.06))
    fireEvent.pointerUp(sky(), at(0.03, 0.06))
    frames(0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 2)
    /* "Pop one" leaves a held bubble alone, so a stranded one would be the one left over */
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (let i = 0; i < SKY_BUBBLES.length + 2; i++) fireEvent.click(pop)
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(0)
  })

  it('are never a blank box: a sky that has thinned out makes bubbles of its own', () => {
    browser()
    bubbles()
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (let i = 0; i < SKY_BUBBLES.length; i++) fireEvent.click(pop)
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(0)
    /* with nothing to pop the button says so, and keeps the focus somebody has on it: `disabled`
       would throw a keyboard off the button mid-press */
    expect(pop.getAttribute('aria-disabled')).toBe('true')
    expect(pop.hasAttribute('disabled')).toBe(false)
    /* and with nobody pressing anything, it fills back to its company and stops there */
    frames(12)
    expect(inTheAir()).toBe(COMPANY)
    frames(4)
    expect(inTheAir()).toBe(COMPANY)
  })
})

describe('the bubbles, with a keyboard', () => {
  it('have a button for each thing a finger can do', () => {
    browser()
    bubbles()
    const blow = screen.getByRole('button', { name: 'Blow a bubble' })
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (const b of [blow, pop]) {
      expect(b.tagName).toBe('BUTTON')
      expect(b.hasAttribute('tabindex')).toBe(false)
      /* never `disabled`: that would throw focus off the button somebody is holding Enter on */
      expect(b.hasAttribute('disabled')).toBe(false)
    }
    /* the sky itself is a picture: it takes no focus, so Tab does not stop on something silent */
    expect(sky().getAttribute('role')).toBe('img')
    expect(sky().hasAttribute('tabindex')).toBe(false)
  })

  it('say what a button did, for somebody who cannot see the sky', () => {
    browser()
    bubbles()
    const status = screen.getByRole('status')
    /* silent until a button is pressed. The count moves by itself — here because a bubble was
       popped with a finger — and a status that read each change out would never be quiet. */
    expect(status.textContent).toBe('')
    const first = SKY_BUBBLES[0]
    fireEvent.pointerDown(sky(), at(first.x, first.y))
    fireEvent.pointerUp(sky(), at(first.x, first.y))
    frames(POP_TIME + 0.1)
    const left = SKY_BUBBLES.length - 1
    expect(inTheAir()).toBe(left)
    expect(status.textContent).toBe('')
    const blow = screen.getByRole('button', { name: 'Blow a bubble' })
    const pop = screen.getByRole('button', { name: 'Pop one' })
    fireEvent.click(blow)
    expect(status.textContent).toBe(`Blew a bubble. ${left + 1} in the air.`)
    fireEvent.click(pop)
    expect(status.textContent).toBe(`Popped one. ${left} in the air.`)
    /* pressed again at once, while that one is still bursting: a bursting bubble is not in the
       air, and is not counted as if it were */
    fireEvent.click(blow)
    expect(status.textContent).toBe(`Blew a bubble. ${left + 1} in the air.`)
    for (let i = 0; i < left + 1; i++) fireEvent.click(pop)
    expect(status.textContent).toBe('Popped one. 0 in the air.')
    fireEvent.click(pop)
    expect(status.textContent).toBe('Nothing to pop.')
  })

  it('blow one and pop one', () => {
    browser()
    bubbles()
    fireEvent.click(screen.getByRole('button', { name: 'Blow a bubble' }))
    frames(0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
    fireEvent.click(screen.getByRole('button', { name: 'Pop one' }))
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
  })

  it('show the pop on a sky that had been left alone, before the sky fills back up', () => {
    browser()
    bubbles()
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (let i = 0; i < SKY_BUBBLES.length; i++) fireEvent.click(pop)
    /* left alone, the sky fills to its company and sits there: quiet for longer than it waits
       before making a bubble of its own */
    frames(12)
    expect(inTheAir()).toBe(COMPANY)
    frames(4)
    expect(inTheAir()).toBe(COMPANY)
    /* now one press. The sky is under its company and has been quiet, so without the press
       counting as company the sky blew one back the very next frame, and the number under it
       never moved: the button looked as if it did nothing. */
    fireEvent.click(pop)
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(COMPANY - 1)
    /* and it does still fill back, a moment later */
    frames(3)
    expect(inTheAir()).toBe(COMPANY)
  })

  it('stop calling the picture soap bubbles once there are none', () => {
    browser()
    bubbles()
    expect(sky().getAttribute('aria-label')).toBe(LAB.sky)
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (let i = 0; i < SKY_BUBBLES.length; i++) fireEvent.click(pop)
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(0)
    /* beside "0 in the air", a picture still labelled soap bubbles is describing another sky */
    expect(sky().getAttribute('aria-label')).toBe(LAB.skyEmpty)
    expect(LAB.skyEmpty).not.toMatch(/soap/i)
    expect(LAB.skyEmpty).not.toBe(LAB.sky)
    fireEvent.click(screen.getByRole('button', { name: 'Blow a bubble' }))
    frames(0.1)
    expect(sky().getAttribute('aria-label')).toBe(LAB.sky)
  })

  it('say the same thing twice when the same thing happens twice', () => {
    browser()
    bubbles()
    const status = screen.getByRole('status')
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (let i = 0; i < SKY_BUBBLES.length; i++) fireEvent.click(pop)
    fireEvent.click(pop)
    expect(status.textContent).toBe('Nothing to pop.')
    /* a screen reader announces a CHANGE. The same words written over themselves are no change,
       so each announcement is a new element even when it reads the same. */
    const first = status.firstElementChild
    expect(first).not.toBeNull()
    fireEvent.click(pop)
    expect(status.textContent).toBe('Nothing to pop.')
    expect(status.firstElementChild).not.toBe(first)
    /* and there is only ever the one, or the whole history would be read out */
    expect(status.childElementCount).toBe(1)
  })
})

describe('the bubbles, for a visitor who asked for less motion', () => {
  /**
   * A tap, as a browser reports one: the press, the lift, and then the click.
   * ⚠️ ALL THREE, because that is what arrives. A test that sent only the click would pass a
   * sky that acted on the press as well and so did everything twice — set a bubble down on the
   * press and burst that same bubble on the click, which to a visitor is a sky that ignores them.
   */
  const tap = (spot: ReturnType<typeof at>) => {
    fireEvent.pointerDown(sky(), spot)
    fireEvent.pointerUp(sky(), spot)
    fireEvent.click(sky(), spot)
  }

  it('start no clock at all', () => {
    const asked = browser({ reduced: true })
    bubbles()
    expect(asked).not.toHaveBeenCalled()
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
  })

  it('still work, at once: a tap sets one down and a tap on one takes it away', () => {
    const asked = browser({ reduced: true })
    bubbles()
    tap(at(0.97, 0.92))
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
    const first = SKY_BUBBLES[0]
    tap(at(first.x, first.y))
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
    fireEvent.click(screen.getByRole('button', { name: 'Blow a bubble' }))
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
    fireEvent.click(screen.getByRole('button', { name: 'Pop one' }))
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
    /* and none of it by starting a clock */
    expect(asked).not.toHaveBeenCalled()
  })

  it('change nothing for a touch that turned out to be a scroll', () => {
    /* with nothing animated a press changes the picture for good, so there is no taking it back:
       the sky waits until the touch is a tap. A swipe is a down and a cancel, and never a click. */
    browser({ reduced: true })
    bubbles()
    const first = SKY_BUBBLES[0]
    fireEvent.pointerDown(sky(), at(first.x, first.y))
    fireEvent.pointerCancel(sky(), at(first.x, first.y - 0.4))
    fireEvent.pointerDown(sky(), at(0.97, 0.92))
    fireEvent.pointerCancel(sky(), at(0.97, 0.6))
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
    /* nor for a press that has not been let go yet */
    fireEvent.pointerDown(sky(), at(0.97, 0.92))
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
  })

  it('settle the sky when less motion is asked for while a bubble is mid-burst', () => {
    browser()
    bubbles()
    fireEvent.click(screen.getByRole('button', { name: 'Pop one' }))
    frames(POP_TIME / 2)
    /* half burst: painted, fading */
    expect(alphas.some((a) => a > 0 && a < 1)).toBe(true)
    alphas.length = 0
    /* the site's own switch, flipped with the page open. The clock stops here. */
    act(() => setMotionReduced(true))
    /* so the sky is painted once more, with nothing caught half way… */
    expect(alphas.length).toBeGreaterThan(0)
    expect(alphas.filter((a) => a !== 1)).toEqual([])
    expect(inTheAir()).toBe(SKY_BUBBLES.length - 1)
    /* …and from here it is the still toy: the words say so, and a tap works at once */
    expect(document.body.textContent).toContain(LAB.tryStill)
    tap(at(0.97, 0.92))
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
  })

  it('are told how to play in words that are true for them', () => {
    browser({ reduced: true })
    const still = bubbles()
    expect(still.container.textContent).toContain(LAB.tryStill)
    expect(still.container.textContent).not.toContain(LAB.tryIt)
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    browser()
    const moving = bubbles()
    expect(moving.container.textContent).toContain(LAB.tryIt)
    expect(moving.container.textContent).not.toContain(LAB.tryStill)
  })
})

describe('the bubbles cost nothing while nobody is looking', () => {
  it('start a clock on screen', () => {
    const asked = browser()
    bubbles()
    expect(asked).toHaveBeenCalled()
  })

  it('start none three screens further down', () => {
    const asked = browser({ top: 4000 })
    bubbles()
    expect(asked).not.toHaveBeenCalled()
  })

  it('but a key pressed on a button scrolled out of sight still changes the picture', () => {
    /* scrolling away takes the page from a button and leaves the keyboard on it. The clock has
       stopped by then, and the press used to wait for it: the number changed and the sky did not. */
    const asked = browser()
    bubbles()
    /* one painting of the six is all there has been, so this is what one bubble leaves behind */
    const each = alphas.length / SKY_BUBBLES.length
    expect(each).toBeGreaterThan(0)
    const scrollTo = (top: number) => {
      vi.mocked(Element.prototype.getBoundingClientRect).mockReturnValue(rect(top))
      fireEvent.scroll(window)
    }
    scrollTo(-4000)
    asked.mockClear()
    alphas.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'Blow a bubble' }))
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
    expect(alphas.length).toBe((SKY_BUBBLES.length + 1) * each)
    alphas.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'Pop one' }))
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
    expect(alphas.length).toBe(SKY_BUBBLES.length * each)
    /* and it is still not worth a clock */
    expect(asked).not.toHaveBeenCalled()
    /* back again: it carries on from there, with no burst left over from a press made a while ago */
    alphas.length = 0
    scrollTo(SKY.top)
    frames(0.05)
    expect(alphas.length).toBeGreaterThan(0)
    expect(alphas.filter((a) => a !== 1)).toEqual([])
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
  })

  it('stop it in a tab nobody has in front, and start it again when somebody does', () => {
    const asked = browser()
    bubbles()
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    asked.mockClear()
    alphas.length = 0
    frames(1)
    expect(asked).not.toHaveBeenCalled()
    expect(alphas).toEqual([])
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    frames(0.05)
    expect(asked).toHaveBeenCalled()
    expect(alphas.length).toBeGreaterThan(0)
  })

  it('and ten of them, as a held key sends, paint the sky once each and never overfill it', () => {
    const asked = browser()
    bubbles()
    const each = alphas.length / SKY_BUBBLES.length
    vi.mocked(Element.prototype.getBoundingClientRect).mockReturnValue(rect(-4000))
    fireEvent.scroll(window)
    asked.mockClear()
    alphas.length = 0
    const blow = screen.getByRole('button', { name: 'Blow a bubble' })
    let painted = 0
    for (let i = 0; i < 10; i++) {
      fireEvent.click(blow)
      painted += inTheAir()
      expect(inTheAir()).toBeLessThanOrEqual(MOST)
      expect(alphas.length).toBe(painted * each)
    }
    expect(inTheAir()).toBe(MOST)
    expect(asked).not.toHaveBeenCalled()
  })

  it('and a bubble caught half way through bursting finishes when the sky comes back', () => {
    browser()
    bubbles()
    fireEvent.click(screen.getByRole('button', { name: 'Pop one' }))
    frames(POP_TIME / 2)
    const left = inTheAir()
    vi.mocked(Element.prototype.getBoundingClientRect).mockReturnValue(rect(-4000))
    fireEvent.scroll(window)
    /* a minute away: nothing is drawn, and nothing is counted again */
    alphas.length = 0
    frames(60)
    expect(alphas).toEqual([])
    expect(inTheAir()).toBe(left)
    vi.mocked(Element.prototype.getBoundingClientRect).mockReturnValue(rect(SKY.top))
    fireEvent.scroll(window)
    frames(0.05)
    expect(alphas.some((a) => a > 0 && a < 1)).toBe(true)
    frames(POP_TIME)
    alphas.length = 0
    frames(0.02)
    expect(alphas.filter((a) => a !== 1)).toEqual([])
    expect(inTheAir()).toBe(left)
  })
})

describe('the number under the sky', () => {
  it('goes on counting on a page the browser has translated', () => {
    browser()
    bubbles()
    const said = document.querySelector('.lp-toy-count')!
    /* what a browser's translator does: each piece of text comes off the page and one of its own
       goes in its place. React goes on writing to the pieces it made, wherever they are now. */
    for (const piece of [...said.childNodes]) {
      const theirs = document.createElement('font')
      theirs.textContent = piece.textContent!.replace('in the air', 'en el aire')
      piece.replaceWith(theirs)
    }
    expect(said.textContent).toBe(`${SKY_BUBBLES.length} en el aire`)
    fireEvent.click(screen.getByRole('button', { name: 'Blow a bubble' }))
    expect(said.textContent).toContain(String(SKY_BUBBLES.length + 1))
  })
})

describe('both toys are on the front door, and say what they are', () => {
  it('shows the switches in step one and the sky in the Lab, each marked a preview', () => {
    browser()
    const { container } = render(<EvanCook />)
    const step = container.querySelector('.lp-step')!
    expect(step.querySelectorAll('button.lp-part').length).toBe(4)
    expect(step.textContent).toContain(LOOP.steps[0].tryIt)
    expect(step.querySelector('.demo-preview')).not.toBeNull()
    const lab = container.querySelector('.lp-labf')!
    expect(lab.querySelector('canvas.home-lab-sky')).not.toBeNull()
    expect(lab.querySelector('.demo-preview')).not.toBeNull()
    /* the two steps that are only pictures do not claim to be something to play with */
    const others = [...container.querySelectorAll('.lp-step')].slice(1)
    for (const li of others) expect(li.querySelector('.demo-preview')).toBeNull()
  })

  it('gives every new control a name no other control on the page has', () => {
    browser()
    const { container } = render(<EvanCook />)
    const said = [...container.querySelectorAll('.lp-feature button')].map((b) =>
      (b.textContent ?? '').replace(/\s+/g, ' ').trim(),
    )
    expect(said.length).toBe(6)
    expect(new Set(said).size).toBe(6)
    const everyButton = [...container.querySelectorAll('button')].map(
      (b) => b.getAttribute('aria-label') ?? (b.textContent ?? '').replace(/\s+/g, ' ').trim(),
    )
    for (const name of said) expect(everyButton.filter((n) => n === name).length).toBe(1)
  })
})
