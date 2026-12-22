/**
 * What a canvas of a new size does to what is already on it, asked of the engines themselves.
 *
 * ⚠️ THE DEVICE IS A STAND-IN THAT KEEPS WEBGPU'S OWN RULES, NOT THE ENGINES'. Buffers hold real
 * bytes, `copyBufferToBuffer` copies them and writes down any copy WebGPU would refuse (misaligned,
 * out of range, or from a destroyed buffer), and `writeBuffer` lands before the next submission. Shaders do not run:
 * a render pass is recorded as which texture it read and which it wrote, so what the stand-in can
 * say about the marbling tray is where a picture CAME FROM — the sheet, or a fresh clear — and what
 * it can say about the reaction–diffusion dish is every cell, exactly. Neither is a claim about
 * pixels; the browser is where those were measured.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MARBLE, type MarbleOp } from './marble'
import { createMarbling } from './marbleEngine'
import { createRD, type RDInput } from './rdEngine'

type FakeBuffer = { label?: string; size: number; usage: number; bytes: Uint8Array; gone: boolean }
type FakeTexture = { size: number[]; gone: boolean; createView(): { texture: FakeTexture } }
type Render = {
  kind: 'render'
  target: FakeTexture
  clear?: GPUColor
  entry?: string
  reads?: FakeTexture
  grid?: FakeBuffer
  offset?: number
}
type Copy = {
  kind: 'copy'
  from: FakeBuffer
  at: number
  to: FakeBuffer
  into: number
  bytes: number
}
type Pass = Render | Copy | { kind: 'compute' }

const U = {
  MAP_READ: 1,
  MAP_WRITE: 2,
  COPY_SRC: 4,
  COPY_DST: 8,
  INDEX: 16,
  VERTEX: 32,
  UNIFORM: 64,
  STORAGE: 128,
}

/** a device that keeps bytes and records passes; `seen` is every picture the screen was shown */
function fakeGpu() {
  const seen: { from: string[]; size: number[] }[] = []
  /** what each texture holds, as the passes that made it: 'paper', then each op applied */
  const holds = new Map<FakeTexture, string[]>()
  const errors: string[] = []
  let uniform: FakeBuffer | null = null
  const texture = (size: number[]): FakeTexture => {
    const t: FakeTexture = { size, gone: false, createView: () => ({ texture: t }) }
    return t
  }
  const screen = texture([1, 1])
  /** an act pass's op, as the tray's uniform holds it at that pass's slot */
  const opAt = (offset: number) => {
    const view = new DataView(uniform!.bytes.buffer, offset)
    const f = (at: number) => view.getFloat32(at, true)
    if (view.getUint32(MARBLE.op, true) === 1) return 'drop'
    const still = Math.hypot(f(MARBLE.b) - f(MARBLE.a), f(MARBLE.b + 4) - f(MARBLE.a + 4)) < 1e-6
    return still ? 'still' : 'stroke'
  }
  const run = (pass: Pass) => {
    if (pass.kind === 'copy') {
      const { from, at, to, into, bytes } = pass
      if (from.gone || to.gone) errors.push('copy with a destroyed buffer')
      if (!(from.usage & U.COPY_SRC) || !(to.usage & U.COPY_DST)) errors.push('copy usage')
      if (at % 4 || into % 4 || bytes % 4) errors.push('copy not aligned to 4')
      if (at + bytes > from.size || into + bytes > to.size) errors.push('copy out of range')
      to.bytes.set(from.bytes.subarray(at, at + bytes), into)
      return
    }
    if (pass.kind !== 'render') return
    for (const t of [pass.target, pass.reads])
      if (t?.gone) errors.push('a pass used a destroyed texture')
    if (pass.entry === 'act')
      holds.set(pass.target, [...holds.get(pass.reads!)!, opAt(pass.offset!)])
    else if (pass.entry === 'show')
      seen.push({ from: holds.get(pass.reads!)!, size: pass.reads!.size })
    else if (pass.clear) holds.set(pass.target, ['paper'])
  }
  const device = {
    createShaderModule: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createSampler: () => ({}),
    createComputePipelineAsync: async () => ({ getBindGroupLayout: () => ({}) }),
    createRenderPipelineAsync: async (d: GPURenderPipelineDescriptor) => ({
      entry: d.fragment!.entryPoint,
      getBindGroupLayout: () => ({}),
    }),
    createBuffer: (d: GPUBufferDescriptor): FakeBuffer => {
      const b = {
        label: d.label,
        size: d.size,
        usage: d.usage,
        bytes: new Uint8Array(d.size),
        gone: false,
      }
      if (d.label === 'marble ops') uniform = b
      return Object.assign(b, { destroy: () => void (b.gone = true) })
    },
    createTexture: (d: GPUTextureDescriptor) => {
      const t = texture([...(d.size as number[])])
      return Object.assign(t, { destroy: () => void (t.gone = true) })
    },
    createBindGroup: (d: GPUBindGroupDescriptor) => d,
    createCommandEncoder: () => {
      const passes: Pass[] = []
      return {
        beginComputePass: () => ({
          setPipeline() {},
          setBindGroup() {},
          dispatchWorkgroups() {},
          end: () => void passes.push({ kind: 'compute' }),
        }),
        beginRenderPass: (d: GPURenderPassDescriptor) => {
          const [c] = [...d.colorAttachments] as GPURenderPassColorAttachment[]
          const pass: Render = {
            kind: 'render',
            target: (c.view as unknown as { texture: FakeTexture }).texture,
            clear: c.loadOp === 'clear' ? c.clearValue : undefined,
          }
          return {
            setPipeline: (p: { entry: string }) => void (pass.entry = p.entry),
            setBindGroup: (_i: number, g: GPUBindGroupDescriptor, offsets?: number[]) => {
              for (const e of g.entries) {
                const r = e.resource as { texture?: FakeTexture; buffer?: FakeBuffer }
                if (r.texture) pass.reads = r.texture
                if (e.binding === 1 && r.buffer) pass.grid = r.buffer
              }
              pass.offset = offsets?.[0]
            },
            draw() {},
            end: () => void passes.push(pass),
          }
        },
        copyBufferToBuffer: (
          from: FakeBuffer,
          at: number,
          to: FakeBuffer,
          into: number,
          bytes: number,
        ) => void passes.push({ kind: 'copy', from, at, to, into, bytes }),
        finish: () => passes,
      }
    },
    queue: {
      writeBuffer: (b: FakeBuffer, at: number, data: ArrayBuffer | ArrayBufferView) => {
        const src = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data)
        b.bytes.set(src, at)
      },
      submit: (lists: Pass[][]) => lists.flat().forEach(run),
    },
  }
  const context = { getCurrentTexture: () => screen }
  /** the grid buffer the last frame's draw read */
  const lastGrid = () => grids.at(-1)!
  const grids: FakeBuffer[] = []
  const submit = device.queue.submit
  device.queue.submit = (lists: Pass[][]) => {
    for (const p of lists.flat()) if (p.kind === 'render' && p.grid) grids.push(p.grid)
    submit(lists)
  }
  return {
    device: device as unknown as GPUDevice,
    context: context as unknown as GPUCanvasContext,
    seen,
    errors,
    lastGrid,
  }
}

