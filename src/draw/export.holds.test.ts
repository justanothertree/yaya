// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { motionGifOf, motionOf } from './export'
import type { Drawing } from './strokes'

/**
 * How long each picture is up in a saved GIF, READ BACK OUT OF THE FILE.
 *
 * ⚠️ FROM THE BYTES AND NOT FROM THE PLAN. The plan says what the exporter meant to do; the delays
 * in the file are what somebody's phone will play, after the encoder has folded identical pictures
 * together and squeezed each number into sixteen bits.
 */
const W = 8
const H = 8

/** The smallest canvas with an answer: it is all one colour, the last one drawn with. */
function plainCanvas(): CanvasRenderingContext2D {
  let ink = [0, 0, 0]
  const real = {
    set strokeStyle(c: string) {
      const m = /^#([0-9a-f]{6})$/i.exec(c)
      if (m) ink = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16))
    },
    getImageData: () => ({
      data: new Uint8ClampedArray(Array.from({ length: W * H }, () => [...ink, 255]).flat()),
    }),
  }
  return new Proxy(real, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
    set: (t, k, v) => {
      if (k in t) (t as Record<string | symbol, unknown>)[k] = v
      return true
    },
  }) as unknown as CanvasRenderingContext2D
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => plainCanvas() as unknown as ReturnType<HTMLCanvasElement['getContext']>,
  )
})
afterEach(() => vi.restoreAllMocks())

/** Every picture in a GIF, as the hundredths of a second it stays up. Walks the file's own blocks. */
const delaysIn = (b: Uint8Array): number[] => {
  expect(String.fromCharCode(...b.slice(0, 6))).toBe('GIF89a')
  const out: number[] = []
  let at = 13 + (b[10] & 0x80 ? 3 * (2 << (b[10] & 7)) : 0)
  const skip = () => {
    while (b[at]) at += b[at] + 1
    at++
  }
  let pictures = 0
  while (b[at] !== 0x3b) {
    if (b[at] === 0x21) {
      if (b[at + 1] === 0xf9) out.push(b[at + 4] | (b[at + 5] << 8))
      at += 2
      skip()
    } else if (b[at] === 0x2c) {
      pictures++
      at += 10 + (b[at + 9] & 0x80 ? 3 * (2 << (b[at + 9] & 7)) : 0) + 1
      skip()
    } else throw new Error(`not a block: ${b[at]} at ${at}`)
  }
  expect(out, 'one delay for every picture').toHaveLength(pictures)
  return out
}

const reel = (colours: string[], over: Partial<Drawing>): Drawing => ({
  v: 1,
  name: 'reel',
  ratio: 1,
  bg: '#ffffff',
  strokes: colours.map((c, f) => ({ t: 'line', c, a: 1, w: 0.1, p: [0.1, 0.1, 0.9, 0.9], f })),
  ...over,
})
const saved = async (d: Drawing) =>
  new Uint8Array(await (await motionGifOf(d, W, 'frames'))!.arrayBuffer())

describe('a held frame in a saved GIF', () => {
  it('is one picture that stays up longer, not the picture over again', async () => {
    /* ten a second is a tenth each, and the first is held for three of them */
    const d = reel(['#ff0000', '#00ff00', '#0000ff'], { fps: 10, holds: { '0': 3 } })
    expect(delaysIn(await saved(d))).toEqual([30, 10, 10])
    expect(motionOf(d, 'frames')).toMatchObject({ steps: 3, seconds: 0.5 })
  })

  it('and one with nothing held is the file it always was', async () => {
    const d = reel(['#ff0000', '#00ff00', '#0000ff'], { fps: 10 })
    expect(delaysIn(await saved(d))).toEqual([10, 10, 10])
    expect(motionOf(d, 'frames')).toMatchObject({ steps: 3, seconds: 0.3 })
  })

  /**
   * ⚠️ A DELAY IS SIXTEEN BITS. Twenty-eight pictures of the same thing, each up for twenty-four
   * seconds, fold into one of 67,200 hundredths — which wraps to sixteen seconds in the file.
   */
  it('and eleven minutes of standing still is eleven minutes', async () => {
    const holds = Object.fromEntries(Array.from({ length: 28 }, (_, f) => [String(f), 24]))
    const d = reel(Array<string>(28).fill('#ff0000'), { fps: 1, holds })
    const got = delaysIn(await saved(d))
    expect(got.reduce((a, b) => a + b, 0) / 100).toBe(672)
    expect(got.length).toBeLessThan(28)
  })
})
