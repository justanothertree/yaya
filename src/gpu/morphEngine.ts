import code from './morph.wgsl?raw'
import {
  MORPH,
  MORPH_POINT,
  POINTS,
  TRANSITION_FLOATS,
  fitSquare,
  keySource,
  meltLayers,
  packMorph,
  packPairs,
  type Drawing,
  type Look,
  type MorphParams,
  type Pair,
  type Style,
} from './morph'
import { MAX_KEYS } from './morphClock'
import { POOL, POOL_SPAN } from './morphLook'
import type { Rgb } from './morphTint'

/**
 * The morph on the GPU. Everything it is shown arrives through two calls — `setPairs` when a
 * drawing changes and `show` when the frame does — and `frame` draws only if one of them (or the
 * stage's size) changed anything, so a paused morph, or a playing one between its frames, costs a
 * comparison and nothing else.
 *
 * ⚠️ NOTHING HERE OUTLIVES A DEVICE, AND NOTHING NEEDS TO. The drawings live in React state
 * (morphPad.ts), so LabStage's Try again builds a new one of these from the same pairs and nobody
 * loses a stroke.
 *
 * ⚠️ AND EVERYTHING IT ALLOCATES, IT ALLOCATES ONCE, FOR THE MOST DRAWINGS A MORPH CAN HAVE. Room
 * for MAX_KEYS − 1 steps of points (56 KB) and a field for each of MAX_KEYS drawings (one texture
 * array, eight 256² r16float layers: 1 MB). Adding or taking away a keyframe makes and frees
 * nothing on the GPU — it changes what is written into those, and which step a frame reads — so
 * there is no way for a keyframe to leak a texture, and `destroy` frees the same three objects
 * (four, once Liquid's pool is made — below) whatever happened before it. The price is the memory
 * of eight fields with two in use; a megabyte, against a stage whose own canvas is several.
 *
 * ⚠️ ONE TEXTURE ARRAY, NOT A TEXTURE PER DRAWING, so one bind group serves every step: the step
 * picks its two layers with two numbers in the uniform. A texture per drawing needs either eight
 * bindings (two of them read) or a bind group per step, rebuilt whenever the drawings change.
 *
 * ⚠️ THE ONE THING MADE LATER IS LIQUID'S POOL, AND IT TOO IS MADE ONCE. Glide in Liquid adds every
 * segment's share into a 512² r16float texture (morphLook.ts), then inks where it reaches 1. That
 * is half a megabyte nobody who never opens Liquid needs, so it is made the first time a Glide frame
 * is drawn in Liquid, kept for the engine's life — switching away and back makes nothing — and
 * freed by `destroy` with the rest. Its size is the drawing's square, not the stage's, so a resize
 * makes nothing either. Its pipelines are built with the others, so an error in one surfaces as
 * the others' do, as the stage's "Something went wrong".
 */
