// @vitest-environment happy-dom
/**
 * The Morph with a GPU — or as much of one as LabStage asks for. MorphDemo.test.tsx is the visitor
 * with no WebGPU; this is the other one, and the only place the morph's own drawing is reached:
 * the REAL LabStage runs here, its phases, its veil and its loop, over a device that is an
 * EventTarget. Only the engine is a stand-in, because it is the thing being counted.
 *
 * ⚠️ THE STAND-IN DRAWS ON THE REAL ENGINE'S RULE, in its words (morphEngine.ts): `show` makes the
 * next frame due only if the step, t, the style or the tint moved, `setPairs` always does, and
 * `frame` draws only if one is due. Counting `frame()` calls instead would count LabStage's own
 * loop asking sixty times a second, which draws nothing and is not what the veil is about.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LabStage } from './LabStage'
import {
  LOOK_CODE,
  MORPH,
  POINTS,
  PRESETS,
  TRANSITION_FLOATS,
  pairsOf,
  type Drawing,
  type Look,
  type Pair,
} from './morph'
import { MorphDemo } from './MorphDemo'
import { POOL_SPAN } from './morphLook'
import { mixTint, swatch } from './morphTint'

type Stub = {
  draws: number
  /** every set of steps handed over, in order */
  uploads: (readonly Pair[])[]
  /** what each drawn frame showed */
  drawn: { step: number; t: number; colour: readonly number[]; look: string }[]
  frame(): void
}
const engines = vi.hoisted(() => [] as Stub[])
/** on: the demo gets the REAL engine, for the tests that count what it asks a device for */
const realEngine = vi.hoisted(() => ({ on: false }))

vi.mock('./morphEngine', async (importActual) => {
  const actual = await importActual<typeof import('./morphEngine')>()
  return {
    ...actual,
    createMorph: async (...args: Parameters<typeof actual.createMorph>) => {
      if (realEngine.on) return actual.createMorph(...args)
      let due = false
      let shown: string | null = null
      let now = { step: 0, t: 0, colour: [] as readonly number[], look: '' }
      const e = {
        draws: 0,
        uploads: [] as (readonly Pair[])[],
        drawn: [] as Stub['drawn'],
        setPairs(pairs: readonly Pair[]) {
          e.uploads.push(pairs)
          due = true
        },
        show(step: number, t: number, style: string, colour: readonly number[], look: string) {
          const key = JSON.stringify([step, t, style, colour, look])
          if (shown === key) return
          shown = key
          now = { step, t, colour: [...colour], look }
          due = true
        },
        frame() {
          if (!due) return
          due = false
          e.draws++
          e.drawn.push(now)
        },
        resize() {
          due = true
        },
        destroy() {},
      }
      engines.push(e)
      return e
    },
  }
})

/**
 * What LabStage asks of a browser with WebGPU, and nothing more: an adapter, a device that can
 * report an error, a canvas context that can be configured. `fail` is the device's own
 * `uncapturederror`, the event LabStage puts the "Something went wrong" veil up for.
 */
function fakeGpu() {
  /* a device that is only taken away when a test says so, and a new one each time one is asked for,
     as a browser gives: the stage remembers the loss of a device it has seen go */
  let lose: (info: { reason: string; message: string }) => void = () => {}
  let device = new EventTarget()
  const adapter = {
    requestDevice: async () =>
      (device = Object.assign(new EventTarget(), {
        lost: new Promise<{ reason: string; message: string }>((r) => (lose = r)),
        destroy() {},
      })),
  }
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { requestAdapter: async () => adapter, getPreferredCanvasFormat: () => 'rgba8unorm' },
  })
  const plain = HTMLCanvasElement.prototype.getContext
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string,
    ...rest: unknown[]
  ) {
    if (kind === 'webgpu') return { configure() {}, unconfigure() {} }
    return (plain as (...a: unknown[]) => unknown).call(this, kind, ...rest)
  } as typeof plain)
  return {
    fail: (message: string) =>
      device.dispatchEvent(Object.assign(new Event('uncapturederror'), { error: { message } })),
    lose: (message: string) => lose({ reason: 'unknown', message }),
  }
}

function Room({ start }: { start: boolean }) {
  const [running, setRunning] = useState(start)
  return <MorphDemo running={running} setRunning={setRunning} onAdapter={() => {}} />
}

const veil = () => document.querySelector('.lab-veil')
const readout = () => document.querySelector('.morph-scrub-at')?.textContent
/**
 * Time passing as a browser passes it: a frame every 16 ms, and React rendering between frames.
 * ⚠️ ONE act() PER FRAME, not one for the whole wait: act batches every state change inside it
 * into a single render, so a second in one act moved the playhead eleven frames and drew once.
 */
function wait(ms: number) {
  for (let t = 0; t < ms; t += 16) act(() => vi.advanceTimersByTime(16))
}

beforeEach(() => {
  engines.length = 0
  realEngine.on = false
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete (navigator as { gpu?: unknown }).gpu
})

