/**
 * ▶ Play's readback: the whole picture made into sound on the GPU and read back to be played.
 * It waits on the GPU for seconds on a slow one, and in that time the device can be lost or the
 * toy left (LabStage destroys the device then) — so the question is what the readback leaves
 * behind when the answer never comes, as well as what it returns when it does.
 */
import { beforeAll, expect, it, vi } from 'vitest'
import { fakeDevice, gpuGlobals } from './__fixtures__/fakeDevice'
import { COLUMNS, COLUMN_SECONDS } from './voiceprint'
import { createVoiceprint } from './voiceprintEngine'

vi.mock('./voiceprint.wgsl?raw', () => ({ default: '' }))
beforeAll(gpuGlobals)

const RATE = 44100
/** the samples a whole picture makes, from the picture's own shape rather than the engine's sum */
const SAMPLES = COLUMNS * Math.round(RATE * COLUMN_SECONDS)

async function rendering() {
  const gpu = fakeDevice()
  const v = await createVoiceprint(gpu.device, gpu.context, 'bgra8unorm')
  const sound = v.render(RATE)
  await Promise.resolve()
  const back = gpu.buffers.filter((b) => b.label === 'voiceprint sound back')
  expect(back).toHaveLength(1)
  return { gpu, v, sound, back: back[0] }
}

it('a sound read back comes out whole, and its buffer is let go', async () => {
  const { sound, back } = await rendering()
  expect(back.size).toBe(SAMPLES * 4)
  /* every sample its own value, so a short, shifted or zeroed copy cannot pass */
  const want = Float32Array.from({ length: SAMPLES }, (_, i) => Math.sin(i * 0.001) * 0.5 + 0.25)
  new Float32Array(back.bytes).set(want)
  back.settle(true)
  const got = await sound
  expect(got).toHaveLength(SAMPLES)
  expect(got.every((x, i) => x === want[i])).toBe(true)
  expect(back.destroyed).toBe(true)
})

it('a device lost while the sound is made: the readback fails and its buffer is still let go', async () => {
  const { sound, back } = await rendering()
  back.settle(false)
  await expect(sound).rejects.toThrow()
  expect(back.destroyed).toBe(true)
})

it('the toy left while the sound is made: the device goes, and so does the buffer', async () => {
  const { gpu, v, sound, back } = await rendering()
  /* LabStage's cleanup, in its order: the toy's own destroy, then the device */
  v.destroy()
  gpu.device.destroy()
  await expect(sound).rejects.toThrow()
  expect(back.destroyed).toBe(true)
})