export type MorphEngine = {
  /** the drawings changed: every step's points go up at once, and each layer whose drawing is not
   *  the one it holds has its field re-baked the next time melt is drawn. `drawings` are the ones
   *  `pairs` were made from (pairsOf), in order — drawing j is layer j */
  setPairs(pairs: readonly Pair[], drawings: readonly Drawing[]): void
  /** the frame to show — a step, its t (eased), the style, the tint and the look — and a change of
   *  any of them is what makes the next frame draw */
  show(step: number, t: number, style: Style, colour: Rgb, look: Look): void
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
/** the most steps a morph has, and so the room the points buffer is made with */
const MAX_STEPS = MAX_KEYS - 1

/** the stage's own dark (lab.css, `.lab-stage`'s 5,5,13), so a clear and the box behind agree */
export const STAGE = { r: 5 / 255, g: 5 / 255, b: 13 / 255, a: 1 } as const

/**
 * ⚠️ A SUM, FOR LIQUID'S POOL ONLY: every segment adds its share, which is what makes two strokes
 * near each other merge. r16float is blendable in core WebGPU — r32float is not without a
 * feature — and holds the pool's values (up to a few tens where many strokes cross) to three
 * figures, which puts its edge within a tenth of a pixel.
 */
const ADD: GPUBlendState = {
  color: { operation: 'add', srcFactor: 'one', dstFactor: 'one' },
  alpha: { operation: 'add', srcFactor: 'one', dstFactor: 'one' },
}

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
): Promise<MorphEngine> {
  const module = device.createShaderModule({ label: 'morph', code })
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const shared: GPUBindGroupLayoutEntry[] = [
    { binding: 0, visibility: both, buffer: { type: 'uniform' } },
    { binding: 1, visibility: both, buffer: { type: 'read-only-storage' } },
  ]
  /* ⚠️ TWO LAYOUTS, because a bake writes INTO a field: binding that field's texture to the same
     pass as well is a usage conflict, and the pass fails validation. So the bake sees only the
     points, and the draws see the points and the fields. */
  const bakeLayout = device.createBindGroupLayout({ label: 'morph bake', entries: shared })
  const drawLayout = device.createBindGroupLayout({
    label: 'morph draw',
    entries: [
      ...shared,
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      {
        binding: 3,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'float', viewDimension: '2d-array' },
      },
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
  /* glide in liquid reads the pool, which the other draws never bind */
  const liquidLayout = device.createBindGroupLayout({
    label: 'morph liquid',
    entries: [
      { binding: 0, visibility: both, buffer: { type: 'uniform' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    ],
  })
  const [bake, glide, melt, splat, liquid] = await Promise.all([
    pipeline('morph bake', bakeLayout, 'field', 'bake', { format: FIELD_FORMAT }),
    pipeline('morph glide', drawLayout, 'segment', 'ink', { format, blend: MAX }),
    pipeline('morph melt', drawLayout, 'field', 'melt', { format, blend: MAX }),
    /* the pool takes the bake's bindings: the points and the uniform, and not the texture it is
       drawn into */
    pipeline('morph splat', bakeLayout, 'splat', 'pool', { format: FIELD_FORMAT, blend: ADD }),
    pipeline('morph liquid', liquidLayout, 'field', 'liquid', { format, blend: MAX }),
  ])

  const uniform = device.createBuffer({
    label: 'morph params',
    size: MORPH.bytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  /* room for every step a morph can have, both sides of each: 56 KB, sized once */
  const points = device.createBuffer({
    label: 'morph points',
    size: MAX_STEPS * 2 * POINTS * MORPH_POINT.bytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const fields = device.createTexture({
    label: 'morph fields',
    size: [FIELD, FIELD, MAX_KEYS],
    format: FIELD_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  /* one view per layer to bake into, and one of the whole array to read from */
  const layerViews = Array.from({ length: MAX_KEYS }, (_, j) =>
    fields.createView({ dimension: '2d', baseArrayLayer: j, arrayLayerCount: 1 }),
  )
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })

  /* ⚠️ BOTH BIND GROUPS ARE BUILT HERE, ONCE: nothing they hold depends on the canvas's size, on
     the drawings or on how many there are, which change only what is written into the buffers. */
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
      { binding: 3, resource: fields.createView({ dimension: '2d-array' }) },
    ],
  })

  /* the passes' descriptors, kept and reused: only the screen's view is new each frame, and that
     is WebGPU's to hand out. It starts as a layer's view only to have the right type until then. */
  const bakePasses: GPURenderPassDescriptor[] = layerViews.map((view) => ({
    label: 'morph bake',
    colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }],
  }))
  const screen: GPURenderPassColorAttachment = {
    view: layerViews[0],
    clearValue: STAGE,
    loadOp: 'clear',
    storeOp: 'store',
  }
  const screenPass: GPURenderPassDescriptor = { label: 'morph', colorAttachments: [screen] }

  /* the uniform's values, changed in place, and the one buffer they are packed into */
  const colour: [number, number, number] = [0, 0, 0]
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
    step: 0,
    layerA: 0,
    layerB: 1,
    look: 'soft',
  }
  const staging = new ArrayBuffer(MORPH.bytes)
  const pointStaging = new Float32Array(MAX_STEPS * TRANSITION_FLOATS)

  /* every step's numbers, per edit, so `show` only copies: no allocation per frame */
  let pairs: readonly Pair[] = []
  const layers = new Uint32Array(MAX_STEPS * 2)
  /** each layer's drawing — the one its field is, or is about to be, baked from — where that
   *  drawing's points are in the buffer (-1: an empty pad, never melted from), and whether the
   *  layer still has to be baked */
  const held: (Drawing | null)[] = Array.from({ length: MAX_KEYS }, () => null)
  const source = new Int32Array(MAX_KEYS).fill(-1)
  const stale = new Uint8Array(MAX_KEYS).fill(1)

  let dirty = true
  let gone = false

  /** Liquid's pool, made the first time a Glide frame is drawn in Liquid (see above) */
  let pool: {
    texture: GPUTexture
    pass: GPURenderPassDescriptor
    group: GPUBindGroup
  } | null = null
  function poolOf() {
    if (pool) return pool
    const texture = device.createTexture({
      label: 'morph pool',
      size: [POOL, POOL],
      format: FIELD_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
    const view = texture.createView()
    pool = {
      texture,
      pass: {
        label: 'morph pool',
        colorAttachments: [{ view, clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }],
      },
      group: device.createBindGroup({
        layout: liquidLayout,
        entries: [
          { binding: 0, resource: { buffer: uniform } },
          { binding: 2, resource: sampler },
          { binding: 4, resource: view },
        ],
      }),
    }
    return pool
  }

  /**
   * The pool's square on the stage, in the canvas's pixels: Liquid's pass over the screen is cut
   * to it. ⚠️ THE ONE PASS THAT COVERS THE WHOLE STAGE IN GLIDE, where every other look's quads
   * cover only the ink, and a wide stage is mostly sides: at 1440 the pool's square is under half
   * of it, and past its edge the pool is empty (morph.test.ts holds the widest stroke inside), so
   * a pixel there could only ever be the stage's own dark. Changed in place, on a resize.
   */
  const poolRect = { x: 0, y: 0, w: 0, h: 0 }
  function fit() {
    const f = fitSquare(canvas.width, canvas.height)
    params.scale = f.scale
    params.px = f.px
    /* the square is ±POOL_SPAN, which is ±POOL_SPAN · scale of the clip space's ±1 */
    const sx = POOL_SPAN * f.scale[0]
    const sy = POOL_SPAN * f.scale[1]
    poolRect.x = Math.max(0, Math.floor(((1 - sx) / 2) * canvas.width))
    poolRect.y = Math.max(0, Math.floor(((1 - sy) / 2) * canvas.height))
    poolRect.w = Math.min(canvas.width, Math.ceil(((1 + sx) / 2) * canvas.width)) - poolRect.x
    poolRect.h = Math.min(canvas.height, Math.ceil(((1 + sy) / 2) * canvas.height)) - poolRect.y
  }
  fit()

  /** the step on show's own numbers into the uniform's values */
  function aim(step: number) {
    const s = Math.max(0, Math.min(pairs.length - 1, step))
    const p = pairs[s]
    params.step = s
    params.n = p ? p.n : 0
    params.inkA = p ? p.inkA : 0
    params.inkB = p ? p.inkB : 0
    params.bulge = p ? p.bulge : 0
    params.layerA = layers[2 * s]
    params.layerB = layers[2 * s + 1]
  }

  function frame() {
    if (gone || !dirty || canvas.width === 0 || canvas.height === 0) return
    dirty = false
    device.queue.writeBuffer(uniform, 0, packMorph(params, staging))
    const encoder = device.createCommandEncoder({ label: 'morph frame' })
    /* baked lazily, and only the layers whose drawing changed: a person who never opens Melt
       never pays for a field, and a stroke on one pad re-bakes that pad's field and no other */
    if (params.style === 'melt') {
      for (let j = 0; j < MAX_KEYS; j++) {
        if (!stale[j] || source[j] < 0) continue
        const pass = encoder.beginRenderPass(bakePasses[j])
        pass.setPipeline(bake)
        pass.setBindGroup(0, bakeGroup)
        /* ⚠️ THE FIRST INSTANCE SAYS WHICH DRAWING: where its points start in the buffer. The
           uniform holds the step on show, one value for every pass in this submit */
        pass.draw(3, 1, 0, source[j])
        pass.end()
        stale[j] = 0
      }
    }
    /* glide in liquid: every segment's share added into the pool first, then the screen inked
       from it in one full-screen pass */
    const pooled = params.n > 0 && params.style === 'glide' && params.look === 'liquid'
    const p = pooled ? poolOf() : null
    if (p) {
      const pass = encoder.beginRenderPass(p.pass)
      pass.setPipeline(splat)
      pass.setBindGroup(0, bakeGroup)
      pass.draw(6, params.n - 1)
      pass.end()
    }
    screen.view = context.getCurrentTexture().createView()
    const pass = encoder.beginRenderPass(screenPass)
    if (p) {
      pass.setPipeline(liquid)
      pass.setBindGroup(0, p.group)
      pass.setScissorRect(poolRect.x, poolRect.y, poolRect.w, poolRect.h)
      pass.draw(3)
    } else if (params.n > 0) {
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
    setPairs(next, drawings) {
      if (gone) return
      pairs = next.slice(0, MAX_STEPS)
      packPairs(pairs, pointStaging)
      /* only the steps there are: the rest of the buffer is never read */
      device.queue.writeBuffer(points, 0, pointStaging, 0, pairs.length * TRANSITION_FLOATS)
      pairs.forEach((p, s) => layers.set(meltLayers(p, s), 2 * s))
      for (let j = 0; j < MAX_KEYS; j++) {
        const at = j <= pairs.length && pairs.length > 0 ? keySource(pairs, j) : -1
        source[j] = at
        /* ⚠️ BY THE DRAWING, NOT BY ITS POINTS IN THE BUFFER. correspond() turns a loop to meet a
           line beside it, so the same star sits at new places in the buffer once its neighbour
           changes — and compared point by point, a stroke in an empty pad after the star
           re-baked the star as well, on every stroke (measured in Chromium, 22 Dec 2026: two
           bakes for one line drawn there). A loop turned is the same ink, and a drawing is
           never changed once made (morph.ts), so the same object is the same field. An empty
           pad's layer is left holding what it held: nothing bakes into it, so if that drawing
           comes back, its field is still there. */
        if (at < 0 || drawings[j] === held[j]) continue
        held[j] = drawings[j]
        stale[j] = 1
      }
      aim(params.step)
      dirty = true
    },
    show(step, t, style, c, look) {
      const s = Math.max(0, Math.min(pairs.length - 1, step))
      if (
        s === params.step &&
        t === params.t &&
        style === params.style &&
        look === params.look &&
        c[0] === colour[0] &&
        c[1] === colour[1] &&
        c[2] === colour[2]
      )
        return
      params.t = t
      params.style = style
      params.look = look
      colour[0] = c[0]
      colour[1] = c[1]
      colour[2] = c[2]
      aim(s)
      dirty = true
    },
    frame,
    resize() {
      /* nothing on the GPU depends on the size — the fields and the pool are the square's, not
         the stage's — so a new size is a new scale and a redraw, and nothing to rebuild */
      fit()
      dirty = true
    },
    destroy() {
      gone = true
      uniform.destroy()
      points.destroy()
      fields.destroy()
      pool?.texture.destroy()
      pool = null
    },
  }
}
