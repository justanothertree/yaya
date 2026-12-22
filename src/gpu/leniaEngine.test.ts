/**
 * The Lenia engine over a device that keeps a ledger: every buffer made and freed, every write
 * and how big it was, every clear, and every dispatch and draw with the bind group it used. Nothing
 * is computed — the question is what the engine ASKS a GPU for, which is where a leak, a
 * per-frame upload, a lost step or a draw of the wrong field would show. Whether the GPU's
 * arithmetic agrees with lenia.ts is asked in a real browser (docs/OPEN-DECISIONS.md §40).
 */
import { beforeAll, describe, expect, it } from 'vitest'
import stepCode from './lenia-step.wgsl?raw'
import { DAB, LENIA, MAX_DABS, PALETTES, SPECIES, SPEED, kernelTaps, type Dab } from './lenia'
import { createLenia, type LeniaInput } from './leniaEngine'

/* the WebGPU constants the engine reads; node has none of them */
beforeAll(() => {
  const g = globalThis as Record<string, unknown>
  g.GPUShaderStage ??= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 }
  g.GPUBufferUsage ??= { COPY_SRC: 4, COPY_DST: 8, UNIFORM: 64, STORAGE: 128 }
})

type Buf = { label: string; size: number; dead: boolean; destroy(): void }
type Group = { reads?: Buf; writes?: Buf; shows?: Buf }

/**
 * `hold`: the GPU is slow, and finishes submitted work only when `land()` says so. Otherwise it
 * finishes at once — onSubmittedWorkDone answers synchronously, so a test can run frame after
 * frame without awaiting anything.
 */
function ledger(hold = false) {
  const waiting: (() => void)[] = []
  const buffers: Buf[] = []
  const writes: { label: string; bytes: number; data: Uint8Array }[] = []
  /** what each submitted frame did, in order */
  const frames: {
    clears: string[]
    dispatches: { entry: string; g: Group; groups: [number, number] }[]
    draws: Group[]
  }[] = []
  const device = {
    createShaderModule: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createComputePipelineAsync: async (d: { compute: { entryPoint: string } }) => ({
      entry: d.compute.entryPoint,
    }),
    createRenderPipelineAsync: async () => ({ entry: 'draw' }),
    createBuffer: (d: { label: string; size: number }) => {
      const b: Buf = {
        label: d.label,
        size: d.size,
        dead: false,
        destroy() {
          b.dead = true
        },
      }
      buffers.push(b)
      return b
    },
    createBindGroup: (d: { entries: { binding: number; resource: { buffer: Buf } }[] }) => {
      const at = (n: number) => d.entries.find((e) => e.binding === n)?.resource.buffer
      // the step's layout has five bindings, the draw's two
      return d.entries.length === 5 ? { reads: at(1), writes: at(2) } : { shows: at(1) }
    },
    createCommandEncoder: () => {
      const f: (typeof frames)[number] = { clears: [], dispatches: [], draws: [] }
      let pipe = ''
      let group: Group = {}
      return {
        clearBuffer: (b: Buf) => f.clears.push(b.label),
        beginComputePass: () => ({
          setPipeline: (p: { entry: string }) => (pipe = p.entry),
          setBindGroup: (_: number, g: Group) => (group = g),
          dispatchWorkgroups: (x: number, y = 1) =>
            f.dispatches.push({ entry: pipe, g: group, groups: [x, y] }),
          end() {},
        }),
        beginRenderPass: () => ({
          setPipeline() {},
          setBindGroup: (_: number, g: Group) => (group = g),
          draw: () => f.draws.push(group),
          end() {},
        }),
        finish: () => f,
      }
    },
    queue: {
      writeBuffer: (
        b: Buf,
        _at: number,
        data: ArrayBufferView | ArrayBuffer,
        off = 0,
        size?: number,
      ) => {
        const bytes =
          size ?? (data instanceof ArrayBuffer ? data.byteLength : data.byteLength) - off
        const raw = data instanceof ArrayBuffer ? data : data.buffer
        const start = (data instanceof ArrayBuffer ? 0 : data.byteOffset) + off
        writes.push({
          label: b.label,
          bytes,
          data: new Uint8Array(raw.slice(start, start + bytes)),
        })
      },
      submit: (list: (typeof frames)[number][]) => frames.push(...list),
      onSubmittedWorkDone: () => ({
        then: (done: () => void) => (hold ? waiting.push(done) : done()),
      }),
    },
  }
  const land = () => waiting.splice(0).forEach((f) => f())
  return { device: device as unknown as GPUDevice, buffers, writes, frames, land }
}

