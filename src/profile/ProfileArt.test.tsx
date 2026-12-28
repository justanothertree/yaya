// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'

/**
 * A picture on somebody's page, drawing itself.
 *
 * It starts from its first stroke, which is often one nobody can see, so the card was blank for
 * seconds at a time with a name under it. What is asked here is that the finished picture is always
 * there underneath, that it is painted on a surface of its own (an eraser would cut holes in it),
 * and that it is gone once the picture is finished.
 */

/** every painting of a drawing: which canvas, and how many of its strokes */
let painted: { on: unknown; strokes: number }[] = []
vi.mock('../draw/strokes', async (original) => ({
  ...(await original<typeof import('../draw/strokes')>()),
  paintDrawing: (on: unknown, d: Drawing) => void painted.push({ on, strokes: d.strokes.length }),
}))

const { ArtBlock } = await import('./ProfileArt')

/** what the card's own canvas was given, in order: the ghost, if there was one, and how strong */
let laid: { alpha: number; under: boolean }[] = []

beforeEach(() => {
  vi.useFakeTimers()
  painted = []
  laid = []
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
  const mine = new WeakMap<HTMLCanvasElement, unknown>()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    const known = mine.get(this)
    if (known) return known as never
    const ctx = {
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      setTransform() {},
      clearRect() {},
      translate() {},
      save() {},
      restore() {
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'source-over'
      },
      drawImage: () =>
        void laid.push({
          alpha: ctx.globalAlpha,
          under: ctx.globalCompositeOperation === 'destination-over',
        }),
    }
    mine.set(this, ctx)
    return ctx as never
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const line = (x: number) => ({ t: 'brush', c: '#ffffff', a: 1, w: 0.02, p: [x, 0.1, x, 0.9] })
const picture = { v: 1, name: 'Three lines', ratio: 1.5, strokes: [0.2, 0.5, 0.8].map(line) }
const step = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

describe('a picture drawing itself on a page', () => {
  it('has the finished picture faintly under it from the first stroke, and not once it is done', () => {
    render(<ArtBlock cfg={{ art: [picture], replay: true, replaySpeed: 10 }} />)
    const card = document.querySelector<HTMLCanvasElement>('.profile-art canvas')!.getContext('2d')
    const last = () => painted.filter((p) => p.on === card).at(-1)?.strokes

    expect(last()).toBe(1)
    expect(laid.at(-1)?.under).toBe(true)
    expect(laid.at(-1)?.alpha).toBeGreaterThan(0.1)
    expect(laid.at(-1)?.alpha).toBeLessThan(0.4)
    /* the whole of it, and never on the card itself, where its eraser would reach */
    const ghost = painted.filter((p) => p.on !== card)
    expect(ghost.map((p) => p.strokes)).toEqual([3])

    step(100)
    expect(last()).toBe(2)
    /* laid in again, and not painted again */
    expect(painted.filter((p) => p.on !== card)).toHaveLength(1)

    const before = laid.length
    step(100)
    expect(last()).toBe(3)
    expect(laid).toHaveLength(before)
  })

  it('has nothing under a picture that is simply shown', () => {
    render(<ArtBlock cfg={{ art: [picture] }} />)
    expect(painted.at(-1)?.strokes).toBe(3)
    expect(laid).toEqual([])
  })
})
