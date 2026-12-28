import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The health meter across visits to the Instrument room, over a stand-in audio context.
 *
 * The context outlives the room, and so does this module, so what a visit leaves behind is what
 * the next one starts with: a worklet name already registered, and totals already latched.
 */

const synth = vi.hoisted(() => ({ peak: 0, reduction: 0 }))
vi.mock('./synth', () => ({
  limiterReduction: () => synth.reduction,
  preLimitPeak: () => synth.peak,
  liveVoices: () => 0,
  noteCounts: { on: 0, off: 0 },
  resetNoteCounts: () => {},
}))

/** the site's one context: a name can be registered in it once, as in a browser */
const site = vi.hoisted(() => ({
  /** gains plugged into the speakers at this moment */
  plugged: new Set<object>(),
  ctx: {
    state: 'running',
    currentTime: 0,
    baseLatency: 0.01,
    sampleRate: 48000,
    destination: {},
    createGain: () => {
      const g = {
        gain: { value: 1 },
        connect: () => void site.plugged.add(g),
        disconnect: () => void site.plugged.delete(g),
      }
      return g
    },
    audioWorklet: { addModule: vi.fn(async () => {}) },
  },
}))
vi.mock('./context', () => ({ sharedCtx: () => site.ctx }))

const built = vi.fn()
/** everything said to a processor, across every node made */
let told: unknown[] = []
class Worklet {
  port = { postMessage: (m: unknown) => void told.push(m), onmessage: null }
  constructor() {
    built()
  }
  connect(to: unknown) {
    return to
  }
  disconnect() {}
}