describe('the morph on a GPU', () => {
  it('stops drawing the moment the stage fails, while the clock plays on for the pads', async () => {
    const { fail } = fakeGpu()
    render(<Room start />)
    await waitFor(() => expect(veil()).toBeNull())
    const e = engines.at(-1)!

    /* the control: playing, the stage draws a frame each time the playhead moves — twelve a
       second at the toy's opening speed, give or take the second's edges */
    const opened = e.draws
    wait(1000)
    expect(e.draws - opened).toBeGreaterThanOrEqual(11)
    expect(e.draws - opened).toBeLessThanOrEqual(13)

    act(() => {
      fail('a pipeline the morph broke')
    })
    await waitFor(() => expect(veil()?.textContent).toMatch(/Something went wrong/))
    const at = readout()
    const drawn = e.draws
    /* ⚠️ not two seconds: at 12 fps that is 24 frames, one whole lap, and the playhead is back */
    wait(1500)
    /* the playhead still moves, because the filmstrip and the slider play without a GPU … */
    expect(readout()).not.toBe(at)
    /* … and nothing more is put to a device that has said it is broken */
    expect(e.draws).toBe(drawn)
  })

  /* both veils: a pipeline that failed, and a device the browser took away */
  it.each([
    {
      veil: /Something went wrong/,
      how: (g: ReturnType<typeof fakeGpu>) => g.fail('a pipeline the morph broke'),
    },
    {
      veil: /taken away/,
      how: (g: ReturnType<typeof fakeGpu>) => g.lose('the driver let go'),
    },
  ])(
    'draws nothing more behind the veil ($veil) when the stage is resized, as when it plays',
    async (broken) => {
      /* LabStage's own observer on the stage's box: the one path to a frame that is not the room's */
      const watching: { cb: () => void; el?: Element }[] = []
      vi.stubGlobal(
        'ResizeObserver',
        class {
          w: { cb: () => void; el?: Element }
          constructor(cb: () => void) {
            this.w = { cb }
            watching.push(this.w)
          }
          observe(el: Element) {
            this.w.el = el
          }
          unobserve() {}
          disconnect() {}
        },
      )
      const gpu = fakeGpu()
      render(<Room start={false} />)
      await waitFor(() => expect(veil()).toBeNull())
      const e = engines.at(-1)!
      const stage = document.querySelector('.lab-canvas')!
      let width = 400
      Object.defineProperty(stage, 'clientWidth', { configurable: true, get: () => width })
      Object.defineProperty(stage, 'clientHeight', { configurable: true, get: () => 300 })
      const resize = (to: number) => {
        width = to
        act(() => watching.filter((w) => w.el === stage).forEach((w) => w.cb()))
      }
      /* the control: paused and working, a new size is the same frame drawn again at that size */
      const opened = e.draws
      resize(500)
      expect(e.draws).toBe(opened + 1)

      await act(async () => broken.how(gpu))
      await waitFor(() => expect(veil()?.textContent).toMatch(broken.veil))
      const drawn = e.draws
      resize(600)
      resize(700)
      expect(e.draws).toBe(drawn)
    },
  )

  it('carries no fps badge, because it draws when its frame changes and its Speed says how often', async () => {
    fakeGpu()
    render(<Room start />)
    await waitFor(() => expect(veil()).toBeNull())
    wait(1000)
    expect(document.querySelector('.lab-fps')).toBeNull()
    expect(screen.getByText('12 fps')).toBeTruthy()
  })
})

