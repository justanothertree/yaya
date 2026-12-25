// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TakeRow } from './takes'

/**
 * Playing a take, and leaving while one is still being opened.
 *
 * A recording is decoded before it can sound, which for a long one is a second or more, so the
 * room can have gone or another take been pressed by the time it is ready.
 */

const made = vi.hoisted(() => ({
  sources: [] as { id: string; playing: boolean }[],
  /** decodes in flight, by the recording they are of */
  opening: new Map<string, () => void>(),
  bounce: vi.fn(),
}))
vi.mock('./context', () => ({
  resumeAudio: () => {},
  sharedCtx: () => ({
    currentTime: 0,
    createGain: () => ({ connect: () => {}, disconnect: () => {} }),
    createBufferSource: () => {
      const s = { id: '', playing: false }
      made.sources.push(s)
      return {
        set buffer(b: { id: string }) {
          s.id = b.id
        },
        connect: () => {},
        start: () => void (s.playing = true),
        stop: () => void (s.playing = false),
      }
    },
  }),
}))
vi.mock('./takeBus', () => ({ takeBus: () => ({}) }))
vi.mock('./takeAudio', () => ({ editedBuffer: (b: unknown) => b }))
vi.mock('./takeFx', async (real) => ({
  ...(await real<typeof import('./takeFx')>()),
  makeAudition: () => ({ in: {}, hear: () => {}, dispose: () => {} }),
}))
vi.mock('./recordTake', () => ({
  audioSeconds: async () => 1,
  recordTake: async () => null,
  decodeTake: (blob: { id: string }) =>
    new Promise((ready) => made.opening.set(blob.id, () => ready({ id: blob.id, duration: 60 }))),
}))
vi.mock('./takes', async (real) => ({
  ...(await real<typeof import('./takes')>()),
  allTakes: async () => [],
  takenBytes: async () => 0,
}))
vi.mock('./stems', () => ({ bounceStems: made.bounce }))

import { useTakes } from './useTakes'

const row = (id: string) => ({ id, blob: { id } }) as unknown as TakeRow
const opened = (id: string) => act(async () => made.opening.get(id)!())
const heard = () => made.sources.filter((s) => s.playing).map((s) => s.id)

beforeEach(() => {
  made.sources.length = 0
  made.opening.clear()
  made.bounce.mockReset()
})
afterEach(() => vi.clearAllMocks())

const mount = async () => {
  const r = renderHook(() => useTakes())
  await act(async () => {})
  return r
}

it('plays a take once it has opened', async () => {
  const { result } = await mount()
  act(() => void result.current.play(row('a')))
  await opened('a')
  expect(heard()).toEqual(['a'])
  expect(result.current.playing).toBe('a')
})

it('does not start one in another room, when this one was left while it opened', async () => {
  const { result, unmount } = await mount()
  act(() => void result.current.play(row('a')))
  unmount()
  await opened('a')
  expect(heard()).toEqual([])
})

it('plays only the last of two pressed close together, whichever opens first', async () => {
  const { result } = await mount()
  act(() => void result.current.play(row('long')))
  act(() => void result.current.play(row('short')))
  await opened('short')
  await opened('long')
  expect(heard()).toEqual(['short'])
  act(() => result.current.stopPlaying())
  expect(heard()).toEqual([])
})

it('stops a stem bounce when the room is left', async () => {
  made.bounce.mockReturnValue(new Promise(() => {}))
  const { result, unmount } = await mount()
  act(() => void result.current.doBounce())
  const signal = made.bounce.mock.calls[0][2] as AbortSignal
  expect(signal.aborted).toBe(false)
  unmount()
  expect(signal.aborted).toBe(true)
})
