// @vitest-environment happy-dom
/**
 * Voiceprint's ▶ Play, in the moment between the press and the sound. Making the sound is a GPU
 * readback — about 2-3.6 s each under a software GPU, measured — and the button still reads
 * "▶ Play" until it is made, so a second press, or Space held down, lands in that moment. The
 * questions are the ones a listener would ask: how many sounds start, does ⏹ Stop silence all of
 * them, and does anything keep playing after the toy has gone.
 *
 * ⚠️ ONLY THE EDGES ARE FAKED: the toy is the real one, on `__fixtures__/toyStage`; the engine's
 * render() is held until a test answers it; the audio context hands out sources that only record
 * whether they were started and stopped.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { VoiceprintDemo } from './VoiceprintDemo'

vi.mock('./LabStage', () => import('./__fixtures__/toyStage'))
vi.mock('../ui/pointerKind', () => ({ touchOnly: () => false }))
vi.mock('../audio/mixer', () => ({
  makeGain: () => ({}),
  releaseGain: () => {},
  volume: () => 0.6,
}))

const t = vi.hoisted(() => {
  type Held = { resolve: (s: Float32Array) => void; reject: (e: Error) => void }
  type Source = { started: number; stopped: number; onended: null | (() => void) }
  return { renders: [] as Held[], sources: [] as Source[] }
})

vi.mock('./voiceprintEngine', () => ({
  MAX_DABS: 64,
  createVoiceprint: async () => ({
    print: {},
    load: () => {},
    listen: () => {},
    frame: () => {},
    destroy: () => {},
    render: () => new Promise((resolve, reject) => t.renders.push({ resolve, reject })),
  }),
}))
vi.mock('../audio/context', () => ({
  sharedCtx: () => ({
    sampleRate: 44100,
    currentTime: 0,
    destination: {},
    resume: async () => {},
    createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => {
      const s = {
        started: 0,
        stopped: 0,
        onended: null,
        buffer: null,
        connect: () => {},
        /* as a real one: stop() before start() throws */
        start: () => void s.started++,
        stop: () => {
          if (!s.started) throw new DOMException('not started', 'InvalidStateError')
          s.stopped++
        },
      }
      t.sources.push(s)
      return s
    },
  }),
}))

/** a sound the GPU has made: a short tone, so the toy's own loudness sum has a peak to find */
const made = () => Float32Array.from({ length: 4410 }, (_, i) => Math.sin(i / 7) * 0.3)
const sounding = () => t.sources.filter((s) => s.started > 0 && s.stopped === 0).length
const started = () => t.sources.filter((s) => s.started > 0).length
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)))

/* Node's own event, the one vitest hears an unhandled rejection through. src/ carries no Node
   types, hence the narrow shape — as Investments.admin.test.tsx does it. */
type Listen = (reason: unknown) => void
const { process } = globalThis as unknown as {
  process: { on: (e: string, f: Listen) => void; off: (e: string, f: Listen) => void }
}
const unhandled: unknown[] = []
const onUnhandled: Listen = (e) => unhandled.push(e)
beforeEach(() => {
  t.renders.length = 0
  t.sources.length = 0
  unhandled.length = 0
  process.on('unhandledRejection', onUnhandled)
})
afterEach(() => {
  process.off('unhandledRejection', onUnhandled)
  cleanup()
})

const toy = () => <VoiceprintDemo running={false} setRunning={() => {}} onAdapter={() => {}} />
const playButton = () => screen.findByRole('button', { name: /Play|Stop/ })

it('two presses before the sound is made start one sound, and ⏹ Stop silences it', async () => {
  const view = render(toy())
  const play = await playButton()
  /* a double click: both land before the first sound is made, so the button still says Play */
  fireEvent.click(play)
  fireEvent.click(play)
  expect(t.renders).toHaveLength(2)
  await act(async () => t.renders[0].resolve(made()))
  await act(async () => t.renders[1].resolve(made()))
  await settle()
  expect(started()).toBe(1)
  expect(sounding()).toBe(1)
  expect(play.textContent).toMatch(/Stop/)
  fireEvent.click(play)
  expect(sounding()).toBe(0)
  view.unmount()
  expect(sounding()).toBe(0)
})

it('the later press is the one heard, whichever render finishes first', async () => {
  render(toy())
  const play = await playButton()
  fireEvent.click(play)
  fireEvent.click(play)
  await act(async () => t.renders[1].resolve(made()))
  await act(async () => t.renders[0].resolve(made()))
  await settle()
  expect(started()).toBe(1)
  expect(sounding()).toBe(1)
})

it('leaving the toy while the sound is made: nothing plays afterwards', async () => {
  const view = render(toy())
  fireEvent.click(await playButton())
  view.unmount()
  await act(async () => t.renders[0].resolve(made()))
  await settle()
  expect(started()).toBe(0)
})

it('a render that fails is no unhandled rejection, and ▶ Play still works after it', async () => {
  render(toy())
  const play = await playButton()
  fireEvent.click(play)
  await act(async () =>
    t.renders[0].reject(new DOMException('Device was destroyed.', 'AbortError')),
  )
  await settle()
  expect(unhandled).toEqual([])
  expect(started()).toBe(0)
  expect(play.textContent).toMatch(/Play/)
  fireEvent.click(play)
  await act(async () => t.renders[1].resolve(made()))
  await settle()
  expect(sounding()).toBe(1)
})

/* ⚠️ main.tsx renders in StrictMode: a "this toy has gone" flag set only in the cleanup stays set
   through the second mount, and then every sound is dropped the moment it is made */
it('in StrictMode a press of ▶ Play still plays', async () => {
  render(<StrictMode>{toy()}</StrictMode>)
  fireEvent.click(await playButton())
  await act(async () => t.renders.at(-1)!.resolve(made()))
  await settle()
  expect(sounding()).toBe(1)
})
