// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { packDrawing, type Drawing } from '../draw/strokes'
import { ArtBlock } from './ProfileArt'

/**
 * Somebody's animation on their page, with frames held for different lengths of time.
 *
 * ⚠️ EVERY FRAME IS A LINE IN ITS OWN COLOUR and the canvas remembers the last one it was given, so
 * what is asked is what a visitor sees at each tick of the drawing's own speed.
 */
let last = ''
let painted = 0
const noting = (): CanvasRenderingContext2D => {
  const state: Record<string, unknown> = { strokeStyle: '' }
  return new Proxy(state, {
    get: (t, k: string) =>
      k === 'stroke'
        ? () => {
            last = String(t.strokeStyle)
            painted++
          }
        : k in t
          ? t[k]
          : () => undefined,
    set: (t, k: string, v) => ((t[k] = v), true),
  }) as unknown as CanvasRenderingContext2D
}

beforeEach(() => {
  last = ''
  painted = 0
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => noting() as unknown as ReturnType<HTMLCanvasElement['getContext']>,
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const NAMES: Record<string, string> = { '#ff0000': 'red', '#00ff00': 'green', '#0000ff': 'blue' }
const art = (over: Partial<Drawing>): Drawing => ({
  v: 1,
  name: 'blink',
  ratio: 1.5,
  bg: '#ffffff',
  fps: 10,
  strokes: Object.keys(NAMES).map((c, f) => ({
    t: 'line',
    c,
    a: 1,
    w: 0.1,
    p: [0.1, 0.1, 0.9, 0.9],
    f,
  })),
  ...over,
})
/** what is up now and after each of the next `n` ticks */
const watch = (d: Drawing, n: number): string[] => {
  render(<ArtBlock cfg={{ art: [packDrawing(d)] }} />)
  const out = [NAMES[last]]
  for (let i = 0; i < n; i++) {
    act(() => void vi.advanceTimersByTime(100))
    out.push(NAMES[last])
  }
  return out
}

describe('an animation on a profile', () => {
  it('keeps a held frame up for as long as it was held', () => {
    expect(watch(art({ holds: { '0': 3, '2': 2 } }), 7)).toEqual([
      'red',
      'red',
      'red',
      'green',
      'blue',
      'blue',
      'red',
      'red',
    ])
  })

  it('and plays one with nothing held as it always has', () => {
    expect(watch(art({}), 4)).toEqual(['red', 'green', 'blue', 'red', 'green'])
  })

  /* ⚠️ somebody else's page, painting the same picture over and over on a visitor's battery */
  it('and paints nothing at all while one frame is being held', () => {
    render(<ArtBlock cfg={{ art: [packDrawing(art({ holds: { '0': 5 } }))] }} />)
    const before = painted
    act(() => void vi.advanceTimersByTime(300))
    expect(painted).toBe(before)
    act(() => void vi.advanceTimersByTime(200))
    expect(NAMES[last]).toBe('green')
  })
})
