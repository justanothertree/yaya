// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Features } from './audioFeatures'
import { makeVisual, type Ink, type Pointer } from './visualModes'

/**
 * Glow is the mode to leave on in a room, so what is asked here is that it is CALM: a beat does
 * not reach it, a jump in loudness arrives as a swell, and silence still has something in it.
 * The canvases are stand-ins that write down what they were asked to paint.
 */

const INK: Ink = {
  accent: [200, 40, 40],
  accent2: [40, 40, 200],
  ink: [9, 9, 9],
  stops: [],
  lift: 0,
}
const AWAY: Pointer = {
  x: 0,
  y: 0,
  inside: false,
  vx: 0,
  vy: 0,
  down: false,
  sinceClick: 99,
  clickX: 0,
  clickY: 0,
}
const alphaOf = (colour: string) => Number(/rgba\([^)]*, ([\d.e-]+)\)/.exec(colour)?.[1] ?? 1)

/** a canvas that remembers its gradients, its dots and what it was stretched to */
function paper() {
  const log = {
    centres: [] as number[],
    radii: [] as number[],
    dots: [] as number[][],
    drawn: [] as unknown[][],
  }
  const ctx = {
    globalAlpha: 1,
    clearRect: () => {},
    fillRect: () => {},
    beginPath: () => {},
    fill: () => {},
    arc: (x: number, y: number, r: number) => log.dots.push([x, y, r]),
    drawImage: (from: HTMLCanvasElement, ...a: unknown[]) => log.drawn.push([from.width, ...a]),
    createRadialGradient: (
      _x: number,
      _y: number,
      _r: number,
      _a: number,
      _b: number,
      r: number,
    ) => {
      log.radii.push(r)
      return { addColorStop: (at: number, c: string) => at === 0 && log.centres.push(alphaOf(c)) }
    },
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log }
}

let small: ReturnType<typeof paper>
const realGet = HTMLCanvasElement.prototype.getContext
beforeEach(() => {
  small = paper()
  HTMLCanvasElement.prototype.getContext = (() => small.ctx) as never
})
afterEach(() => {
  HTMLCanvasElement.prototype.getContext = realGet
  vi.restoreAllMocks()
})

const DT = 1 / 60
/** run it for `secs`, and say how bright and how big its pools were in each frame */
function run(secs: number, at: (t: number) => Partial<Features>, w = 800, h = 500) {
  let seed = 1
  vi.spyOn(Math, 'random').mockImplementation(
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  )
  const main = paper()
  const v = makeVisual('glow')
  v.init(w, h)
  const frames: Array<{ light: number; radius: number }> = []
  const spec = new Uint8Array(1024)
  const wave = new Uint8Array(2048).fill(128)
  for (let i = 0; i < secs * 60; i++) {
    const t = i * DT
    const f: Features = {
      bass: 0,
      mid: 0,
      treble: 0,
      level: 0,
      beat: false,
      sinceBeat: 10,
      beatStrength: 0,
      t,
      ...at(t),
    }
    const from = small.log.centres.length
    v.draw({
      ctx: main.ctx,
      w,
      h,
      dt: DT,
      spec,
      bins: 1024,
      wave,
      waveN: 2048,
      f,
      p: AWAY,
      ink: INK,
    })
    const sum = (a: number[]) => a.slice(from).reduce((x, y) => x + y, 0)
    frames.push({ light: sum(small.log.centres), radius: sum(small.log.radii) })
  }
  return { frames, main }
}

const LOUD = { bass: 0.8, mid: 0.7, treble: 0.6, level: 0.9 }

describe('Glow', () => {
  it('does not answer a beat at all', () => {
    const plain = run(1, () => LOUD).frames
    const beaten = run(1, (t) => ({
      ...LOUD,
      beat: Math.floor(t * 60) % 12 === 0,
      beatStrength: 1,
      sinceBeat: 0,
    })).frames
    expect(beaten).toEqual(plain)
  })

  it('a jump from silence to loud is a swell and not a flash', () => {
    const { frames } = run(6, (t) => (t < 1 ? {} : LOUD))
    const quiet = frames[59].light
    const full = frames[frames.length - 1].light
    /* it does get there, and it is a different picture when it has */
    expect(full).toBeGreaterThan(quiet * 1.8)
    /* a tenth of a second in, when a drum hit is over, it has gone less than a quarter of the way */
    expect(frames[66].light - quiet).toBeLessThan((full - quiet) / 4)
    /* and no single frame is a step anybody could see as one */
    const steps = frames.slice(1).map((f, i) => Math.abs(f.light - frames[i].light))
    expect(Math.max(...steps)).toBeLessThan((full - quiet) * 0.05)
  })

  it('a silent stage still has light in it, and dust', () => {
    const { frames, main } = run(1, () => ({}))
    expect(frames[30].light).toBeGreaterThan(0.5)
    expect(main.log.dots.length).toBeGreaterThan(0)
  })

  it('fills the picture it is handed, which zoom changes without a resize', () => {
    const v = makeVisual('glow')
    v.init(400, 250)
    const main = paper()
    const f: Features = { ...LOUD, beat: false, sinceBeat: 9, beatStrength: 0, t: 0 }
    const wave = new Uint8Array(64).fill(128)
    v.draw({
      ctx: main.ctx,
      w: 4000,
      h: 2500,
      dt: DT,
      spec: new Uint8Array(64),
      bins: 64,
      wave,
      waveN: 64,
      f,
      p: AWAY,
      ink: INK,
    })
    /* painted 480 across whatever it is stretched to: that is the whole of what it costs */
    expect(main.log.drawn).toEqual([[480, 0, 0, 4000, 2500]])
    expect(Math.max(...main.log.dots.map(([x]) => x))).toBeGreaterThan(2000)
  })
})
