import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/**
 * A tap made while the browser still has the audio clock stopped, over a stand-in context that says
 * when each oscillator was told to stop.
 */

const ends = vi.hoisted(() => [] as number[])
const ctx = vi.hoisted(() => {
  const param = () => ({
    value: 0,
    setValueAtTime: () => {},
    setTargetAtTime: () => {},
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
    cancelScheduledValues: () => {},
  })
  const node = (own: object = {}) =>
    new Proxy(own as Record<string, unknown>, {
      get: (o, k: string) => {
        if (k in o) return o[k]
        if (k === 'connect') return (to: unknown) => to
        if (/^(disconnect|start|stop|setPeriodicWave|addEventListener)$/.test(k)) return () => {}
        return (o[k] = param())
      },
    })
  return {
    currentTime: 0,
    sampleRate: 48000,
    state: 'suspended',
    destination: {},
    createAnalyser: () => node(),
    createGain: () => node(),
    createBiquadFilter: () => node(),
    createDelay: () => node(),
    createConvolver: () => node(),
    createWaveShaper: () => node(),
    createStereoPanner: () => node(),
    createPeriodicWave: () => ({}),
    createBufferSource: () => node(),
    createDynamicsCompressor: () => node({ reduction: 0 }),
    createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
    createOscillator: () => node({ stop: (t: number) => void ends.push(t) }),
  }
})
vi.mock('./context', () => ({
  sharedCtx: () => ctx,
  broadcastBus: () => ({}),
  resumeAudio: () => {},
}))

let synth: typeof import('./synth')
/** how long after it began the last note asked to be over */
const last = () => Math.max(...ends)
/** what a note let go of at the instant it began comes to: its release and nothing before it */
let nothing = 0

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  vi.resetModules()
  synth = await import('./synth')
  ctx.currentTime = 0
  /* a friend's note, which this is not about: it is the silent one to measure from */
  synth.noteOn('jam:x', 'organ', 60)
  ends.length = 0
  synth.noteOff('jam:x')
  nothing = last()
  ends.length = 0
})
afterEach(() => {
  synth.closeSynth()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it.each(['k:z', 'p:1'])('%s: the first tap of a visit is heard', (id) => {
  synth.noteOn(id, 'organ', 60)
  ends.length = 0
  vi.advanceTimersByTime(30)
  synth.noteOff(id)
  expect(last() - nothing).toBeGreaterThan(0.05)
  expect(last() - nothing).toBeLessThan(0.15)
  expect(synth.liveVoices()).toBe(0)
})

it('a clock that stays stopped does not save up a chord of everything since', () => {
  const heard = []
  for (let i = 0; i < 40; i++) {
    synth.noteOn('k:' + i, 'organ', 50 + i)
    ends.length = 0
    vi.advanceTimersByTime(100)
    synth.noteOff('k:' + i)
    if (last() > nothing + 0.01) heard.push(i)
  }
  expect(heard).toEqual([0, 1, 2, 3])
})

it('the next stop, later in the visit, starts its own half second', () => {
  synth.noteOn('k:a', 'organ', 60)
  vi.advanceTimersByTime(60_000)
  synth.noteOff('k:a')
  ctx.currentTime = 40
  synth.noteOn('k:b', 'organ', 60)
  ends.length = 0
  vi.advanceTimersByTime(30)
  synth.noteOff('k:b')
  expect(last() - 40 - nothing).toBeGreaterThan(0.05)
})

it('a note due later in a rolled chord, let go of early, is still silent', () => {
  synth.noteOn('k:z#2', 'organ', 64, 0.05)
  ends.length = 0
  vi.advanceTimersByTime(20)
  synth.noteOff('k:z#2')
  expect(last() - nothing).toBeLessThan(0.05)
})

it('and with the clock running a note ends when you let go of it', () => {
  synth.noteOn('k:z', 'organ', 60)
  ends.length = 0
  ctx.currentTime = 0.03
  synth.noteOff('k:z')
  expect(last() - nothing).toBeCloseTo(0.03, 2)
})
