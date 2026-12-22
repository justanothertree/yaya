// @vitest-environment happy-dom
/**
 * The stage every WebGPU toy stands on (LabStage.tsx), asked what a person sees and what it asks of
 * the toy, with every edge a double this file owns: navigator.gpu, the adapter, the device, the
 * canvas's webgpu context, requestAnimationFrame and ResizeObserver. Each case is a reproduction
 * from the Lab audit of Dec 2026, run against the real component.
 *
 * ⚠️ A FRAME HERE IS ONE CALL OF EVERY QUEUED rAF CALLBACK, inside act, at a clock this file moves.
 * So "nothing is drawn" is a count over many frames, never a single look.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '../ErrorBoundary'
import { LabStage, type Running } from './LabStage'

type Dev = EventTarget & {
  lost: Promise<{ reason: string; message: string }>
  destroy(): void
  loseNow(message: string): void
  destroyed: boolean
}
function device(): Dev {
  const d = new EventTarget() as Dev
  let lose!: (v: { reason: string; message: string }) => void
  d.lost = new Promise((r) => (lose = r))
  d.destroyed = false
  d.destroy = () => {
    d.destroyed = true
    lose({ reason: 'destroyed', message: '' })
  }
  d.loseNow = (message) => lose({ reason: 'unknown', message })
  return d
}

let devs: Dev[] = []
let adapters = 0
/** what the next requestAdapter calls answer, in turn; an adapter once this runs out */
let adapterPlan: Array<'ok' | 'null'> = []
let raf: Array<(t: number) => void> = []
let observers: Array<() => void> = []
let clock = 1000
/** the canvas's CSS box, which the stage sizes its backing store from */
let box = { w: 300, h: 200 }

const settle = async (n = 10) => {
  await act(async () => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0))
  })
}
/** `n` frames `step` ms apart; returns anything a frame threw */
const frames = (n: number, step = 16) => {
  const thrown: unknown[] = []
  for (let i = 0; i < n; i++) {
    clock += step
    const due = raf.splice(0)
    act(() => {
      for (const f of due)
        try {
          f(clock)
        } catch (e) {
          thrown.push(e)
        }
    })
  }
  return thrown
}
/** the browser telling the stage its box changed; returns what escaped the callback */
const resized = () => {
  try {
    act(() => observers.forEach((o) => o()))
    return null
  } catch (e) {
    return e
  }
}
const uncaptured = (message: string) =>
  Object.assign(new Event('uncapturederror'), { error: { message } })
const veil = () => document.querySelector('.lab-veil')?.textContent ?? null
const retry = () => document.querySelector<HTMLButtonElement>('.lab-veil button')
const badge = () => document.querySelector('.lab-fps')?.textContent ?? null
const canvas = () => document.querySelector('canvas')!

/** a demo that writes down what the stage asks of it */
function recorder(calls: string[], opts: { frameThrowsAt?: number; stillThrows?: boolean } = {}) {
  let n = 0
  const r: Running = {
    frame(dt) {
      n++
      calls.push(dt === 0 ? 'frame:0' : 'frame:dt')
      if (opts.frameThrowsAt === n) throw new Error('frame blew up')
      if (opts.stillThrows && dt === 0 && n > 1) throw new Error('still frame blew up')
    },
    resize() {
      calls.push('resize')
    },
    destroy() {
      calls.push('destroy')
    },
  }
  return r
}

