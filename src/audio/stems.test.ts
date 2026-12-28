import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * What a stem bounce leaves behind it, over the real looper, history and workbench.
 *
 * Only the audio graph and the synth's own notes are stood in.
 */

type Fake = {
  to: Fake[]
  gain: { value: number }
  connect: (n: Fake) => Fake
  disconnect: (n?: Fake) => void
  onaudioprocess: null | (() => void)
}
const fake = vi.hoisted(() => {
  const node = (): Fake => {
    const n: Fake = {
      to: [],
      gain: { value: 1 },
      connect: (m) => (n.to.push(m), m),
      /* as a browser does: letting go of a node this one never reached is an error */
      disconnect: (m) => {
        if (m && !n.to.includes(m)) throw new Error('InvalidAccessError')
        n.to = m ? n.to.filter((x) => x !== m) : []
      },
      onaudioprocess: null,
    }
    return n
  }
  return {
    synth: node(),
    takes: node(),
    ctx: {
      currentTime: 10,
      sampleRate: 48000,
      state: 'running',
      destination: node(),
      createGain: node,
      createScriptProcessor: node,
    },
  }
})
const woken = vi.hoisted(() => vi.fn())
vi.mock('./context', () => ({ sharedCtx: () => fake.ctx, resumeAudio: woken }))
vi.mock('./takeBus', () => ({ takeBus: () => fake.takes }))
vi.mock('./synth', async (real) => ({
  ...(await real<typeof import('./synth')>()),
  wakeSynth: () => {},
  noteOn: () => {},
  noteOff: () => {},
  outputTap: () => fake.synth,
}))

const disk = new Map<string, string>()
const on: Record<string, () => void> = {}
const KEY = 'inst_work_v1'

let loop: typeof import('./looper')
let history: typeof import('./history')
let bench: typeof import('./workbench')
let visit: typeof import('./roomVisit')
let bounce: typeof import('./stems').bounceStems

const pass = async (seconds: number, every: () => void = () => {}) => {
  for (let i = 0; i < seconds * 10; i++) {
    fake.ctx.currentTime += 0.1
    await vi.advanceTimersByTimeAsync(100)
    every()
  }
}
const mutes = () => loop.loopState().layers.map((l) => l.muted)
/** what a reload would put back */
const savedMutes = () =>
  bench.readWork(JSON.parse(disk.get(KEY)!), { bpm: 96, bars: 2 })!.layers.map((l) => l.muted)
/** the room going, as InstrumentRoom's own cleanup does it */
const leave = (ctl: AbortController) => {
  visit.leaveRoom()
  loop.stopLoop()
  ctl.abort()
}

