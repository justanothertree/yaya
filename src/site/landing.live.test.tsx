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
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { POP_TIME } from '../gpu/bubbles'
import { EvanCook } from '../sections/EvanCook'
import { picturesFetched } from './__fixtures__/pictures'
import { COMPANY, SKY_BUBBLES } from './bubbleToy'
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
  render(<HomeBubbles label="Soap bubbles" tryIt={LAB.tryIt} tryStill={LAB.tryStill} />)

/* the page as a visitor has it a second after it is up: its pictures fetched (the second before
   is landing.pictures.test.tsx's) */
beforeAll(picturesFetched)
beforeAll(() => {
  /* React's first root pays for a listener of its own; let it, before anything is counted */
  render(<span />)
  cleanup()
})
afterEach(() => {
  alphas.length = 0
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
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

  it('do not strand a bubble on a finger the browser took away', () => {
    browser()
    bubbles()
    fireEvent.pointerDown(sky(), at(0.97, 0.92))
    frames(0.1)
    /* a swipe the page claimed for scrolling ends the press with a cancel, not an up */
    fireEvent.pointerCancel(sky(), at(0.97, 0.6))
    /* "Pop one" leaves a bubble that is on a finger alone. So if the cancel freed it, seven
       presses clear the sky; if it is stranded there, one is left for good. */
    const pop = screen.getByRole('button', { name: 'Pop one' })
    for (let i = 0; i < SKY_BUBBLES.length + 1; i++) fireEvent.click(pop)
    frames(POP_TIME + 0.1)
    expect(inTheAir()).toBe(0)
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
})

describe('the bubbles, for a visitor who asked for less motion', () => {
  it('start no clock at all', () => {
    const asked = browser({ reduced: true })
    bubbles()
    expect(asked).not.toHaveBeenCalled()
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
  })

  it('still work, at once: a press sets one down and a press on one takes it away', () => {
    const asked = browser({ reduced: true })
    bubbles()
    fireEvent.pointerDown(sky(), at(0.97, 0.92))
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
    const first = SKY_BUBBLES[0]
    fireEvent.pointerDown(sky(), at(first.x, first.y))
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
    fireEvent.click(screen.getByRole('button', { name: 'Blow a bubble' }))
    expect(inTheAir()).toBe(SKY_BUBBLES.length + 1)
    fireEvent.click(screen.getByRole('button', { name: 'Pop one' }))
    expect(inTheAir()).toBe(SKY_BUBBLES.length)
    /* and none of it by starting a clock */
    expect(asked).not.toHaveBeenCalled()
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
