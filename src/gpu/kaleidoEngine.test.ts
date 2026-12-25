/**
 * Kaleido across a resize (the Lab audit of 22 Dec 2026): turning a phone or resizing the window
 * wiped the drawing, paused or not, because the canvas-sized textures were rebuilt blank. Now the
 * painting is carried into the new ones, centre on centre.
 *
 * There is no GPU here, so the engine runs on a device that only writes down what it is asked to
 * do; what the pixels then look like was read in a browser (the commit has the numbers).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { centredCopy, createKaleido, type KaleidoInput } from './kaleidoEngine'

type Tex = { id: number; width: number; height: number; destroyed: boolean }
type Op =
  | { op: 'pass'; target: number; clear: boolean; pipeline: string | null }
  | {
      op: 'copy'
      from: number
      to: number
      at: [number, number]
      into: [number, number]
      size: number[]
    }
  | { op: 'submit' }
  | { op: 'destroy'; tex: number }

/** a device that keeps a log of the passes, copies, submits and destroys it is given */
function recordingDevice() {
  const ops: Op[] = []
  const textures: Tex[] = []
  const viewOf = new Map<object, Tex>()
  const device = {
    createShaderModule: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createRenderPipelineAsync: async (d: { label: string }) => ({ label: d.label }),
    createSampler: () => ({}),
    createBuffer: () => ({ destroy() {} }),
    createBindGroup: () => ({}),
    createTexture: (d: { size: [number, number] }) => {
      const t: Tex & { createView(): object; destroy(): void } = {
        id: textures.length,
        width: d.size[0],
        height: d.size[1],
        destroyed: false,
        createView() {
          const v = {}
          viewOf.set(v, t)
          return v
        },
        destroy() {
          t.destroyed = true
          ops.push({ op: 'destroy', tex: t.id })
        },
      }
      textures.push(t)
      return t
    },
    createCommandEncoder: () => ({
      beginRenderPass: (d: {
        colorAttachments: { view: object; loadOp: string; clearValue?: unknown }[]
      }) => {
        const a = d.colorAttachments[0]
        const pass: Op = {
          op: 'pass',
          target: viewOf.get(a.view)?.id ?? -1,
          clear: a.clearValue !== undefined,
          pipeline: null,
        }
        ops.push(pass)
        return {
          setPipeline: (p: { label: string }) => {
            if (pass.op === 'pass') pass.pipeline = p.label
          },
          setBindGroup: () => {},
          draw: () => {},
          end: () => {},
        }
      },
      copyTextureToTexture: (
        a: { texture: Tex; origin: [number, number] },
        b: { texture: Tex; origin: [number, number] },
        size: number[],
      ) =>
        ops.push({
          op: 'copy',
          from: a.texture.id,
          to: b.texture.id,
          at: a.origin,
          into: b.origin,
          size,
        }),
      finish: () => ({}),
    }),
    queue: { writeBuffer: () => {}, submit: () => ops.push({ op: 'submit' }) },
  }
  return { device: device as unknown as GPUDevice, ops, textures }
}

beforeAll(() => {
  vi.stubGlobal('GPUShaderStage', { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 })
  vi.stubGlobal('GPUBufferUsage', { UNIFORM: 64, COPY_DST: 8 })
  vi.stubGlobal('GPUTextureUsage', {
    COPY_SRC: 1,
    COPY_DST: 2,
    TEXTURE_BINDING: 4,
    RENDER_ATTACHMENT: 16,
  })
})

const screen = { createView: () => ({}) }
const input = (): KaleidoInput => ({
  stroke: { a: [-0.1, 0], b: [0.1, 0.05] },
  color: [1, 0.5, 0.25],
  radius: 0.012,
  keep: 1,
  n: 8,
  mirror: true,
})

async function painted(w: number, h: number) {
  const rec = recordingDevice()
  const canvas = { width: w, height: h }
  const kal = await createKaleido(
    rec.device,
    { getCurrentTexture: () => screen as never },
    'bgra8unorm',
    canvas,
  )
  kal.frame(1 / 60, input())
  /* the painting is wherever the last paint pass wrote */
  const paints = rec.ops.filter((o) => o.op === 'pass' && o.pipeline === 'paint')
  const painting = (paints.at(-1) as { target: number }).target
  rec.ops.length = 0
  return { ...rec, canvas, kal, painting }
}

