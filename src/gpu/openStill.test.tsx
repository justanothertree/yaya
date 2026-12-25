// @vitest-environment happy-dom
/**
 * Under reduced motion the Lab is still until somebody asks (GpuLab), and a toy that opens still
 * should open on a picture. Three things, on the stand-in stage with each engine a recorder, so
 * what is asserted is what a toy hands its engine and the room — never a pixel:
 *   - no toy starts the room itself, or plays a note, as it opens (nor Lightning, on a resize)
 *   - Pond, the kaleidoscope and the harmonograph open on what they would have drawn, not on a
 *     flat pond, a black square and blank paper
 *   - and the room still moves when somebody asks it to
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stage } from './__fixtures__/toyStageHandle'
import { BubblesDemo } from './BubblesDemo'
import { FluidDemo } from './FluidDemo'
import { HarmonographDemo } from './HarmonographDemo'
import { swingEnds } from './harmonograph'
import { KaleidoDemo } from './KaleidoDemo'
import { LightningDemo } from './LightningDemo'
import { PondDemo } from './PondDemo'

type Call = { what: string; args: unknown[] }
const rec = vi.hoisted(() => {
  const calls: Call[] = []
  const log = (what: string, args: unknown[]) =>
    void calls.push({ what, args: args.map((a) => structuredClone(a)) })
  /** an engine that writes every call down; `own` overrides a method */
  const engine = (own: Record<string, unknown> = {}) =>
    new Proxy(own, {
      get: (t, k) =>
        typeof k !== 'string' || k === 'then'
          ? undefined
          : (t[k] ?? ((...args: unknown[]) => log(k, args))),
    })
  /** the engines that take the frame's stroke or splat and clear it, which their toys rely on */
  const taking = (key: string) =>
    engine({
      frame: (dt: number, input: Record<string, unknown>) => {
        log('frame', [dt, input])
        input[key] = null
      },
    })
  return { calls, log, engine, taking }
})
vi.mock('./LabStage', () => import('./__fixtures__/toyStage'))
vi.mock('./pondEngine', () => ({ createPond: async () => rec.engine() }))
vi.mock('./bubblesEngine', () => ({ createBubbles: async () => rec.engine() }))
vi.mock('./harmonographEngine', () => ({ createHarmonograph: async () => rec.engine() }))
vi.mock('./kaleidoEngine', () => ({ createKaleido: async () => rec.taking('stroke') }))
vi.mock('./fluidEngine', () => ({ createFluid: async () => rec.taking('splat') }))
vi.mock('./lightningEngine', () => ({
  createLightning: async () => rec.engine({ status: async () => null }),
}))
vi.mock('../audio/synth', async (original) => ({
  ...(await original<object>()),
  noteOn: (...args: unknown[]) => rec.log('noteOn', args),
  noteOff: () => {},
}))

type Toy = ComponentType<{
  running: boolean
  setRunning: (r: boolean | ((r: boolean) => boolean)) => void
  onAdapter: () => void
}>
/** the site's own switch, which motionReduced() reads beside the system's */
const reduceMotion = () => localStorage.setItem('reduce_motion_v1', '1')
const canvas = () => document.querySelector('canvas')!

/** open a toy on a room that is `running` or still, and wait for its controls */
async function open(Toy: Toy, running = false) {
  const setRunning = vi.fn()
  render(<Toy running={running} setRunning={setRunning} onAdapter={() => {}} />)
  await act(async () => {
    for (let i = 0; i < 20 && !stage.demo; i++) await Promise.resolve()
  })
  expect(document.querySelector('.lab-controls')).not.toBeNull()
  /** a toggle counts only if it would turn a still room on */
  const started = () =>
    setRunning.mock.calls.some(([r]) => r === true || (typeof r === 'function' && r(false)))
  return { setRunning, started }
}
/** what the stage does while the room runs, or once to repaint a still one (0) */
const frame = (dt: number) => act(() => stage.demo!.frame(dt))
const frames = <T,>() => rec.calls.filter((c) => c.what === 'frame').map((c) => c.args as T)

