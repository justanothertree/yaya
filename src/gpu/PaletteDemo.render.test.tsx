// @vitest-environment happy-dom
/**
 * Palette's picture menu when the GPU cannot read a picture back. Painting draws one of Jigsaw's
 * pictures on the GPU and reads it back, because the palette is fitted to those bytes and a tap
 * picks from them — and a device lost mid-readback, or the toy left then (LabStage destroys the
 * device), fails that read.
 *
 * ⚠️ THE DOUBLE KEEPS THE REAL ORDER: the render that paints a picture into the stage's texture
 * runs BEFORE the readback, so a read that fails has still put the new picture on the stage. What
 * the stage shows is read from the bytes the engine was given last, never from the toy's state,
 * and every picture is a solid colour of its own so a tap's colour names the picture it read.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { stage } from './__fixtures__/toyStageHandle'
import { PaletteDemo } from './PaletteDemo'

vi.mock('./LabStage', () => import('./__fixtures__/toyStage'))

const t = vi.hoisted(() => {
  const MARK: Record<string, number> = { dusk: 0x22, garden: 0x66, other: 0xaa }
  const mark = (id: string) => MARK[id] ?? MARK.other
  const name = (byte: number) => Object.entries(MARK).find(([, m]) => m === byte)?.[0] ?? '?'
  return { mark, name, engines: [] as string[][], failNext: false }
})

vi.mock('./paletteEngine', () => ({
  createPalette: async () => {
    const shown: string[] = []
    t.engines.push(shown)
    return {
      paint: async (id: string, w: number, h: number) => {
        shown.push(id)
        if (t.failNext) {
          t.failNext = false
          throw new DOMException('GPUBuffer.mapAsync: the device was lost', 'OperationError')
        }
        return new Uint8Array(w * h * 4).fill(t.mark(id))
      },
      photo: (px: Uint8ClampedArray, w: number, h: number) =>
        shown.push(px.length === w * h * 4 && px.every((b) => b === px[0]) ? t.name(px[0]) : '?'),
      colours: () => {},
      frame: () => {},
      destroy: () => {},
    }
  },
}))

/* Node's own event, the one vitest hears an unhandled rejection through. src/ carries no Node
   types, hence the narrow shape — as Investments.admin.test.tsx does it. */
type Listen = (reason: unknown) => void
const { process } = globalThis as unknown as {
  process: { on: (e: string, f: Listen) => void; off: (e: string, f: Listen) => void }
}
const unhandled: unknown[] = []
const onUnhandled: Listen = (e) => unhandled.push(e)
beforeEach(() => {
  t.engines.length = 0
  t.failNext = false
  unhandled.length = 0
  localStorage.clear()
  process.on('unhandledRejection', onUnhandled)
})
afterEach(() => {
  process.off('unhandledRejection', onUnhandled)
  cleanup()
})

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)))
const picture = () => screen.getAllByRole('combobox')[0] as HTMLSelectElement
const label = () => screen.getByRole('img').getAttribute('aria-label') ?? ''
const hint = () => document.querySelector('.lab-hint')?.textContent ?? ''
/** the picture whose bytes reached the stage last, on the device built most recently */
const onStage = () => t.engines.at(-1)?.at(-1)
/** a tap in the middle of the stage, on the picture; the colour it adds, as the note names it */
const tap = async () => {
  const c = screen.getByRole('img') as HTMLCanvasElement
  c.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 400 }) as DOMRect
  fireEvent.pointerDown(c, { clientX: 300, clientY: 200, pointerId: 1 })
  await settle()
  return /Added (#[0-9a-f]{6})/.exec(hint())?.[1]
}
const choose = async (id: string) => {
  await act(async () => {
    fireEvent.change(picture(), { target: { value: id } })
  })
  await settle()
}
const open = async () => {
  render(<PaletteDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
  await screen.findAllByRole('combobox')
  await settle()
  expect(onStage()).toBe('dusk')
}

it('control: a picture that is read back is the one on the stage, in the menu and under a tap', async () => {
  await open()
  const dusk = await tap()
  await choose('garden')
  expect(onStage()).toBe('garden')
  expect(picture().value).toBe('garden')
  expect(label()).toMatch(/^Flower garden,/)
  const garden = await tap()
  expect(garden).toBeDefined()
  expect(garden).not.toBe(dusk)
})

it('a picture that cannot be read back: no unhandled rejection, the page as it was, and a note', async () => {
  await open()
  const dusk = await tap()
  t.failNext = true
  await choose('garden')
  expect(unhandled).toEqual([])
  expect(hint()).toMatch(/could not be painted/)
  expect(picture().disabled).toBe(false)
  /* as it was: the menu, the label, the stage and the colour under a tap all still the dusk */
  expect(picture().value).toBe('dusk')
  expect(label()).toMatch(/^Hills at dusk,/)
  expect(onStage()).toBe('dusk')
  expect(await tap()).toBe(dusk)
  /* and trying again is a change the menu can make */
  await choose('garden')
  expect(onStage()).toBe('garden')
  expect(await tap()).not.toBe(dusk)
})

it('a device lost mid-readback, then Try again: the stage, the menu and a tap agree', async () => {
  await open()
  /* what a tap picks from each picture, so the check below is about agreement, not a design */
  const colourOf: Record<string, string | undefined> = { dusk: await tap() }
  await choose('garden')
  colourOf.garden = await tap()
  await choose('dusk')
  t.failNext = true
  await choose('garden')
  await act(() => stage.remake())
  await settle()
  expect(t.engines).toHaveLength(2)
  const named = picture().value
  expect(onStage()).toBe(named)
  expect(await tap()).toBe(colourOf[named])
})