beforeEach(() => {
  devs = []
  adapters = 0
  adapterPlan = []
  raf = []
  observers = []
  clock = 1000
  box = { w: 300, h: 200 }
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: {
      getPreferredCanvasFormat: () => 'bgra8unorm',
      requestAdapter: async () => {
        adapters++
        if ((adapterPlan.shift() ?? 'ok') === 'null') return null
        return {
          requestDevice: async () => {
            const d = device()
            devs.push(d)
            return d
          },
        }
      },
    },
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === 'webgpu' ? { configure() {}, unconfigure() {} } : null) as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockImplementation(() => box.w)
  vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockImplementation(() => box.h)
  vi.stubGlobal('devicePixelRatio', 1)
  // the stage starts counting frames from performance.now(), on the same clock as its rAF
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => (raf.push(f), raf.length))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        observers.push(cb)
      }
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a fault while the toy is being built', () => {
  /* engines build their layouts and buffers, then await their pipelines; a validation error or a
     lost device reported in that window used to be overwritten by "running" the moment make
     resolved: no veil, no Try again, live controls, and a loop that never drew again */
  it('keeps the veil an error put up while the pipelines compiled', async () => {
    const calls: string[] = []
    const live: boolean[] = []
    render(
      <LabStage
        label="t"
        running
        onLive={(l) => void live.push(l)}
        make={async (g) => {
          g.device.dispatchEvent(uncaptured('injected during compile'))
          await new Promise((r) => setTimeout(r, 0))
          return recorder(calls)
        }}
      />,
    )
    await settle()
    frames(5)
    expect(veil()).toContain('injected during compile')
    expect(retry()?.textContent).toBe('Try again')
    expect(live).not.toContain(true)
    expect(calls).toEqual([])
  })

  it('keeps the veil a lost device put up while the pipelines compiled', async () => {
    const calls: string[] = []
    render(
      <LabStage
        label="t"
        running
        make={async () => {
          devs[0].loseNow('GPU reset during compile')
          await new Promise((r) => setTimeout(r, 0))
          return recorder(calls)
        }}
      />,
    )
    await settle()
    frames(5)
    expect(veil()).toContain('GPU reset during compile')
    expect(retry()).not.toBeNull()
    expect(calls).toEqual([])
  })

  it('and the toy it built is still let go when the stage goes', async () => {
    const calls: string[] = []
    render(
      <LabStage
        label="t"
        running
        make={async (g) => {
          g.device.dispatchEvent(uncaptured('bad'))
          return recorder(calls)
        }}
      />,
    )
    await settle()
    cleanup()
    expect(calls).toEqual(['destroy'])
  })
})

describe('a throw from the toy itself', () => {
  it('puts up the veil when a running frame throws, rather than stopping in silence', async () => {
    const calls: string[] = []
    render(<LabStage label="t" running make={async () => recorder(calls, { frameThrowsAt: 50 })} />)
    await settle()
    frames(80)
    expect(veil()).toContain('frame blew up')
    expect(retry()).not.toBeNull()
    // the badge went with the loop, rather than standing at its last number
    expect(badge()).toBeNull()
    expect(raf).toEqual([])
  })

  it('keeps a still frame that throws inside the toy, not across the whole Lab page', async () => {
    const calls: string[] = []
    const make = async () => recorder(calls, { stillThrows: true })
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const page = (running: boolean) => (
      <ErrorBoundary resetKey="lab" scoped>
        <p>the Lab's own heading</p>
        <LabStage label="t" running={running} make={make} />
      </ErrorBoundary>
    )
    const r = render(page(true))
    await settle()
    frames(3)
    r.rerender(page(false))
    await settle()
    frames(3)
    expect(document.body.textContent).toContain("the Lab's own heading")
    expect(veil()).toContain('still frame blew up')
    quiet.mockRestore()
  })

  it('catches a resize that throws, and puts up the veil', async () => {
    render(
      <LabStage
        label="t"
        running
        make={async () => ({
          frame() {},
          resize() {
            throw new Error('resize blew up')
          },
          destroy() {},
        })}
      />,
    )
    await settle()
    box = { w: 400, h: 200 }
    expect(resized()).toBeNull()
    expect(veil()).toContain('resize blew up')
  })
})

