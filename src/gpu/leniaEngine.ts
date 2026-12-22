import types from './lenia-types.wgsl?raw'
import stepCode from './lenia-step.wgsl?raw'
import drawCode from './lenia-draw.wgsl?raw'
import {
  DAB,
  LENIA,
  MAX_DABS,
  MAX_TAPS,
  PALETTES,
  SPEED,
  TILE,
  kernelTaps,
  packDabs,
  packLenia,
  scatterDabs,
  sprayOf,
  type Dab,
  type LeniaParams,
  type Species,
} from './lenia'

export type LeniaInput = {
  species: Species
  /** an index into PALETTES */
  palette: number
  /** steps a frame while running: how fast it lives */
  steps: number
}

export type LeniaEngine = {
  /** the field's size in cells, for turning a press into a dab */
  readonly grid: { cols: number; rows: number }
  /** Dabs to put down on the next frame, running or not; more than MAX_DABS wait a frame. */
  paint(dabs: readonly Dab[]): void
  /** Wipe the field and plant fresh patches of noise, sized for this species to hatch from. */
  scatter(s: Species): void
  /** Wipe the field to nothing. */
  clear(): void
  /** Run exactly one step on the next frame, running or not; at most SPEED.max are ever owed. */
  stepOnce(): void
  /**
   * One frame: any clear, the dabs waiting, `input.steps` steps if running, and the draw. False
   * when nothing went to the GPU — it is still busy with the last frame, or the canvas has no size.
   */
  frame(running: boolean, input: LeniaInput): boolean
  destroy(): void
}

/**
 * Lenia on the GPU: two fields and a step between them, a paint pass that writes the brush into
 * the field on screen in place, and a draw.
 *
 * ⚠️ NOTHING IS MADE PER FRAME but the encoder and its passes, which WebGPU makes single-use. Every
 * buffer, bind group, staging array and even the uniform's parameter object is made here once; a
 * frame writes the 112-byte uniform, the dabs it has (only when it has any), and encodes. The
 * kernel's taps are uploaded when the species in `input` changes and at no other time.
 *
 * ⚠️ THE FIELD'S SIZE IS FIXED FOR THE ENGINE'S LIFE: a resize stretches the same cells over the new
 * box rather than making a new field. A new field would throw away every creature somebody grew,
 * and a phone resizes its stage whenever it turns. (LeniaDemo makes the field from the canvas the
 * engine was built for; docs/OPEN-DECISIONS.md §40 records the choice.)
 */
