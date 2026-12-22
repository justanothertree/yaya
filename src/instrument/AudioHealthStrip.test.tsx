// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AudioHealth } from '../audio/audioHealth'

/**
 * What somebody in the room is told about the mix. The sentence is advice, "pull a part down", so
 * it has to go once they have.
 */

const clean: AudioHealth = {
  bufferMs: 10,
  bufferFrames: 480,
  sampleRate: 48000,
  dropped: 0,
  gaps: 0,
  peak: 0.5,
  clipped: 0,
  on: 0,
  off: 0,
  voices: 0,
  droppedTotal: 0,
  clippedTotal: 0,
  peakMax: 0.6,
  driftMs: 0,
  preMax: 0.6,
  reduction: 0,
  reductionWorst: 0,
  worst: 'clean',
  squashed: false,
}
let now: AudioHealth = clean
vi.mock('../audio/audioHealth', () => ({
  healthOn: () => true,
  labOn: () => false,
  readHealth: () => now,
  resetHealth: () => {},
  scanCoverage: () => 0.85,
  startHealth: async () => true,
  stopHealth: () => {},
}))
vi.mock('../audio/synth', () => ({ noteOn: () => {}, noteOff: () => {}, outputTap: () => null }))

const { AudioHealthStrip } = await import('./AudioHealthStrip')
const second = () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)))

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('says the mix is squashed while it is, and stops saying so once it is not', async () => {
  now = { ...clean, worst: 'LIMITING', reductionWorst: -6, squashed: true }
  render(<AudioHealthStrip />)
  await second()
  expect(document.body.textContent).toContain('pull a part down')
  /* turned down: the total still remembers, and the room has nothing left to say */
  now = { ...now, squashed: false }
  await second()
  expect(document.body.textContent).toBe('')
})

it('a fault keeps its readout, which has a reset of its own', async () => {
  now = { ...clean, worst: 'CLIPPING', clippedTotal: 12 }
  render(<AudioHealthStrip />)
  await second()
  expect(document.body.textContent).toContain('CLIPPING')
})
