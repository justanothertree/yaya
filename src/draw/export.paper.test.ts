// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The paper under an exported picture.
 *
 * ⚠️ EVERY GIF THIS ROOM EXPORTED WAS ON BLACK, from the day it shipped until 22 Dec 2026. The
 * exporter laid the paper down and then called paintDrawing, whose first line clears the canvas —
 * so the paper was gone before a stroke landed, and the encoder (which ignores alpha) read the
 * cleared pixels as black. A PNG lost its paper colour the same way. Nothing on screen showed it,
 * because the room puts the paper behind the board with CSS and never through this path.
 *
 * ⚠️ A TINY PIXEL MODEL RATHER THAN A CALL LOG. happy-dom has no canvas, and asserting the ORDER of
 * calls would only restate the fix; this keeps real pixels for the things the bug is about —
 * clearing, filling over, filling underneath, and one stroke — and reads them back the way the
 * encoder does. A stroke paints the LAST pixel in its colour, wherever its path went: the question
 * is only whether the paper ends up under the ink or over it, and both halves are asked.
 */

type Px = Uint8ClampedArray
const W = 16
const H = 16

function fakeContext(): CanvasRenderingContext2D {
  const px: Px = new Uint8ClampedArray(W * H * 4)
  let fill: [number, number, number] = [0, 0, 0]
  let ink: [number, number, number] = [0, 0, 0]
  const hex = (c: string) => {
    const m = /^#([0-9a-f]{6})$/i.exec(c)
    return m ? ([0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as typeof fill) : null
  }
  let op = 'source-over'
  const stack: Array<{ fill: typeof fill; op: string }> = []
  const real = {
    get fillStyle() {
      return '#000000'
    },
    set fillStyle(c: string) {
      fill = hex(c) ?? fill
    },
    get strokeStyle() {
      return '#000000'
    },
    set strokeStyle(c: string) {
      ink = hex(c) ?? ink
    },
    stroke() {
      const i = px.length - 4
      px[i] = ink[0]
      px[i + 1] = ink[1]
      px[i + 2] = ink[2]
      px[i + 3] = 255
    },
    get globalCompositeOperation() {
      return op
    },
    set globalCompositeOperation(v: string) {
      op = v
    },
    save() {
      stack.push({ fill, op })
    },
    restore() {
      const s = stack.pop()
      if (s) ({ fill, op } = s)
    },
    clearRect() {
      px.fill(0)
    },
    fillRect() {
      for (let i = 0; i < px.length; i += 4) {
        /* under: only where nothing is; over: everywhere */
        if (op === 'destination-over' && px[i + 3] !== 0) continue
        px[i] = fill[0]
        px[i + 1] = fill[1]
        px[i + 2] = fill[2]
        px[i + 3] = 255
      }
    },
    getImageData() {
      return { data: new Uint8ClampedArray(px), width: W, height: H }
    },
  }
  /* every other canvas call is a no-op — strokes are not what is being asked about */
  return new Proxy(real, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
    set: (t, k, v) => {
      if (k in t) (t as Record<string | symbol, unknown>)[k] = v
      return true
    },
  }) as unknown as CanvasRenderingContext2D
}

/* what the encoder was handed: the first pixel of every frame, and the last, where the ink is */
const seen: number[][] = []
const inked: number[][] = []
const held: number[] = []
vi.mock('./gif', () => ({
  GifEncoder: class {
    add(rgba: Uint8ClampedArray, delay: number) {
      held.push(delay)
      seen.push([rgba[0], rgba[1], rgba[2]])
      const i = rgba.length - 4
      inked.push([rgba[i], rgba[i + 1], rgba[i + 2]])
    }
    finish() {
      return new Uint8Array([71, 73, 70])
    }
  },
}))

const { MORPH_GIF_BYTES, morphGifBytes, motionGifOf, morphGifOf } = await import('./export')
const { gifDelays, morphSteps } = await import('./tween')

