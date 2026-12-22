import code from './morph.wgsl?raw'
import {
  MORPH,
  MORPH_POINT,
  POINTS,
  POINT_FLOATS,
  fitSquare,
  packMorph,
  packPoints,
  type MorphParams,
  type Pair,
  type Style,
} from './morph'

/**
 * The morph on the GPU. Everything it is shown arrives through two calls — `setPair` when a
 * drawing changes and `show` when the frame or the style does — and `frame` draws only if one of
 * them (or the stage's size) changed anything, so a paused morph, or a playing one between its
 * frames, costs a comparison and nothing else.
 *
 * ⚠️ NOTHING HERE OUTLIVES A DEVICE, AND NOTHING NEEDS TO. The drawings live in React state
 * (morphPad.ts), so LabStage's Try again builds a new one of these from the same pair and nobody
 * loses a stroke.
 */
export type MorphEngine = {
  /** the drawings changed: both sides' points go up once, and melt's fields are re-baked the next
   *  time melt is drawn */
  setPair(pair: Pair): void
  /** the frame to show (t, eased) and how; a change of either is what makes the next frame draw */
  show(t: number, style: Style): void
  /** draw, if anything has changed since the last time */
  frame(): void
  /** the canvas changed size; its width and height are already the new ones */
  resize(): void
  destroy(): void
}

/** texels across a baked field. ⚠️ r16float, because it is filterable in core WebGPU and r32float
 *  is not without a feature; half floats hold a distance of up to 4 to about a 2,000th. */
export const FIELD = 256
const FIELD_FORMAT: GPUTextureFormat = 'r16float'

/** the stage's own dark (lab.css, `.lab-stage`'s #05050d), so a clear and the box behind agree */
export const STAGE = { r: 5 / 255, g: 5 / 255, b: 13 / 255, a: 1 } as const

/**
 * ⚠️ MAX, NOT A SUM: where two capsules overlap — every joint of every stroke, and a stroke that
 * crosses itself — the ink is as bright as one of them, never doubled to white, and a glow laid
 * over ink never dims it. (Max ignores the factors, and WebGPU requires them to be one.)
 */
const MAX: GPUBlendState = {
  color: { operation: 'max', srcFactor: 'one', dstFactor: 'one' },
  alpha: { operation: 'max', srcFactor: 'one', dstFactor: 'one' },
}

