// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A visualiser block on a profile with nothing playing used to be a blank dark card straight
 * under the header (Gemini, on a real page). It says what it is for until a sound is heard, and
 * again once the quiet has settled.
 *
 * The tap and the drawing are stood in: what is under test is when the caption shows, which
 * depends only on how loud the tap reads.
 */
let loud = false
vi.mock('../audio/audioTap', () => ({
  binCount: () => 64,
  fftSize: () => 256,
  readSpectrum: (_: string, into: Uint8Array) => {
    into.fill(loud ? 200 : 0)
    return true
  },
  readWaveform: (_: string, into: Uint8Array) => {
    for (let i = 0; i < into.length; i++) into[i] = loud ? (i % 2 ? 228 : 28) : 128
    return true
  },
}))
vi.mock('../audio/visualModes', () => ({
  makeVisual: () => ({ init() {}, draw() {} }),
  defaultTrail: () => 0,
  readLift: () => 0,
  ART_STYLES: [['swarm', 'Swarm']],
  VISUALS: [['bars', 'Bars']],
}))

const { VisualBlock } = await import('./ProfileMusic')

/* a 2D context that accepts anything: the loop's compositing is not what is being asked */
const anything: unknown = new Proxy(() => anything, {
  get: (_t, k) => (k === 'canvas' ? document.createElement('canvas') : anything),
  set: () => true,
  apply: () => anything,
})
let frames: FrameRequestCallback[] = []
let now = 0
const tick = (n: number) =>
  act(() => {
    for (let i = 0; i < n; i++) {
      now += 50
      const due = frames
      frames = []
      for (const f of due) f(now)
    }
  })

beforeEach(() => {
  loud = false
  frames = []
  now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => {
    frames.push(f)
    return frames.length
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => anything as never)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 300,
    height: 192,
  } as DOMRect)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const caption = () => document.querySelector('.profile-visual-idle')?.textContent ?? null

describe('a visualiser block with nothing playing', () => {
  it('says what it is for, and keeps saying it while the page stays silent', async () => {
    render(<VisualBlock cfg={{ mode: 'bars' }} />)
    expect(caption()).toBe('♪ Moves when music plays')
    /* a freshly started loop has heard nothing for no time at all — that is not sound */
    await tick(1)
    expect(caption()).toBe('♪ Moves when music plays')
    await tick(60)
    expect(caption()).toBe('♪ Moves when music plays')
  })

  it('gives the card to the picture while music plays, and takes it back when it stops', async () => {
    render(<VisualBlock cfg={{ mode: 'bars' }} />)
    loud = true
    await tick(2)
    expect(caption()).toBeNull()
    /* a trail is allowed to finish before the caption returns */
    loud = false
    await tick(10)
    expect(caption()).toBeNull()
    await tick(30)
    expect(caption()).toBe('♪ Moves when music plays')
  })
})
