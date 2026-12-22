// @vitest-environment happy-dom
/**
 * Every toy on LabStage, asked for a still frame twice in a row: it must ask for the same thing
 * both times. LabStage's contract says frame(0) "must be safe to ask any number of times",
 * because the stage asks a paused toy for one after EVERY render of it — a filter click in the
 * room, a slider, a toggle that draws nothing. The independent recheck of the Lab audit's merge
 * (22 Dec 2026) found two toys written for a stage that asked rarely: Fluid took one of its
 * queued opening bursts on every still frame, and Strut eased its follow camera on every one, so
 * unrelated renders put a paused pool's splash down a dot at a time and panned a paused walk.
 *
 * ⚠️ WHAT IS COMPARED IS WHAT THE TOY ASKS FOR: each call it makes into its engine, with the
 * arguments as they were at that moment, and any command it gives the device itself. The engines
 * are the real ones, built on a device double that answers everything and draws nothing, and
 * what an engine does INSIDE with the same request is not compared. Asked of the device instead,
 * six toys differ, and five of them only in what the picture cannot show (pixels read back in
 * headless Chromium, the recheck's probe): Music, Kaleido, Rain and Strut draw into the other of
 * two textures each time, and Ferro's noise counter ticks in a uniform no still pass reads. The
 * sixth is Light, whose engine gathers 24 more samples of the same converging picture on every
 * still frame: known, kept, and in OPEN-DECISIONS 39. A device-level test would need a rule for
 * each of those, and the same rules would let a real drift through.
 *
 * Neither the clock nor Math.random is held still: a toy that hands its engine the time of day
 * on a still frame moves its picture on every render, and should fail here.
 *
 * Rules, not names. A toy that never puts up a LabStage is not one of these; the 2D stage is
 * stood in by nothing, so its games are not run at all. A toy whose `make` cannot finish on this
 * double, and a toy whose still frame asks for nothing (Palette draws only when its picture is
 * dirty, so two empty lists prove nothing about it), are counted and the counts pinned below:
 * one more falling out is a change somebody has to look at, not a test that quietly asks fewer.
 */
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { gpuGlobals } from './__fixtures__/fakeDevice'
import type { Gpu, Running } from './LabStage'

/** what one still frame asked for; `log` is null outside the frame being watched */
const seen = vi.hoisted(() => ({
  log: null as string[] | null,
  /** inside an engine's own method: the device calls it makes are its own business */
  depth: 0,
  demo: null as Running | null,
  mounted: false,
  failed: null as string | null,
  gpu: null as { device: unknown; context: unknown; name: (o: unknown) => string } | null,
}))

/* LabStage's order, without a device of its own: canvas sized, make, frame(0), live */
vi.mock('./LabStage', async () => {
  const { createElement, useEffect, useRef } = await import('react')
  return {
    LabStage: ({
      make,
      onLive,
      label,
    }: {
      make: (gpu: Gpu) => Promise<Running>
      onLive?: (live: boolean) => void
      label: string
    }) => {
      const ref = useRef<HTMLCanvasElement | null>(null)
      useEffect(() => {
        seen.mounted = true
        const canvas = ref.current!
        Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => 600 })
        Object.defineProperty(canvas, 'clientHeight', { configurable: true, get: () => 400 })
        canvas.width = 600
        canvas.height = 400
        let gone = false
        const { device, context } = seen.gpu!
        const adapter = { limits: LIMITS, features: new Set(), info: {} }
        const gpu = { adapter, device, context, format: 'bgra8unorm', canvas }
        make(gpu as unknown as Gpu).then(
          (demo) => {
            if (gone) return demo.destroy()
            seen.demo = demo
            demo.frame(0)
            onLive?.(true)
          },
          (err: unknown) => {
            seen.failed = String(err)
          },
        )
        return () => {
          gone = true
          seen.demo?.destroy()
          seen.demo = null
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- built once, as LabStage does
      }, [])
      return createElement('canvas', { ref, 'aria-label': label })
    },
  }
})
vi.mock('./CanvasStage', () => ({ CanvasStage: () => null }))
vi.mock('../audio/synth', async (original) => ({
  ...(await original<typeof import('../audio/synth')>()),
  noteOn: () => {},
  noteOff: () => {},
}))