describe('the morph on a GPU, through several drawings', () => {
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
  /** a drag across a pad: one finished stroke */
  function draw(name: string) {
    const c = screen.getByRole('img', { name: new RegExp(`^${name}, `) })
    c.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
    fireEvent.pointerDown(c, { pointerId: 1, clientX: 20, clientY: 40 })
    fireEvent.pointerMove(c, { pointerId: 1, clientX: 70, clientY: 40 })
    fireEvent.pointerUp(c, { pointerId: 1, clientX: 70, clientY: 40 })
  }

  it('hands the engine every step once per edit, and nothing as it plays or changes tint', async () => {
    fakeGpu()
    render(<Room start={false} />)
    await waitFor(() => expect(veil()).toBeNull())
    const e = engines.at(-1)!
    expect(e.uploads.map((u) => u.length)).toEqual([1])
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('+ Add keyframe'))
    expect(e.uploads.map((u) => u.length)).toEqual([1, 2, 3])
    /* a stroke on D: one upload, and the steps it does not touch are the very same Pairs */
    draw('Shape D')
    expect(e.uploads).toHaveLength(4)
    const [was, now] = e.uploads.slice(-2)
    expect([now[0] === was[0], now[1] === was[1], now[2] === was[2]]).toEqual([true, true, false])
    /* playing, scrubbing and tinting move the frame and the colour, never the points */
    fireEvent.click(button('Shape B tint: Gold'))
    fireEvent.click(button('▶ Play'))
    wait(1000)
    fireEvent.click(button('Next frame'))
    expect(e.uploads).toHaveLength(4)
  })

  it('shows the stage nothing of the ghosts or the mirror’s line, and a mirrored stroke as one edit', async () => {
    fakeGpu()
    render(<Room start={false} />)
    await waitFor(() => expect(veil()).toBeNull())
    const e = engines.at(-1)!
    const drew = e.draws
    fireEvent.click(button('Onion skin'))
    fireEvent.click(button('Mirror'))
    /* a picture under the pads and a line down them: nothing for the morph to upload or draw */
    expect(e.uploads).toHaveLength(1)
    expect(e.draws).toBe(drew)
    draw('Shape A')
    /* one stroke with Mirror on: one upload, of a drawing with three pen lifts — the square, the
       stroke and its reflection — counted from the points the shader reads */
    expect(e.uploads).toHaveLength(2)
    const a = e.uploads[1][0].a
    let lifts = 0
    for (let i = 0; i < POINTS; i++) if (a[i * 4 + 3] === 0) lifts++
    expect(lifts).toBe(3)
    expect(e.draws).toBe(drew + 1)
  })

  it('shows the step a frame is in: across a keyframe, the next step from that frame on', async () => {
    fakeGpu()
    render(<Room start={false} />)
    await waitFor(() => expect(veil()).toBeNull())
    const e = engines.at(-1)!
    fireEvent.click(button('+ Add keyframe'))
    const scrub = screen.getByRole('slider', { name: 'Scrub through the morph' })
    /* frame 23 is B: the last of A → B at its end and the first of B → C at its start are the
       same picture, and it is shown as the start of the step it begins */
    for (const [frame, step, t] of [
      [22, 0, 1 - 4 / 23 ** 3],
      [23, 1, 0],
      [24, 1, 4 / 23 ** 3],
    ] as const) {
      fireEvent.change(scrub, { target: { value: String(frame / 46) } })
      const last = e.drawn.at(-1)!
      expect(last.step, `frame ${frame}`).toBe(step)
      expect(last.t).toBeCloseTo(t, 9)
    }
  })

  it('blends the tint on the stage per frame, each drawing in its own on its own frame', async () => {
    fakeGpu()
    render(<Room start={false} />)
    await waitFor(() => expect(veil()).toBeNull())
    const e = engines.at(-1)!
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('Circle → Square → Star'))
    fireEvent.click(button('⏸ Pause'))
    /* ⚠️ THREE TINTS, NO TWO ALIKE: A Sky, B Gold, C Coral. The opening's B is Sky like A, and
       with it B's own frame reads the same whether the stage takes B's tint there or A's */
    fireEvent.click(button('Shape B tint: Gold'))
    fireEvent.change(screen.getByRole('slider', { name: /Frames per step/ }), {
      target: { value: '25' },
    })
    const scrub = screen.getByRole('slider', { name: 'Scrub through the morph' })
    const at = (frame: number) => {
      fireEvent.change(scrub, { target: { value: String(frame / 48) } })
      return e.drawn.at(-1)!.colour
    }
    const [sky, coral, gold] = [0, 1, 2].map(swatch)
    expect(at(0)).toEqual([...sky])
    expect(at(24)).toEqual([...gold])
    expect(at(48)).toEqual([...coral])
    /* ⚠️ AND THE BLEND IS THE EASED t, which only a frame off the middle can show: Smooth is
       symmetric, so halfway in frames is halfway in t either way. A quarter of the way from B to
       C in frames is Smooth's 4 · (¼)³ = 1/16 of the way in t */
    expect(at(30)).toEqual([...mixTint(gold, coral, 1 / 16)])
    expect(at(36)).toEqual([...mixTint(gold, coral, 0.5)])
  })

  it('makes no GPU object as drawings come and go, and frees every one when it goes', async () => {
    realEngine.on = true
    const g = ledgerGpu()
    const view = render(<Room start={false} />)
    await waitFor(() => expect(veil()).toBeNull())
    const opened = g.made()
    expect(opened).toBeGreaterThan(0)
    for (let i = 0; i < 6; i++) fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('Melt'))
    /* a drawing to put back: a pad nobody drew in is not kept */
    draw('Shape C')
    for (let i = 0; i < 6; i++) fireEvent.click(button('Remove Shape C'))
    fireEvent.click(button('Put it back'))
    expect(g.made()).toBe(opened)
    expect(g.live.size).toBe(opened)
    view.unmount()
    expect(g.live.size).toBe(0)
  })

  it('draws the stage once for a new look and not for the one it has, and keeps it across Try again', async () => {
    const gpu = fakeGpu()
    render(<Room start={false} />)
    await waitFor(() => expect(veil()).toBeNull())
    const e = engines.at(-1)!
    const looks = ['Soft', 'Clean', 'Neon', 'Liquid'].map(button)
    /* with a stage, every look can be chosen, and the stage opens on Soft */
    expect(looks.map((b) => b.disabled)).toEqual([false, false, false, false])
    expect(looks.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
      'false',
    ])
    expect(e.drawn.at(-1)!.look).toBe('soft')
    const drew = e.draws
    fireEvent.click(button('Neon'))
    expect([e.draws, e.drawn.at(-1)!.look]).toEqual([drew + 1, 'neon'])
    fireEvent.click(button('Neon'))
    expect(e.draws).toBe(drew + 1)
    fireEvent.click(button('Liquid'))
    expect([e.draws, e.drawn.at(-1)!.look]).toEqual([drew + 2, 'liquid'])
    expect(button('Liquid').getAttribute('aria-pressed')).toBe('true')
    /* a new device is a new engine, and it opens on the look the room is in */
    await act(async () => gpu.lose('the driver let go'))
    await waitFor(() => expect(veil()?.textContent).toMatch(/taken away/))
    /* lost, the looks wait for the stage, which Try again can bring back */
    expect(button('Neon').disabled).toBe(true)
    expect(document.getElementById('morph-look-why')!.textContent).toBe(
      'A look is how the stage draws, so it waits for the stage; the filmstrip and the export draw plain ink.',
    )
    fireEvent.click(button('Try again'))
    await waitFor(() => expect(veil()).toBeNull())
    expect(document.getElementById('morph-look-why')).toBeNull()
    expect(engines.at(-1)).not.toBe(e)
    expect(engines.at(-1)!.drawn.map((d) => d.look)).toEqual(['liquid'])
  })

  /**
   * ⚠️ LIQUID'S POOL IS THE ONE THING THE ENGINE MAKES AFTER IT STARTS, so it is the one thing a
   * lost device could leak or a new one forget. Counted over the real engine: made once on the
   * first Liquid frame, still there after looks come and go, freed when the lost device's engine
   * goes, made once more for the new one — still Liquid — and gone with the room.
   */
  it('makes Liquid’s pool once a device, freeing it with the rest after a loss and when it goes', async () => {
    realEngine.on = true
    const g = ledgerGpu()
    const view = render(<Room start={false} />)
    await waitFor(() => expect(veil()).toBeNull())
    const opened = g.live.size
    const pools = () => [...g.live].filter((o) => o.label === 'morph pool').length
    expect(pools()).toBe(0)
    fireEvent.click(button('Liquid'))
    expect([g.live.size, pools()]).toEqual([opened + 1, 1])
    for (const name of ['Soft', 'Liquid', 'Melt', 'Neon', 'Glide', 'Liquid'])
      fireEvent.click(button(name))
    expect([g.live.size, pools()]).toEqual([opened + 1, 1])
    const made = g.made()

    await act(async () => g.lose('the driver let go'))
    await waitFor(() => expect(veil()?.textContent).toMatch(/taken away/))
    fireEvent.click(button('Try again'))
    await waitFor(() => expect(veil()).toBeNull())
    /* the old engine's objects, pool and all, freed; the new one's the same number, pool and all */
    expect([g.live.size, pools()]).toEqual([opened + 1, 1])
    expect(g.made()).toBe(made + opened + 1)
    view.unmount()
    expect(g.live.size).toBe(0)
  })
})

