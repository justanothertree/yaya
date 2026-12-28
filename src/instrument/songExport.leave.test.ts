import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A cancelled export and the transport, over the real looper. Cancelled in the room it puts the
 * loop back as it was; cancelled by leaving the room it must not, or the song starts again on
 * whatever page came next.
 */

const fake = vi.hoisted(() => {
  const node = () => ({
    gain: { value: 1 },
    connect: () => {},
    disconnect: () => {},
    start: () => {},
    stop: () => {},
    onaudioprocess: null,
  })
  return {
    ctx: {
      currentTime: 10,
      sampleRate: 48000,
      state: 'running',
      destination: {},
      createGain: node,
      createScriptProcessor: node,
      createChannelSplitter: node,
      createChannelMerger: node,
      createConstantSource: node,
    },
  }
})
const woken = vi.hoisted(() => vi.fn())
vi.mock('../audio/context', () => ({ sharedCtx: () => fake.ctx, resumeAudio: woken }))
vi.mock('../audio/takeBus', () => ({ takeBus: () => fake.ctx.createGain() }))
vi.mock('../audio/synth', async (real) => ({
  ...(await real<typeof import('../audio/synth')>()),
  wakeSynth: () => {},
  outputTap: () => null,
}))

let loop: typeof import('../audio/looper')
let visit: typeof import('../audio/roomVisit')
let exportSong: typeof import('./songExport').exportSong

const pass = async (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    fake.ctx.currentTime += 0.1
    await vi.advanceTimersByTimeAsync(100)
  }
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  vi.resetModules()
  loop = await import('../audio/looper')
  visit = await import('../audio/roomVisit')
  exportSong = (await import('./songExport')).exportSong
  loop.addEmptyLayer('keys')
  /* the click makes sounds of its own, and no part of this is about it */
  loop.setMetronome(false)
})
afterEach(() => {
  loop.stopLoop()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('an export that is stopped, of a song that was playing', () => {
  it('in the room: the loop goes on', async () => {
    loop.startLoop()
    const ctl = new AbortController()
    const got = exportSong(undefined, ctl.signal)
    await pass(1)
    ctl.abort()
    await pass(1)
    expect(await got).toBeNull()
    expect(loop.loopState().playing).toBe(true)
  })

  it('by leaving the room: the loop stays stopped', async () => {
    loop.startLoop()
    const ctl = new AbortController()
    const got = exportSong(undefined, ctl.signal)
    await pass(1)
    /* the room going, as InstrumentRoom's own cleanup does it */
    visit.leaveRoom()
    loop.stopLoop()
    ctl.abort()
    await pass(1)
    expect(await got).toBeNull()
    expect(loop.loopState().playing).toBe(false)
  })
})

it('an export whose clock stops asks for it back, and stops asking once it runs', async () => {
  const ctl = new AbortController()
  const got = exportSong(undefined, ctl.signal)
  await pass(0.5)
  woken.mockClear()
  await pass(0.5)
  expect(woken).not.toHaveBeenCalled()
  fake.ctx.state = 'interrupted'
  await vi.advanceTimersByTimeAsync(300)
  expect(woken).toHaveBeenCalled()
  fake.ctx.state = 'running'
  await pass(0.1)
  woken.mockClear()
  await pass(0.5)
  expect(woken).not.toHaveBeenCalled()
  ctl.abort()
  await pass(0.2)
  expect(await got).toBeNull()
})

describe('an export whose clock stays stopped', () => {
  beforeEach(() => void (fake.ctx.state = 'interrupted'))
  afterEach(() => void (fake.ctx.state = 'running'))

  it('asks for it at once, then once a second', async () => {
    const ctl = new AbortController()
    fake.ctx.state = 'running'
    const got = exportSong(undefined, ctl.signal)
    await pass(0.5)
    woken.mockClear()
    fake.ctx.state = 'interrupted'
    await vi.advanceTimersByTimeAsync(20)
    expect(woken).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(woken.mock.calls.length).toBeGreaterThanOrEqual(10)
    expect(woken.mock.calls.length).toBeLessThanOrEqual(11)
    ctl.abort()
    await vi.advanceTimersByTimeAsync(500)
    expect(await got).toBeNull()
  })

  it('is cancelled straight away, not at the next ask', async () => {
    const ctl = new AbortController()
    let over = false
    const got = exportSong(undefined, ctl.signal).then((x) => ((over = true), x))
    await vi.advanceTimersByTimeAsync(1300)
    expect(over).toBe(false)
    woken.mockClear()
    ctl.abort()
    await vi.advanceTimersByTimeAsync(20)
    expect(over).toBe(true)
    expect(woken).not.toHaveBeenCalled()
    expect(await got).toBeNull()
  })
})
