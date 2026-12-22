// @vitest-environment happy-dom
/**
 * The Music toy's microphone, asked the one question its own comment makes a rule of: THE MIC GOES
 * WHEN YOU DO. The browser's permission prompt can sit open for as long as somebody likes, and
 * they can leave the toy while it does — so the yes can arrive for a toy that is no longer there.
 *
 * ⚠️ ONLY THE EDGES ARE FAKED. `localMic.ts` is the real module, so "is the mic on" is its own
 * answer and the tracks are the ones it was handed; what is faked is the browser (getUserMedia
 * held until a test answers it, an audio graph that does nothing) and the GPU (a stage that builds
 * the toy on no device, as LabStage does once a device exists).
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useEffect, useRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { localMicOn, stopLocalMic } from '../audio/localMic'
import type { Gpu, Running } from './LabStage'
import { MusicDemo } from './MusicDemo'

/* a stage that builds the toy once and says it is live, and lets it go on unmount */
vi.mock('./LabStage', () => ({
  LabStage: ({
    make,
    onLive,
  }: {
    make: (g: Gpu) => Promise<Running>
    onLive?: (l: boolean) => void
  }) => {
    const ref = useRef<HTMLCanvasElement | null>(null)
    const makeRef = useRef(make)
    makeRef.current = make
    const liveRef = useRef(onLive)
    liveRef.current = onLive
    useEffect(() => {
      let gone = false
      let demo: Running | null = null
      void makeRef.current({ canvas: ref.current! } as unknown as Gpu).then((d) => {
        if (gone) return d.destroy()
        demo = d
        liveRef.current?.(true)
      })
      return () => {
        gone = true
        demo?.destroy()
      }
    }, [])
    return <canvas ref={ref} />
  },
}))
vi.mock('./musicEngine', () => ({
  createMusicVis: async () => ({ frame: () => {}, resize: () => {}, destroy: () => {} }),
}))
vi.mock('./ear', () => ({ createEar: () => ({ hear: () => ({ level: 0, hit: false }) }) }))
vi.mock('../audio/musicSource', () => ({ playFile: async () => null, stopMusic: () => {} }))
vi.mock('../audio/mixer', () => ({ makeGain: () => ({}), releaseGain: () => {}, volume: () => 1 }))
vi.mock('../audio/context', () => ({
  sharedCtx: () => ({
    createMediaStreamSource: () => ({ connect: () => {} }),
    createAnalyser: () => ({
      fftSize: 2048,
      smoothingTimeConstant: 0,
      frequencyBinCount: 1024,
      getByteTimeDomainData: (a: Uint8Array) => a.fill(128),
      getByteFrequencyData: (a: Uint8Array) => a.fill(0),
    }),
  }),
}))
vi.mock('../ui/pointerKind', () => ({ touchOnly: () => false }))

/** the browser's answer to the prompt, held until a test gives it */
let answer: (s: MediaStream) => void = () => {}
/** every track a test handed over, so each can be asked whether it was stopped */
let tracks: { stop: ReturnType<typeof vi.fn> }[] = []
const grant = async () => {
  const t = [{ stop: vi.fn() }, { stop: vi.fn() }]
  tracks.push(...t)
  await act(async () => {
    answer({ getTracks: () => t } as unknown as MediaStream)
    await new Promise((r) => setTimeout(r, 0))
  })
}
const stopped = () => tracks.every((t) => t.stop.mock.calls.length === 1)

beforeEach(() => {
  tracks = []
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: () => new Promise<MediaStream>((r) => (answer = r)) },
  })
})
afterEach(() => {
  cleanup()
  stopLocalMic()
})

const toy = () => <MusicDemo running={false} setRunning={() => {}} onAdapter={() => {}} />

it('a yes that arrives after the toy has gone does not leave the mic on', async () => {
  const view = render(toy())
  fireEvent.click(await screen.findByRole('button', { name: /Mic/ }))
  view.unmount()
  await grant()
  expect(localMicOn()).toBe(false)
  /* the recording light: what turns it off is every track stopped, not a node let go */
  expect(tracks).toHaveLength(2)
  expect(stopped()).toBe(true)
})

it('a yes while the toy is open turns the mic on, and leaving turns it off', async () => {
  const view = render(toy())
  const mic = await screen.findByRole('button', { name: /Mic/ })
  fireEvent.click(mic)
  await grant()
  expect(localMicOn()).toBe(true)
  expect(mic.getAttribute('aria-pressed')).toBe('true')
  expect(tracks.some((t) => t.stop.mock.calls.length > 0)).toBe(false)
  view.unmount()
  expect(localMicOn()).toBe(false)
  expect(stopped()).toBe(true)
})

/* ⚠️ main.tsx renders in StrictMode, which mounts, cleans up and mounts again in development. A
   "this toy has gone" flag set only by the cleanup stays set through the second mount, and then
   every yes is let go the moment it arrives — the mic would never work in dev at all. */
it('in StrictMode a yes while the toy is open still turns the mic on', async () => {
  render(<StrictMode>{toy()}</StrictMode>)
  fireEvent.click(await screen.findByRole('button', { name: /Mic/ }))
  await grant()
  expect(localMicOn()).toBe(true)
  expect(tracks.some((t) => t.stop.mock.calls.length > 0)).toBe(false)
})
