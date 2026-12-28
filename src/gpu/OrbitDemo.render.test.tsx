// @vitest-environment happy-dom
/**
 * Orbit's burn, held from the keyboard on the stage, and what lets go of it. A key held down gets
 * its keyup wherever focus is when the key comes up — so if focus has left the stage by then (Tab,
 * a click elsewhere, another window), the stage never hears it, and the engine burns on: fuel runs
 * out while nobody holds anything, and the hum goes on sounding.
 *
 * The fuel is read from what the room says — "Δv left" in the stage's label — and the frames are
 * the test's own (`__fixtures__/toyStage` drives none), so "it stopped burning" means the figure
 * stood still across frames that would have moved it.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { stage } from './__fixtures__/toyStageHandle'
import { LEVELS } from './orbit'
import { OrbitDemo } from './OrbitDemo'

vi.mock('./LabStage', () => import('./__fixtures__/toyStage'))
vi.mock('./orbitEngine', () => ({
  createOrbit: async () => ({ frame: () => {}, destroy: () => {} }),
}))
const synth = vi.hoisted(() => ({ on: [] as string[], off: [] as string[] }))
vi.mock('../audio/synth', () => ({
  noteOn: (id: string) => void synth.on.push(id),
  noteOff: (id: string) => void synth.off.push(id),
}))

beforeEach(() => {
  synth.on.length = 0
  synth.off.length = 0
  localStorage.clear()
})
afterEach(cleanup)

const fuel = () =>
  Number(/Δv left (\d+\.\d+)/.exec(screen.getByRole('img').getAttribute('aria-label')!)![1])
/** this many seconds of the loop, then the frame a pause draws, which is the one that says the figure */
const fly = (seconds: number) =>
  act(() => {
    for (let i = 0; i < Math.round(seconds / 0.05); i++) stage.demo!.frame(0.05)
    stage.demo!.frame(0)
  })
/** the hum: every note started has been let go */
const humming = () => synth.on.filter((id) => !synth.off.includes(id)).length

const open = async () => {
  render(<OrbitDemo running setRunning={() => {}} onAdapter={() => {}} />)
  await screen.findByRole('button', { name: /Speed up/ })
  expect(fuel()).toBe(LEVELS[0].fuel)
  return screen.getByLabelText('Orbit')
}

it('control: an arrow held on the stage burns, with the hum, and letting go stops both', async () => {
  const keys = await open()
  keys.focus()
  fireEvent.keyDown(keys, { key: 'ArrowRight' })
  expect(humming()).toBe(1)
  await fly(1)
  const burnt = fuel()
  expect(burnt).toBeLessThan(LEVELS[0].fuel)
  fireEvent.keyUp(keys, { key: 'ArrowRight' })
  expect(humming()).toBe(0)
  await fly(2)
  expect(fuel()).toBe(burnt)
})

it('focus leaving the stage mid-burn lets go of the burn and the hum', async () => {
  const keys = await open()
  keys.focus()
  fireEvent.keyDown(keys, { key: 'ArrowRight' })
  await fly(0.5)
  /* Tab to the next control: the keyup lands there, where the stage never hears it */
  fireEvent.blur(keys)
  expect(humming()).toBe(0)
  const left = fuel()
  expect(left).toBeLessThan(LEVELS[0].fuel)
  await fly(2)
  expect(fuel()).toBe(left)
})

/* ⚠️ "Each stops only its own" is the rule the toy states beside setBurn: a burn held on a button
   is that button's to stop, so focus moving about must not cut it short */
it('a burn held on Speed up is not cut short by focus leaving the button', async () => {
  await open()
  const speed = screen.getByRole('button', { name: /Speed up/ })
  fireEvent.pointerDown(speed, { pointerId: 1 })
  fireEvent.blur(speed)
  await fly(0.5)
  const half = fuel()
  expect(half).toBeLessThan(LEVELS[0].fuel)
  await fly(0.5)
  expect(fuel()).toBeLessThan(half)
  fireEvent.pointerUp(speed, { pointerId: 1 })
  expect(humming()).toBe(0)
})