const context = { getCurrentTexture: () => ({ createView: () => ({}) }) }
const canvas = { width: 640, height: 480 }
const [cols, rows] = [60, 44]

/** a seeded random number generator, so Scatter's placement is the same every run */
function lcg(seed: number) {
  let x = seed
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x / 2 ** 32
  }
}

async function engine(first = SPECIES.knots, hold = false) {
  const l = ledger(hold)
  const e = await createLenia(
    l.device,
    context as unknown as GPUCanvasContext,
    'rgba8unorm',
    canvas,
    cols,
    rows,
    first,
    lcg(4),
  )
  return { ...l, e }
}

const input = (over: Partial<LeniaInput> = {}): LeniaInput => ({
  species: SPECIES.knots,
  palette: 2,
  steps: 3,
  ...over,
})
/** the workgroup a compute entry point declares, read from the shader rather than the engine */
function workgroup(entry: string): [number, number] {
  const m = new RegExp(String.raw`@workgroup_size\((\d+),\s*(\d+)\)\s*fn ${entry}\b`).exec(stepCode)
  if (!m) throw new Error(`lenia-step.wgsl declares no workgroup for ${entry}`)
  return [Number(m[1]), Number(m[2])]
}

const grows = (f: { dispatches: { entry: string }[] }) =>
  f.dispatches.filter((d) => d.entry === 'grow').length
const paints = (f: { dispatches: { entry: string }[] }) =>
  f.dispatches.filter((d) => d.entry === 'paint').length