export async function createMorph(
  device: GPUDevice,
  context: Pick<GPUCanvasContext, 'getCurrentTexture'>,
  format: GPUTextureFormat,
  canvas: Pick<HTMLCanvasElement, 'width' | 'height'>,
  colour: readonly [number, number, number],
): Promise<MorphEngine> {
  const module = device.createShaderModule({ label: 'morph', code })
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const shared: GPUBindGroupLayoutEntry[] = [
    { binding: 0, visibility: both, buffer: { type: 'uniform' } },
    { binding: 1, visibility: both, buffer: { type: 'read-only-storage' } },
  ]
  /* ⚠️ TWO LAYOUTS, because a bake writes INTO a field: binding that field's texture to the same
     pass as well is a usage conflict, and the pass fails validation. So the bake sees only the
     points, and the draws see the points and both fields. */
  const bakeLayout = device.createBindGroupLayout({ label: 'morph bake', entries: shared })
  const drawLayout = device.createBindGroupLayout({
    label: 'morph draw',
    entries: [
      ...shared,
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    ],
  })
  const pipeline = (
    label: string,
    group: GPUBindGroupLayout,
    vertex: string,
    fragment: string,
    target: GPUColorTargetState,
  ) =>
    device.createRenderPipelineAsync({
      label,
      layout: device.createPipelineLayout({ bindGroupLayouts: [group] }),
      vertex: { module, entryPoint: vertex },
      fragment: { module, entryPoint: fragment, targets: [target] },
      primitive: { topology: 'triangle-list' },
    })
  const [bake, glide, melt] = await Promise.all([
    pipeline('morph bake', bakeLayout, 'field', 'bake', { format: FIELD_FORMAT }),
    pipeline('morph glide', drawLayout, 'segment', 'ink', { format, blend: MAX }),
    pipeline('morph melt', drawLayout, 'field', 'melt', { format, blend: MAX }),
  ])

  const uniform = device.createBuffer({
    label: 'morph params',
    size: MORPH.bytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  /* room for the most points a pair can have, both sides: 8 KB, sized once */
  const points = device.createBuffer({
    label: 'morph points',
    size: 2 * POINTS * MORPH_POINT.bytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const fieldTexture = (side: string) =>
    device.createTexture({
      label: `morph field ${side}`,
      size: [FIELD, FIELD],
      format: FIELD_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
  const fields = [fieldTexture('A'), fieldTexture('B')]
  const fieldViews = fields.map((f) => f.createView())
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })

  /* ⚠️ BOTH BIND GROUPS ARE BUILT HERE, ONCE: nothing they hold depends on the canvas's size or on
     the drawings, which change only the buffers' contents. (The Kaleidoscope builds one a frame.) */
  const bakeGroup = device.createBindGroup({
    layout: bakeLayout,
    entries: [
      { binding: 0, resource: { buffer: uniform } },
      { binding: 1, resource: { buffer: points } },
    ],
  })
  const drawGroup = device.createBindGroup({
    layout: drawLayout,
    entries: [
      { binding: 0, resource: { buffer: uniform } },
      { binding: 1, resource: { buffer: points } },
      { binding: 2, resource: sampler },
      { binding: 3, resource: fieldViews[0] },
      { binding: 4, resource: fieldViews[1] },
    ],
  })

  /* the passes' descriptors, kept and reused: only the screen's view is new each frame, and that
     is WebGPU's to hand out. It starts as a field's view only to have the right type until then. */
  const bakePasses: GPURenderPassDescriptor[] = fieldViews.map((view) => ({
    label: 'morph bake',
    colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }],
  }))
  const screen: GPURenderPassColorAttachment = {
    view: fieldViews[0],
    clearValue: STAGE,
    loadOp: 'clear',
    storeOp: 'store',
  }
  const screenPass: GPURenderPassDescriptor = { label: 'morph', colorAttachments: [screen] }

  /* the uniform's values, changed in place, and the one buffer they are packed into */
  const params: MorphParams = {
    colour,
    scale: [1, 1],
    t: 0,
    bulge: 0,
    inkA: 0,
    inkB: 0,
    px: 0,
    style: 'glide',
    n: 0,
  }
  const staging = new ArrayBuffer(MORPH.bytes)
  const pointStaging = new Float32Array(2 * POINTS * POINT_FLOATS)

  let dirty = true
  /** the fields are of an older pair than the points: bake before melt next draws */
  let stale = true
  let gone = false

  function fit() {
    const f = fitSquare(canvas.width, canvas.height)
    params.scale = f.scale
    params.px = f.px
  }
  fit()

  function frame() {
    if (gone || !dirty || canvas.width === 0 || canvas.height === 0) return
    dirty = false
    device.queue.writeBuffer(uniform, 0, packMorph(params, staging))
    const encoder = device.createCommandEncoder({ label: 'morph frame' })
    /* baked lazily: a person who never opens Melt never pays for a field */
    if (params.style === 'melt' && stale) {
      bakePasses.forEach((desc, side) => {
        const pass = encoder.beginRenderPass(desc)
        pass.setPipeline(bake)
        pass.setBindGroup(0, bakeGroup)
        /* the first instance says which drawing: the shader reads it as the side */
        pass.draw(3, 1, 0, side)
        pass.end()
      })
      stale = false
    }
    screen.view = context.getCurrentTexture().createView()
    const pass = encoder.beginRenderPass(screenPass)
    if (params.n > 0) {
      pass.setBindGroup(0, drawGroup)
      if (params.style === 'melt') {
        pass.setPipeline(melt)
        pass.draw(3)
      } else {
        pass.setPipeline(glide)
        /* a segment per point but the last, which starts no segment: its pen always lifts */
        pass.draw(6, params.n - 1)
      }
    }
    pass.end()
    device.queue.submit([encoder.finish()])
  }

  return {
    setPair(pair) {
      if (gone) return
      device.queue.writeBuffer(points, 0, packPoints(pair, pointStaging))
      params.inkA = pair.inkA
      params.inkB = pair.inkB
      params.n = pair.n
      params.bulge = pair.bulge
      stale = true
      dirty = true
    },
    show(t, style) {
      if (t === params.t && style === params.style) return
      params.t = t
      params.style = style
      dirty = true
    },
    frame,
    resize() {
      /* nothing on the GPU depends on the size — the fields are the square's, not the stage's —
         so a new size is a new scale and a redraw, and nothing to rebuild */
      fit()
      dirty = true
    },
    destroy() {
      gone = true
      uniform.destroy()
      points.destroy()
      for (const f of fields) f.destroy()
    },
  }
}
