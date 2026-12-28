// @vitest-environment happy-dom
/**
 * Toys driven on the REAL LabStage, over a GPU that is only an object (the Lab audit of 22 Dec
 * 2026). navigator.gpu, the canvas's context and the ResizeObserver are stand-ins and each toy's
 * engine is a recorder, so LabStage's own boot, pause frame and resize path run as written and
 * what is asserted is what a toy hands its engine and the room — never a pixel. The pictures were
 * read in a browser; the commits say where.
 *
 * Most of it is GpuLab's rule for reduced motion, "STILL UNTIL ASKED … Run is somebody choosing
 * to watch it move", and the two things a paused toy owes it:
 *   - it does not start itself. Five toys started the room from `make` (Harmonograph with two
 *     notes as well), and Lightning from any resize — which also pulled up its rods.
 *   - its still picture follows its controls. Pond's floor and Snowflake's weather were drawn from
 *     a ref that is only written on the NEXT render, so a paused press showed the press before.
 * The last is Jigsaw's 🔀 New puzzle, whose "Sure?" an older arming's timer could end early.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BubblesDemo } from './BubblesDemo'
import { FluidDemo } from './FluidDemo'
import { HarmonographDemo } from './HarmonographDemo'
import { JigsawDemo } from './JigsawDemo'
import { KaleidoDemo } from './KaleidoDemo'
import { LightningDemo } from './LightningDemo'
import { PALETTES } from './palettes'
import { PondDemo } from './PondDemo'
import { SnowflakeDemo } from './SnowflakeDemo'
import { StrutDemo } from './StrutDemo'
import { WEATHERS } from './snowflake'

type Call = { of: string; what: string; args: unknown[] }
const rec = vi.hoisted(() => {
  /** every call a toy makes on its engine and the synth, its arguments copied as they were then */
  const calls: Call[] = []
  const copy = (a: unknown) => {
    try {
      return structuredClone(a)
    } catch {
      return a
    }
  }
  const log = (of: string, what: string, args: unknown[]) =>
    void calls.push({ of, what, args: args.map(copy) })
  /** an engine that answers every method by writing it down; `own` overrides a method */
  const engine = (of: string, own: Record<string, unknown> = {}) =>
    new Proxy(own, {
      get: (t, k) =>
        typeof k !== 'string' || k === 'then'
          ? undefined
          : k in t
            ? t[k]
            : (...args: unknown[]) => log(of, k, args),
    })
  return { calls, log, engine }
})

vi.mock('./pondEngine', () => ({ createPond: async () => rec.engine('pond') }))
vi.mock('./snowflakeEngine', () => ({ createSnowflake: async () => rec.engine('snowflake') }))
vi.mock('./bubblesEngine', () => ({ createBubbles: async () => rec.engine('bubbles') }))
vi.mock('./jigsawEngine', () => ({ createJigsaw: async () => rec.engine('jigsaw') }))
vi.mock('./strutEngine', () => ({ createStrut: async () => rec.engine('strut') }))
vi.mock('./harmonographEngine', () => ({
  createHarmonograph: async () => rec.engine('harmonograph'),
}))
/* these two engines take the frame's stroke or splat and clear it, which a toy relies on */
vi.mock('./kaleidoEngine', () => ({
  createKaleido: async () =>
    rec.engine('kaleido', {
      frame: (dt: number, input: { stroke: unknown }) => {
        rec.log('kaleido', 'frame', [dt, input])
        input.stroke = null
      },
    }),
}))
vi.mock('./fluidEngine', () => ({
  createFluid: async () =>
    rec.engine('fluid', {
      frame: (dt: number, input: { splat: unknown }) => {
        rec.log('fluid', 'frame', [dt, input])
        input.splat = null
      },
    }),
}))
/* the leader never reports back, so a bolt stays growing */
vi.mock('./lightningEngine', () => ({
  createLightning: async () => rec.engine('lightning', { status: async () => null }),
}))
vi.mock('../audio/synth', async (original) => ({
  ...(await original<typeof import('../audio/synth')>()),
  noteOn: (...args: unknown[]) => rec.log('synth', 'noteOn', args),
  noteOff: () => {},
}))