beforeEach(() => {
  seen.length = 0
  inked.length = 0
  held.length = 0
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => fakeContext() as unknown as ReturnType<HTMLCanvasElement['getContext']>,
  )
})
afterEach(() => vi.restoreAllMocks())

const brush = (f: number) => ({
  t: 'brush' as const,
  c: '#0000ff',
  a: 1,
  w: 0.05,
  p: [0.4, 0.4],
  f,
})

describe('the paper under an exported GIF', () => {
  it('is the drawing’s own paper on every frame, not black', async () => {
    const d = { v: 1 as const, name: 'red', ratio: 1, bg: '#ff0000', strokes: [brush(0), brush(1)] }
    expect(await motionGifOf(d, W, 'frames', 4)).not.toBeNull()
    expect(seen.length).toBe(2)
    for (const p of seen) expect(p).toEqual([255, 0, 0])
    /* and UNDER the ink — paper laid over the top would make a file of nothing but paper */
    for (const p of inked) expect(p).toEqual([0, 0, 255])
  })

  it('is white when the drawing has no paper, because a GIF cannot be transparent', async () => {
    const d = { v: 1 as const, name: 'bare', ratio: 1, bg: null, strokes: [brush(0), brush(1)] }
    await motionGifOf(d, W, 'frames', 4)
    for (const p of seen) expect(p).toEqual([255, 255, 255])
  })

  it('is the paper for a morph too, on every picture', async () => {
    const steps = morphSteps(2, 3, 'loop')
    await morphGifOf(
      { ratio: 1, bg: '#00ff00', name: 'm' },
      { still: [], keys: [[brush(0)], [brush(1)]] },
      steps,
      { eased: true, width: W, fps: 12, once: false },
    )
    expect(seen.length).toBe(steps.length)
    for (const p of seen) expect(p).toEqual([0, 255, 0])
    for (const p of inked) expect(p).toEqual([0, 0, 255])
  })
})

describe('how long a morph GIF holds each picture', () => {
  const keys = { still: [], keys: [[brush(0)], [brush(1)]] }
  const base = { ratio: 1, bg: '#00ff00', name: 'm' }

  it('holds each for its carried share of the speed', async () => {
    const steps = morphSteps(2, 4, 'loop')
    await morphGifOf(base, keys, steps, { eased: true, width: W, fps: 12, once: false })
    expect(held).toEqual(gifDelays(steps.length, 12))
  })

  it('sits on the last key of a once-through, because every viewer will loop it anyway', async () => {
    const steps = morphSteps(2, 4, 'once')
    await morphGifOf(base, keys, steps, { eased: true, width: W, fps: 12, once: true })
    const plain = gifDelays(steps.length, 12)
    expect(held.slice(0, -1)).toEqual(plain.slice(0, -1))
    expect(held[held.length - 1]).toBe(plain[plain.length - 1] + 140)
  })
})

describe('how much a morph GIF may ask the encoder to hold', () => {
  it('counts two bytes a pixel for every picture, at the height the paper gives', () => {
    expect(morphGifBytes(9 / 16, 640, 120)).toBe(640 * 1138 * 2 * 120)
    expect(morphGifBytes(9 / 16, 640, 120)).toBeGreaterThan(MORPH_GIF_BYTES)
    expect(morphGifBytes(9 / 16, 480, 120)).toBeLessThan(MORPH_GIF_BYTES)
  })

  it('refuses one too tall to hold before it encodes a single picture', async () => {
    const steps = morphSteps(2, 59, 'loop')
    expect(steps).toHaveLength(120)
    const out = await morphGifOf(
      { ratio: 9 / 16, bg: '#00ff00', name: 'm' },
      { still: [], keys: [[brush(0)], [brush(1)]] },
      steps,
      { eased: true, width: 640, fps: 12, once: false },
    )
    expect(out).toBeNull()
    expect(seen).toEqual([])
  })
})