beforeEach(async () => {
  vi.useFakeTimers()
  disk.clear()
  fake.synth.to = []
  fake.takes.to = []
  /* every test from the same moment, so none of them depends on what ran before it */
  fake.ctx.currentTime = 10
  vi.stubGlobal('window', {
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    addEventListener: (type: string, f: () => void) => void (on[type] = f),
    dispatchEvent: () => true,
  })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => void disk.set(k, v),
    removeItem: (k: string) => void disk.delete(k),
  })
  vi.resetModules()
  loop = await import('./looper')
  history = await import('./history')
  visit = await import('./roomVisit')
  bounce = (await import('./stems')).bounceStems
  bench = await import('./workbench')
  bench.openWorkbench()
  /* the click makes sounds of its own, and no part of this is about it */
  loop.setMetronome(false)
  /* one part muted by hand, so "put back" is not the same as "all on" */
  loop.loadSong(
    120,
    2,
    (['keys', 'bass', 'drums'] as const).map((instrument, i) => ({
      id: `part-${i}`,
      instrument,
      len: 4,
      muted: i === 1,
      fx: { echo: 0, echoTime: 0.3, space: 0, vibrato: 0, glide: 0, tone: 0.5 },
      events: [
        { t: 0, midi: 40, on: true },
        { t: 1, midi: 40, on: false },
      ],
    })),
  )
  await pass(1)
  history.resetHistoryForTests()
  history.startHistory()
})
afterEach(() => {
  loop.stopLoop()
  history.resetHistoryForTests()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('a stem bounce', () => {
  it('plays each part once and starts the loop again if it was playing', async () => {
    loop.startLoop()
    const got = bounce()
    await pass(30)
    expect((await got).map((s) => s.name)).toEqual(['1-keys.wav', '2-bass.wav', '3-drums.wav'])
    expect(loop.loopState().playing).toBe(true)
    expect(mutes()).toEqual([false, true, false])
  })

  it('stops when the room is left, and does not start the song again', async () => {
    loop.startLoop()
    const ctl = new AbortController()
    const got = bounce(undefined, undefined, ctl.signal)
    await pass(1)
    expect(loop.loopState().playing).toBe(true)
    leave(ctl)
    let heard = false
    await pass(30, () => (heard ||= loop.loopState().playing))
    expect(heard).toBe(false)
    expect(await got).toEqual([])
    expect(mutes()).toEqual([false, true, false])
  })

  it('is not something ↶ can take back', async () => {
    const got = bounce()
    await pass(30)
    await got
    expect(history.historyNow().undo).toBe(0)
  })

  it('is not what a reload in the middle of it brings back', async () => {
    const got = bounce()
    await pass(3)
    expect(mutes()).not.toEqual([false, true, false])
    on.pagehide()
    expect(savedMutes()).toEqual([false, true, false])
    await pass(30)
    await got
    /* and what is changed afterwards is saved as it always was */
    loop.toggleMute(loop.loopState().layers[0].id)
    await pass(1)
    expect(savedMutes()).toEqual([true, true, false])
  })

  it('lets go of the synth and the takes when it is done', async () => {
    const got = bounce()
    await pass(1)
    expect([fake.synth.to.length, fake.takes.to.length]).toEqual([1, 1])
    await pass(30)
    await got
    expect([fake.synth.to.length, fake.takes.to.length]).toEqual([0, 0])
  })
})

describe('a phone call in the middle of a bounce', () => {
  /** time passing with the audio stopped: the wall clock goes on and the audio's does not */
  const stopped = async (seconds: number, state: string) => {
    fake.ctx.state = state
    await vi.advanceTimersByTimeAsync(seconds * 1000)
  }
  afterEach(() => void (fake.ctx.state = 'running'))

  it.each(['suspended', 'interrupted'])(
    '%s: the part waits for the rest of the song',
    async (s) => {
      let over = false
      const got = bounce().then((x) => ((over = true), x))
      await pass(1)
      woken.mockClear()
      /* longer than all three parts together would take */
      await stopped(20, s)
      expect(over).toBe(false)
      /* and it asks for the clock back, because nobody is pressing anything */
      expect(woken).toHaveBeenCalled()

      fake.ctx.state = 'running'
      /* the first part has three of its four seconds still to play */
      await pass(2.5)
      expect(loop.loopState().layers.map((l) => l.muted)).toEqual([false, true, true])
      await pass(12)
      expect(over).toBe(true)
      expect(await got).toHaveLength(3)
    },
  )

  /* it never waits longer than the part has left, so a clock that stopped ten milliseconds from
     the end of one was asked for every fifteen */
  it('asks for the clock once a second, even in a part’s last moment', async () => {
    const ctl = new AbortController()
    const got = bounce(undefined, undefined, ctl.signal)
    const play = async (ms: number) => {
      fake.ctx.currentTime += ms / 1000
      await vi.advanceTimersByTimeAsync(ms)
    }
    /* how long one part takes, to the millisecond, read off the first */
    const onSecond = () => !mutes()[1]
    let took = 0
    for (; !onSecond(); took += took < 3800 ? 50 : 1) await play(took < 3800 ? 50 : 1)
    expect(took).toBeGreaterThan(3800)
    /* `took` has the loop's own last five in it, so ten from the end is twenty short of it */
    for (let ms = 0; ms < took - 20; ms += 10) await play(10)
    expect(onSecond()).toBe(true)

    woken.mockClear()
    await stopped(10, 'interrupted')
    expect(onSecond()).toBe(true)
    expect(woken.mock.calls.length).toBeGreaterThanOrEqual(9)
    expect(woken.mock.calls.length).toBeLessThanOrEqual(11)
    ctl.abort()
    await got
  })

  it('can still be stopped while the clock is', async () => {
    const ctl = new AbortController()
    const got = bounce(undefined, undefined, ctl.signal)
    await pass(1)
    await stopped(1, 'suspended')
    ctl.abort()
    expect(await got).toEqual([])
    expect(fake.synth.to).toEqual([])
  })
})