const LIMITS = {
  maxTextureDimension1D: 8192,
  maxTextureDimension2D: 8192,
  maxTextureDimension3D: 2048,
  maxTextureArrayLayers: 256,
  maxBindGroups: 4,
  maxUniformBufferBindingSize: 65536,
  maxStorageBufferBindingSize: 134217728,
  minUniformBufferOffsetAlignment: 256,
  minStorageBufferOffsetAlignment: 256,
  maxBufferSize: 268435456,
  maxComputeWorkgroupStorageSize: 16384,
  maxComputeInvocationsPerWorkgroup: 256,
  maxComputeWorkgroupSizeX: 256,
  maxComputeWorkgroupSizeY: 256,
  maxComputeWorkgroupSizeZ: 64,
  maxComputeWorkgroupsPerDimension: 65535,
}

/** anything at all: every property and every call answers with another — and never a thenable */
const any = (): unknown =>
  new Proxy(() => {}, {
    get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : any()),
    apply: () => any(),
  })

/** a value as text, exactly: numbers to the last bit, GPU objects by name, cycles cut */
function text(v: unknown, name: (o: unknown) => string, on = new WeakSet<object>()): string {
  if (v === null || v === undefined || typeof v === 'boolean') return String(v)
  if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v)
  if (typeof v === 'string') return JSON.stringify(v)
  if (typeof v === 'function') return 'fn'
  if (typeof v !== 'object') return String(v)
  const known = name(v)
  if (known) return known
  if (on.has(v)) return 'cycle'
  on.add(v)
  if (v instanceof ArrayBuffer) return `bytes[${new Uint8Array(v).join(',')}]`
  if (ArrayBuffer.isView(v))
    return `${v.constructor.name}[${new Uint8Array(v.buffer, v.byteOffset, v.byteLength).join(',')}]`
  if (v instanceof Map) return `Map{${[...v].map((e) => text(e, name, on)).join(',')}}`
  if (v instanceof Set) return `Set{${[...v].map((e) => text(e, name, on)).join(',')}}`
  if (Array.isArray(v)) return `[${v.map((e) => text(e, name, on)).join(',')}]`
  return `{${Object.entries(v)
    .map(([k, e]) => `${k}:${text(e, name, on)}`)
    .join(',')}}`
}
const note = (what: string, args: unknown[]) => {
  if (seen.log && seen.depth === 0)
    seen.log.push(`${what}(${args.map((a) => text(a, seen.gpu!.name)).join(', ')})`)
}

/**
 * A device for real engines to be built on: every object it makes is named, the commands that
 * would reach a GPU are noted when the toy itself gives them, and readbacks come back zeroed.
 */
function device() {
  let n = 0
  const names = new WeakMap<object, string>()
  const made = (kind: string, more: object = {}) => {
    const o = { ...more }
    names.set(o, `${kind}#${n++}`)
    return o
  }
  const name = (o: unknown): string =>
    (o !== null && typeof o === 'object' ? names.get(o) : undefined) ?? ''
  /** a command recorder: an encoder or a pass, which notes everything asked of it */
  const recorder = (kind: string): unknown => {
    const self = made(kind)
    return new Proxy(self, {
      get: (_t, k) =>
        k === 'then' || typeof k !== 'string'
          ? undefined
          : k === 'finish'
            ? () => self
            : (...a: unknown[]) => {
                note(`${kind}.${k}`, a)
                if (k === 'beginRenderPass') return recorder('render')
                if (k === 'beginComputePass') return recorder('compute')
              },
    })
  }
  const texture = (d: { size: number[] | { width: number; height?: number }; format?: string }) => {
    const [w, h = 1, layers = 1] = Array.isArray(d.size) ? d.size : [d.size.width, d.size.height]
    return made('texture', {
      width: w,
      height: h,
      depthOrArrayLayers: layers,
      format: d.format,
      createView: () => made('view'),
      destroy: () => {},
    })
  }
  const pipeline = () => made('pipeline', { getBindGroupLayout: () => made('layout') })
  const screen = texture({ size: [600, 400] })
  const queue = new Proxy(
    { onSubmittedWorkDone: async () => {} },
    {
      get: (t, k) =>
        k in t
          ? t[k as keyof typeof t]
          : k === 'then'
            ? undefined
            : (...a: unknown[]) => note(`queue.${String(k)}`, a),
    },
  )
  const dev = new Proxy(
    {
      queue,
      limits: LIMITS,
      features: new Set(),
      lost: new Promise(() => {}),
      addEventListener: () => {},
      removeEventListener: () => {},
      pushErrorScope: () => {},
      popErrorScope: async () => null,
      destroy: () => {},
      createRenderPipeline: pipeline,
      createComputePipeline: pipeline,
      createRenderPipelineAsync: async () => pipeline(),
      createComputePipelineAsync: async () => pipeline(),
      createTexture: texture,
      createCommandEncoder: () => recorder('encoder'),
      createBuffer: (d: { size: number }) => {
        const bytes = new ArrayBuffer(d.size)
        return made('buffer', {
          size: d.size,
          mapState: 'unmapped',
          mapAsync: async () => {},
          getMappedRange: (at = 0, size?: number) =>
            bytes.slice(at, size === undefined ? undefined : at + size),
          unmap: () => {},
          destroy: () => {},
        })
      },
    },
    {
      get: (t, k) =>
        k in t ? t[k as keyof typeof t] : k === 'then' ? undefined : () => made(String(k)),
    },
  )
  const context = { configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => screen }
  return { device: dev, context, name }
}

