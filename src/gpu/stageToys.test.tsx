// @vitest-environment happy-dom
/**
 * Toys driven on the REAL LabStage, over a GPU that is only an object (the Lab audit of 22 Dec
 * 2026). navigator.gpu, the canvas's context and the ResizeObserver are stand-ins and each toy's
 * engine is a recorder, so LabStage's own boot, pause frame and resize path run as written and
 * what is asserted is what a toy hands its engine and the room — never a pixel. The pictures were
 * read in a browser; the commits say where.
 *
 * The first question asked of it is what a PAUSED toy draws: GpuLab starts the room still under
 * reduced motion ("STILL UNTIL ASKED"), and one `running` carries a pause from toy to toy, so a
 * still picture has to follow its controls. Pond's floor and Snowflake's weather were drawn from a
 * ref that is only written on the NEXT render, so a paused press showed the press before.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PondDemo } from './PondDemo'
import { SnowflakeDemo } from './SnowflakeDemo'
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

/* ── the stand-in GPU: enough for LabStage to boot, nothing for anything to draw with */
Object.defineProperty(navigator, 'gpu', {
  configurable: true,
  value: {
    requestAdapter: async () => ({
      requestDevice: async () => ({
        lost: new Promise(() => {}),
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
const callsOf = (of: string, what: string) =>
  rec.calls.filter((c) => c.of === of && c.what === what)
const last = <T,>(of: string, what: string) => callsOf(of, what).at(-1)?.args as T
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