beforeEach(() => {
  rec.calls.length = 0
  canvasBox(600, 400)
})
afterEach(() => {
  cleanup()
  localStorage.clear()
})
/** the canvas's box in CSS px: happy-dom lays nothing out */
function canvasBox(w: number, h: number) {
  Object.defineProperties(HTMLCanvasElement.prototype, {
    clientWidth: { configurable: true, get: () => w },
    clientHeight: { configurable: true, get: () => h },
    getBoundingClientRect: {
      configurable: true,
      value: () => ({ left: 0, top: 0, width: w, height: h }) as DOMRect,
    },
  })
}

const OPENERS: { name: string; Toy: Toy; ask: string | RegExp }[] = [
  { name: 'Pond', Toy: PondDemo, ask: /Splash/ },
  { name: 'Kaleidoscope', Toy: KaleidoDemo, ask: /Doodle/ },
  { name: 'Fluid', Toy: FluidDemo, ask: /Splash/ },
  { name: 'Bubbles', Toy: BubblesDemo, ask: /Blow some/ },
  { name: 'Harmonograph', Toy: HarmonographDemo, ask: '1:2' },
]

describe('under reduced motion a toy opens still, and moves when asked', () => {
  it.each(OPENERS)('$name', async ({ Toy, ask }) => {
    reduceMotion()
    const { setRunning, started } = await open(Toy)
    expect(started()).toBe(false)
    expect(rec.calls.filter((c) => c.what === 'noteOn')).toHaveLength(0)
    setRunning.mockClear()
    fireEvent.click(screen.getByRole('button', { name: ask }))
    expect(started()).toBe(true)
  })
  /* a still room with motion allowed is a pause carried over from the toy before. These toys lift
     it, as they always have: whether they should is a decision (OPEN-DECISIONS), not a side effect */
  it.each(OPENERS)('$name still opens moving where motion is allowed', async ({ Toy }) => {
    expect((await open(Toy)).started()).toBe(true)
  })
})