/* ── the stand-in GPU: enough for LabStage to boot, nothing for anything to draw with */
/** take the newest device away, as a driver reset does */
let loseDevice = () => {}
Object.defineProperty(navigator, 'gpu', {
  configurable: true,
  value: {
    requestAdapter: async () => ({
      requestDevice: async () => ({
        lost: new Promise((lost) => {
          loseDevice = () => lost({ reason: 'unknown', message: 'a test took it' })
        }),
        addEventListener: () => {},
        destroy: () => {},
      }),
    }),
    getPreferredCanvasFormat: () => 'bgra8unorm',
  },
})
/** the canvas's box in CSS px; a test changes it and then tells the observers */
const box = { w: 800, h: 500 }
const canvasProto = HTMLCanvasElement.prototype
const plainContext = canvasProto.getContext as (this: HTMLCanvasElement, kind: string) => unknown
Object.defineProperties(canvasProto, {
  clientWidth: { configurable: true, get: () => box.w },
  clientHeight: { configurable: true, get: () => box.h },
  getBoundingClientRect: {
    configurable: true,
    value: () => ({ left: 0, top: 0, x: 0, y: 0, width: box.w, height: box.h }) as DOMRect,
  },
  getContext: {
    configurable: true,
    value(this: HTMLCanvasElement, kind: string) {
      if (kind === 'webgpu') return { configure() {}, unconfigure() {} }
      return plainContext.call(this, kind)
    },
  },
})
const observers: (() => void)[] = []
vi.stubGlobal(
  'ResizeObserver',
  class {
    readonly seen: () => void
    constructor(seen: () => void) {
      this.seen = seen
    }
    observe() {
      observers.push(this.seen)
    }
    unobserve() {}
    disconnect() {}
  },
)

const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
type Toy = ComponentType<{
  running: boolean
  setRunning: (r: boolean | ((r: boolean) => boolean)) => void
  onAdapter: () => void
}>

/** open a toy the way GpuLab does and wait until it is live (its controls show) */
async function open(Toy: Toy, running: boolean) {
  const setRunning = vi.fn()
  const view = render(<Toy running={running} setRunning={setRunning} onAdapter={() => {}} />)
  for (let i = 0; i < 50 && !document.querySelector('.lab-controls'); i++) await wait(10)
  expect(document.querySelector('.lab-controls')).not.toBeNull()
  await wait(30)
  const run = (r: boolean) =>
    view.rerender(<Toy running={r} setRunning={setRunning} onAdapter={() => {}} />)
  return { setRunning, run }
}
/** the stage changes shape, and LabStage hears about it the way a browser tells it */
const reshape = (w: number, h: number) =>
  act(() => {
    box.w = w
    box.h = h
    for (const seen of observers) seen()
  })
const callsOf = (of: string, what: string) =>
  rec.calls.filter((c) => c.of === of && c.what === what)
const last = <T,>(of: string, what: string) => callsOf(of, what).at(-1)?.args as T
/** GpuLab's own answer for reduced motion: the site switch, which motionReduced() also reads */
const reduceMotion = () => localStorage.setItem('reduce_motion_v1', '1')
/** did anything start the room? A toggle counts only if it would turn a still room on */
const started = (s: ReturnType<typeof vi.fn>) =>
  s.mock.calls.some(([r]) => r === true || (typeof r === 'function' && r(false) === true))