describe('Kaleido keeps its drawing when the stage changes size', () => {
  it.each([
    ['narrower and shorter, as a phone turned to portrait', [1280, 720], [720, 1100]],
    ['wider, as a window opened out', [900, 500], [1400, 560]],
  ] as const)('%s', async (_, [w0, h0], [w1, h1]) => {
    const { kal, canvas, ops, textures, painting } = await painted(w0, h0)
    canvas.width = w1
    canvas.height = h1
    kal.resize()

    const copies = ops.filter((o) => o.op === 'copy')
    expect(copies).toHaveLength(1)
    const c = copies[0] as Extract<Op, { op: 'copy' }>
    expect(c.from).toBe(painting)
    const into = textures[c.to]
    expect([into.width, into.height]).toEqual([w1, h1])
    /* centre on centre, within half a pixel, and as much of it as both can hold */
    expect(Math.abs(c.at[0] + c.size[0] / 2 - w0 / 2)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(c.at[1] + c.size[1] / 2 - h0 / 2)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(c.into[0] + c.size[0] / 2 - w1 / 2)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(c.into[1] + c.size[1] / 2 - h1 / 2)).toBeLessThanOrEqual(0.5)
    expect(c.size).toEqual([Math.min(w0, w1), Math.min(h0, h1)])

    /* the old painting is let go only once the copy has been handed to the queue */
    const copied = ops.indexOf(c)
    const sent = ops.findIndex((o, i) => i > copied && o.op === 'submit')
    const gone = ops.findIndex((o) => o.op === 'destroy' && o.tex === painting)
    expect(sent).toBeGreaterThan(copied)
    expect(gone).toBeGreaterThan(sent)

    /* and the next frame, a still one, paints from it rather than clearing it away */
    ops.length = 0
    kal.frame(0, { ...input(), stroke: null })
    expect(ops.filter((o) => o.op === 'pass' && o.clear && o.target === c.to)).toHaveLength(0)
    const paint = ops.find((o) => o.op === 'pass' && o.pipeline === 'paint')
    expect(paint).toBeDefined()
  })

  it('a Clear asked for and not yet drawn is honoured, not carried', async () => {
    const { kal, canvas, ops } = await painted(800, 500)
    kal.clear()
    canvas.width = 600
    kal.resize()
    expect(ops.filter((o) => o.op === 'copy')).toHaveLength(0)
    kal.frame(0, { ...input(), stroke: null })
    expect(ops.filter((o) => o.op === 'pass' && o.clear).length).toBeGreaterThan(0)
  })

  it('lets go of every texture it no longer draws with', async () => {
    const { kal, canvas, textures } = await painted(800, 500)
    canvas.width = 640
    kal.resize()
    canvas.width = 700
    kal.resize()
    const live = textures.filter((t) => !t.destroyed)
    expect(live.map((t) => t.width)).toEqual([700, 700])
  })
})

describe('Kaleido shows a frame unless told not to', () => {
  it('a step that is not shown is painted, and leaves the screen alone', async () => {
    const { kal, ops } = await painted(800, 500)
    const passes = () =>
      ops.flatMap((o) => (o.op === 'pass' && o.pipeline ? [o.pipeline] : [])).splice(0)
    kal.frame(1 / 60, input())
    expect(passes().slice(-2)).toEqual(['paint', 'show'])
    ops.length = 0
    kal.frame(1 / 60, input(), false)
    expect(passes()).toEqual(['paint'])
  })
})

describe('centredCopy', () => {
  it('puts the middle of one picture on the middle of the other, unscaled', () => {
    for (const [from, to] of [
      [
        [10, 6],
        [4, 9],
      ],
      [
        [7, 7],
        [7, 7],
      ],
      [
        [1, 1],
        [1000, 3],
      ],
    ] as const) {
      const c = centredCopy(from, to)
      for (const k of [0, 1]) {
        expect(c.size[k]).toBe(Math.min(from[k], to[k]))
        expect(c.from[k]).toBeGreaterThanOrEqual(0)
        expect(c.to[k]).toBeGreaterThanOrEqual(0)
        expect(c.from[k] + c.size[k]).toBeLessThanOrEqual(from[k])
        expect(c.to[k] + c.size[k]).toBeLessThanOrEqual(to[k])
        expect(Math.abs(c.from[k] + c.size[k] / 2 - from[k] / 2)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(c.to[k] + c.size[k] / 2 - to[k] / 2)).toBeLessThanOrEqual(0.5)
      }
    }
  })
})
