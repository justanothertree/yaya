/**
 * Studio's Save picture: the picture is copied off the GPU at the canvas's size, then read back —
 * and the canvas can change size while it waits (a window narrowed, a phone turned), which gives
 * the engine a new size for everything after. The PNG is the picture that was COPIED, so it must
 * be unpacked at the size the copy was made at, whatever has happened since.
 *
 * The rows are read from the world's shape rather than the engine's sum: WebGPU lays a copied row
 * out on a 256-byte stride, so a 100-pixel row (400 bytes) starts every 512. Each source row is
 * filled with its own value and the padding between them with one no row has, so a row unpacked
 * at the wrong stride comes out mixed, and a picture cut or padded to the wrong size is the wrong
 * size.
 */
import { beforeAll, expect, it, vi } from 'vitest'
import { fakeDevice, gpuGlobals } from './__fixtures__/fakeDevice'
import { createStudio } from './studioEngine'

vi.mock('./studio.wgsl?raw', () => ({ default: '' }))

/** what each PNG was made from: its canvas's size, and the pixels put on it */
const made: { canvas: [number, number]; w: number; h: number; px: Uint8ClampedArray }[] = []
beforeAll(() => {
  gpuGlobals()
  const g = globalThis as Record<string, unknown>
  g.ImageData = class {
    data: Uint8ClampedArray
    width: number
    height: number
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data
      this.width = width
      this.height = height
    }
  }
  g.OffscreenCanvas = class {
    width: number
    height: number
    constructor(width: number, height: number) {
      this.width = width
      this.height = height
    }
    getContext() {
      const canvas: [number, number] = [this.width, this.height]
      return {
        putImageData: (d: { data: Uint8ClampedArray; width: number; height: number }) =>
          made.push({ canvas, w: d.width, h: d.height, px: d.data }),
      }
    }
    async convertToBlob() {
      return new Blob(['png'], { type: 'image/png' })
    }
  }
})

const PAD = 0xee
/** 100 × 50, copied on a 512-byte stride: row y is all y + 1, the padding all PAD */
async function shooting() {
  const gpu = fakeDevice()
  const canvas = { width: 100, height: 50 }
  const v = await createStudio(gpu.device, gpu.context, 'bgra8unorm', canvas)
  const before = gpu.buffers.length
  const shot = v.shoot()
  await Promise.resolve()
  const out = gpu.buffers.slice(before)
  expect(out).toHaveLength(1)
  expect(out[0].size).toBe(512 * 50)
  const bytes = new Uint8Array(out[0].bytes)
  bytes.fill(PAD)
  for (let y = 0; y < 50; y++) bytes.fill(y + 1, y * 512, y * 512 + 100 * 4)
  return { v, canvas, shot, out: out[0] }
}
const rowsTrue = (px: Uint8ClampedArray, w: number, h: number) =>
  Array.from({ length: h }, (_, y) =>
    px.subarray(y * w * 4, (y + 1) * w * 4).every((b) => b === y + 1),
  )

it('control: a picture saved with nothing changing is the copy, row for row', async () => {
  made.length = 0
  const { shot, out } = await shooting()
  out.settle(true)
  expect(await shot).not.toBeNull()
  const png = made.at(-1)!
  expect(png.canvas).toEqual([100, 50])
  expect([png.w, png.h]).toEqual([100, 50])
  expect(rowsTrue(png.px, 100, 50).every(Boolean)).toBe(true)
})

it.each([
  ['wider, so the stride changes', 140, 50],
  ['narrower', 80, 50],
  ['taller', 100, 70],
  ['smaller both ways', 60, 30],
])(
  'the canvas made %s while the picture is read back: the PNG is still the copy',
  async (_, w, h) => {
    made.length = 0
    const { v, canvas, shot, out } = await shooting()
    canvas.width = w
    canvas.height = h
    v.resize()
    out.settle(true)
    expect(await shot).not.toBeNull()
    const png = made.at(-1)!
    expect(png.canvas).toEqual([100, 50])
    expect([png.w, png.h]).toEqual([100, 50])
    expect(rowsTrue(png.px, 100, 50).every(Boolean)).toBe(true)
  },
)

it('control: a picture saved after a resize is the new size', async () => {
  made.length = 0
  const gpu = fakeDevice()
  const canvas = { width: 100, height: 50 }
  const v = await createStudio(gpu.device, gpu.context, 'bgra8unorm', canvas)
  canvas.width = 140
  canvas.height = 60
  v.resize()
  const before = gpu.buffers.length
  const shot = v.shoot()
  await Promise.resolve()
  const out = gpu.buffers.slice(before)
  /* 140 pixels is 560 bytes, so 768 apart */
  expect(out[0].size).toBe(768 * 60)
  out[0].settle(true)
  await shot
  expect(made.at(-1)!.canvas).toEqual([140, 60])
})