beforeEach(() => {
  rec.calls.length = 0
  observers.length = 0
  box.w = 800
  box.h = 500
})
afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('a paused toy draws the setting it was just given', () => {
  type PondFrame = { floor: string; depth: number; steps: number; drops: unknown[] }

  it('Pond: the floor pressed is the floor drawn, by button or key, and so is the depth', async () => {
    await open(PondDemo, false)
    rec.calls.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'Sand' }))
    await wait(20)
    expect(last<[PondFrame]>('pond', 'frame')?.[0].floor).toBe('sand')

    rec.calls.length = 0
    fireEvent.keyDown(document.querySelector('.lab-keys')!, { key: '2' })
    await wait(20)
    expect(screen.getByRole('button', { name: 'Pebbles' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(last<[PondFrame]>('pond', 'frame')?.[0].floor).toBe('pebbles')

    const shallow = last<[PondFrame]>('pond', 'frame')[0].depth
    rec.calls.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'Deep' }))
    await wait(20)
    expect(last<[PondFrame]>('pond', 'frame')?.[0].depth).toBeGreaterThan(shallow)

    /* and a still pond stays still: none of those redraws moved the water */
    expect(callsOf('pond', 'frame').every((c) => (c.args[0] as PondFrame).steps === 0)).toBe(true)
  })

  it('Snowflake: a new weather is shaded with the air its flake was grown in', async () => {
    type Flake = { weather: { name: string; beta: number } }
    await open(SnowflakeDemo, false)
    rec.calls.length = 0
    fireEvent.click(screen.getByRole('button', { name: WEATHERS.feather.name }))
    await wait(20)
    const [air] = last<[number]>('snowflake', 'reset')
    const resetAt = rec.calls.findIndex((c) => c.of === 'snowflake' && c.what === 'reset')
    const drawnAfter = rec.calls.slice(resetAt).filter((c) => c.what === 'frame')
    expect(drawnAfter.length).toBeGreaterThan(0)
    for (const f of drawnAfter) {
      expect((f.args[0] as Flake).weather.name).toBe(WEATHERS.feather.name)
      expect((f.args[0] as Flake).weather.beta).toBe(air)
    }
  })
})

/** a fluid frame that lands a splat: a burst, a blossom or a finger's stroke */
const fluidSplat = (c: Call) =>
  c.of === 'fluid' && c.what === 'frame' && (c.args[1] as { splat: unknown }).splat !== null

/**
 * Each toy's opening content, and the control that asks for motion. `opening` is read once Run is
 * pressed, so a fix that quietly dropped the opening splash (or doodle, or swing) would fail it.
 */
const OPENERS: {
  name: string
  Toy: Toy
  ask: string | RegExp
  opening: (c: Call) => boolean
}[] = [
  {
    name: 'Pond',
    Toy: PondDemo,
    ask: /Splash/,
    opening: (c) =>
      c.of === 'pond' && c.what === 'frame' && (c.args[0] as { drops: unknown[] }).drops.length > 0,
  },
  {
    name: 'Kaleido',
    Toy: KaleidoDemo,
    ask: /Doodle/,
    opening: (c) =>
      c.of === 'kaleido' &&
      c.what === 'frame' &&
      (c.args[1] as { stroke: unknown }).stroke !== null,
  },
  { name: 'Fluid', Toy: FluidDemo, ask: /Splash/, opening: fluidSplat },
  {
    name: 'Bubbles',
    Toy: BubblesDemo,
    ask: /Blow some/,
    opening: (c) => c.of === 'bubbles' && c.what === 'draw' && (c.args[0] as []).length > 0,
  },
  {
    name: 'Harmonograph',
    Toy: HarmonographDemo,
    ask: '1:2',
    opening: (c) =>
      c.of === 'harmonograph' &&
      c.what === 'frame' &&
      (c.args[0] as { segments: number }).segments > 0,
  },
]

