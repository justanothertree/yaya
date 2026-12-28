// @vitest-environment happy-dom
/**
 * Colour sight after a lost device and Try again: does the stage show the picture the room says it
 * is showing? The picture menu, the stage's label and a tap's colour are all the room's word for
 * it, and Try again builds the GPU side from scratch while all three stay where they were.
 *
 * ⚠️ WHAT THE STAGE SHOWS IS READ FROM THE BYTES, never from the toy's state. Every picture here
 * is a solid colour of its own — the test card, the garden, another picture and your own photo
 * each have a marker byte — so the engine records which picture's bytes reached the GPU last, and
 * a tap's colour names which picture's bytes it read. None of the markers is a colour the toy
 * starts with (#d62728 and #2ca02c), so a pick that never happened cannot pass for one.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { stage } from './__fixtures__/toyStageHandle'
import { VisionDemo } from './VisionDemo'

vi.mock('./LabStage', () => import('./__fixtures__/toyStage'))

const t = vi.hoisted(() => {
  /** each picture's marker byte, and the colour a tap on it should name */
  const MARK = { chart: 0x11, garden: 0x33, other: 0x44, own: 0x55 } as const
  const name = (byte: number) => Object.entries(MARK).find(([, m]) => m === byte)?.[0] ?? '?'
  return { MARK, name, engines: [] as string[][] }
})

vi.mock('./visionEngine', () => ({
  createVision: async () => {
    const shown: string[] = []
    t.engines.push(shown)
    return {
      paint: async (id: string, w: number, h: number) => {
        shown.push(id)
        return new Uint8Array(w * h * 4).fill(id === 'garden' ? t.MARK.garden : t.MARK.other)
      },
      photo: (px: Uint8ClampedArray, w: number, h: number) => {
        /* a solid picture: every byte its marker, or it is not a picture this test made */
        shown.push(px.length === w * h * 4 && px.every((b) => b === px[0]) ? t.name(px[0]) : '?')
      },
      frame: () => {},
      size: () => [1, 1],
      destroy: () => {},
    }
  },
}))

beforeAll(() => {
  const g = globalThis as Record<string, unknown>
  /* happy-dom has no OffscreenCanvas: the test card is 960 wide, a photo is anything else */
  g.OffscreenCanvas = class {
    width: number
    height: number
    constructor(width: number, height: number) {
      this.width = width
      this.height = height
    }
    getContext() {
      const { width: w, height: h } = this
      const fill = w === 960 ? t.MARK.chart : t.MARK.own
      return new Proxy(
        {},
        {
          get: (_t, k) =>
            k === 'getImageData'
              ? () => ({ data: new Uint8ClampedArray(w * h * 4).fill(fill) })
              : () => {},
          set: () => true,
        },
      )
    }
  }
  g.createImageBitmap = async () => ({ width: 800, height: 600, close: () => {} })
})
beforeEach(() => {
  t.engines.length = 0
  localStorage.clear()
})
afterEach(cleanup)

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)))
const picture = () => screen.getByRole('combobox') as HTMLSelectElement
const label = () => screen.getByRole('img').getAttribute('aria-label') ?? ''
/** the picture whose bytes reached the GPU last, on the device built most recently */
const onStage = () => t.engines.at(-1)?.at(-1)
/** a tap in the middle of the stage, which is on the picture whatever its shape */
const tap = async () => {
  const c = screen.getByRole('img') as HTMLCanvasElement
  c.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 400 }) as DOMRect
  fireEvent.pointerDown(c, { clientX: 300, clientY: 200, pointerId: 1 })
  await settle()
}
const tryAgain = async () => {
  await act(() => stage.remake())
  await settle()
}
const open = async () => {
  render(<VisionDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
  await screen.findByRole('combobox')
  expect(onStage()).toBe('chart')
}

it('the garden, then Try again: the garden is what is on the stage, and what a tap picks', async () => {
  await open()
  await act(async () => {
    fireEvent.change(picture(), { target: { value: 'garden' } })
  })
  await settle()
  expect(onStage()).toBe('garden')
  await tryAgain()
  expect(t.engines).toHaveLength(2)
  expect(picture().value).toBe('garden')
  expect(label()).toMatch(/^Flower garden:/)
  expect(onStage()).toBe('garden')
  await tap()
  expect(label()).toContain('#333333')
})

it('your own picture, then Try again: your picture is still the one on the stage', async () => {
  await open()
  const file = document.querySelector('input[type="file"]') as HTMLInputElement
  Object.defineProperty(file, 'files', {
    value: [new File(['x'], 'me.png', { type: 'image/png' })],
  })
  await act(async () => {
    fireEvent.change(file)
  })
  await settle()
  expect(onStage()).toBe('own')
  expect(label()).toMatch(/^Your picture:/)
  await tryAgain()
  expect(label()).toMatch(/^Your picture:/)
  expect(onStage()).toBe('own')
  await tap()
  expect(label()).toContain('#555555')
})

it('the test card, then Try again: the test card', async () => {
  await open()
  await tryAgain()
  expect(picture().value).toBe('chart')
  expect(onStage()).toBe('chart')
  await tap()
  expect(label()).toContain('#111111')
})