describe('LabStage', () => {
  it('still shows the loop’s rate for a toy that draws every frame', async () => {
    fakeGpu()
    render(
      <LabStage
        label="a toy that draws every frame"
        running
        make={async () => ({ frame() {}, destroy() {} })}
      />,
    )
    await waitFor(() => expect(veil()).toBeNull())
    wait(1000)
    expect(document.querySelector('.lab-fps')?.textContent).toMatch(/^\d+ fps$/)
  })
})

/* ------------------------------------------------------------------ the real engine, counted -- */

/**
 * The REAL engine (the stand-in above is only for the demo's timing), over a device that keeps a
 * ledger: every buffer and texture made and freed, every write and what it held, every pass and
 * what it drew. Nothing is drawn — the question is what the engine ASKS a GPU for, which is the
 * thing a leak or a per-frame upload would be.
 */
function ledgerDevice() {
  const live = new Set<{ label: string }>()
  let made = 0
  const writes: { label: string; at: number; bytes: number; data: ArrayBuffer }[] = []
  const passes: { label: string; pipeline?: string; draws: number[][]; scissor?: number[] }[] = []
  /** every pipeline asked for, whole: what it draws into and how it blends is only in here */
  const pipelines: GPURenderPipelineDescriptor[] = []
  const object = (label: string) => {
    const o = {
      label,
      destroy() {
        live.delete(o)
      },
      createView: (d?: object) => ({ of: label, ...d }),
    }
    live.add(o)
    made++
    return o
  }
  const device = {
    createShaderModule: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createRenderPipelineAsync: async (d: GPURenderPipelineDescriptor) => {
      pipelines.push(d)
      return { label: d.label }
    },
    createSampler: () => ({}),
    createBindGroup: () => ({}),
    createBuffer: (d: { label: string }) => object(d.label),
    createTexture: (d: { label: string }) => object(d.label),
    createCommandEncoder: () => ({
      beginRenderPass(d: { label: string }) {
        const p: (typeof passes)[number] = { label: d.label, draws: [] }
        passes.push(p)
        return {
          setPipeline: (x: { label: string }) => (p.pipeline = x.label),
          setBindGroup() {},
          setScissorRect: (...a: number[]) => (p.scissor = a),
          draw: (...a: number[]) => p.draws.push(a),
          end() {},
        }
      },
      finish: () => ({}),
    }),
    queue: {
      writeBuffer(
        buf: { label: string },
        offset: number,
        data: ArrayBuffer | Float32Array,
        from = 0,
        size?: number,
      ) {
        /* a copy, as the real queue takes one: the engine reuses its staging */
        const bytes =
          data instanceof ArrayBuffer
            ? data.slice(0)
            : new Float32Array(data.subarray(from, from + (size ?? data.length - from))).buffer
        writes.push({ label: buf.label, at: offset, bytes: bytes.byteLength, data: bytes })
      },
      submit() {},
    },
  }
  return {
    device: device as unknown as GPUDevice,
    live,
    made: () => made,
    writes,
    passes,
    pipelines,
  }
}

