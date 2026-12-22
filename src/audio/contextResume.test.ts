import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** Which states a press wakes the site's one audio context from. */

const resume = vi.fn(async () => {})
let state = 'running'
beforeEach(() => {
  resume.mockClear()
  vi.resetModules()
  class Ctx {
    get state() {
      return state
    }
    resume = resume
  }
  vi.stubGlobal('window', { AudioContext: Ctx })
  vi.stubGlobal('localStorage', { getItem: () => null })
})
afterEach(() => vi.unstubAllGlobals())

it.each([
  ['suspended', 1],
  /* an iPhone after a phone call or Siri: Safari's own word for it, and just as silent */
  ['interrupted', 1],
  ['running', 0],
  ['closed', 0],
])('%s: asks %i time(s)', async (now, asked) => {
  state = now
  const { sharedCtx, resumeAudio } = await import('./context')
  sharedCtx()
  resumeAudio()
  expect(resume).toHaveBeenCalledTimes(asked)
})
