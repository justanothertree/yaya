// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'

/**
 * A park map on somebody's page. What is asked is what a visitor sees: the ground first, then every
 * stamp in the place and the shape it has in the map maker, and nothing at all where the map cannot
 * be read.
 *
 * The canvas is a stand-in, so this asks where things are put and not what they look like.
 */

type Did = { on: unknown; what: 'draw' | 'lay'; c?: string; at?: number[] }
let did: Did[] = []
vi.mock('../draw/strokes', async (original) => ({
  ...(await original<typeof import('../draw/strokes')>()),
  paintDrawing: (on: unknown, d: Drawing) =>
    void did.push({ on, what: 'draw', c: d.strokes[0]?.c }),
}))

const { ArtBlock } = await import('./ProfileArt')

beforeEach(() => {
  vi.useFakeTimers()
  did = []
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320)
  const mine = new WeakMap<HTMLCanvasElement, unknown>()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    const known = mine.get(this)
    if (known) return known as never
    const ctx = {
      setTransform() {},
      clearRect() {},
      translate() {},
      save() {},
      restore() {},
      drawImage: (_: unknown, ...at: number[]) => void did.push({ on: ctx, what: 'lay', at }),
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

const drawn = (c: string, ratio: number, n = 1) => ({
  v: 1,
  name: c,
  ratio,
  strokes: Array.from({ length: n }, () => ({ t: 'brush', c, a: 1, w: 0.1, p: [0, 0, 1, 1] })),
})
/* a stamp twice as wide as it is tall, in the middle and a tenth of the map wide; and a square one */
const map = {
  v: 1,
  name: 'Garden',
  palette: [drawn('#aa0000', 2), drawn('#00aa00', 1)],
  pieces: [
    { art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 },
    { art: 1, at: { x: 0.25, y: 0.75 }, wide: 0.2, kind: 'flat', top: 0 },
  ],
  ground: drawn('#ddbb77', 1.6),
}
const canvas = () => document.querySelector<HTMLCanvasElement>('.profile-art canvas')
const onCard = () => did.filter((d) => d.on === canvas()!.getContext('2d'))
/** the last time the whole card was painted, which starts with the ground */
const lastPass = () => {
  const all = onCard()
  return all.slice(all.map((d) => d.what).lastIndexOf('draw'))
}

describe('a park map on a page', () => {
  it('is the ground, then each stamp in its own shape where it was put', () => {
    render(<ArtBlock cfg={{ art: [map] }} />)
    /* a park is 16 by 10: 320 across is 200 down */
    expect([canvas()!.width, canvas()!.height]).toEqual([320, 200])
    const [ground, wide, square, ...more] = lastPass()
    expect(more).toEqual([])
    expect(ground).toMatchObject({ what: 'draw', c: '#ddbb77' })
    /* 32 across and half that down, with its middle in the middle */
    expect(wide.at).toEqual([144, 92, 32, 16])
    expect(square.at).toEqual([48, 118, 64, 64])
    /* and named, for somebody who cannot see it */
    expect(screen.getByLabelText('Garden').tagName).toBe('CANVAS')
  })

  it('paints each stamp on a canvas of its own, never straight onto the ground', () => {
    render(<ArtBlock cfg={{ art: [map] }} />)
    expect(onCard().filter((d) => d.what === 'draw' && d.c !== '#ddbb77')).toEqual([])
    expect(did.some((d) => d.c === '#aa0000')).toBe(true)
  })

  it('takes its turn with the drawings beside it', () => {
    render(<ArtBlock cfg={{ art: [drawn('#123456', 1.5), map] }} />)
    expect(onCard().at(-1)).toMatchObject({ what: 'draw', c: '#123456' })
    act(() => void vi.advanceTimersByTime(7000))
    expect(lastPass().map((d) => d.what)).toEqual(['draw', 'lay', 'lay'])
    expect(canvas()!.className).toBe('is-map')
    act(() => void vi.advanceTimersByTime(7000))
    expect(onCard().at(-1)).toMatchObject({ what: 'draw', c: '#123456' })
    expect(canvas()!.className).toBe('')
  })

  it('is there whole, and stays still, on a block whose drawings draw themselves', () => {
    render(<ArtBlock cfg={{ art: [map], replay: true, replaySpeed: 1 }} />)
    expect(lastPass()).toHaveLength(3)
    const before = did.length
    act(() => void vi.advanceTimersByTime(20000))
    expect(did).toHaveLength(before)
  })

  it('draws the rest where there is no ground painted', () => {
    render(<ArtBlock cfg={{ art: [{ ...map, ground: null }] }} />)
    expect(onCard().map((d) => d.what)).not.toContain('draw')
    expect(onCard().at(-1)!.at).toEqual([48, 118, 64, 64])
  })

  it('is no card at all when it cannot be read, or has nothing in it to see', () => {
    render(<ArtBlock cfg={{ art: [{ v: 1, name: 'x', palette: 'no', pieces: [] }] }} />)
    expect(document.querySelector('.profile-art')).toBeNull()
  })
})

describe('any picture on a page', () => {
  /* ⚠️ THE CARD HAS PADDING, so the stylesheet takes the canvas in to fit; with a height set beside
     the width, only the width gave way and the picture was squeezed. The sizes are the browser's
     to check — this asks that nothing here pins the one that has to follow. */
  it('leaves its height to follow its width', () => {
    render(<ArtBlock cfg={{ art: [drawn('#123456', 1.5)] }} />)
    expect(canvas()!.style.width).toBe('320px')
    expect(canvas()!.style.height).toBe('')
  })
})