describe('the report on the side', () => {
  it('cannot fail the toy: an onAdapter that throws is not the toy going wrong', async () => {
    const calls: string[] = []
    const live: boolean[] = []
    render(
      <LabStage
        label="t"
        running
        onAdapter={() => {
          throw new TypeError("Cannot read properties of undefined (reading 'vendor')")
        }}
        onLive={(l) => void live.push(l)}
        make={async () => recorder(calls)}
      />,
    )
    await settle()
    frames(3)
    expect(veil()).toBeNull()
    expect(live).toContain(true)
    expect(calls.filter((c) => c === 'frame:dt').length).toBeGreaterThan(0)
  })
})

/**
 * A toy that changes while the room is paused: its edit is a state change, pushed into what the
 * frame reads by the toy's OWN effect — the shape of Bridge's showDesign and Fold's ghost. React
 * runs a child's effects before its parent's, so a stage that drew from its own effect would draw
 * the value before the edit.
 */
function Edited({ running, log, feedback }: { running: boolean; log: string[]; feedback?: true }) {
  const [n, setN] = useState(0)
  const [, setShown] = useState({})
  const seen = useRef(0)
  useEffect(() => {
    seen.current = n
  }, [n])
  return (
    <>
      <LabStage
        label="t"
        running={running}
        make={async () => ({
          frame(dt) {
            log.push(`${dt === 0 ? 'still' : 'moving'}:${seen.current}`)
            /* Orbit's words under the stage: set from every still frame, a new object each time */
            if (feedback && dt === 0) setShown({})
          },
          destroy() {},
        })}
      />
      <button onClick={() => setN((x) => x + 1)}>edit</button>
    </>
  )
}

describe('a paused toy', () => {
  it('draws an edit made while it is paused, once, with the edit in it', async () => {
    const log: string[] = []
    render(<Edited running={false} log={log} />)
    await settle()
    frames(5)
    log.length = 0
    fireEvent.click(screen.getByText('edit'))
    await settle()
    frames(10)
    expect(log).toEqual(['still:1'])
  })

  it('draws nothing while nothing changes', async () => {
    const log: string[] = []
    render(<Edited running={false} log={log} />)
    await settle()
    frames(5)
    log.length = 0
    frames(30)
    expect(log).toEqual([])
  })

  it('does not keep drawing a toy whose still frame sets its own state', async () => {
    const log: string[] = []
    render(<Edited running={false} log={log} feedback />)
    await settle()
    frames(5)
    log.length = 0
    frames(30)
    expect(log).toEqual([])
    fireEvent.click(screen.getByText('edit'))
    await settle()
    frames(30)
    expect(log).toEqual(['still:1'])
  })

  it('shows the frame it stopped on when it is paused, once', async () => {
    const log: string[] = []
    const r = render(<Edited running log={log} />)
    await settle()
    frames(5)
    log.length = 0
    r.rerender(<Edited running={false} log={log} />)
    await settle()
    frames(10)
    expect(log).toEqual(['still:0'])
  })
})

describe('a change of size', () => {
  /* setting a canvas's width or height hands it a cleared buffer, and the observer runs after
     this frame's rAF and before paint: unless it draws, the paint is a blank frame */
  it('is drawn at the new size before the browser paints it, running or not', async () => {
    for (const running of [true, false]) {
      const calls: string[] = []
      render(<LabStage label="t" running={running} make={async () => recorder(calls)} />)
      await settle()
      frames(2)
      calls.length = 0
      box = { w: box.w + 100, h: 200 }
      resized()
      expect(calls).toEqual(['resize', 'frame:0'])
      cleanup()
      observers = []
    }
  })

  it('follows a new cap without building a second device', async () => {
    vi.stubGlobal('devicePixelRatio', 3)
    const calls: string[] = []
    const make = async () => recorder(calls)
    const r = render(<LabStage label="t" running maxDpr={1} make={make} />)
    await settle()
    expect(canvas().width).toBe(300)
    r.rerender(<LabStage label="t" running maxDpr={1.5} make={make} />)
    await settle()
    expect(devs.length).toBe(1)
    expect(devs[0].destroyed).toBe(false)
    expect(adapters).toBe(1)
    expect(canvas().width).toBe(450)
    expect(calls).toContain('resize')
  })
})