/** fakeGpu's browser, over a ledger device: the real LabStage and the real engine, counted */
function ledgerGpu() {
  vi.stubGlobal('GPUShaderStage', { VERTEX: 1, FRAGMENT: 2 })
  vi.stubGlobal('GPUBufferUsage', { UNIFORM: 64, STORAGE: 128, COPY_DST: 8 })
  vi.stubGlobal('GPUTextureUsage', { RENDER_ATTACHMENT: 16, TEXTURE_BINDING: 4 })
  const g = ledgerDevice()
  /* a device per request, as a browser hands out — one ledger for all of them, so what a lost
     device's engine made and freed is counted with what Try again's makes */
  let lose: (info: { reason: string; message: string }) => void = () => {}
  const fresh = () =>
    Object.assign(new EventTarget(), g.device, {
      lost: new Promise<{ reason: string; message: string }>((r) => (lose = r)),
      destroy() {},
    })
  const adapter = { requestDevice: async () => fresh() }
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { requestAdapter: async () => adapter, getPreferredCanvasFormat: () => 'rgba8unorm' },
  })
  const plain = HTMLCanvasElement.prototype.getContext
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string,
    ...rest: unknown[]
  ) {
    if (kind === 'webgpu')
      return {
        configure() {},
        unconfigure() {},
        getCurrentTexture: () => ({ createView: () => ({}) }),
      }
    return (plain as (...a: unknown[]) => unknown).call(this, kind, ...rest)
  } as typeof plain)
  return { ...g, lose: (message: string) => lose({ reason: 'unknown', message }) }
}

