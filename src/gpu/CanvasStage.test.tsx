// @vitest-environment happy-dom
/**
 * CanvasStage, the stage under the Lab's 26 board and card games, asked about the things that
 * happen to a canvas rather than to a game.
 *
 * ⚠️ HAPPY-DOM DRAWS NOTHING AND LAYS NOTHING OUT. Its `getContext('2d')` is null, its boxes are
 * 0×0, and its `matchMedia` cannot answer `resolution`. So each of those is a double here, and each
 * does what a browser does rather than what the stage happens to need:
 *   - a 2D context that counts what is PAINTED on it, and paints nothing while it is lost;
 *   - a box the test sets, read through `clientWidth`/`clientHeight` as the stage reads it;
 *   - a ResizeObserver that reports a box when it is first watched and when it changes size, and
 *     never otherwise — a change of screen density is not a change of CSS box (measured in
 *     Chromium by the audit: the callback count did not move);
 *   - a `matchMedia` whose `(resolution: Ndppx)` lists match the current density, and which fire
 *     `change` on every list whose answer flipped, the way a browser does;
 *   - requestAnimationFrame as a queue the test steps, one animation frame at a time.
 */
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CanvasStage, type Running2d } from './CanvasStage'
import { PopperDemo } from './PopperDemo'

/* ------------------------------------------------------------------ the 2D context */

/** the calls that put pixels on a bitmap */
const PAINTS = new Set([
  'fill',
  'fillRect',
  'fillText',
  'stroke',
  'strokeRect',
  'strokeText',
  'drawImage',
  'putImageData',
])

type Recorder = {
  /** paint calls that reached a live bitmap since it was last cleared */
  painted: number
  lost: boolean
  /** the context's own state: fillStyle, font, transform… */
  state: Record<string | symbol, unknown>
}
const recorders = new Map<HTMLCanvasElement, Recorder>()

function recordingContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const rec: Recorder = { painted: 0, lost: false, state: {} }
  recorders.set(canvas, rec)
  /* what a gradient, a pattern or a path hands back: anything can be called on it */
  const anything: unknown = new Proxy(function () {}, {
    get: () => anything,
    apply: () => anything,
  })
  return new Proxy(rec.state, {
    get: (state, k) =>
      k === 'canvas'
        ? canvas
        : k in state
          ? state[k]
          : () => {
              if (!rec.lost && PAINTS.has(String(k))) rec.painted++
              return anything
            },
    set: (state, k, v) => {
      state[k] = v
      return true
    },
  }) as unknown as CanvasRenderingContext2D
}
const board = (canvas: HTMLCanvasElement) => {
  const rec = recorders.get(canvas)
  if (!rec) throw new Error('no 2D context was asked of that canvas')
  return rec
}

/**
 * A GPU process crashing and coming back, in the HTML spec's own order: the context is lost (its
 * state reset, the event cancelable, and not cancelled), frames go on drawing into nothing for a
 * while, then the backing store comes back TRANSPARENT BLACK and `contextrestored` fires.
 */
function loseAndRestore(canvas: HTMLCanvasElement, framesWhileLost = 3) {
  const rec = board(canvas)
  rec.lost = true
  for (const k of Reflect.ownKeys(rec.state)) delete rec.state[k]
  act(() => {
    canvas.dispatchEvent(new Event('contextlost', { cancelable: true }))
  })
  step(framesWhileLost)
  rec.lost = false
  rec.painted = 0
  act(() => {
    canvas.dispatchEvent(new Event('contextrestored'))
  })
}

/* ----------------------------------------------------------- the box and the screen */

let box = { w: 437, h: 291 }
let density = 1

type Listener = (e: { matches: boolean; media: string }) => void
type Query = { media: string; dppx: number | null; listeners: Set<Listener> }
let queries: Query[] = []
const matches = (q: Query) => q.dppx !== null && Math.abs(q.dppx - density) < 1e-9

function matchMediaDouble(media: string): MediaQueryList {
  const m = /\(resolution:\s*([\d.]+)dppx\)/.exec(media)
  const q: Query = { media, dppx: m ? Number(m[1]) : null, listeners: new Set() }
  queries.push(q)
  return {
    media,
    get matches() {
      return matches(q)
    },
    onchange: null,
    addEventListener: (_type: string, fn: Listener) => q.listeners.add(fn),
    removeEventListener: (_type: string, fn: Listener) => q.listeners.delete(fn),
    addListener: (fn: Listener) => q.listeners.add(fn),
    removeListener: (fn: Listener) => q.listeners.delete(fn),
    dispatchEvent: () => true,
  } as unknown as MediaQueryList
}

class ResizeObserverDouble {
  static live = new Set<ResizeObserverDouble>()
  watching = new Set<Element>()
  due = false
  readonly cb: ResizeObserverCallback
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb
    ResizeObserverDouble.live.add(this)
  }
  observe(el: Element) {
    this.watching.add(el)
    // a box is always reported once when it starts being watched
    this.due = true
  }
  unobserve(el: Element) {
    this.watching.delete(el)
  }
  disconnect() {
    this.watching.clear()
    ResizeObserverDouble.live.delete(this)
  }
  deliver() {
    if (!this.due || !this.watching.size) return
    this.due = false
    this.cb([], this as unknown as ResizeObserver)
  }
}
/* --------------------------------------------------------------------- the frames */