describe('a change of screen density alone', () => {
  /* a window dragged between a 1x and a 2x screen: the box in CSS px is the same, so the
     ResizeObserver says nothing, and the backing store kept the old density until the box moved */
  type Query = { media: string; listeners: Set<() => void> }
  let queries: Query[] = []
  beforeEach(() => {
    queries = []
    vi.stubGlobal('matchMedia', (media: string) => {
      const q: Query = { media, listeners: new Set() }
      queries.push(q)
      return {
        media,
        matches: true,
        addEventListener: (_: string, f: () => void) => q.listeners.add(f),
        removeEventListener: (_: string, f: () => void) => q.listeners.delete(f),
      }
    })
  })
  const listening = () => queries.filter((q) => q.listeners.size > 0).map((q) => q.media)

  it('is followed: the backing store takes the new density, and the toy is told', async () => {
    const calls: string[] = []
    const r = render(<LabStage label="t" running make={async () => recorder(calls)} />)
    await settle()
    expect(canvas().width).toBe(300)
    expect(listening()).toEqual(['(resolution: 1dppx)'])
    calls.length = 0
    vi.stubGlobal('devicePixelRatio', 2)
    act(() => queries.forEach((q) => q.listeners.forEach((f) => f())))
    expect(canvas().width).toBe(600)
    expect(canvas().height).toBe(400)
    expect(calls).toEqual(['resize', 'frame:0'])
    // and it listens again, at the density it is now at
    expect(listening()).toEqual(['(resolution: 2dppx)'])
    r.unmount()
    expect(listening()).toEqual([])
  })
})

describe('the veil', () => {
  it('offers Try again when no GPU was handed over, which can follow a lost one', async () => {
    render(<LabStage label="t" running make={async () => recorder([])} />)
    await settle()
    devs[0].loseNow('GPU process exited')
    await settle()
    adapterPlan.push('null')
    fireEvent.click(retry()!)
    await settle()
    expect(veil()).toContain('would not hand over a GPU')
    expect(retry()?.textContent).toBe('Try again')
    // and pressed again, once the GPU is back, the toy runs
    fireEvent.click(retry()!)
    await settle()
    expect(veil()).toBeNull()
    expect(adapters).toBe(3)
  })

  it('stands in front of a toy the stage no longer asks anything of', async () => {
    for (const fault of ['failed', 'lost'] as const) {
      const calls: string[] = []
      const page = (running: boolean) => (
        <LabStage label="t" running={running} make={async () => recorder(calls)} />
      )
      const r = render(page(true))
      await settle()
      if (fault === 'failed') act(() => void devs[0].dispatchEvent(uncaptured('validation')))
      else devs[0].loseNow('gone')
      await settle()
      expect(veil()).not.toBeNull()
      calls.length = 0
      box = { w: box.w + 150, h: 200 }
      resized()
      r.rerender(page(false))
      await settle()
      frames(5)
      expect(calls).toEqual([])
      cleanup()
      devs = []
      observers = []
    }
  })
})

describe('the frame-rate badge', () => {
  /* a hidden tab gets no frames at all; the first frame back used to divide the frames counted
     before the gap by the whole gap */
  it('never reads below half the steady rate after a gap with no frames', async () => {
    render(<LabStage label="t" running make={async () => recorder([])} />)
    await settle()
    frames(40)
    const steady = parseInt(badge() ?? '0')
    expect(steady).toBeGreaterThan(50)
    for (const gap of [60_000, 5_000, 1_200]) {
      clock += gap
      const seen: number[] = []
      for (let i = 0; i < 80; i++) {
        frames(1)
        seen.push(parseInt(badge() ?? '0'))
      }
      expect(Math.min(...seen)).toBeGreaterThanOrEqual(steady / 2)
    }
  })
})
