import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/**
 * How loud a part's bus is as its first note starts, over a stand-in context that keeps what every
 * gain was set to and what it was told to become.
 */
type Gain = { value: number; to: number[] }
const gains = vi.hoisted(() => [] as { value: number; to: number[] }[])
const ctx = vi.hoisted(() => {
  const param = (value = 0) => {
    const to: number[] = []
    return {
      value,
      to,
      setValueAtTime: () => {},
      setTargetAtTime: (v: number) => void to.push(v),
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      cancelScheduledValues: () => {},
    }
  }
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
    currentTime: 40,
    sampleRate: 48000,
    state: 'running',
    destination: {},
    createAnalyser: () => node(),
    createGain: () => {
      /* a real gain starts at 1 */
      const gain = param(1)
      gains.push(gain)
      return node({ gain })
    },
    createBiquadFilter: () => node(),
    createDelay: () => node(),
    createConvolver: () => node(),
    createWaveShaper: () => node(),
    createStereoPanner: () => node(),
    createPeriodicWave: () => ({}),
    createBufferSource: () => node(),
    createDynamicsCompressor: () => node({ reduction: 0 }),
    createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
    createOscillator: () => node(),
  }
})
vi.mock('./context', () => ({
  sharedCtx: () => ctx,
  broadcastBus: () => ({}),
  resumeAudio: () => {},
}))

const fx = { echo: 0, echoTime: 0.3, space: 0, vibrato: 0, glide: 0, tone: 0.5 }
let synth: typeof import('./synth')
beforeEach(async () => {
  vi.stubGlobal('window', globalThis)
  vi.resetModules()
  synth = await import('./synth')
  synth.wakeSynth()
  gains.length = 0
})
afterEach(() => {
  synth.closeSynth()
  vi.unstubAllGlobals()
})

/** a part's own level: the first gain its bus makes */
const levelOf = (key: string, gain?: number): Gain => {
  const from = gains.length
  synth.noteOn(`${key}:1`, 'drums', 36, undefined, { key, fx, gain })
  return gains[from]
}

it.each([0.3, 0.2, 1.2, 0])('a part at %d starts there, not at full and on the way down', (g) => {
  const level = levelOf('La', g)
  expect(level.value).toBe(g)
  expect(level.to).toEqual([g])
})

it('a part with no level of its own is at 1, from the first note and after one is taken away', () => {
  const level = levelOf('Lb')
  expect([level.value, level.to]).toEqual([1, [1]])
  /* pulled down, and the change undone: the layer is back to having none */
  synth.noteOn('Lb:2', 'drums', 36, undefined, { key: 'Lb', fx, gain: 0.3 })
  synth.noteOn('Lb:3', 'drums', 36, undefined, { key: 'Lb', fx })
  expect(level.to).toEqual([1, 0.3, 1])
})
