// @vitest-environment happy-dom
/**
 * Rocks keeps each rock's outline (ten radii worked out from the rock's own number) so a frame
 * does not work them out again — and it kept every one it ever made. Every rock of a visit, every
 * piece a rock broke into and every rock of every game started again went into a Map that was
 * never emptied, for as long as the toy stayed open. Small per rock; without end all the same.
 *
 * Asked the way a visit makes it: start, then ↻ New game again and again, each game's first wave a
 * new set of rocks. The outline Map is found by what it holds — ten numbers each between 0.75 and
 * 1.1 — and asked its size. The toy, its rules and CanvasStage are the real ones; the canvas draws
 * into a stub and the clock, rAF included, is faked. The pace and the look kept are not the
 * defaults.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RocksDemo } from './RocksDemo'
import { ROCKS_KEY, waveRocks } from './rocks'

const outline = (v: unknown) =>
  Array.isArray(v) &&
  v.length === 10 &&
  v.every((k) => typeof k === 'number' && k >= 0.75 && k <= 1.1)
const real = { set: Map.prototype.set, getContext: HTMLCanvasElement.prototype.getContext }
/** every Map an outline was put in, and every rock number an outline was made for */
const seen = { maps: new Set<Map<unknown, unknown>>(), rocks: new Set<unknown>() }

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  localStorage.setItem(
    ROCKS_KEY,
    JSON.stringify({
      pace: 'wild',
      look: 'paper',
      best: { calm: 1200, normal: 0, wild: 40 },
      games: 7,
    }),
  )
  seen.maps.clear()
  seen.rocks.clear()
  Map.prototype.set = function (this: Map<unknown, unknown>, k: unknown, v: unknown) {
    if (outline(v)) {
      seen.maps.add(this)
      seen.rocks.add(k)
    }
    return real.set.call(this, k, v)
  }
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    const ctx: Record<string | symbol, unknown> = { canvas: this }
    return new Proxy(ctx, {
      get: (o, k) => (k in o ? o[k] : () => undefined),
      set: (o, k, v) => ((o[k] = v), true),
    })
  } as unknown as typeof HTMLCanvasElement.prototype.getContext
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  Map.prototype.set = real.set
  HTMLCanvasElement.prototype.getContext = real.getContext
})

describe('Rocks — the outlines kept are the rocks on the field', () => {
  it('thirty new games in one visit keep only the last game’s', () => {
    render(<RocksDemo />)
    fireEvent.click(screen.getByRole('button', { name: '▶ Start' }))
    act(() => void vi.advanceTimersByTime(100))
    for (let k = 0; k < 30; k++) {
      fireEvent.click(screen.getByRole('button', { name: '↻ New game' }))
      act(() => void vi.advanceTimersByTime(100))
    }
    // 31 first waves were drawn, each its own rocks…
    expect(seen.rocks.size).toBeGreaterThanOrEqual(31 * waveRocks(1) - 1)
    // …and what is kept is the one on the field now: nothing fired, so nothing broken
    expect(seen.maps.size).toBe(1)
    const [kept] = seen.maps
    expect(kept.size).toBeGreaterThan(0)
    expect(kept.size).toBeLessThanOrEqual(waveRocks(1))
  })
})