describe('the engine over several drawings', () => {
  beforeEach(() => {
    vi.stubGlobal('GPUShaderStage', { VERTEX: 1, FRAGMENT: 2 })
    vi.stubGlobal('GPUBufferUsage', { UNIFORM: 64, STORAGE: 128, COPY_DST: 8 })
    vi.stubGlobal('GPUTextureUsage', { RENDER_ATTACHMENT: 16, TEXTURE_BINDING: 4 })
  })
  afterEach(() => vi.unstubAllGlobals())

  const real = async () => {
    const { createMorph } = await vi.importActual<typeof import('./morphEngine')>('./morphEngine')
    const g = ledgerDevice()
    const context = { getCurrentTexture: () => ({ createView: () => ({}) }) }
    const canvas = { width: 400, height: 300 }
    const e = await createMorph(g.device, context as never, 'rgba8unorm', canvas)
    /** the drawings, as the room hands them over: their pairs, and the drawings themselves */
    const put = (drawings: readonly Drawing[]) => e.setPairs(pairsOf(drawings), drawings)
    return { e, put, canvas, ...g }
  }
  const SKY = [140 / 255, 217 / 255, 1] as const
  /** the uniform as the shader will read it, from the last write */
  const uniform = (writes: { label: string; data: ArrayBuffer }[]) => {
    const v = new DataView(writes.filter((w) => w.label === 'morph params').at(-1)!.data)
    return {
      step: v.getUint32(MORPH.step, true),
      n: v.getUint32(MORPH.n, true),
      t: v.getFloat32(MORPH.t, true),
      inkA: v.getFloat32(MORPH.inkA, true),
      inkB: v.getFloat32(MORPH.inkB, true),
      layers: [v.getUint32(MORPH.layerA, true), v.getUint32(MORPH.layerB, true)],
      red: v.getFloat32(MORPH.colour, true),
      look: v.getUint32(MORPH.look, true),
    }
  }

  it('uploads every step of K drawings in one write per edit, and none as the frame moves', async () => {
    const { e, put, writes } = await real()
    const pointWrites = () => writes.filter((w) => w.label === 'morph points')
    put([PRESETS.square, PRESETS.star, PRESETS.circle, PRESETS.heart])
    expect(pointWrites().map((w) => [w.at, w.bytes])).toEqual([[0, 3 * TRANSITION_FLOATS * 4]])
    for (let k = 0; k < 30; k++) {
      e.show(Math.floor(k / 10), (k % 10) / 9, k % 2 ? 'melt' : 'glide', SKY, 'soft')
      e.frame()
    }
    expect(pointWrites()).toHaveLength(1)
    put([PRESETS.square, PRESETS.star])
    expect(pointWrites().map((w) => w.bytes)).toEqual([3, 1].map((s) => s * TRANSITION_FLOATS * 4))
  })

  it('reads the step on show: across a keyframe, the next step’s points, ink and fields', async () => {
    const { e, put, writes, passes } = await real()
    /* a square, an empty pad, a heart: step 0 fades the square out, step 1 fades the heart in */
    put([PRESETS.square, [], PRESETS.heart])
    e.show(0, 1, 'melt', SKY, 'soft')
    e.frame()
    expect(uniform(writes)).toMatchObject({ step: 0, t: 1, inkA: 1, inkB: 0, layers: [0, 0] })
    e.show(1, 0, 'melt', SKY, 'soft')
    e.frame()
    expect(uniform(writes)).toMatchObject({ step: 1, t: 0, inkA: 0, inkB: 1, layers: [2, 2] })
    e.show(1, 0.5, 'glide', [1, 0.5, 0.25], 'soft')
    e.frame()
    expect(uniform(writes)).toMatchObject({ step: 1, n: POINTS, red: 1 })
    /* a glide draws a segment per point but the last, of the step on show */
    expect(passes.at(-1)!.draws).toEqual([[6, POINTS - 1]])
  })

  it('melts each step from its own first drawing into its own second, never the other way', async () => {
    const { e, put, writes } = await real()
    const drawn = () => writes.filter((w) => w.label === 'morph params').length
    /* ⚠️ THREE DRAWINGS, ALL INKED, so each end of each step is its own layer and no two are the
       same number. An empty pad between (as above) gives [0, 0] and [2, 2], where the two ends
       swapped read exactly as before — and Melt would show B on A's frame, every keyframe over */
    put([PRESETS.square, PRESETS.star, PRESETS.circle])
    e.show(1, 0.5, 'melt', SKY, 'soft')
    e.frame()
    expect(uniform(writes)).toMatchObject({ step: 1, layers: [1, 2] })
    e.show(0, 0.5, 'melt', SKY, 'soft')
    e.frame()
    expect(uniform(writes)).toMatchObject({ step: 0, layers: [0, 1] })
    /* ⚠️ AND THE SAME t, STYLE AND TINT ON ANOTHER STEP IS ANOTHER PICTURE: scrubbed across a
       keyframe between two drawings in one tint, only the step moved, and a stage that waited for
       anything else kept the old step's frame under a readout naming the new one */
    const before = drawn()
    e.show(1, 0.5, 'melt', SKY, 'soft')
    e.frame()
    expect(drawn()).toBe(before + 1)
    expect(uniform(writes)).toMatchObject({ step: 1, layers: [1, 2] })
    /* the room's own case: A and B in Sky, scrubbed from A (step 0, t 0) to B (step 1, t 0) */
    e.show(0, 0, 'glide', SKY, 'soft')
    e.frame()
    e.show(1, 0, 'glide', SKY, 'soft')
    e.frame()
    expect(drawn()).toBe(before + 3)
    expect(uniform(writes)).toMatchObject({ step: 1, t: 0 })
  })

  it('draws a new drawing on its own: a paused stage, its frame and tint unchanged, after Clear', async () => {
    const { e, put, writes } = await real()
    put([PRESETS.square, PRESETS.star])
    e.show(0, 0.5, 'glide', SKY, 'soft')
    e.frame()
    expect(uniform(writes)).toMatchObject({ n: POINTS, inkA: 1, inkB: 1 })
    /* ⚠️ B cleared with the room paused on the same frame in the same tint: `show` has nothing new
       to say, so the drawing reaches the stage through `setPairs` alone — and a stage that waited
       for `show` would go on drawing the cleared star at full ink */
    put([PRESETS.square, []])
    e.show(0, 0.5, 'glide', SKY, 'soft')
    e.frame()
    expect(uniform(writes)).toMatchObject({ n: POINTS, inkA: 1, inkB: 0 })
    /* and both cleared: nothing at all to draw */
    put([[], []])
    e.show(0, 0.5, 'glide', SKY, 'soft')
    e.frame()
    expect(uniform(writes)).toMatchObject({ n: 0, inkA: 0, inkB: 0 })
  })

  it('draws again when only the tint moves, and not at all when nothing does', async () => {
    const { e, put, writes } = await real()
    const frames = () => writes.filter((w) => w.label === 'morph params').length
    put([PRESETS.square, PRESETS.star])
    e.show(0, 0.5, 'glide', SKY, 'soft')
    e.frame()
    const drawn = frames()
    e.show(0, 0.5, 'glide', [SKY[0], SKY[1], SKY[2]], 'soft')
    e.frame()
    expect(frames()).toBe(drawn)
    /* the same shape in a blended tint is a different picture — one channel moving is enough */
    for (const c of [0, 1, 2]) {
      const tint: [number, number, number] = [SKY[0], SKY[1], SKY[2]]
      tint[c] = 0.25
      e.show(0, 0.5, 'glide', tint, 'soft')
      e.frame()
      expect(frames(), `channel ${c}`).toBe(drawn + 1 + 2 * c)
      e.show(0, 0.5, 'glide', SKY, 'soft')
      e.frame()
    }
    e.show(0, 0.5, 'glide', [1, 0.5, 0.44], 'soft')
    e.frame()
    expect(uniform(writes).red).toBe(1)
  })

  it('bakes each drawing’s field once per edit, only those whose drawing changed, none for an empty pad', async () => {
    const { e, put, passes } = await real()
    const bakes = () => passes.filter((p) => p.label === 'morph bake').map((p) => p.draws[0][3])
    put([PRESETS.square, PRESETS.star, [], PRESETS.circle])
    e.show(0, 0.5, 'glide', SKY, 'soft')
    e.frame()
    /* a person who never opens Melt never pays for a field */
    expect(bakes()).toEqual([])
    e.show(0, 0.5, 'melt', SKY, 'soft')
    e.frame()
    /* where each drawing's own points start (keySource): A at 0, B at 2·256, D at 2·(2·256) + 256;
       C, the empty pad, has none */
    expect(bakes()).toEqual([0, 512, 1280])
    e.show(1, 0.5, 'melt', SKY, 'soft')
    e.frame()
    expect(bakes()).toHaveLength(3)
    /* a new last drawing: its field and nobody else's */
    put([PRESETS.square, PRESETS.star, [], PRESETS.heart])
    e.frame()
    expect(bakes()).toEqual([0, 512, 1280, 1280])
  })

  it('re-bakes the pad drawn in and no other, though its neighbour turns to meet the new drawing', async () => {
    const { e, put, passes } = await real()
    const bakes = () => passes.filter((p) => p.label === 'morph bake').map((p) => p.draws[0][3])
    const line: Drawing = [
      {
        points: [
          [-0.6, 0.3],
          [0.6, -0.3],
        ],
        radius: 0.04,
      },
    ]
    /* ⚠️ THE FIXTURE MUST MOVE WHAT IS UNDER TEST: a line drawn after the star makes correspond()
       turn the star — a loop — to meet it, so the star's points stand somewhere else in the
       buffer while its drawing is the very same. Without that turn, a cache keyed on the points
       and one keyed on the drawing agree, and this would ask nothing */
    const before = pairsOf([PRESETS.square, PRESETS.star, []])[1].a
    const after = pairsOf([PRESETS.square, PRESETS.star, line])[1].a
    expect(after.every((v, k) => v === before[k])).toBe(false)

    put([PRESETS.square, PRESETS.star, []])
    e.show(0, 0.5, 'melt', SKY, 'soft')
    e.frame()
    expect(bakes()).toEqual([0, 512])
    /* a stroke in C: C's field, where its own points start (keySource: the last step's B side,
       2·256 + 256) — and the star's is the same ink turned round, so it is not baked again */
    put([PRESETS.square, PRESETS.star, line])
    e.frame()
    expect(bakes()).toEqual([0, 512, 768])
    /* a drawing that moves to another layer is a new field there, and the layer it left too */
    put([PRESETS.square, line, PRESETS.star])
    e.frame()
    expect(bakes()).toEqual([0, 512, 768, 512, 768])
  })

  /**
   * ⚠️ LIQUID IS A SUM, AND THE SUM IS THE SPLAT PIPELINE'S BLEND — nothing in the shader adds. Each
   * segment writes only its own share of the pool (a line is cut into per-segment integrals that
   * are whole only once they are added), and two strokes merge only because their shares meet in
   * one texel and are added there. With the blend at max, every test above stayed green while
   * Glide in Liquid read back with nothing lit at all (22 Dec 2026, 13,952 lit pixels to 0), and
   * no GPU error said so. The screen's passes are the other way round: max, so a joint or a
   * crossing is as bright as one stroke and never doubled to white.
   */
  it('adds every segment’s share into the pool, and lays the screen’s passes by the brightest', async () => {
    const { pipelines } = await real()
    const sum = { operation: 'add', srcFactor: 'one', dstFactor: 'one' }
    const brightest = { operation: 'max', srcFactor: 'one', dstFactor: 'one' }
    const target = (label: string) => {
      const found = pipelines.filter((p) => p.label === label)
      expect(found, label).toHaveLength(1)
      /* `targets` is any iterable to WebGPU's types; the engine hands an array of one */
      return [...found[0].fragment!.targets][0]
    }
    expect(target('morph splat')).toEqual({
      format: 'r16float',
      blend: { color: sum, alpha: sum },
    })
    for (const label of ['morph glide', 'morph melt', 'morph liquid'])
      expect(target(label), label).toEqual({
        format: 'rgba8unorm',
        blend: { color: brightest, alpha: brightest },
      })
    /* a bake writes its field as it is, over a cleared layer: no blend at all */
    expect(target('morph bake')).toEqual({ format: 'r16float' })
  })

  it('draws once for a new look and not again for the same one, each look by its own number', async () => {
    const { e, put, writes } = await real()
    const drawn = () => writes.filter((w) => w.label === 'morph params').length
    put([PRESETS.square, PRESETS.star])
    e.show(0, 0.5, 'glide', SKY, 'soft')
    e.frame()
    expect(uniform(writes).look).toBe(0)
    const before = drawn()
    const looks: Look[] = ['clean', 'neon', 'liquid', 'soft', 'liquid']
    for (const look of looks) {
      e.show(0, 0.5, 'glide', SKY, look)
      e.frame()
      e.show(0, 0.5, 'glide', SKY, look)
      e.frame()
      expect(uniform(writes).look, look).toBe(LOOK_CODE[look])
    }
    expect(drawn()).toBe(before + looks.length)
  })

  it('makes Liquid’s pool on its first Glide frame and never again, and pools every segment', async () => {
    const { e, put, passes, made, live } = await real()
    put([PRESETS.square, PRESETS.star])
    const opened = made()
    for (const look of ['soft', 'clean', 'neon'] as const)
      for (const style of ['glide', 'melt'] as const) {
        e.show(0, 0.5, style, SKY, look)
        e.frame()
      }
    /* Melt in Liquid lights the melt's own fields, and needs no pool either */
    e.show(0, 0.5, 'melt', SKY, 'liquid')
    e.frame()
    expect(made()).toBe(opened)
    expect(passes.at(-1)).toMatchObject({ label: 'morph', pipeline: 'morph melt', draws: [[3]] })
    e.show(0, 0.5, 'glide', SKY, 'liquid')
    e.frame()
    expect(made()).toBe(opened + 1)
    expect([...live].filter((o) => o.label === 'morph pool')).toHaveLength(1)
    /* every segment of the step into the pool, then one pass over the screen from it */
    expect(passes.slice(-2)).toMatchObject([
      { label: 'morph pool', pipeline: 'morph splat', draws: [[6, POINTS - 1]] },
      { label: 'morph', pipeline: 'morph liquid', draws: [[3]] },
    ])
    for (let k = 0; k < 12; k++) {
      e.show(k % 2, 0.25 * (k % 4), k % 3 ? 'glide' : 'melt', SKY, k % 2 ? 'liquid' : 'neon')
      e.frame()
    }
    expect(made()).toBe(opened + 1)
    e.destroy()
    expect(live.size).toBe(0)
  })

  /**
   * ⚠️ LIQUID'S PASS OVER THE SCREEN IS THE ONLY GLIDE PASS AS BIG AS THE STAGE, and a wide stage
   * is mostly sides. The pool is POOL_SPAN drawing units each way of the middle, where the drawing
   * square's ±1 is 0.9 of the stage's short side — so its square on screen is 1.35 short sides
   * across, centred, and nothing outside it can be ink. Written from that, not from the engine's
   * own sum, at a wide stage and then a tall one; the other passes are never cut.
   */
  it('cuts Liquid’s pass to the pool’s square on the stage, and follows the stage’s size', async () => {
    const { e, put, canvas, passes } = await real()
    const square = (w: number, h: number) => {
      const half = POOL_SPAN * 0.9 * (Math.min(w, h) / 2)
      const lo = (size: number) => Math.max(0, Math.floor(size / 2 - half))
      const hi = (size: number) => Math.min(size, Math.ceil(size / 2 + half))
      return [lo(w), lo(h), hi(w) - lo(w), hi(h) - lo(h)]
    }
    put([PRESETS.square, PRESETS.star])
    canvas.width = 1000
    canvas.height = 300
    e.resize()
    e.show(0, 0.5, 'glide', SKY, 'liquid')
    e.frame()
    expect(passes.at(-1)).toMatchObject({ pipeline: 'morph liquid', scissor: square(1000, 300) })
    /* 405 px across, from 297 to 703: the middle of a wide stage, and all of its height */
    expect(passes.at(-1)!.scissor).toEqual([297, 0, 406, 300])
    canvas.width = 300
    canvas.height = 1000
    e.resize()
    e.frame()
    expect(passes.at(-1)!.scissor).toEqual(square(300, 1000))
    expect(passes.at(-1)!.scissor).toEqual([0, 297, 300, 406])
    for (const [style, look] of [
      ['glide', 'soft'],
      ['glide', 'neon'],
      ['melt', 'liquid'],
    ] as const) {
      e.show(0, 0.5, style, SKY, look)
      e.frame()
      expect(passes.at(-1)!.scissor, `${style} in ${look}`).toBeUndefined()
    }
  })

  it('draws again at a new size in every look, and makes nothing for it', async () => {
    const { e, put, canvas, writes, made } = await real()
    const drawn = () => writes.filter((w) => w.label === 'morph params').length
    put([PRESETS.square, PRESETS.star])
    e.show(0, 0.5, 'glide', SKY, 'liquid')
    e.frame()
    const opened = made()
    for (const look of ['soft', 'clean', 'neon', 'liquid'] as const)
      for (const style of ['glide', 'melt'] as const) {
        e.show(0, 0.5, style, SKY, look)
        e.frame()
        const before = drawn()
        canvas.width += 37
        canvas.height += 11
        e.resize()
        e.frame()
        expect(drawn(), `${look}, ${style}`).toBe(before + 1)
      }
    expect(made()).toBe(opened)
  })

  it('makes and frees nothing as drawings come and go, and frees all it made when it goes', async () => {
    const { e, put, live, made } = await real()
    const opened = made()
    expect(live.size).toBe(opened)
    const all = [PRESETS.square, PRESETS.star, PRESETS.circle, PRESETS.heart]
    for (const k of [2, 3, 5, 8, 4, 2, 8, 3]) {
      put(Array.from({ length: k }, (_, i) => all[i % 4]))
      for (let s = 0; s < k - 1; s++) {
        e.show(s, 0.5, s % 2 ? 'melt' : 'glide', SKY, 'soft')
        e.frame()
      }
    }
    expect(made()).toBe(opened)
    expect(live.size).toBe(opened)
    e.destroy()
    expect(live.size).toBe(0)
  })
})
