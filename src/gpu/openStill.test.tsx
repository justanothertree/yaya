// @vitest-environment happy-dom
/**
 * Under reduced motion the Lab is still until somebody asks (GpuLab), and a toy that opens still
 * should open on a picture. Four things, on the stand-in stage with each engine a recorder, so
 * what is asserted is what a toy hands its engine and the room — never a pixel:
 *   - none of the toys below starts the room itself, or plays a note, as it opens (nor Lightning,
 *     on a resize)
 *   - Pond, the kaleidoscope and the harmonograph open on what they would have drawn, not on a
 *     flat pond, a black square and blank paper — and a resize leaves a picture as well
 *   - what is pressed in a still room is seen: a Clear shows, a new floor shows
 *   - and the room still moves when somebody asks it to
 *
 * ⚠️ NOT EVERY TOY IN THE LAB. Marbling also starts the room itself under reduced motion, and has no
 * Run button to wait for: it needs its finished sheet laid as well, which PR 591 does (its row 39j).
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
      frame: (dt: number, input: Record<string, unknown>, ...rest: unknown[]) => {
        log('frame', [dt, input, ...rest])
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
/* a bubble's pop reads the audio clock, and happy-dom has none */
vi.mock('../audio/context', async (original) => ({
  ...(await original<object>()),
  sharedCtx: () => ({ currentTime: 0 }),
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
/** the canvas is another size: the toy is told, and LabStage repaints it if the room is still */
const resizeTo = (w: number, h: number, still = true) =>
  act(() => {
    Object.assign(canvas(), { width: w, height: h })
    stage.demo!.resize!()
    if (still) stage.demo!.frame(0)
  })
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const key = (k: string) => fireEvent.keyDown(document.querySelector('.lab-keys')!, { key: k })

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
  it.each(OPENERS)(
    '$name: turning the phone does not start it, or play a note',
    async ({ Toy }) => {
      reduceMotion()
      const { setRunning, started } = await open(Toy)
      setRunning.mockClear()
      rec.calls.length = 0
      resizeTo(750, 240)
      expect(started()).toBe(false)
      expect(rec.calls.map((c) => c.what)).not.toContain('noteOn')
    },
  )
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
  it('Pond: and they are the same rings, each where it was in the picture', async () => {
    reduceMotion()
    await open(PondDemo)
    type Cells = [{ drops: { x: number; y: number }[] }]
    /** where the drops of the newest picture are, as fractions of the water they fell in */
    const at = () => {
      const [w, h] = rec.calls.filter((c) => c.what === 'fill').at(-1)!.args as [number, number]
      const { drops } = frames<Cells>()
        .map(([f]) => f)
        .filter((f) => f.drops.length)
        .at(-1)!
      return drops.flatMap((d) => [d.x / w, d.y / h])
    }
    const opened = at()
    expect(new Set(opened).size).toBe(12)
    for (const [w, h] of [
      [592, 400],
      [240, 700],
    ]) {
      canvasBox(w, h)
      rec.calls.length = 0
      resizeTo(w, h)
      at().forEach((v, i) => expect(v).toBeCloseTo(opened[i], 9))
    }
  })
  it('Pond: in a room already moving, the drops land as it moves', async () => {
    reduceMotion()
    await open(PondDemo, true)
    expect(water().every((f) => f.steps === 0)).toBe(true)
    frame(1 / 60)
    expect(water().at(-1)?.drops).toBe(6)
    expect(water().at(-1)?.steps).toBeLessThan(10)
  })

  it('Pond: a floor or a depth pressed while still is the one drawn, and the water stays put', async () => {
    type Bed = [{ floor: string; depth: number; steps: number }]
    reduceMotion()
    await open(PondDemo)
    const { depth: shallow } = frames<Bed>().at(-1)![0]
    const bed = (ask: () => void) => {
      rec.calls.length = 0
      ask()
      expect(frames<Bed>().every(([f]) => f.steps === 0)).toBe(true)
      return frames<Bed>().at(-1)?.[0]
    }
    expect(bed(() => press('Sand'))?.floor).toBe('sand')
    expect(bed(() => key('2'))?.floor).toBe('pebbles')
    expect(bed(() => press('Deep'))?.depth).toBeGreaterThan(shallow)
    expect(bed(() => key('d'))?.depth).toBe(shallow)
  })
  /* a room paused under a toy that lifts the pause: it is about to move, so nothing is finished */
  it('Pond: with motion allowed, a pause carried over does not open on spread rings', async () => {
    await open(PondDemo)
    expect(water().length).toBeGreaterThan(0)
    expect(water().every((f) => f.steps === 0)).toBe(true)
  })

  type Painted = [number, { stroke: { a: number[]; b: number[] } | null }, boolean?]
  const strokes = () => frames<Painted>().filter(([, i]) => i.stroke)
  const seconds = () => strokes().reduce((t, [dt]) => t + dt, 0)

  it('Kaleidoscope: a whole doodle is drawn, end to end, and then nothing until Run', async () => {
    reduceMotion()
    await open(KaleidoDemo)
    const drawn = strokes()
    const joined = drawn.slice(1).every(([, i], k) => {
      const end = drawn[k][1].stroke!.b
      return i.stroke!.a[0] === end[0] && i.stroke!.a[1] === end[1]
    })
    expect(joined).toBe(true)
    /* all of its 2.4 seconds, in steps no longer than a running room's at 60 frames a second:
       a stroke is straight, so longer ones put corners in the curve */
    expect(seconds()).toBeCloseTo(2.4, 1)
    expect(Math.max(...drawn.map(([dt]) => dt))).toBeLessThanOrEqual(1 / 60)
    /* the screen is drawn once for the lot, by the stage's own frame after it */
    expect(drawn.every(([, , shown]) => shown === false)).toBe(true)
    expect(frames<Painted>().at(-1)![2]).not.toBe(false)
    frame(0)
    frame(0)
    expect(strokes()).toHaveLength(drawn.length)
    /* Run draws the next one over it, rather than moving nothing */
    frame(1 / 60)
    expect(strokes()).toHaveLength(drawn.length + 1)
  })
  /* the engine carries the painting to the new size (kaleidoEngine.test.ts), so it is left alone */
  it('Kaleidoscope: turned over while still, nothing is painted on top of it', async () => {
    reduceMotion()
    await open(KaleidoDemo)
    rec.calls.length = 0
    resizeTo(750, 240)
    expect(rec.calls.map((c) => c.what)).toEqual(['resize', 'frame'])
    expect(strokes()).toHaveLength(0)
  })
  it('Kaleidoscope: with motion allowed, a pause carried over does not open on a finished doodle', async () => {
    await open(KaleidoDemo)
    expect(frames()).not.toHaveLength(0)
    expect(strokes()).toHaveLength(0)
  })
  it('Kaleidoscope: in a room already moving, it is drawn as the room moves', async () => {
    reduceMotion()
    await open(KaleidoDemo, true)
    expect(strokes()).toHaveLength(0)
    for (let i = 0; i < 3; i++) frame(1 / 60)
    expect(strokes().length).toBeGreaterThan(0)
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
  it('Harmonograph: with motion allowed, a pause carried over opens on paper for the pen', async () => {
    await open(HarmonographDemo)
    expect(ink()).not.toHaveLength(0)
    expect(drawn()).toBe(0)
  })
  it('Harmonograph: in a room already moving, the pen draws it a frame at a time', async () => {
    reduceMotion()
    await open(HarmonographDemo, true)
    expect(drawn()).toBe(0)
    frame(1 / 60)
    expect(drawn()).toBeGreaterThan(0)
    expect(drawn()).toBeLessThan(1)
  })

  const bursts = () =>
    frames<[number, { splat: unknown }]>().flatMap(([, i]) => (i.splat ? [i.splat] : []))

  it('Fluid: one burst shows, and the rest wait for Run however often it is repainted', async () => {
    reduceMotion()
    await open(FluidDemo)
    for (let i = 0; i < 4; i++) frame(0)
    expect(bursts()).toHaveLength(1)
    for (let i = 0; i < 6; i++) frame(1 / 60)
    expect(bursts()).toHaveLength(5)
  })
  it('Fluid: turned over and over while still, it is that same burst each time', async () => {
    reduceMotion()
    await open(FluidDemo)
    const [first] = bursts()
    rec.calls.length = 0
    for (let i = 0; i < 6; i++) resizeTo(...((i % 2 ? [600, 400] : [750, 240]) as [number, number]))
    expect(bursts()).toEqual(Array(6).fill(first))
    /* and Run still has the other four to land */
    rec.calls.length = 0
    for (let i = 0; i < 6; i++) frame(1 / 60)
    expect(bursts()).toHaveLength(4)
    expect(bursts()).not.toContainEqual(first)
    /* they have moved since, so there is no waiting burst to put back */
    rec.calls.length = 0
    resizeTo(750, 240)
    expect(bursts()).toHaveLength(0)
  })
  it('Fluid: in a room already moving, a resize lands no burst out of turn', async () => {
    reduceMotion()
    await open(FluidDemo, true)
    rec.calls.length = 0
    resizeTo(750, 240, false)
    frame(0)
    expect(bursts()).toHaveLength(0)
  })
  it('Bubbles: some are already in the air', async () => {
    reduceMotion()
    await open(BubblesDemo)
    expect(air().length).toBeGreaterThan(0)
  })
  it('Bubbles: turned over while still, every one is on the new stage', async () => {
    reduceMotion()
    await open(BubblesDemo)
    const before = air()
    /* a phone turned to landscape: they hung at 340 of 400, which is under this floor */
    expect(before.every((b) => b.y > 240)).toBe(true)
    resizeTo(750, 240)
    expect(air()).toHaveLength(before.length)
    for (const b of air()) {
      expect(b.x).toBeGreaterThanOrEqual(b.r)
      expect(b.x).toBeLessThanOrEqual(750 - b.r)
      expect(b.y).toBeGreaterThanOrEqual(b.r)
      expect(b.y).toBeLessThanOrEqual(240 - b.r)
    }
  })
  it('Bubbles: in a room already moving, a resize leaves them to its walls', async () => {
    reduceMotion()
    await open(BubblesDemo, true)
    const before = air()
    resizeTo(750, 240, false)
    frame(0)
    expect(air()).toEqual(before)
  })
})

type Afloat = { x: number; y: number; r: number }
/** the bubbles as last drawn */
const air = () => rec.calls.filter((c) => c.what === 'draw').at(-1)!.args[0] as Afloat[]

describe('what is pressed in a still room is seen', () => {
  type Blank = (args: unknown[]) => boolean
  const CLEARS: { name: string; Toy: Toy; button: string | RegExp; blank: Blank }[] = [
    {
      name: 'Kaleidoscope',
      Toy: KaleidoDemo,
      button: 'Clear',
      blank: ([dt, i, shown]) => dt === 0 && !(i as { stroke: unknown }).stroke && shown !== false,
    },
    {
      name: 'Fluid',
      Toy: FluidDemo,
      button: 'Clear',
      blank: ([dt, i]) => dt === 0 && !(i as { splat: unknown }).splat,
    },
    {
      name: 'Harmonograph',
      Toy: HarmonographDemo,
      button: /Clean paper/,
      blank: ([f]) => (f as { segments: number }).segments === 0,
    },
  ]
  const WAYS = CLEARS.flatMap((c) => [
    { ...c, how: 'the button', ask: () => press(c.button) },
    { ...c, how: 'C', ask: () => key('c') },
  ])
  it.each(WAYS)('$name, cleared with $how, is drawn once, empty', async ({ Toy, ask, blank }) => {
    reduceMotion()
    const { setRunning } = await open(Toy)
    rec.calls.length = 0
    ask()
    expect(rec.calls.map((c) => c.what)).toEqual(['clear', 'frame'])
    expect(blank(rec.calls[1].args)).toBe(true)
    expect(setRunning).not.toHaveBeenCalled()
  })
  it.each(CLEARS)('$name, cleared and then turned over, stays clear', async (c) => {
    reduceMotion()
    await open(c.Toy)
    press(c.button)
    rec.calls.length = 0
    resizeTo(750, 240)
    expect(frames<unknown[]>().length).toBeGreaterThan(0)
    expect(frames<unknown[]>().every((args) => c.blank(args))).toBe(true)
  })
  it.each(WAYS)('$name, cleared with $how while moving, waits for its next frame', async (c) => {
    reduceMotion()
    await open(c.Toy, true)
    rec.calls.length = 0
    c.ask()
    expect(rec.calls.map((r) => r.what)).toEqual(['clear'])
  })
  /* there is no Run button to start it again with */
  it('Harmonograph: cleaned while moving, the pen goes on drawing', async () => {
    await open(HarmonographDemo, true)
    frame(1 / 60)
    press(/Clean paper/)
    rec.calls.length = 0
    frame(1 / 60)
    expect(frames<[{ segments: number }]>()[0][0].segments).toBeGreaterThan(0)
  })
  it('Fluid: cleared while still, the splash that was waiting for Run does not refill it', async () => {
    reduceMotion()
    await open(FluidDemo)
    press('Clear')
    rec.calls.length = 0
    for (let i = 0; i < 6; i++) frame(1 / 60)
    const landed = frames<[number, { splat: unknown }]>().map(([, i]) => i.splat)
    expect(landed).toEqual(Array(6).fill(null))
  })
  type Doodled = [number, { stroke: unknown }]
  const doodled = () => frames<Doodled>().filter(([, i]) => i.stroke)
  it('Kaleidoscope: cleared while still, Run does not doodle over what you draw next', async () => {
    reduceMotion()
    await open(KaleidoDemo)
    press('Clear')
    rec.calls.length = 0
    for (let i = 0; i < 6; i++) frame(1 / 60)
    expect(frames()).toHaveLength(6)
    expect(doodled()).toHaveLength(0)
  })
  it('Kaleidoscope: cleared while moving, a doodle half drawn goes on', async () => {
    await open(KaleidoDemo, true)
    frame(1 / 60)
    press('Clear')
    rec.calls.length = 0
    frame(1 / 60)
    expect(doodled()).toHaveLength(1)
  })
  it('Kaleidoscope: how many ways it repeats, and its mirror, change the picture already there', async () => {
    reduceMotion()
    const { setRunning } = await open(KaleidoDemo)
    const folds = (ask: () => void) => {
      rec.calls.length = 0
      ask()
      expect(rec.calls.map((c) => c.what)).toEqual(['frame'])
      const [, i] = frames<[number, { n: number; mirror: boolean; stroke: unknown }]>()[0]
      expect(i.stroke).toBeNull()
      return [i.n, i.mirror]
    }
    expect(folds(() => press('4'))).toEqual([4, true])
    expect(folds(() => key('s'))).toEqual([6, true])
    expect(folds(() => press('Mirror'))).toEqual([6, false])
    expect(folds(() => key('m'))).toEqual([6, true])
    expect(setRunning).not.toHaveBeenCalled()
  })

  it.each([
    { how: 'the button', ask: () => press(/Rain/) },
    { how: 'R', ask: () => key('r') },
  ])('Pond: rain switched on with $how starts the room, and off does not', async ({ ask }) => {
    reduceMotion()
    const { setRunning, started } = await open(PondDemo)
    const raining = () => screen.getByRole('button', { name: /Rain/ }).getAttribute('aria-pressed')
    ask()
    expect(raining()).toBe('true')
    expect(started()).toBe(true)
    setRunning.mockClear()
    ask()
    expect(raining()).toBe('false')
    expect(setRunning).not.toHaveBeenCalled()
  })

  it('Bubbles: a tap on one starts the room, and it bursts', async () => {
    reduceMotion()
    const { started } = await open(BubblesDemo)
    const { length } = air()
    const { x, y } = air()[0]
    fireEvent.pointerDown(canvas(), { clientX: x, clientY: y, pointerId: 1 })
    fireEvent.pointerUp(canvas(), { clientX: x, clientY: y, pointerId: 1 })
    expect(started()).toBe(true)
    for (let i = 0; i < 20; i++) frame(1 / 60)
    expect(air()).toHaveLength(length - 1)
  })
  it.each([
    { how: 'the button', ask: () => press(/Pop them all/) },
    { how: 'P', ask: () => key('p') },
  ])('Bubbles: popped all at once with $how, they burst; none left, nothing starts', async (c) => {
    reduceMotion()
    const { setRunning, started } = await open(BubblesDemo)
    c.ask()
    expect(started()).toBe(true)
    for (let i = 0; i < 20; i++) frame(1 / 60)
    expect(air()).toHaveLength(0)
    setRunning.mockClear()
    c.ask()
    expect(setRunning).not.toHaveBeenCalled()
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
