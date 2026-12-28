// @vitest-environment happy-dom
/**
 * The Lenia room, with the REAL LabStage over a fake GPU and the engine stood in by a recorder:
 * what a visitor presses, and what the engine is asked for because of it. The engine's own
 * behaviour is leniaEngine.test.ts; the GPU's arithmetic is checked in a browser (§82).
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import labCss from './lab.css?raw'
import {
  BRUSHES,
  BRUSH_SIZE,
  CELL,
  PALETTES,
  SPECIES,
  SPECIES_IDS,
  SPEED,
  type Dab,
  type Species,
} from './lenia'
import { LeniaDemo } from './LeniaDemo'
import type { LeniaInput } from './leniaEngine'

type Stub = {
  first: Species
  /** the field it was asked to make, in cells */
  cols: number
  rows: number
  painted: Dab[][]
  scatters: Species[]
  clears: number
  steps: number
  /** every frame asked for, with a copy of what it was handed */
  frames: { running: boolean; input: LeniaInput }[]
  /** the order things were asked for, so a draw can be seen to come after what it shows */
  log: string[]
  destroyed: boolean
}
const engines = vi.hoisted(() => [] as Stub[])
/** when set, the stub's GPU is behind: every other running frame is skipped, as the engine does */
const behind = vi.hoisted(() => ({ on: false }))
const GRID = { cols: 100, rows: 80 }

vi.mock('./leniaEngine', () => ({
  createLenia: async (...args: unknown[]) => {
    const s: Stub = {
      first: args[6] as Species,
      cols: args[4] as number,
      rows: args[5] as number,
      painted: [],
      scatters: [],
      clears: 0,
      steps: 0,
      frames: [],
      log: [],
      destroyed: false,
    }
    engines.push(s)
    return {
      grid: GRID,
      paint: (d: Dab[]) => (s.painted.push([...d]), s.log.push('paint')),
      scatter: (sp: Species) => (s.scatters.push(sp), s.log.push('scatter')),
      clear: () => (s.clears++, s.log.push('clear')),
      stepOnce: () => (s.steps++, s.log.push('step')),
      frame: (running: boolean, input: LeniaInput) => {
        s.frames.push({ running, input: { ...input } })
        s.log.push(running ? 'frame+' : 'frame')
        return !(behind.on && running && s.frames.length % 2 === 0)
      },
      destroy: () => (s.destroyed = true),
    }
  },
}))

/** What LabStage asks of a browser with WebGPU, and nothing more. */
function fakeGpu() {
  const device = Object.assign(new EventTarget(), {
    lost: new Promise<never>(() => {}),
    destroy() {},
  })
  const adapter = { requestDevice: async () => device }
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { requestAdapter: async () => adapter, getPreferredCanvasFormat: () => 'rgba8unorm' },
  })
  const plain = HTMLCanvasElement.prototype.getContext
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string,
    ...rest: unknown[]
  ) {
    if (kind === 'webgpu') return { configure() {}, unconfigure() {} }
    return (plain as (...a: unknown[]) => unknown).call(this, kind, ...rest)
  } as typeof plain)
  return device
}

function Room({ start = false }: { start?: boolean }) {
  const [running, setRunning] = useState(start)
  return <LeniaDemo running={running} setRunning={setRunning} onAdapter={() => {}} />
}

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const pressed = (group: string) =>
  Array.from(
    screen.getByRole('group', { name: group }).querySelectorAll('[aria-pressed="true"]'),
    (b) => b.textContent,
  )
const status = () => document.querySelector('[aria-live="polite"]')?.textContent
const canvas = () => document.querySelector('canvas')!

let device: EventTarget | null = null

async function open(start = false) {
  device = fakeGpu()
  render(<Room start={start} />)
  // the controls, not the veil lifting: they come a render later, when LabStage reports live
  await waitFor(() => expect(document.querySelector('.lab-controls')).not.toBeNull())
  return engines.at(-1)!
}