describe('and what it opens on is a picture', () => {
  type PondFrame = [{ drops: unknown[]; steps: number }]
  const water = () => frames<PondFrame>().map(([f]) => ({ drops: f.drops.length, steps: f.steps }))

  it('Pond: the drops have landed and spread, once, and are held there', async () => {
    reduceMotion()
    await open(PondDemo)
    const [first, ...rest] = water()
    expect(first.drops).toBe(6)
    /* far enough out to be rings: a drop is 3 to 5 cells across, and a wave crosses under a cell a
       step, so a handful of steps would still be a dot */
    expect(first.steps).toBeGreaterThanOrEqual(30)
    frame(0)
    expect(rest.concat(water().slice(1)).every((f) => f.steps === 0)).toBe(true)
  })
  it('Pond: turned over while still, it has rings in it again', async () => {
    reduceMotion()
    await open(PondDemo)
    rec.calls.length = 0
    act(() => stage.demo!.resize!())
    expect(water()).toEqual([{ drops: 6, steps: expect.any(Number) }])
    expect(water()[0].steps).toBeGreaterThanOrEqual(30)
  })
  it('Pond: in a room already moving, the drops land as it moves', async () => {
    reduceMotion()
    await open(PondDemo, true)
    expect(water().every((f) => f.steps === 0)).toBe(true)
    frame(1 / 60)
    expect(water().at(-1)?.drops).toBe(6)
    expect(water().at(-1)?.steps).toBeLessThan(10)
  })

  type Painted = [number, { stroke: { a: number[]; b: number[] } | null }]
  const strokes = () => frames<Painted>().filter(([, i]) => i.stroke)

  it('Kaleidoscope: a whole doodle is drawn, end to end, and then nothing until Run', async () => {
    reduceMotion()
    await open(KaleidoDemo)
    const drawn = strokes()
    /* a doodle closes on itself, so its last point is where its curve came in, a turn later */
    const joined = drawn.slice(1).every(([, i], k) => {
      const end = drawn[k][1].stroke!.b
      return i.stroke!.a[0] === end[0] && i.stroke!.a[1] === end[1]
    })
    expect(joined).toBe(true)
    /* all of its 2.4 seconds */
    expect(drawn.reduce((t, [dt]) => t + dt, 0)).toBeCloseTo(2.4, 1)
    frame(0)
    frame(0)
    expect(strokes()).toHaveLength(drawn.length)
    /* Run draws the next one over it, rather than moving nothing */
    frame(1 / 60)
    expect(strokes()).toHaveLength(drawn.length + 1)
  })

  type Inked = [{ first: number; segments: number; dt: number }]
  const ink = () => frames<Inked>().map(([f]) => f)
  const drawn = () => ink().reduce((n, f) => n + f.segments * f.dt, 0)

  it('Harmonograph: the whole figure is on the paper, once', async () => {
    reduceMotion()
    await open(HarmonographDemo)
    /* to where the swing has died: three hundredths of the first swing, at the fade it opens with */
    expect(Math.exp(-0.035 * 0.9 * drawn())).toBeCloseTo(0.03, 3)
    const at = ink().length
    frame(0)
    frame(1 / 60)
    expect(ink()).toHaveLength(at + 2)
    expect(drawn()).toBeCloseTo(swingEnds(0.035), 1)
  })
  it('Harmonograph: turned over, or its GPU lost, it is drawn whole again', async () => {
    reduceMotion()
    await open(HarmonographDemo)
    for (const again of [() => stage.demo!.resize!(), () => stage.remake()]) {
      rec.calls.length = 0
      await act(async () => void (await again()))
      expect(ink()[0].first).toBe(0)
      expect(drawn()).toBeCloseTo(swingEnds(0.035), 1)
    }
  })
  it('Harmonograph: in a room already moving, the pen draws it a frame at a time', async () => {
    reduceMotion()
    await open(HarmonographDemo, true)
    expect(drawn()).toBe(0)
    frame(1 / 60)
    expect(drawn()).toBeGreaterThan(0)
    expect(drawn()).toBeLessThan(1)
  })

  it('Fluid: one burst shows, and the rest wait for Run however often it is repainted', async () => {
    reduceMotion()
    await open(FluidDemo)
    const bursts = () => frames<[number, { splat: unknown }]>().filter(([, i]) => i.splat).length
    for (let i = 0; i < 4; i++) frame(0)
    expect(bursts()).toBe(1)
    for (let i = 0; i < 6; i++) frame(1 / 60)
    expect(bursts()).toBe(5)
  })
  it('Bubbles: some are already in the air', async () => {
    reduceMotion()
    await open(BubblesDemo)
    const seen = rec.calls.filter((c) => c.what === 'draw').at(-1)?.args[0] as unknown[]
    expect(seen.length).toBeGreaterThan(0)
  })
})

describe('Lightning on a resize', () => {
  type Reset = [readonly [number, number], readonly (readonly [number, number])[]]
  const sky = () => rec.calls.filter((c) => c.what === 'reset').at(-1)!.args as unknown as Reset

  it('neither starts the room nor pulls up the rod planted in it', async () => {
    reduceMotion()
    const { setRunning, started } = await open(LightningDemo)
    expect(started()).toBe(false)
    /* a rod a quarter of the way across and halfway down */
    fireEvent.pointerDown(canvas(), { clientX: 150, clientY: 200, pointerId: 1 })
    fireEvent.pointerUp(canvas(), { clientX: 150, clientY: 200, pointerId: 1 })

    setRunning.mockClear()
    canvasBox(400, 600)
    act(() => stage.demo!.resize!())
    expect(started()).toBe(false)
    const [[w, h], rods] = sky()
    expect(h).toBeGreaterThan(w)
    /* one mast, in the same place on the stage, from there down to the new ground */
    expect(new Set(rods.map(([x]) => x)).size).toBe(1)
    const top = Math.min(...rods.map(([, y]) => y))
    expect(Math.abs((rods[0][0] + 0.5) / w - 0.25)).toBeLessThanOrEqual(1 / w)
    expect(Math.abs((top + 0.5) / h - 0.5)).toBeLessThanOrEqual(1 / h)
    expect(Math.max(...rods.map(([, y]) => y))).toBeGreaterThanOrEqual(h - 2)
    const clear = screen.getByRole('button', { name: 'Clear rods' })
    expect((clear as HTMLButtonElement).disabled).toBe(false)
  })
})