beforeEach(() => {
  vi.stubGlobal('GPUBufferUsage', U)
  vi.stubGlobal('GPUTextureUsage', {
    COPY_SRC: 1,
    COPY_DST: 2,
    TEXTURE_BINDING: 4,
    STORAGE_BINDING: 8,
    RENDER_ATTACHMENT: 16,
  })
  vi.stubGlobal('GPUShaderStage', { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 })
})
afterEach(() => vi.unstubAllGlobals())

describe('Marbling: the sheet survives the tray changing size', () => {
  const drop: MarbleOp = { op: 'drop', at: [0.1, -0.05], radius: 0.08, color: [0.75, 0.2, 0.15] }

  it('a marbled sheet is what the tray shows after a resize, at the new size', async () => {
    const gpu = fakeGpu()
    const canvas = { width: 700, height: 400 }
    const mb = await createMarbling(gpu.device, gpu.context, 'bgra8unorm', canvas)
    mb.frame([drop])
    expect(gpu.seen.at(-1)).toEqual({ from: ['paper', 'drop'], size: [700, 400] })
    canvas.width = 900
    mb.resize()
    mb.frame([])
    /* the drop is still there, carried by one pass that moves nothing — not a fresh clear */
    expect(gpu.seen.at(-1)).toEqual({ from: ['paper', 'drop', 'still'], size: [900, 400] })
    mb.frame([drop])
    expect(gpu.seen.at(-1)!.from).toEqual(['paper', 'drop', 'still', 'drop'])
    expect(gpu.errors).toEqual([])
  })

  it('a clean sheet asked for before the resize is still a clean sheet after it', async () => {
    const gpu = fakeGpu()
    const canvas = { width: 700, height: 400 }
    const mb = await createMarbling(gpu.device, gpu.context, 'bgra8unorm', canvas)
    /* resized before anything is drawn, and again after Clean sheet: nothing to carry either time */
    canvas.height = 500
    mb.resize()
    mb.frame([drop])
    mb.clear()
    canvas.width = 600
    mb.resize()
    mb.frame([])
    expect(gpu.seen.at(-1)).toEqual({ from: ['paper'], size: [600, 500] })
    expect(gpu.errors).toEqual([])
  })
})

