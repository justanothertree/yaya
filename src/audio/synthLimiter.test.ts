import { expect, it, vi } from 'vitest'

/**
 * What the limiter says about itself in its first second, over a stand-in context.
 *
 * A browser's compressor reports about -15dB of reduction the moment it is made and unwinds over
 * roughly a second whatever is playing. The synth makes its own at the first note, so that figure
 * was read as the mix being squashed by one soft key.
 */

const limiter = { reduction: -15.5 }
const param = () => ({ value: 0, setTargetAtTime: () => {} })
/** any node at all: every param it is asked for, and connect answering what it was given */
const node = (own: object = {}) =>
  new Proxy(own as Record<string, unknown>, {
    get: (o, k: string) => {
      if (k === 'connect') return (to: unknown) => to
      if (k === 'disconnect' || k === 'start' || k === 'stop') return () => {}
      if (!(k in o)) o[k] = param()
      return o[k]
    },
  })
const ctx = {
  currentTime: 40,
  sampleRate: 48000,
  state: 'running',
  destination: {},
  createAnalyser: () => node(),
  createGain: () => node(),
  createBiquadFilter: () => node(),
  createDelay: () => node(),
  createConvolver: () => node(),
  createOscillator: () => node(),
  createDynamicsCompressor: () => node(limiter),
  createBuffer: () => ({ getChannelData: () => new Float32Array(8) }),
}
vi.mock('./context', () => ({
  sharedCtx: () => ctx,
  broadcastBus: () => ({}),
  resumeAudio: () => {},
}))

it('a limiter that has just been made is not limiting', async () => {
  vi.stubGlobal('window', globalThis)
  const { closeSynth, limiterReduction, wakeSynth } = await import('./synth')
  expect(limiterReduction()).toBe(0)

  /* made now, long after the context: the reading is the compressor waking up */
  wakeSynth()
  expect(limiterReduction()).toBe(0)
  ctx.currentTime += 0.5
  limiter.reduction = -4.3
  expect(limiterReduction()).toBe(0)

  /* awake: from here on what it says is about the sound */
  ctx.currentTime += 1
  limiter.reduction = -6
  expect(limiterReduction()).toBe(-6)

  /* the next visit's synth is a new limiter, and wakes up again */
  closeSynth()
  expect(limiterReduction()).toBe(0)
  wakeSynth()
  limiter.reduction = -15.5
  expect(limiterReduction()).toBe(0)
  vi.unstubAllGlobals()
})
