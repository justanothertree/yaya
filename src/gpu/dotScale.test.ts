/**
 * How big a dot the swarm and the galaxy draw, against the canvas they draw it on.
 *
 * swarm.ts promises a dot two CSS pixels across. Both engines used to work that out from
 * `window.devicePixelRatio`, while LabStage caps the canvas's backing store at `maxDpr` (2 by
 * default, and both toys take the default) — so on a 3x phone a dot was sized for pixels the canvas
 * does not have: three CSS pixels across, 2.25 times the area, softer and coarser than designed on
 * the commonest phones there are.
 *
 * Each engine is built on a device that builds nothing and only remembers what is written to it,
 * and the dot is read back out of the uniform it writes. The expectation is the canvas's own shape:
 * a box 375 CSS px wide whose backing store is 750 px holds two backing pixels to a CSS pixel,
 * whatever the window says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GALAXY } from './galaxy'
import { createGalaxy } from './galaxyEngine'
import { PARAMS } from './swarm'
import { createSwarm } from './swarmEngine'

/** anything asked of it is a function that hands back the same again; it is never a promise */
const nothing: object = new Proxy(function () {}, {
  get: (_, key) => (key === 'then' ? undefined : nothing),
  apply: () => nothing,
})
let written: ArrayBuffer[] = []
const device = new Proxy(
  {},
  {
    get: (_, key) => {
      if (key === 'queue')
        return new Proxy(
          {},
          {
            get: (__, k) =>
              k === 'writeBuffer'
                ? (_b: unknown, _o: number, data: ArrayBuffer) => void written.push(data.slice(0))
                : nothing,
          },
        )
      if (key === 'createRenderPipelineAsync' || key === 'createComputePipelineAsync')
        return async () => nothing
      return nothing
    },
  },
) as unknown as GPUDevice
const context = nothing as unknown as GPUCanvasContext

/** a stage 375 × 400 CSS px, its backing store at LabStage's default cap of 2 */
const canvas = { width: 750, height: 800, clientWidth: 375, clientHeight: 400 }
/** backing pixels to a CSS pixel, read off the canvas itself */
const ratio = canvas.width / canvas.clientWidth

/** the dot's width in CSS px, from the clip-space half-width the shader is given */
const across = (size: number) => (size * canvas.height) / ratio

beforeEach(() => {
  written = []
  for (const name of ['GPUBufferUsage', 'GPUShaderStage', 'GPUMapMode', 'GPUTextureUsage'])
    vi.stubGlobal(name, new Proxy({}, { get: () => 0 }))
  // a 3x phone, which the stage held to 2x
  vi.stubGlobal('window', { devicePixelRatio: 3 })
  vi.stubGlobal('devicePixelRatio', 3)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a dot is two CSS pixels across on the canvas it is drawn on', () => {
  it('in the swarm', async () => {
    const swarm = await createSwarm(device, context, 'bgra8unorm', canvas, 1 << 15)
    swarm.frame(0, { pointer: null, direction: -1, flow: 1, palette: 0 })
    const params = written.filter((b) => b.byteLength === PARAMS.bytes).pop()!
    expect(across(new Float32Array(params)[PARAMS.size / 4])).toBeCloseTo(2, 5)
  })

  it('in the galaxy', async () => {
    const galaxy = await createGalaxy(device, context, 'bgra8unorm', canvas)
    galaxy.frame(0, { count: 1 << 15, spin: 1, twist: 1, tilt: 0, turn: 0, pulse: 0, kick: 0 })
    const params = written.filter((b) => b.byteLength === GALAXY.bytes).pop()!
    expect(across(new Float32Array(params)[GALAXY.size / 4])).toBeCloseTo(2, 5)
  })
})
