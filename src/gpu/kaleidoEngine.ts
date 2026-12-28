import code from './kaleido.wgsl?raw'
import { KALEIDO, fadeFor, packKaleido } from './kaleido'

export type KaleidoInput = {
  /** this frame's stroke, from a to b in centred units, taken and cleared by the frame */
  stroke: { a: readonly [number, number]; b: readonly [number, number] } | null
  color: readonly [number, number, number]
  /** the brush's radius, in centred units (a fraction of the screen's height) */
  radius: number
  /** how much of the painting survives a second; 1 keeps it for good */
  keep: number
  n: number
  mirror: boolean
}

export type Kaleido = {
  /** paint `dt` seconds on, and show it; not shown, the screen keeps the frame before */
  frame(dt: number, input: KaleidoInput, shown?: boolean): void
  clear(): void
  resize(): void
  destroy(): void
}

const FORMAT: GPUTextureFormat = 'rgba16float'

/**
 * Where a picture `from` pixels big goes in one `to` pixels big, centre on centre and unscaled:
 * the rectangle both share, its corner in each. Odd leftovers fall to the right and bottom.
 */
export function centredCopy(
  from: readonly [number, number],
  to: readonly [number, number],
): { from: [number, number]; to: [number, number]; size: [number, number] } {
  const size: [number, number] = [Math.min(from[0], to[0]), Math.min(from[1], to[1])]
  const corner = (whole: readonly [number, number]): [number, number] => [
    Math.floor((whole[0] - size[0]) / 2),
    Math.floor((whole[1] - size[1]) / 2),
  ]
  return { from: corner(from), to: corner(to), size }
}

export async function createKaleido(
  device: GPUDevice,
  context: Pick<GPUCanvasContext, 'getCurrentTexture'>,
  format: GPUTextureFormat,
  canvas: Pick<HTMLCanvasElement, 'width' | 'height'>,
): Promise<Kaleido> {
  const module = device.createShaderModule({ label: 'kaleido', code })
  const groupLayout = device.createBindGroupLayout({
    label: 'kaleido',
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    ],
  })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [groupLayout] })
  const pipeline = (entryPoint: string, target: GPUTextureFormat) =>
    device.createRenderPipelineAsync({
      label: entryPoint,
      layout,
      vertex: { module, entryPoint: 'cover' },
      fragment: { module, entryPoint, targets: [{ format: target }] },
      primitive: { topology: 'triangle-list' },
    })
  const [paint, show] = await Promise.all([pipeline('paint', FORMAT), pipeline('show', format)])

  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  const uniform = device.createBuffer({
    label: 'kaleido params',
    size: KALEIDO.bytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const staging = new ArrayBuffer(KALEIDO.bytes)

  /* the painting fades by drawing itself into the other texture, so it is two taking turns */
  let read: GPUTexture | null = null
  let write: GPUTexture | null = null
  let needsClear = true
  const black = (t: GPUTexture): GPURenderPassColorAttachment => ({
    view: t.createView(),
    clearValue: { r: 0, g: 0, b: 0, a: 1 },
    loadOp: 'clear',
    storeOp: 'store',
  })
  /**
   * Textures the canvas's size. ⚠️ A NEW SIZE KEEPS THE PAINTING: it is copied across centre on
   * centre, at the size it was drawn, so a turned phone or a resized window crops or borders it
   * rather than wiping it (the symmetry turns about the middle, so it still lines up). It used to
   * start blank, paused or not. A Clear still owed is honoured instead.
   */
  function build() {
    const painting = needsClear ? null : read
    if (!painting) read?.destroy()
    write?.destroy()
    const make = () =>
      device.createTexture({
        size: [Math.max(1, canvas.width), Math.max(1, canvas.height)],
        format: FORMAT,
        usage:
          GPUTextureUsage.RENDER_ATTACHMENT |
          GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.COPY_SRC |
          GPUTextureUsage.COPY_DST,
      })
    read = make()
    write = make()
    needsClear = !painting
    if (!painting) return
    const c = centredCopy([painting.width, painting.height], [read.width, read.height])
    const e = device.createCommandEncoder({ label: 'kaleido carry' })
    e.beginRenderPass({ colorAttachments: [black(read)] }).end()
    e.copyTextureToTexture(
      { texture: painting, origin: c.from },
      { texture: read, origin: c.to },
      c.size,
    )
    device.queue.submit([e.finish()])
    /* the copy is queued, so the painting can go: the queue finishes with it first */
    painting.destroy()
  }
  build()

  const group = (from: GPUTexture) =>
    device.createBindGroup({
      layout: groupLayout,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: sampler },
        { binding: 2, resource: from.createView() },
      ],
    })

  function frame(dt: number, input: KaleidoInput, shown = true) {
    if (!read || !write || canvas.width === 0 || canvas.height === 0) return
    const stroke = input.stroke
    input.stroke = null
    device.queue.writeBuffer(
      uniform,
      0,
      packKaleido(
        {
          a: stroke?.a ?? [0, 0],
          b: stroke?.b ?? [0, 0],
          color: input.color,
          aspect: canvas.width / canvas.height,
          radius: input.radius,
          fade: fadeFor(input.keep, dt),
          n: input.n,
          mirror: input.mirror,
          drawing: stroke !== null,
        },
        staging,
      ),
    )
    const encoder = device.createCommandEncoder({ label: 'kaleido frame' })
    if (needsClear) {
      for (const t of [read, write]) encoder.beginRenderPass({ colorAttachments: [black(t)] }).end()
      needsClear = false
    }
    const pass = (pipe: GPURenderPipeline, target: GPUTextureView, from: GPUTexture) => {
      const rp = encoder.beginRenderPass({
        colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
      })
      rp.setPipeline(pipe)
      rp.setBindGroup(0, group(from))
      rp.draw(3)
      rp.end()
    }
    pass(paint, write.createView(), read)
    ;[read, write] = [write, read]
    if (shown) pass(show, context.getCurrentTexture().createView(), read)
    device.queue.submit([encoder.finish()])
  }

  return {
    frame,
    clear: () => {
      needsClear = true
    },
    resize: build,
    destroy() {
      read?.destroy()
      write?.destroy()
      uniform.destroy()
      read = write = null
    },
  }
}