describe('the Lenia engine, counted', () => {
  it('makes its buffers once, and nothing more over a hundred frames of every kind', async () => {
    const { e, buffers } = await engine()
    const made = buffers.length
    // two fields, the uniform, the taps and the dabs
    expect(buffers.map((b) => b.label).sort()).toEqual([
      'lenia dabs',
      'lenia field 0',
      'lenia field 1',
      'lenia params',
      'lenia taps',
    ])
    const dab: Dab = { x: 3, y: 4, r: 5, kind: 'disc', seed: 1 }
    for (let i = 0; i < 100; i++) {
      if (i % 7 === 0) e.paint([dab, dab])
      if (i % 13 === 0) e.scatter(SPECIES.cogs)
      if (i % 17 === 0) e.stepOnce()
      if (i % 19 === 0) e.clear()
      e.frame(i % 2 === 0, input({ species: i < 50 ? SPECIES.knots : SPECIES.cogs }))
    }
    expect(buffers.length).toBe(made)
  })

  it('frees every buffer it made when it is let go', async () => {
    const { e, buffers } = await engine()
    e.frame(true, input())
    e.destroy()
    expect(buffers.filter((b) => !b.dead).map((b) => b.label)).toEqual([])
  })

  it('sends nothing after it is let go, not even a frame it owed a press', async () => {
    const { e, frames, land } = await engine(SPECIES.knots, true)
    e.frame(true, input())
    e.stepOnce()
    e.frame(false, input())
    e.destroy()
    land()
    expect(frames.length).toBe(1)
  })

  it('makes each field the size of the grid, one float a cell', async () => {
    const { buffers } = await engine()
    for (const b of buffers.filter((b) => b.label.startsWith('lenia field')))
      expect(b.size).toBe(cols * rows * 4)
  })

  it('uploads the kernel when the species changes, and at no other time', async () => {
    const { e, writes } = await engine(SPECIES.knots)
    const taps = () => writes.filter((w) => w.label === 'lenia taps')
    expect(taps().length).toBe(1)
    for (let i = 0; i < 10; i++) e.frame(true, input({ species: SPECIES.knots }))
    expect(taps().length).toBe(1)
    e.frame(true, input({ species: SPECIES.drifters }))
    expect(taps().length).toBe(2)
    // and what went up is that species' kernel, byte for byte
    const want = kernelTaps(SPECIES.drifters.R, SPECIES.drifters.beta)
    expect(taps()[1].data).toEqual(new Uint8Array(want.buffer))
    for (let i = 0; i < 10; i++) e.frame(false, input({ species: SPECIES.drifters }))
    expect(taps().length).toBe(2)
  })

  it('runs exactly `steps` steps a frame while running, and none while paused', async () => {
    const { e, frames } = await engine()
    e.frame(true, input({ steps: 5 }))
    e.frame(true, input({ steps: 2 }))
    e.frame(false, input({ steps: 5 }))
    expect(frames.slice(-3).map(grows)).toEqual([5, 2, 0])
  })

  it('steps exactly once for one press of Step while paused, and not again after', async () => {
    const { e, frames } = await engine()
    e.frame(false, input())
    e.stepOnce()
    e.frame(false, input())
    e.frame(false, input())
    expect(frames.slice(-3).map(grows)).toEqual([0, 1, 0])
    // two presses before a frame are two steps, not one
    e.stepOnce()
    e.stepOnce()
    e.frame(false, input())
    expect(grows(frames.at(-1)!)).toBe(2)
  })

  it('always draws the field the last step wrote, and steps from the field on screen', async () => {
    const { e, frames } = await engine()
    let shown = ''
    for (const steps of [1, 2, 3, 1, 0, 4]) {
      e.frame(true, input({ steps }))
      const f = frames.at(-1)!
      const grow = f.dispatches.filter((d) => d.entry === 'grow')
      if (shown && grow.length) expect(grow[0].g.reads!.label).toBe(shown)
      // each step reads what the one before it wrote
      for (let i = 1; i < grow.length; i++)
        expect(grow[i].g.reads!.label).toBe(grow[i - 1].g.writes!.label)
      if (grow.length) expect(f.draws[0].shows!.label).toBe(grow.at(-1)!.g.writes!.label)
      shown = f.draws[0].shows!.label
    }
  })

  it('covers every cell with the workgroups the shader declares, and none past the field', async () => {
    // 60 × 44: neither side a whole number of any tile, so a short dispatch leaves cells out
    const { e, frames } = await engine()
    e.paint([{ x: 1, y: 2, r: 3, kind: 'disc', seed: 9 }])
    e.frame(true, input({ steps: 1 }))
    const f = frames.at(-1)!
    expect(f.dispatches.map((d) => d.entry)).toEqual(['paint', 'grow'])
    for (const d of f.dispatches) {
      const [w, h] = workgroup(d.entry)
      const [x, y] = d.groups
      // the last column and row are reached …
      expect([x * w >= cols, y * h >= rows]).toEqual([true, true])
      // … by the last workgroup, not one more that would find nothing to do
      expect([(x - 1) * w < cols, (y - 1) * h < rows]).toEqual([true, true])
    }
  })

  it('paints into the field on screen, before the frame’s steps', async () => {
    const { e, frames } = await engine()
    e.frame(true, input({ steps: 1 }))
    const shown = frames.at(-1)!.draws[0].shows!.label
    e.paint([{ x: 1, y: 2, r: 3, kind: 'erase', seed: 9 }])
    e.frame(true, input({ steps: 2 }))
    const f = frames.at(-1)!
    expect(f.dispatches.map((d) => d.entry)).toEqual(['paint', 'grow', 'grow'])
    expect(f.dispatches[0].g.writes!.label).toBe(shown)
    expect(f.dispatches[1].g.reads!.label).toBe(shown)
  })

  /** a stroke of `n` dabs whose x is its place in the stroke, so a carried dab can be named */
  const stroke = (n: number) =>
    Array.from({ length: n }, (_, i): Dab => ({ x: i, y: i, r: 2, kind: 'seed', seed: i }))
  const dabCounts = (writes: { label: string; data: Uint8Array }[]) =>
    writes
      .filter((w) => w.label === 'lenia params')
      .map((w) => new DataView(w.data.buffer).getUint32(LENIA.dabs, true))
  const xs = (w: { data: Uint8Array; bytes: number }) => {
    const v = new DataView(w.data.buffer)
    return Array.from({ length: w.bytes / DAB.bytes }, (_, i) =>
      v.getFloat32(i * DAB.bytes + DAB.at, true),
    )
  }

  it('carries more dabs than a frame holds to the next frame while running', async () => {
    const { e, frames, writes } = await engine()
    e.frame(true, input({ steps: 1 }))
    e.paint(stroke(MAX_DABS + 5))
    e.frame(true, input({ steps: 1 }))
    e.frame(true, input({ steps: 1 }))
    e.frame(true, input({ steps: 1 }))
    expect(frames.slice(-3).map(paints)).toEqual([1, 1, 0])
    expect(dabCounts(writes).slice(-3)).toEqual([MAX_DABS, 5, 0])
    const dabWrites = writes.filter((w) => w.label === 'lenia dabs').slice(-2)
    expect(dabWrites.map((w) => w.bytes)).toEqual([MAX_DABS * DAB.bytes, 5 * DAB.bytes])
    // and the five carried are the stroke's last five, not its first five a second time
    expect(xs(dabWrites[1])).toEqual([32, 33, 34, 35, 36])
  })

  it('draws a paused stroke longer than a frame holds to its end, a frame each time the GPU frees', async () => {
    // paused, nothing else will draw again: a fast swipe's tail must not wait for an unrelated press
    const { e, frames, writes, land } = await engine(SPECIES.knots, true)
    e.frame(false, input())
    land()
    const before = frames.length
    e.paint(stroke(2 * MAX_DABS + 6))
    e.frame(false, input())
    expect(frames.length).toBe(before + 1)
    land()
    land()
    land()
    expect(frames.length).toBe(before + 3)
    expect(frames.slice(-3).map(paints)).toEqual([1, 1, 1])
    expect(frames.slice(-3).map(grows)).toEqual([0, 0, 0])
    expect(dabCounts(writes).slice(-3)).toEqual([MAX_DABS, MAX_DABS, 6])
    const last = writes.filter((w) => w.label === 'lenia dabs').at(-1)!
    expect(xs(last)).toEqual([64, 65, 66, 67, 68, 69])
  })

  it('clears the field on screen for Clear, and paints nothing after', async () => {
    const { e, frames } = await engine()
    e.frame(true, input({ steps: 1 }))
    const shown = frames.at(-1)!.draws[0].shows!.label
    e.paint([{ x: 1, y: 2, r: 3, kind: 'disc', seed: 9 }])
    e.clear()
    e.frame(false, input())
    const f = frames.at(-1)!
    expect(f.clears).toEqual([shown])
    expect(f.dispatches).toEqual([])
  })

  it('wipes the field and plants seed patches sized for the species, for Scatter', async () => {
    const { e, frames, writes } = await engine()
    e.frame(false, input())
    e.scatter(SPECIES.coral)
    e.frame(false, input())
    const f = frames.at(-1)!
    expect(f.clears.length).toBe(1)
    expect(paints(f)).toBe(1)
    const w = writes.filter((w) => w.label === 'lenia dabs').at(-1)!
    const v = new DataView(w.data.buffer)
    for (let i = 0; i < w.bytes / DAB.bytes; i++) {
      expect(v.getFloat32(i * DAB.bytes + DAB.r, true)).toBe(SPECIES.coral.seed)
      expect(v.getUint32(i * DAB.bytes + DAB.kind, true)).toBe(0) // seed
    }
  })

  it('hatches something the moment it is made: the first frame plants a scatter', async () => {
    const { e, frames } = await engine()
    e.frame(false, input())
    expect(paints(frames[0])).toBe(1)
    expect(frames[0].clears.length).toBe(1)
  })

  it('hands the shader the species, the palette and the canvas each frame', async () => {
    const { e, writes } = await engine()
    e.frame(false, input({ species: SPECIES.cogs, palette: 3 }))
    const v = new DataView(writes.filter((w) => w.label === 'lenia params').at(-1)!.data.buffer)
    const f = (at: number) => v.getFloat32(at, true)
    expect([v.getUint32(LENIA.cols, true), v.getUint32(LENIA.rows, true)]).toEqual([cols, rows])
    expect(v.getUint32(LENIA.taps, true)).toBe(
      kernelTaps(SPECIES.cogs.R, SPECIES.cogs.beta).length / 4,
    )
    expect(f(LENIA.mu)).toBeCloseTo(SPECIES.cogs.mu, 6)
    expect(f(LENIA.sigma)).toBeCloseTo(SPECIES.cogs.sigma, 6)
    expect(f(LENIA.dt)).toBeCloseTo(1 / SPECIES.cogs.T, 6)
    // a seed dab sprays a cell with chance `spray` and then with any value up to 1, so its noise
    // averages spray / 2 — which has to be the species' own sweet spot, where life takes hold
    expect(f(LENIA.spray) / 2).toBeCloseTo(SPECIES.cogs.mu, 6)
    expect([f(LENIA.view), f(LENIA.view + 4)]).toEqual([640, 480])
    expect(f(LENIA.c2 + 4)).toBeCloseTo(PALETTES[3].stops[2][1], 6)
  })

  it('queues no second running frame until the GPU has finished the one before', async () => {
    const { e, frames, land } = await engine(SPECIES.knots, true)
    e.frame(true, input({ steps: 2 }))
    e.frame(true, input({ steps: 2 }))
    e.frame(true, input({ steps: 2 }))
    expect(frames.length).toBe(1)
    land()
    e.frame(true, input({ steps: 2 }))
    expect(frames.length).toBe(2)
  })

  it('holds a press while paused for a GPU that is behind, then draws it with all it carries', async () => {
    const { e, frames, land } = await engine(SPECIES.knots, true)
    e.frame(true, input({ steps: 2 }))
    e.paint([{ x: 1, y: 2, r: 3, kind: 'disc', seed: 9 }])
    e.stepOnce()
    // the GPU is behind: the running frame waits, and the dab and the step wait with it …
    expect(e.frame(true, input({ steps: 2 }))).toBe(false)
    // … and so does a press while paused, which goes the moment the GPU is free, unasked
    expect(e.frame(false, input())).toBe(false)
    expect(frames.length).toBe(1)
    land()
    expect(frames.length).toBe(2)
    expect(paints(frames[1])).toBe(1)
    expect(grows(frames[1])).toBe(1)
    land()
    expect(frames.length).toBe(2)
  })

  it('sends a GPU that is behind one paused frame, however many presses arrive meanwhile', async () => {
    // a held N repeats at about 30 a second; each press must not be a frame of its own
    const { e, frames, land } = await engine(SPECIES.knots, true)
    e.stepOnce()
    expect(e.frame(false, input())).toBe(true)
    for (let k = 0; k < 10; k++) {
      e.stepOnce()
      e.frame(false, input())
    }
    expect(frames.length).toBe(1)
    land()
    expect(frames.length).toBe(2)
    // and never more steps in one frame than the fastest running frame takes
    expect(grows(frames[1])).toBe(SPEED.max)
    land()
    expect(frames.length).toBe(2)
  })

  it('draws nothing to a canvas with no size, and keeps the step it owes for later', async () => {
    const l = ledger()
    const box = { width: 0, height: 0 }
    const e = await createLenia(
      l.device,
      context as unknown as GPUCanvasContext,
      'rgba8unorm',
      box,
      cols,
      rows,
      SPECIES.knots,
      lcg(1),
    )
    e.stepOnce()
    e.frame(false, input())
    expect(l.frames.length).toBe(0)
    box.width = 10
    box.height = 10
    e.frame(false, input())
    expect(grows(l.frames[0])).toBe(1)
  })
})