let clock = 1000
let nextFrame = 1
let frames = new Map<number, FrameRequestCallback>()

/** `n` animation frames: rAF callbacks, then resize observations, as a browser's rendering steps */
function step(n = 1) {
  for (let i = 0; i < n; i++) {
    clock += 1000 / 60
    const due = [...frames.values()]
    frames = new Map()
    act(() => {
      for (const cb of due) cb(clock)
      for (const o of [...ResizeObserverDouble.live]) o.deliver()
    })
  }
}

/* ------------------------------------------------------------------------ set-up */

const realGetContext = HTMLCanvasElement.prototype.getContext
const sizeProps = ['clientWidth', 'clientHeight'] as const

beforeEach(() => {
  box = { w: 437, h: 291 }
  density = 1
  queries = []
  clock = 1000
  frames = new Map()
  recorders.clear()
  // one context per canvas, as a browser hands back the same one on every ask
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
    if (type !== '2d') return null
    return contextOf.get(this) ?? remember(this)
  } as typeof HTMLCanvasElement.prototype.getContext
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => box.w,
  })
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => box.h,
  })
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => density })
  vi.stubGlobal('matchMedia', matchMediaDouble)
  vi.stubGlobal('ResizeObserver', ResizeObserverDouble)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = nextFrame++
    frames.set(id, cb)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
})

const contextOf = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>()
function remember(canvas: HTMLCanvasElement) {
  const ctx = recordingContext(canvas)
  contextOf.set(canvas, ctx)
  return ctx
}

afterEach(() => {
  cleanup()
  HTMLCanvasElement.prototype.getContext = realGetContext
  for (const p of sizeProps)
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)[p]
  delete (window as unknown as Record<string, unknown>).devicePixelRatio
  ResizeObserverDouble.live.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const stageCanvas = () => {
  const c = document.querySelector<HTMLCanvasElement>('canvas.lab-canvas')
  if (!c) throw new Error('no stage canvas')
  return c
}

/**
 * The shape of Putt, Pool, Popper, Reversi, Artillery, and Bonsai and Archery held still: a frame
 * is drawn only when something in its key has moved, and the key lives in the closure `make`
 * returns, where nothing outside can clear it.
 */
function stillBoard(seen: { made: number; destroyed: number; frames: number }) {
  return (ctx: CanvasRenderingContext2D, c: HTMLCanvasElement): Running2d => {
    seen.made++
    let last = ''
    return {
      frame: () => {
        seen.frames++
        const key = `${c.width}x${c.height}`
        if (key === last) return
        last = key
        ctx.fillStyle = '#20603a'
        ctx.fillRect(0, 0, c.width, c.height)
      },
      destroy: () => {
        seen.destroyed++
      },
    }
  }
}

/* ------------------------------------------------------------------------- tests */

describe('a 2D context taken away and given back', () => {
  it('a still board is painted again once its bitmap comes back blank', () => {
    const seen = { made: 0, destroyed: 0, frames: 0 }
    render(<CanvasStage make={stillBoard(seen)} label="a still board" />)
    step(5)
    const canvas = stageCanvas()
    expect(board(canvas).painted).toBeGreaterThan(0)

    // the control: held still, the board is drawn once and then left alone
    board(canvas).painted = 0
    step(30)
    expect(board(canvas).painted).toBe(0)

    loseAndRestore(canvas)
    step(1)
    expect(board(canvas).painted).toBeGreaterThan(0)
  })

  it('lets go of the game it built before building it again, on the same canvas', () => {
    const seen = { made: 0, destroyed: 0, frames: 0 }
    const made: [CanvasRenderingContext2D, HTMLCanvasElement][] = []
    const make = stillBoard(seen)
    render(
      <CanvasStage
        make={(ctx, c) => {
          made.push([ctx, c])
          return make(ctx, c)
        }}
        label="a still board"
      />,
    )
    step(2)
    loseAndRestore(stageCanvas())
    expect(seen.made).toBe(2)
    expect(seen.destroyed).toBe(1)
    expect(made[1][0]).toBe(made[0][0])
    expect(made[1][1]).toBe(stageCanvas())
  })

  it('builds nothing for a restore that arrives after the stage is gone', () => {
    const seen = { made: 0, destroyed: 0, frames: 0 }
    const { unmount } = render(<CanvasStage make={stillBoard(seen)} label="a still board" />)
    step(2)
    const canvas = stageCanvas()
    unmount()
    canvas.dispatchEvent(new Event('contextrestored'))
    expect(seen.made).toBe(1)
    expect(seen.destroyed).toBe(1)
  })

  it('Popper, a real still board, comes back too', () => {
    render(<PopperDemo />)
    step(5)
    const canvas = stageCanvas()
    expect(board(canvas).painted).toBeGreaterThan(0)
    board(canvas).painted = 0
    step(30)
    expect(board(canvas).painted).toBe(0)

    loseAndRestore(canvas)
    step(1)
    expect(board(canvas).painted).toBeGreaterThan(0)
  })
})