describe('under reduced motion a toy opens still, and moves when asked', () => {
  it.each(OPENERS)('$name', async ({ Toy, ask, opening }) => {
    reduceMotion()
    const { setRunning, run } = await open(Toy, false)
    await wait(50)
    expect(started(setRunning)).toBe(false)
    expect(callsOf('synth', 'noteOn')).toHaveLength(0)

    /* Run: what it opened with is still there to watch */
    run(true)
    await wait(120)
    expect(rec.calls.some(opening)).toBe(true)

    /* paused again, the toy's own control still asks for motion */
    run(false)
    await wait(20)
    setRunning.mockClear()
    fireEvent.click(screen.getByRole('button', { name: ask }))
    expect(started(setRunning)).toBe(true)
  })

  it('Fluid: its opening bursts wait for Run, whatever re-renders the still pool meanwhile', async () => {
    /* ⚠️ A STILL FRAME IS ASKED FOR AFTER EVERY RENDER OF A PAUSED TOY (LabStage), and Fluid's
       frame took a queued burst on every call, still or not — so each filter click or Swirl nudge
       landed one more of the five on a pool that was not moving, with the button still on Run */
    reduceMotion()
    const { run } = await open(FluidDemo, false)
    const splats = () => callsOf('fluid', 'frame').filter(fluidSplat).length
    expect(splats()).toBe(1)

    /* the room re-rendered for nothing, a colour, and the Swirl slider: each a still frame */
    const before = callsOf('fluid', 'frame').length
    for (let i = 0; i < 3; i++) {
      run(false)
      await wait(30)
    }
    fireEvent.click(screen.getByRole('button', { name: PALETTES.sea.name }))
    await wait(30)
    const [swirl] = document.querySelectorAll<HTMLInputElement>('input[type=range]')
    for (const v of ['21', '22']) {
      fireEvent.change(swirl, { target: { value: v } })
      await wait(30)
    }
    /* the stage did draw the still pool again, each time, and none of those carried a burst */
    expect(callsOf('fluid', 'frame').length - before).toBeGreaterThanOrEqual(6)
    expect(callsOf('fluid', 'frame').every((c) => c.args[0] === 0)).toBe(true)
    expect(splats()).toBe(1)

    /* Run: the other four land, one a frame */
    run(true)
    await wait(150)
    expect(splats()).toBe(5)
  })

  it('and so does a Try again, which builds the toy afresh', async () => {
    /* `make` runs again on a Try again, and Fluid splashed in every one */
    reduceMotion()
    const { setRunning } = await open(FluidDemo, false)
    expect(started(setRunning)).toBe(false)
    await act(async () => loseDevice())
    setRunning.mockClear()
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    for (let i = 0; i < 50 && !document.querySelector('.lab-controls'); i++) await wait(10)
    expect(document.querySelector('.lab-controls')).not.toBeNull()
    await wait(50)
    expect(started(setRunning)).toBe(false)
  })
})

describe('with motion allowed, today’s opening is kept (a product call, parked)', () => {
  /* GpuLab starts the room running when motion is allowed, so a toy opening on a still room means
     a pause carried over from the toy before it. These toys lift it, as they always have — kept
     here so a change to it is a decision rather than a side effect. */
  it.each(OPENERS)('$name lifts a carried-over pause', async ({ Toy }) => {
    const { setRunning } = await open(Toy, false)
    expect(started(setRunning)).toBe(true)
  })
})