beforeEach(() => {
  engines.length = 0
  behind.on = false
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (navigator as { gpu?: unknown }).gpu
})

describe('the Lenia room', () => {
  it('with no WebGPU, says so and offers no control that would have nothing to work', async () => {
    delete (navigator as { gpu?: unknown }).gpu
    render(<Room start />)
    await waitFor(() =>
      expect(document.querySelector('.lab-veil')?.textContent).toMatch(/does not offer WebGPU/),
    )
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.queryAllByRole('slider')).toEqual([])
    expect(engines).toEqual([])
  })

  it('makes its field from the canvas’s CSS pixels, not its backing store', async () => {
    // a 320 px phone's 272 px room, on a 2× screen: the backing store is twice the box each way
    const box = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
    const size = { clientWidth: 272, clientHeight: 400 }
    for (const [k, v] of Object.entries(size))
      Object.defineProperty(HTMLCanvasElement.prototype, k, { configurable: true, get: () => v })
    try {
      const e = await open()
      expect([canvas().width, canvas().height]).toEqual([544, 800])
      // a cell every CELL px of what the visitor sees, so a creature is the same size on any screen
      expect([e.cols, e.rows]).toEqual([Math.floor(272 / CELL), Math.floor(400 / CELL)])
    } finally {
      for (const k of Object.keys(size))
        delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)[k]
      if (box) Object.defineProperty(window, 'devicePixelRatio', box)
      else delete (window as { devicePixelRatio?: number }).devicePixelRatio
    }
  })

  it('opens on Drifters, with seeds already planted for them', async () => {
    const e = await open()
    expect(e.first).toBe(SPECIES.drifters)
    expect(pressed('Species')).toEqual(['Drifters'])
    expect(e.frames.at(-1)!.input.species).toBe(SPECIES.drifters)
  })

  it('offers Step only while paused, and one press steps exactly once and shows it', async () => {
    const e = await open(true)
    expect((button('Step') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(button(/Pause/))
    expect((button('Step') as HTMLButtonElement).disabled).toBe(false)
    e.log.length = 0
    fireEvent.click(button('Step'))
    expect(e.steps).toBe(1)
    // the owed step is put to a paused frame, which is the only thing that would run it
    expect(e.log).toEqual(['step', 'frame'])
    fireEvent.click(button('Step'))
    expect(e.steps).toBe(2)
    fireEvent.click(button(/Run/))
    expect((button('Step') as HTMLButtonElement).disabled).toBe(true)
  })

  it('Scatter plants seeds for the species on show, Clear empties the field, and both draw', async () => {
    const e = await open()
    fireEvent.click(button('Cogs'))
    e.log.length = 0
    fireEvent.click(button(/Scatter/))
    expect(e.scatters.at(-1)).toBe(SPECIES.cogs)
    expect(status()).toMatch(/Cogs/)
    fireEvent.click(button('Clear'))
    expect(e.clears).toBe(1)
    expect(e.log).toEqual(['scatter', 'frame', 'clear', 'frame'])
    expect(status()).toMatch(/empty/)
  })

  it('presses one species at a time, scatters seeds for it, runs it, and says what it does', async () => {
    const e = await open()
    // it opens on the first, so the first is picked last, coming back to it
    for (const id of [...SPECIES_IDS.slice(1), SPECIES_IDS[0]]) {
      fireEvent.click(button(SPECIES[id].name))
      expect(pressed('Species')).toEqual([SPECIES[id].name])
      expect(e.scatters.at(-1)).toBe(SPECIES[id])
      expect(e.frames.at(-1)!.input.species).toBe(SPECIES[id])
      // and says the field went with it: painting is gone, and nothing else would say so
      expect(status()).toBe(
        `${SPECIES[id].name}: the field is wiped and fresh seeds scattered. ${SPECIES[id].says}`,
      )
    }
    expect(document.querySelector('.lab-hint')!.textContent).toMatch(
      /Picking another species starts the field afresh\./,
    )
  })

  it('leaves the field alone when the species already chosen is pressed again', async () => {
    // an already-pressed button reads as a toggle that is on; it must not wipe a painting
    const e = await open()
    fireEvent.click(button('Cogs'))
    const [scattered, framed] = [e.scatters.length, e.frames.length]
    const said = status()
    fireEvent.click(button('Cogs'))
    fireEvent.keyDown(document.querySelector('.lab-keys')!, {
      key: String(SPECIES_IDS.indexOf('cogs') + 1),
    })
    expect([e.scatters.length, e.frames.length, status()]).toEqual([scattered, framed, said])
    expect(pressed('Species')).toEqual(['Cogs'])
  })

  it('takes no key and no stroke once the veil is up: what is behind it is not to be fed', async () => {
    const e = await open()
    const room = document.querySelector('.lab-keys')!
    act(() => {
      device!.dispatchEvent(
        Object.assign(new Event('uncapturederror'), { error: { message: 'a shader broke' } }),
      )
    })
    await waitFor(() =>
      expect(document.querySelector('.lab-veil')?.textContent).toMatch(/a shader broke/),
    )
    const before = JSON.stringify([e.steps, e.scatters.length, e.clears, e.painted, e.frames])
    // two Spaces: a run and a pause, and a pause draws the field where it stands
    for (const key of ['n', 'ArrowRight', 'r', 'c', '2', 'p', 'b', ' ', ' ']) {
      // … and each is still the room's to claim, or the site's own arrow keys would walk the
      // page out from under the veil (App.tsx steps aside only for a key already answered)
      expect(fireEvent.keyDown(room, { key })).toBe(false)
    }
    expect(status()).toBe('')
    fireEvent.pointerDown(canvas(), { pointerId: 1, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(canvas(), { pointerId: 1, clientX: 40, clientY: 30 })
    expect(JSON.stringify([e.steps, e.scatters.length, e.clears, e.painted, e.frames])).toBe(before)
  })

  it('presses one palette at a time, hands the engine its number, and names it', async () => {
    const e = await open()
    expect(pressed('Colour')).toEqual([PALETTES[0].name])
    fireEvent.click(button(PALETTES[2].name))
    expect(pressed('Colour')).toEqual([PALETTES[2].name])
    expect(e.frames.at(-1)!.input.palette).toBe(2)
    expect(status()).toBe(`Colours: ${PALETTES[2].name}.`)
  })

  it('paints the brush chosen, at the size chosen, where the pointer is, along a drag', async () => {
    const e = await open()
    vi.spyOn(canvas(), 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 20,
      width: 300,
      height: 400,
    } as DOMRect)
    fireEvent.click(button(BRUSHES.erase.name))
    expect(pressed('Brush')).toEqual([BRUSHES.erase.name])
    const size = screen.getByRole('slider', { name: /Brush size/ })
    fireEvent.change(size, { target: { value: '30' } })

    // 150 of 300 px across a 100-cell field is cell 50; 100 of 400 down an 80-cell one is 20
    fireEvent.pointerDown(canvas(), { pointerId: 1, clientX: 160, clientY: 120 })
    expect(e.painted.at(-1)).toEqual([
      { x: 50, y: 20, r: 30, kind: 'erase', seed: expect.any(Number) },
    ])
    // a still field is drawn after the dab, or the dab would not show
    expect(e.log.at(-1)).toBe('frame')

    /* A dab is solid out to half its radius. At most 0.4 r apart, the stroke's solid middle is
       never narrower than nine tenths of one dab's (√(1 − 0.4²)), so a drag reads as one even
       line. Lengths that are no whole number of any spacing, so a loose one cannot hide. */
    let x = 50
    for (const to of [87, 56, 1]) {
      fireEvent.pointerMove(canvas(), { pointerId: 1, clientX: 10 + to * 3, clientY: 120 })
      const line = e.painted.at(-1)!
      expect(line.length).toBeGreaterThan(1)
      expect(line.at(-1)!.x).toBeCloseTo(to, 9)
      for (const d of line) {
        expect(d).toMatchObject({ y: 20, r: 30, kind: 'erase' })
        expect(Math.abs(d.x - x)).toBeLessThanOrEqual(0.4 * 30)
        x = d.x
      }
    }

    fireEvent.pointerUp(canvas(), { pointerId: 1 })
    const strokes = e.painted.length
    fireEvent.pointerMove(canvas(), { pointerId: 1, clientX: 100, clientY: 100 })
    expect(e.painted.length).toBe(strokes)
  })

  it('gives every seed dab its own noise', async () => {
    const e = await open()
    vi.spyOn(canvas(), 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 80,
    } as DOMRect)
    fireEvent.pointerDown(canvas(), { pointerId: 1, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(canvas(), { pointerId: 1, clientX: 90, clientY: 70 })
    const dabs = e.painted.flat()
    expect(dabs.every((d) => d.kind === 'seed' && d.r === BRUSH_SIZE.first)).toBe(true)
    expect(new Set(dabs.map((d) => d.seed)).size).toBe(dabs.length)
  })

  it('takes two fingers at once as two strokes', async () => {
    const e = await open()
    vi.spyOn(canvas(), 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 80,
    } as DOMRect)
    fireEvent.pointerDown(canvas(), { pointerId: 1, clientX: 10, clientY: 10 })
    fireEvent.pointerDown(canvas(), { pointerId: 2, clientX: 90, clientY: 70 })
    fireEvent.pointerMove(canvas(), { pointerId: 2, clientX: 90, clientY: 60 })
    // each finger's stroke runs from where IT was, not from the other finger
    expect(e.painted.at(-1)!.at(-1)).toMatchObject({ x: 90, y: 60 })
    expect(e.painted.at(-1)!.every((d) => d.x === 90)).toBe(true)
    fireEvent.pointerMove(canvas(), { pointerId: 1, clientX: 10, clientY: 30 })
    expect(e.painted.at(-1)!.at(-1)).toMatchObject({ x: 10, y: 30 })
    expect(e.painted.at(-1)!.every((d) => d.x === 10)).toBe(true)
    // and lifting one leaves the other painting
    fireEvent.pointerUp(canvas(), { pointerId: 1 })
    fireEvent.pointerMove(canvas(), { pointerId: 2, clientX: 80, clientY: 60 })
    expect(e.painted.at(-1)!.at(-1)).toMatchObject({ x: 80, y: 60 })
  })

  it('hands the engine the speed chosen, as steps a frame', async () => {
    const e = await open(true)
    const speed = screen.getByRole('slider', { name: /Speed/ })
    expect(speed).toMatchObject({ min: String(SPEED.min), max: String(SPEED.max) })
    fireEvent.change(speed, { target: { value: '5' } })
    act(() => vi.advanceTimersByTime(50))
    expect(e.frames.at(-1)!.input.steps).toBe(5)
  })

  it('takes keys from the room, and never a key meant for a control inside it', async () => {
    const e = await open(true)
    const room = document.querySelector('.lab-keys')!
    // Step is for a paused field: running, N and → do nothing (§82f)
    fireEvent.keyDown(room, { key: 'n' })
    fireEvent.keyDown(room, { key: 'ArrowRight' })
    expect(e.steps).toBe(0)
    fireEvent.keyDown(room, { key: ' ' })
    expect(button(/Run/)).toBeTruthy()
    // Space on a button is the button's: the room must not also toggle
    fireEvent.keyDown(button('Clear'), { key: ' ' })
    expect(button(/Run/)).toBeTruthy()
    fireEvent.keyDown(button('Clear'), { key: '3' })
    expect(pressed('Species')).toEqual(['Drifters'])

    fireEvent.keyDown(room, { key: '3' })
    expect(pressed('Species')).toEqual([SPECIES[SPECIES_IDS[2]].name])
    fireEvent.keyDown(room, { key: 'b' })
    expect(pressed('Brush')).toEqual([BRUSHES.disc.name])
    fireEvent.keyDown(room, { key: 'p' })
    expect(pressed('Colour')).toEqual([PALETTES[1].name])
    fireEvent.keyDown(room, { key: 'n' })
    expect(e.steps).toBe(1)
    fireEvent.keyDown(room, { key: 'c' })
    expect(e.clears).toBe(1)
    const scattered = e.scatters.length
    fireEvent.keyDown(room, { key: 'r' })
    expect(e.scatters.length).toBe(scattered + 1)
    // a fifth species is not there to pick
    fireEvent.keyDown(room, { key: '5' })
    expect(pressed('Species')).toEqual([SPECIES[SPECIES_IDS[2]].name])
  })

  it('names its keys where there is a keyboard, and not on a touch screen', async () => {
    await open()
    const hint = () => document.querySelector('.lab-hint')!.textContent
    expect(hint()).toMatch(/Keys, once it has focus/)
    cleanup()
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (q: string) =>
        // a list that can be listened to, since the stage watches the screen's density with one
        Object.assign(new EventTarget(), {
          matches: /pointer: coarse/.test(q),
          media: q,
        }) as MediaQueryList,
    )
    await open()
    expect(hint()).not.toMatch(/Keys/)
  })

  it('counts in its fps the frames that reached the GPU, not the loop’s ticks', async () => {
    // the clock the loop is stamped with and the one it measures by must be the same fake one
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    const fps = async () => {
      await open(true)
      act(() => vi.advanceTimersByTime(1200))
      const n = Number(/\d+/.exec(document.querySelector('.lab-fps')!.textContent!)![0])
      cleanup()
      return n
    }
    const all = await fps()
    behind.on = true
    const half = await fps()
    // a loop at the display's rate, and a GPU that took every other frame of it
    expect(all).toBeGreaterThan(50)
    expect(half / all).toBeCloseTo(0.5, 1)
  })

  it('lets go of its engine when it leaves', async () => {
    const e = await open()
    cleanup()
    expect(e.destroyed).toBe(true)
  })
})

