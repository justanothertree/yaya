// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AmbientBackdrop } from '../components/AmbientBackdrop'
import { HomeSequencer } from '../site/HomeSequencer'
import { setMotionReduced } from './motion'

/**
 * Reduce motion, switched while a page is open.
 *
 * The switch always worked on the next page load. What did not was the page you were looking at:
 * the glow behind it kept drifting, and a tune you had tapped into the front page stopped dead
 * until you pressed somewhere else. So everything here turns the switch over with the thing
 * already on screen.
 */

/* no sound here: what is asked is whether the line moves, and there is no AudioContext to play it */
vi.mock('../site/homeSynth', () => ({ withSynth: () => {}, onStopAll: () => () => {} }))

const step = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const flip = (on: boolean) => act(() => setMotionReduced(on))

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the glow behind the page', () => {
  /** counts paintings: one clear of the canvas each */
  function backdrop() {
    let paints = 0
    let sized = () => {}
    const ctx = {
      setTransform() {},
      clearRect: () => void paints++,
      fillRect() {},
      createRadialGradient: () => ({ addColorStop() {} }),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => window.setTimeout(f, 16))
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id))
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(f: () => void) {
          sized = f
        }
        observe() {}
        disconnect() {}
      },
    )
    render(<AmbientBackdrop section="home" theme="dark" enabled inline />)
    return {
      during: (ms: number) => {
        const was = paints
        step(ms)
        return paints - was
      },
      resize: () => {
        const was = paints
        act(() => sized())
        return paints - was
      },
    }
  }

  it('stops where it is when Reduce motion goes on, and moves again when it goes off', () => {
    const glow = backdrop()
    expect(glow.during(500)).toBeGreaterThan(5)
    flip(true)
    expect(glow.during(500)).toBe(0)
    flip(false)
    expect(glow.during(500)).toBeGreaterThan(5)
  })

  it('is painted again when its box changes size, because a still one has no next frame', () => {
    const glow = backdrop()
    flip(true)
    expect(glow.resize()).toBe(1)
  })
})

describe('the tune on the front page', () => {
  /** where the line is, asked of the picture itself */
  const line = () => document.querySelector('.hag-seq')!.innerHTML
  const moves = (ms = 1100) => {
    const was = line()
    step(ms)
    return line() !== was
  }

  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 320, 104),
    )
    render(<HomeSequencer />)
  })

  it('stops when Reduce motion goes on, and starts by itself when it goes off', () => {
    expect(moves()).toBe(true)
    flip(true)
    expect(moves()).toBe(false)
    flip(false)
    expect(moves()).toBe(true)
  })

  it('keeps going, either way, for somebody who has tapped a note into it', () => {
    /* a page has been open a while: nought on this clock means nobody has tapped */
    step(1000)
    fireEvent.pointerDown(document.querySelector('.hag-seq')!, { clientX: 5, clientY: 5 })
    expect(moves()).toBe(true)
    flip(true)
    expect(moves()).toBe(true)
    flip(false)
    expect(moves()).toBe(true)
  })
})