describe('Strut: a still frame asked again is the same picture', () => {
  /* ⚠️ LabStage ASKS A PAUSED TOY FOR frame(0) AFTER EVERY RENDER, and its contract says that
     must be safe to ask any number of times. Strut's follow camera eased toward the creature on
     every call, dt = 0 included, so each unrelated render panned a paused walk another 6% — its
     own Sound toggle, ten presses, moved the creature 40 px across a still stage */
  type View = { cam: [number, number] }
  const cams = () => callsOf('strut', 'frame').map((c) => (c.args[0] as View).cam)
  const sound = () => fireEvent.click(screen.getByRole('button', { name: 'Sound' }))

  it('opened still, re-renders and Sound presses leave the camera where it was', async () => {
    reduceMotion()
    const { run } = await open(StrutDemo, false)
    for (let i = 0; i < 4; i++) {
      run(false)
      await wait(30)
      sound()
      await wait(30)
    }
    /* the stage asked again each time, and every answer stood in the same place */
    expect(cams().length).toBeGreaterThanOrEqual(9)
    expect(new Set(cams().map(([x, y]) => `${x} ${y}`)).size).toBe(1)
  })

  it('stopped mid-follow, it stays mid-follow; the editor still snaps to the body', async () => {
    const { run } = await open(StrutDemo, true)
    await wait(150)
    run(false)
    await wait(30)
    const [x] = cams().at(-1)!
    /* walking, the camera was moving and had not caught up: a still frame that eased would show */
    const moving = cams()
      .slice(-4)
      .map(([cx]) => cx)
    expect(new Set(moving).size).toBeGreaterThan(1)
    rec.calls.length = 0
    for (let i = 0; i < 4; i++) {
      sound()
      await wait(30)
    }
    expect(cams().length).toBeGreaterThanOrEqual(4)
    expect(cams().every(([cx]) => cx === x)).toBe(true)

    /* ✏️ Body draws the creature where it is being built, at once, still or not */
    fireEvent.click(screen.getByRole('button', { name: '✏️ Body' }))
    await wait(30)
    expect(cams().at(-1)).toEqual([0, 1])
  })

  /* ⚠️ BUT A STILL FRAME THAT NEVER MOVES THE CAMERA CAN LEAVE IT LOOKING AT NOTHING. The editor
     puts the camera on the body being built, and "From the start" puts the creature back at the
     start, both while the room is still — and with no ease, the camera stayed where the walk had
     been: measured in Chromium, 0 of the creature's pixels on a paused stage until Play. "On
     screen" here is the picture's own width — the stage's canvas, at the frame's scale, either
     side of the camera — never the camera's target */
  type Drawn = View & { scale: number; joints: number[] }
  const drawn = () => callsOf('strut', 'frame').at(-1)!.args[0] as Drawn
  const offScreen = (f: Drawn, cam = f.cam[0]) => {
    const half = document.querySelector('canvas')!.width / 2 / f.scale
    return f.joints.filter((_, i) => i % 2 === 0 && Math.abs(f.joints[i] - cam) > half).length
  }
  /** walk until the creature has left the picture the start would show, then stop */
  const walkAway = async (run: (r: boolean) => void) => {
    run(true)
    for (let i = 0; i < 100 && offScreen(drawn(), 0) === 0; i++) await wait(50)
    run(false)
    await wait(30)
    /* the walk took it somewhere a camera at the start cannot see, or the test proves nothing */
    expect(offScreen(drawn(), 0)).toBeGreaterThan(0)
    expect(offScreen(drawn())).toBe(0)
  }

  it('a look in the editor, closed while still, shows the creature where the walk left it', async () => {
    const { run } = await open(StrutDemo, false)
    await walkAway(run)
    fireEvent.click(screen.getByRole('button', { name: '✏️ Body' }))
    await wait(30)
    fireEvent.click(screen.getByRole('button', { name: '✏️ Body' }))
    await wait(30)
    expect(offScreen(drawn())).toBe(0)
    /* and it is a still frame like any other: asked again, it stands in the same place */
    const at = drawn().cam
    sound()
    await wait(30)
    expect(drawn().cam).toEqual(at)
  })

  it('running, "From the start" pans back as it always has, many small steps and not one', async () => {
    const { run } = await open(StrutDemo, true)
    for (let i = 0; i < 100 && offScreen(drawn(), 0) === 0; i++) await wait(50)
    const from = drawn().cam[0]
    rec.calls.length = 0
    fireEvent.click(screen.getByRole('button', { name: '⏮ From the start' }))
    await wait(200)
    const xs = cams().map(([x]) => x)
    expect(xs.length).toBeGreaterThan(3)
    /* the first step back covers a small part of the way it went in that time; a cut would be all */
    expect(from - xs[0]).toBeLessThan((from - xs.at(-1)!) / 2)
    run(false)
  })

  it('"From the start" while still shows the creature back at the start', async () => {
    const { run } = await open(StrutDemo, false)
    await walkAway(run)
    fireEvent.click(screen.getByRole('button', { name: '⏮ From the start' }))
    await wait(30)
    expect(offScreen(drawn())).toBe(0)
    const at = drawn().cam
    sound()
    await wait(30)
    expect(drawn().cam).toEqual(at)
  })
})