/** an engine as its toy sees it, except that a call made during a watched frame is noted */
function watched(kind: string, engine: unknown): unknown {
  if (!engine || typeof engine !== 'object') return engine
  return new Proxy(engine, {
    get(t, k) {
      const v: unknown = Reflect.get(t, k, t)
      if (typeof v !== 'function' || typeof k !== 'string') return v
      return (...a: unknown[]) => {
        note(`${kind}.${k}`, a)
        seen.depth++
        try {
          return (v as (...x: unknown[]) => unknown).apply(t, a)
        } finally {
          seen.depth--
        }
      }
    },
  })
}

beforeAll(() => {
  gpuGlobals()
  vi.stubGlobal('GPUColorWrite', { ALL: 15 })
  /* the 2D canvases some toys letter onto, and the audio clock Voiceprint reads its rate from */
  const plain = HTMLCanvasElement.prototype.getContext
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string,
    ...rest: unknown[]
  ) {
    if (kind === '2d') return any() as CanvasRenderingContext2D
    return (plain as (...a: unknown[]) => RenderingContext | null).call(this, kind, ...rest)
  } as typeof plain)
  vi.stubGlobal('AudioContext', function () {
    return any()
  })
  /* every engine module, its `create…` wrapped so the engine it makes is watched */
  for (const path of Object.keys(import.meta.glob('./*Engine.ts')))
    vi.doMock(path, async (original: () => Promise<Record<string, unknown>>) => {
      const real = await original()
      const out: Record<string, unknown> = { ...real }
      for (const [k, v] of Object.entries(real))
        if (typeof v === 'function' && k.startsWith('create'))
          out[k] = (...a: unknown[]) => {
            const made: unknown = v(...a)
            return made instanceof Promise
              ? made.then((e: unknown) => watched(path, e))
              : watched(path, made)
          }
      return out
    })
})
afterEach(() => {
  cleanup()
  localStorage.clear()
})

/** the Lab's toys that put up a LabStage; those this double cannot build; those whose still
 *  frame asks for nothing at all */
const ON_STAGE = 68
const NOT_BUILT = 0
const SILENT = 1

it('every toy on LabStage asks for the same still frame twice', async () => {
  const { DEMOS } = await import('../sections/labDemos')
  const asked: string[] = []
  const notBuilt: string[] = []
  const differs: string[] = []
  const silent: string[] = []
  for (const { id, Demo } of DEMOS) {
    seen.gpu = device()
    Object.assign(seen, { demo: null, mounted: false, failed: null })
    const view = render(<Demo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    await act(async () => {
      for (let i = 0; i < 100 && !seen.demo && !seen.failed; i++)
        await new Promise((r) => setTimeout(r, 2))
    })
    if (seen.mounted && !seen.demo) notBuilt.push(`${id}: ${seen.failed ?? 'make never finished'}`)
    if (seen.demo) {
      const demo = seen.demo
      const still = () => {
        seen.log = []
        act(() => demo.frame(0))
        const log = seen.log
        seen.log = null
        return log
      }
      asked.push(id)
      try {
        /* the frame LabStage draws when the toy goes live and re-renders; then the two compared */
        still()
        const [a, b] = [still(), still()]
        if (!a.length && !b.length) silent.push(id)
        let at = 0
        while (at < Math.max(a.length, b.length) && a[at] === b[at]) at++
        if (at < Math.max(a.length, b.length))
          differs.push(`${id}, call ${at}:\n${a[at]?.slice(0, 300)}\n${b[at]?.slice(0, 300)}`)
      } catch (err) {
        differs.push(`${id} threw: ${String(err)}`)
      }
    }
    view.unmount()
  }
  expect(differs).toEqual([])
  expect(notBuilt.length, notBuilt.join('\n')).toBe(NOT_BUILT)
  expect(silent.length, silent.join(' ')).toBe(SILENT)
  expect(asked.length + notBuilt.length).toBe(ON_STAGE)
}, 120_000)
