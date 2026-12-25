// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

/**
 * The room's half of "beside the keys the Visuals watch the Instrument". The Visualiser is a
 * stand-in that keeps what it was given: what it does with that is AudioVisualizer.start.test.tsx.
 */
vi.mock('../audio/context', () => ({
  sharedCtx: () => ({ currentTime: 5, state: 'running', sampleRate: 48000, destination: {} }),
  resumeAudio: () => {},
  broadcastBus: () => ({}),
}))
vi.mock('../audio/synth', async (real) => ({
  ...(await real<typeof import('../audio/synth')>()),
  closeSynth: () => {},
  wakeSynth: () => {},
}))
vi.mock('../audio/InstrumentScope', () => ({ InstrumentScope: () => null }))
vi.mock('../audio/audioHealth', async (real) => ({
  ...(await real<typeof import('../audio/audioHealth')>()),
  healthOn: () => false,
}))
let given: object | null = null
vi.mock('./AudioVisualizer', () => ({
  AudioVisualizer: (p: object) => {
    given = p
    return null
  },
}))

const { InstrumentRoom } = await import('./InstrumentRoom')
const { vizFloat } = await import('../audio/floatingViz')

afterEach(() => {
  cleanup()
  act(() => vizFloat.close())
  localStorage.clear()
})

it('its panel, and the window popped out of it, are both told they are beside the keys', async () => {
  localStorage.setItem('inst_show_viz_v1', '1')
  render(<InstrumentRoom />)
  await vi.waitFor(() => expect(given).toEqual({ embedded: true }))
  const goAndPick = () => document.body.textContent!.includes('pick Instrument to watch')
  expect(goAndPick()).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: /Pop out/ }))
  expect(vizFloat.get()).toMatchObject({ open: true, besideKeys: true })
  /* that window took over from the panel, so nobody is sent to the page to pick a source */
  expect(goAndPick()).toBe(false)
  act(() => vizFloat.close())
  act(() => vizFloat.open())
  expect(goAndPick()).toBe(true)
})
