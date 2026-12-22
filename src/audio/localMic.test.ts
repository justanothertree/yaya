import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/**
 * The microphone and the permission prompt, which can stay open for as long as somebody leaves it.
 * An answer that arrives after they have gone must not open anything: a live track keeps the
 * browser's recording indicator on, with nothing on the page that says why.
 */

const taps = vi.hoisted(() => new Map<string, unknown>())
vi.mock('./audioTap', () => ({
  registerTap: (id: string, n: unknown) => void (n ? taps.set(id, n) : taps.delete(id)),
}))
vi.mock('./mixer', () => ({ makeGain: () => ({}), releaseGain: () => {}, volume: () => 1 }))
const sources = vi.hoisted(() => [] as { to: unknown[] }[])
vi.mock('./context', () => ({
  sharedCtx: () => ({
    currentTime: 0,
    createAnalyser: () => ({}),
    createMediaStreamSource: () => {
      const s = {
        to: [] as unknown[],
        connect: (n: unknown) => void s.to.push(n),
        disconnect: () => void (s.to = []),
      }
      sources.push(s)
      return s
    },
  }),
}))

type Track = { live: boolean; stop: () => void }
/** each prompt on screen, in the order they were asked, with its two answers */
let prompts: { allow: () => Track; refuse: () => void }[] = []
let mic: typeof import('./localMic')

beforeEach(async () => {
  prompts = []
  sources.length = 0
  taps.clear()
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: () =>
        new Promise((yes, no) =>
          prompts.push({
            allow: () => {
              const t: Track = { live: true, stop: () => void (t.live = false) }
              yes({ getTracks: () => [t] })
              return t
            },
            refuse: () => no(new Error('NotAllowedError')),
          }),
        ),
    },
  })
  vi.resetModules()
  mic = await import('./localMic')
})
afterEach(() => vi.unstubAllGlobals())

it('opens when it is allowed, and lets go of everything when stopped', async () => {
  const start = mic.startLocalMic()
  const track = prompts[0].allow()
  expect(await start).toBe(true)
  expect([track.live, taps.has('local'), sources[0].to.length]).toEqual([true, true, 1])
  mic.stopLocalMic()
  expect([track.live, taps.has('local'), sources[0].to.length]).toEqual([false, false, 0])
})

it('does not come on when the page was left before the prompt was answered', async () => {
  const start = mic.startLocalMic()
  mic.stopLocalMic()
  const track = prompts[0].allow()
  expect(await start).toBe(false)
  expect(track.live).toBe(false)
  expect(mic.localMicOn()).toBe(false)
  expect(taps.has('local')).toBe(false)
})

it('a refusal to a prompt left behind does not close the one opened since', async () => {
  const first = mic.startLocalMic()
  mic.stopLocalMic()
  const second = mic.startLocalMic()
  const track = prompts[1].allow()
  expect(await second).toBe(true)
  prompts[0].refuse()
  expect(await first).toBe(false)
  expect(track.live).toBe(true)
  expect(mic.localMicOn()).toBe(true)
})