describe('Lightning on a resize', () => {
  type Rods = readonly (readonly [number, number])[]
  /** the planted cell of each rod: the top of its mast */
  const tops = (rods: Rods) => {
    const byX = new Map<number, number>()
    for (const [x, y] of rods) byX.set(x, Math.min(y, byX.get(x) ?? Infinity))
    return [...byX]
  }

  it('neither starts the room nor pulls up the rods planted in it', async () => {
    reduceMotion()
    const { setRunning } = await open(LightningDemo, false)
    expect(started(setRunning)).toBe(false)

    /* a rod a quarter of the way across and halfway down */
    const canvas = document.querySelector('canvas')!
    fireEvent.pointerDown(canvas, { clientX: 0.25 * box.w, clientY: 0.5 * box.h, pointerId: 1 })
    fireEvent.pointerUp(canvas, { clientX: 0.25 * box.w, clientY: 0.5 * box.h, pointerId: 1 })
    await wait(20)
    expect(tops(last<[unknown, Rods]>('lightning', 'reset')[1])).toHaveLength(1)

    /* the stage turns from landscape to portrait, as a phone does */
    setRunning.mockClear()
    rec.calls.length = 0
    await reshape(400, 500)
    await wait(20)
    expect(started(setRunning)).toBe(false)

    const [grid, rods] = last<[readonly [number, number], Rods]>('lightning', 'reset')
    expect(grid[1]).toBeGreaterThan(grid[0])
    const planted = tops(rods)
    expect(planted).toHaveLength(1)
    const [[x, y]] = planted
    /* the rod is still where the finger was, within a cell of the new sky */
    expect(Math.abs((x + 0.5) / grid[0] - 0.25)).toBeLessThanOrEqual(1 / grid[0])
    expect(Math.abs((y + 0.5) / grid[1] - 0.5)).toBeLessThanOrEqual(1 / grid[1])
    /* and its mast still reaches down to the ground of the new sky */
    expect(Math.max(...rods.map(([, yy]) => yy))).toBeGreaterThanOrEqual(grid[1] - 2)
    expect((screen.getByRole('button', { name: 'Clear rods' }) as HTMLButtonElement).disabled).toBe(
      false,
    )
    /* the still sky was drawn again at its new size */
    expect(callsOf('lightning', 'frame').length).toBeGreaterThan(0)
  })
})

describe('Jigsaw: a second thought lasts as long as it says', () => {
  const button = () => screen.getByRole('button', { name: /New puzzle|Press again/ })
  const press = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))

  it('only the newest arming of 🔀 New puzzle runs out, and none outlives the toy', async () => {
    const { unmount } = render(
      <JigsawDemo running={true} setRunning={() => {}} onAdapter={() => {}} />,
    )
    for (let i = 0; i < 50 && !document.querySelector('.lab-controls'); i++) await wait(10)
    await wait(30)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const later = (ms: number) => act(() => vi.advanceTimersByTime(ms))
      /* a puzzle under way, armed, then thrown away for a fresh one */
      press(/Place one/)
      press(/New puzzle/)
      expect(button().textContent).toMatch(/Press again/)
      press(/Press again/)
      await act(async () => {})
      expect(button().textContent).toMatch(/New puzzle/)

      /* the fresh one under way too, and armed a second and a half after the first arming */
      press(/Place one/)
      await later(1500)
      press(/New puzzle/)
      expect(button().textContent).toMatch(/Press again/)
      /* the first arming's four seconds are up; the second's are not */
      await later(2800)
      expect(button().textContent).toMatch(/Press again/)
      /* and the second's run out in their turn */
      await later(1300)
      expect(button().textContent).toMatch(/New puzzle/)

      /* armed once more, and the toy goes: nothing is left waiting to run */
      press(/Place one/)
      press(/New puzzle/)
      unmount()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