let health: typeof import('./audioHealth')
/** both clocks together, as they run while nothing is wrong */
const pass = (ms: number) => {
  site.ctx.currentTime += ms / 1000
  vi.advanceTimersByTime(ms)
}
/** the strip's own beat: a reading a second */
const readFor = (seconds: number) => {
  let last = health.readHealth()!
  for (let i = 0; i < seconds; i++) {
    pass(1000)
    last = health.readHealth()!
  }
  return last
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('location', { search: '' })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  /* the mixer announces a volume on it */
  vi.stubGlobal('dispatchEvent', () => true)
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('AudioWorkletNode', Worklet)
  site.ctx.audioWorklet.addModule.mockClear()
  site.plugged.clear()
  built.mockClear()
  told = []
  site.ctx.currentTime = 5
  synth.peak = 0
  synth.reduction = 0
  /* a fresh module each time: it remembers the context it loaded into */
  vi.resetModules()
  health = await import('./audioHealth')
})
afterEach(() => {
  health.stopHealth()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('coming back to the room', () => {
  it('loads the worklet once however many times the room is opened', async () => {
    for (let visit = 0; visit < 3; visit++) {
      expect(await health.startHealth()).toBe(true)
      health.stopHealth()
    }
    /* a second load is a second registerProcessor of one name: "Uncaught" at a blob: address */
    expect(site.ctx.audioWorklet.addModule).toHaveBeenCalledTimes(1)
    expect(built).toHaveBeenCalledTimes(3)
  })

  it('ends each visit by telling its processor to stop', async () => {
    for (let visit = 0; visit < 3; visit++) {
      await health.startHealth()
      health.stopHealth()
    }
    expect(told.filter((m) => m === 'stop')).toHaveLength(3)
  })

  it('leaves nothing plugged into the speakers behind it', async () => {
    for (let visit = 0; visit < 5; visit++) {
      await health.startHealth()
      expect(site.plugged.size).toBe(1)
      health.stopHealth()
      expect(site.plugged.size).toBe(0)
    }
  })

  it('leaving while it loads builds nothing and leaves no timer running', async () => {
    const start = health.startHealth()
    health.stopHealth()
    expect(await start).toBe(false)
    expect(built).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a mount that runs its effect twice still ends with a meter', async () => {
    void health.startHealth()
    health.stopHealth()
    expect(await health.startHealth()).toBe(true)
    expect(built).toHaveBeenCalledTimes(1)
  })

  it('and on a later visit too, when there is nothing left to load', async () => {
    await health.startHealth()
    health.stopHealth()
    /* the first of the two starts builds at once, is stopped, and must not be what the second gets */
    void health.startHealth()
    health.stopHealth()
    expect(await health.startHealth()).toBe(true)
    pass(1200)
    synth.peak = 1.3
    synth.reduction = -6
    expect(readFor(2).squashed).toBe(true)
  })

  it('starts from nothing, not from what the last visit heard', async () => {
    await health.startHealth()
    pass(1200)
    synth.peak = 1.4
    synth.reduction = -9
    expect(readFor(2)).toMatchObject({ worst: 'LIMITING', squashed: true })
    health.stopHealth()
    synth.peak = 0
    synth.reduction = 0
    await health.startHealth()
    expect(readFor(1)).toMatchObject({ worst: 'clean', squashed: false, reductionWorst: 0 })
  })
})

describe('the mix being squashed', () => {
  it('is over once the parts are turned down, though the totals remember it', async () => {
    await health.startHealth()
    pass(1200)
    synth.peak = 1.3
    synth.reduction = -6
    expect(readFor(3).squashed).toBe(true)
    /* the parts pulled down: still loud, and under the limiter's threshold */
    synth.peak = 0.5
    synth.reduction = -0.4
    expect(readFor(10)).toMatchObject({ squashed: false, worst: 'LIMITING', reductionWorst: -6 })
  })

  it('stays said between the loud places of a loop', async () => {
    await health.startHealth()
    pass(1200)
    for (let lap = 0; lap < 3; lap++) {
      synth.peak = 1.3
      synth.reduction = -6
      readFor(1)
      synth.peak = 0.4
      synth.reduction = 0
      /* four bars at 120 */
      for (let s = 0; s < 7; s++) expect(readFor(1).squashed).toBe(true)
    }
  })
})

describe('clipping', () => {
  /** what leaves the limiter, at one level */
  const leaving = async (level: number) => {
    const { registerTap } = await import('./audioTap')
    registerTap('instrument', {
      fftSize: 2048,
      getFloatTimeDomainData: (into: Float32Array) => into.fill(level),
    } as unknown as AnalyserNode)
  }

  it('is what your speakers are sent past full scale, not what the volume brings back under', async () => {
    const { setVolume } = await import('./mixer')
    setVolume('instrument', 0.7)
    await health.startHealth()
    /* a four-note chord on Keys: 1.012 out of the limiter, 0.71 at the speakers */
    await leaving(1.012)
    const chord = readFor(2)
    expect(chord).toMatchObject({ worst: 'clean', clippedHeard: 0 })
    /* and the figure for whoever is reading the figures is the one it always was */
    expect(chord.clippedTotal).toBeGreaterThan(0)

    /* the same chord with the volume all the way up does go over */
    setVolume('instrument', 1)
    expect(readFor(1).worst).toBe('CLIPPING')
  })

  it('is remembered for the visit once it has been heard', async () => {
    const { setVolume } = await import('./mixer')
    setVolume('instrument', 1)
    await health.startHealth()
    await leaving(1.3)
    readFor(1)
    await leaving(0.2)
    setVolume('instrument', 0.3)
    expect(readFor(5).worst).toBe('CLIPPING')
    health.resetHealth()
    expect(readFor(1).worst).toBe('clean')
  })

  it('with the volume at nothing is nothing', async () => {
    const { setVolume } = await import('./mixer')
    setVolume('instrument', 0)
    await health.startHealth()
    await leaving(2)
    expect(readFor(2).worst).toBe('clean')
  })
})

describe('late audio', () => {
  it('a sleeping laptop is not a dropout: one clock stopped and the other did not', async () => {
    await health.startHealth()
    readFor(3)
    vi.advanceTimersByTime(600_000)
    expect(health.readHealth()!.worst).toBe('clean')
    expect(readFor(5)).toMatchObject({ worst: 'clean', driftMs: 0 })
  })

  it('and audio really lost within a window still is one', async () => {
    await health.startHealth()
    readFor(3)
    /* a second of wall clock that played 900ms */
    site.ctx.currentTime += 0.9
    vi.advanceTimersByTime(1000)
    expect(health.readHealth()).toMatchObject({ worst: 'DROPOUTS', driftMs: 100 })
  })
})