export async function createLenia(
  device: GPUDevice,
  context: Pick<GPUCanvasContext, 'getCurrentTexture'>,
  format: GPUTextureFormat,
  canvas: Pick<HTMLCanvasElement, 'width' | 'height'>,
  cols: number,
  rows: number,
  first: Species,
  rand: () => number = Math.random,
): Promise<LeniaEngine> {
  const stepModule = device.createShaderModule({ label: 'lenia step', code: types + stepCode })
  const drawModule = device.createShaderModule({ label: 'lenia draw', code: types + drawCode })

  /* ⚠️ EXPLICIT LAYOUTS, NOT 'auto': `paint` never reads `src` or `taps` and `grow` never reads
     `dabs`, and an 'auto' layout leaves out what an entry point does not use — so one bind group
     could not serve both, and binding the full set would fail validation. */
  const stepLayout = device.createBindGroupLayout({
    label: 'lenia step',
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
    ],
  })
  const drawLayout = device.createBindGroupLayout({
    label: 'lenia draw',
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
    ],
  })
  const stepPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [stepLayout] })
  const compute = (entryPoint: string) =>
    device.createComputePipelineAsync({
      label: `lenia ${entryPoint}`,
      layout: stepPipelineLayout,
      compute: { module: stepModule, entryPoint },
    })
  const [grow, paint, draw] = await Promise.all([
    compute('grow'),
    compute('paint'),
    device.createRenderPipelineAsync({
      label: 'lenia draw',
      layout: device.createPipelineLayout({ bindGroupLayouts: [drawLayout] }),
      vertex: { module: drawModule, entryPoint: 'cover' },
      fragment: { module: drawModule, entryPoint: 'shade', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    }),
  ])

  const uniform = device.createBuffer({
    label: 'lenia params',
    size: LENIA.bytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const tapBuffer = device.createBuffer({
    label: 'lenia taps',
    size: MAX_TAPS * 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const dabBuffer = device.createBuffer({
    label: 'lenia dabs',
    size: MAX_DABS * DAB.bytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  /* COPY_SRC so a probe can read the field back and hold it against lenia.ts's leniaStep */
  const makeField = (i: number) =>
    device.createBuffer({
      label: `lenia field ${i}`,
      size: cols * rows * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    })
  const fields = [makeField(0), makeField(1)]

  /* ⚠️ TWO FIELDS, AND A STEP ALWAYS WRITES THE OTHER ONE: a cell's next value depends on its
     neighbours' CURRENT values. forward[i] reads field i and writes the other; it is also the
     group that paints field 1-i in place, since paint writes `dst` and reads only itself. */
  const group = (read: GPUBuffer, write: GPUBuffer) =>
    device.createBindGroup({
      layout: stepLayout,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: { buffer: read } },
        { binding: 2, resource: { buffer: write } },
        { binding: 3, resource: { buffer: tapBuffer } },
        { binding: 4, resource: { buffer: dabBuffer } },
      ],
    })
  const forward = [group(fields[0], fields[1]), group(fields[1], fields[0])]
  const shows = fields.map((f) =>
    device.createBindGroup({
      layout: drawLayout,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: { buffer: f } },
      ],
    }),
  )

  const staging = new ArrayBuffer(LENIA.bytes)
  const dabStaging = new ArrayBuffer(MAX_DABS * DAB.bytes)
  const view: [number, number] = [0, 0]
  const params: LeniaParams = {
    cols,
    rows,
    taps: 0,
    dabs: 0,
    mu: 0,
    sigma: 0,
    dt: 0,
    spray: 0,
    view,
    palette: PALETTES[0],
  }
  /* dabs waiting for a frame; taken from the front by copying down, so taking makes no array */
  const queue: Dab[] = []
  let species: Species | null = null
  let cur = 0
  let pendingSteps = 0
  let pendingClear = false
  /* ⚠️ ONE FRAME IN FLIGHT AT A TIME, RUNNING OR PAUSED. A Lenia step reads ~530 cells for every
     cell — about a hundred times a Gray-Scott step — so a slow GPU can fall behind, and nothing
     here may assume the browser holds anything back for it. Measured in headless Chromium on
     SwiftShader, where the canvas is not presented and so nothing does: two seconds of running
     queued more than six minutes of work, and the next toy's requestAdapter waited behind all of
     it. A paused room is no different, because every press is a frame: a held N repeats at about
     30 a second, and 90 presses in ten seconds left a minute of work queued.

     So no frame goes while the last is still on the GPU, and what it would have carried (dabs,
     owed steps, a clear) waits. A running frame is simply skipped: the loop asks again next tick.
     A paused one is OWED, since nothing else will ask, and `landed` sends it the moment the GPU
     is free — one frame for however many presses arrived meanwhile. `landed` also keeps a paused
     room drawing until its queue is empty: a frame takes MAX_DABS dabs, a fast swipe can lay many
     more, and paused, the tail would otherwise wait for some unrelated press to draw it. */
  let inFlight = false
  let owed = false
  let dead = false
  let lastRunning = false
  let lastInput: LeniaInput | null = null
  const landed = () => {
    inFlight = false
    if (dead || lastRunning || !lastInput) return
    if (owed || queue.length > 0) frame(false, lastInput)
  }

  function takeSpecies(s: Species) {
    if (s === species) return
    species = s
    const t = kernelTaps(s.R, s.beta)
    params.taps = t.length / 4
    params.mu = s.mu
    params.sigma = s.sigma
    params.dt = 1 / s.T
    params.spray = sprayOf(s)
    device.queue.writeBuffer(tapBuffer, 0, t)
  }
  takeSpecies(first)

  function scatter(s: Species) {
    pendingClear = true
    queue.length = 0
    queue.push(...scatterDabs(cols, rows, s, rand))
  }
  scatter(first)

  return {
    grid: { cols, rows },
    paint(dabs) {
      queue.push(...dabs)
    },
    scatter,
    clear() {
      pendingClear = true
      queue.length = 0
    },
    stepOnce() {
      pendingSteps = Math.min(pendingSteps + 1, SPEED.max)
    },
    frame,
    destroy() {
      dead = true
      fields.forEach((f) => f.destroy())
      uniform.destroy()
      tapBuffer.destroy()
      dabBuffer.destroy()
    },
  }

  function frame(running: boolean, input: LeniaInput): boolean {
    if (canvas.width === 0 || canvas.height === 0) return false
    lastRunning = running
    lastInput = input
    if (inFlight) {
      owed = !running
      return false
    }
    owed = false
    takeSpecies(input.species)
    const taken = Math.min(queue.length, MAX_DABS)
    const steps = (running ? input.steps : 0) + pendingSteps
    pendingSteps = 0
    params.dabs = taken
    view[0] = canvas.width
    view[1] = canvas.height
    params.palette = PALETTES[input.palette] ?? PALETTES[0]
    device.queue.writeBuffer(uniform, 0, packLenia(params, staging))
    if (taken) {
      device.queue.writeBuffer(
        dabBuffer,
        0,
        packDabs(queue, dabStaging, taken),
        0,
        taken * DAB.bytes,
      )
      queue.copyWithin(0, taken)
      queue.length -= taken
    }

    const encoder = device.createCommandEncoder({ label: 'lenia frame' })
    if (pendingClear) {
      encoder.clearBuffer(fields[cur])
      pendingClear = false
    }
    if (taken || steps) {
      const gx = Math.ceil(cols / TILE)
      const gy = Math.ceil(rows / TILE)
      const pass = encoder.beginComputePass({ label: 'lenia' })
      if (taken) {
        pass.setPipeline(paint)
        pass.setBindGroup(0, forward[1 - cur])
        pass.dispatchWorkgroups(gx, gy)
      }
      if (steps) pass.setPipeline(grow)
      for (let i = 0; i < steps; i++) {
        pass.setBindGroup(0, forward[cur])
        pass.dispatchWorkgroups(gx, gy)
        cur = 1 - cur
      }
      pass.end()
    }
    const out = encoder.beginRenderPass({
      label: 'lenia draw',
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    })
    out.setPipeline(draw)
    out.setBindGroup(0, shows[cur])
    out.draw(3)
    out.end()
    device.queue.submit([encoder.finish()])
    inFlight = true
    device.queue.onSubmittedWorkDone().then(landed, landed)
    return true
  }
}