/* ------------------------------------------------------------------------------ 320 px -- */

/**
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT (fit320.test.tsx says why at length), so this asks what the layout
 * is made FROM, against a 320 px phone's shape: 272 px of room and a 24 px fingertip. The boxes
 * themselves were measured in a browser at 320 and 375 (docs/OPEN-DECISIONS.md §82).
 */
describe('the Lenia room on a 320 px phone', () => {
  const ROOM = 272
  const FINGER = 24
  const px = (v: string) => (v.endsWith('rem') ? parseFloat(v) * 16 : parseFloat(v) || 0)

  it('wraps every row, holds every control to a fingertip, and asks for no width', async () => {
    const sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent = labCss.replace(/\s+/g, ' ')
    ;(window as unknown as { happyDOM: { setViewport(v: object): void } }).happyDOM.setViewport({
      width: 320,
      height: 812,
    })
    await open()
    const controls = document.querySelector('.lab-controls')!
    expect(getComputedStyle(controls).flexWrap).toBe('wrap')
    for (const g of document.querySelectorAll('.lab-controls .lab-group'))
      expect(getComputedStyle(g).flexWrap).toBe('wrap')
    for (const b of controls.querySelectorAll('button'))
      expect(px(getComputedStyle(b).minHeight)).toBeGreaterThanOrEqual(FINGER)
    for (const r of controls.querySelectorAll('input[type="range"]'))
      expect(px(getComputedStyle(r).minHeight)).toBeGreaterThanOrEqual(FINGER)
    for (const f of controls.querySelectorAll('.lab-flow'))
      expect(px(getComputedStyle(f).minWidth)).toBeLessThanOrEqual(ROOM)
    // nothing in the room sets a width of its own that the stylesheet does not know about
    expect(document.querySelectorAll('.lab-keys [style]').length).toBe(0)
    sheet.remove()
  })
})