describe('Growth: a new shape is a new grid of square cells, the dish carried into it', () => {
  const input = (): RDInput => ({
    feed: 0.037,
    kill: 0.06,
    map: false,
    palette: 2,
    steps: 9,
    dabs: [],
  })
  /** a dish where every cell says where it is: A is its column, B its row */
  const label = (b: { bytes: Uint8Array }, cols: number, rows: number) => {
    const f = new Float32Array(b.bytes.buffer)
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) f.set([x, y], (y * cols + x) * 2)
  }
  const cellsOf = (b: { bytes: Uint8Array }, cols: number) => {
    const f = new Float32Array(b.bytes.buffer)
    return (x: number, y: number) => [f[(y * cols + x) * 2], f[(y * cols + x) * 2 + 1]]
  }

  it.each([
    ['narrower, as a window dragged in', [400, 224], [280, 224]],
    ['wider and taller, as a phone turned', [156, 96], [300, 180]],
    ['turned the other way', [300, 180], [156, 260]],
  ] as const)('%s', async (_, [c0, r0], [c1, r1]) => {
    const gpu = fakeGpu()
    const canvas = { width: c0 * 2.5, height: r0 * 2.5 }
    const rd = await createRD(gpu.device, gpu.context, 'bgra8unorm', canvas, c0, r0)
    rd.frame(false, input())
    label(gpu.lastGrid(), c0, r0)
    canvas.width = c1 * 2.5
    canvas.height = r1 * 2.5
    rd.resize(c1, r1)
    expect(rd.grid).toEqual({ cols: c1, rows: r1 })
    rd.frame(false, input())
    expect(gpu.lastGrid().size).toBe(c1 * r1 * 8)
    const at = cellsOf(gpu.lastGrid(), c1)
    /* every cell is one of the old dish's — nothing blank, nothing made up */
    const seen = new Set<string>()
    for (let y = 0; y < r1; y++)
      for (let x = 0; x < c1; x++) {
        const [ax, by] = at(x, y)
        expect(Number.isInteger(ax) && ax >= 0 && ax < c0 && by >= 0 && by < r0).toBe(true)
        seen.add(`${ax},${by}`)
        /* and a neighbour is still a neighbour, across the old dish's edges as the dish wraps:
           a cell is the size it was, neither stretched nor doubled */
        if (x + 1 < c1) expect(at(x + 1, y)).toEqual([(ax + 1) % c0, by])
        if (y + 1 < r1) expect(at(x, y + 1)).toEqual([ax, (by + 1) % r0])
      }
    /* the middle of the dish stays in the middle */
    const [mx, my] = at(Math.floor(c1 / 2), Math.floor(r1 / 2))
    expect(Math.abs(mx - c0 / 2)).toBeLessThanOrEqual(1)
    expect(Math.abs(my - r0 / 2)).toBeLessThanOrEqual(1)
    /* and where there is room for all of it, all of it is there */
    if (c1 >= c0 && r1 >= r0) expect(seen.size).toBe(c0 * r0)
    expect(gpu.errors).toEqual([])
  })

  it('the same grid asked for again is left alone', async () => {
    const gpu = fakeGpu()
    const canvas = { width: 1000, height: 560 }
    const rd = await createRD(gpu.device, gpu.context, 'bgra8unorm', canvas, 400, 224)
    rd.frame(false, input())
    const before = gpu.lastGrid()
    rd.resize(400, 224)
    rd.frame(false, input())
    expect(gpu.lastGrid()).toBe(before)
  })
})
