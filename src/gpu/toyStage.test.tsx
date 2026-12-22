// @vitest-environment happy-dom
/**
 * What a toy does with what its stage hands it: a canvas that changes size, and a room that is
 * still. Both arrive from outside the toy — LabStage calls `resize()` whenever the canvas's box
 * really changes (a window dragged, a phone turned, a scrollbar arriving) and the room's `running`
 * is one switch shared by every toy — so both are easy to get wrong without anything on screen
 * saying so until somebody has lost what they made.
 *
 * ⚠️ ONLY THE EDGES ARE FAKED. The stage is a stand-in that builds the toy once on a device that
 * is not there, draws one still frame as LabStage does, and resizes when a case says so; each
 * toy's engine records what it is asked to load and draw and draws nothing. The toy, its controls,
 * its grid sums and its presets are the real ones.
 *
 * ⚠️ NO FIXTURE SITS ON A DEFAULT. Every case first moves the toy off what it opened on (another
 * box, another palette, a painted window) so that "kept" and "started again" are different answers.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Gpu, Running } from './LabStage'
import { INKS, recipe, type MarbleOp } from './marble'
import { OPS_PER_FRAME } from './marbleEngine'
import { boardFor } from './marbles'
import { delayMap, historyFor } from './mirror'
import { preset } from './sand'

/** the stage, the canvas it made and every engine call, shared with the mocks below */
const edge = vi.hoisted(() => {
  const calls: { engine: string; method: string; args: unknown[] }[] = []
  return {
    demo: null as Running | null,
    /** whether the device only has a touch screen, for the toys that offer 📱 Tilt there */
    touch: false,
    canvas: null as HTMLCanvasElement | null,
    /** the box the canvas opens in, CSS px, and its pixel ratio */
    box: { w: 600, h: 400, dpr: 1 },
    calls,
    /** an engine that answers anything and remembers it; `extra` answers for itself */
    recorder(engine: string, extra: Record<string, unknown> = {}) {
      return new Proxy(extra, {
        get(target, key) {
          if (key === 'then') return undefined
          if (typeof key === 'string' && key in target) return target[key]
          return (...args: unknown[]) => {
            calls.push({ engine, method: String(key), args })
          }
        },
      })
    },
  }
})

/** the canvas at a CSS box and pixel ratio, as LabStage's fit() leaves it */
const size = (canvas: HTMLCanvasElement, w: number, h: number, dpr: number) => {
  Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => w })
  Object.defineProperty(canvas, 'clientHeight', { configurable: true, get: () => h })
  canvas.width = Math.max(1, Math.round(w * dpr))
  canvas.height = Math.max(1, Math.round(h * dpr))
}

vi.mock('./LabStage', async () => {
  const { createElement, useEffect, useRef } = await import('react')
  return {
    LabStage: ({
      make,
      onLive,
      label,
    }: {
      make: (gpu: Gpu) => Promise<Running>
      onLive?: (live: boolean) => void
      label: string
    }) => {
      const ref = useRef<HTMLCanvasElement | null>(null)
      useEffect(() => {
        const canvas = ref.current!
        const { w, h, dpr } = edge.box
        size(canvas, w, h, dpr)
        edge.canvas = canvas
        let gone = false
        const gpu = { adapter: {}, device: {}, context: {}, format: 'bgra8unorm', canvas }
        void make(gpu as unknown as Gpu).then((demo) => {
          if (gone) return demo.destroy()
          edge.demo = demo
          demo.frame(0)
          onLive?.(true)
        })
        return () => {
          gone = true
          edge.demo?.destroy()
          edge.demo = null
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- built once, as LabStage does
      }, [])
      return createElement('canvas', { ref, 'aria-label': label })
    },
  }
})
vi.mock('./sandEngine', () => ({ createSand: async () => edge.recorder('sand') }))
vi.mock('./marblesEngine', () => ({
  createMarbles: async () => edge.recorder('marbles', { score: async () => null }),
}))
vi.mock('./marbleEngine', async (orig) => ({
  ...(await orig<typeof import('./marbleEngine')>()),
  createMarbling: async () => edge.recorder('marble'),
}))
vi.mock('../audio/synth', () => ({ noteOn: () => {}, noteOff: () => {} }))
vi.mock('./rdEngine', () => ({
  createRD: async (
    _d: unknown,
    _c: unknown,
    _f: unknown,
    _v: unknown,
    cols: number,
    rows: number,
  ) => {
    const grid = { cols, rows }
    edge.calls.push({ engine: 'rd', method: 'made', args: [grid] })
    return edge.recorder('rd', {
      grid,
      resize(c: number, r: number) {
        Object.assign(grid, { cols: c, rows: r })
        edge.calls.push({ engine: 'rd', method: 'resize', args: [c, r] })
      },
    })
  },
}))
vi.mock('./glassEngine', () => ({ createGlass: async () => edge.recorder('glass') }))
vi.mock('./slimeEngine', () => ({ createSlime: async () => edge.recorder('slime') }))
vi.mock('./clayEngine', () => ({ createClay: async () => edge.recorder('clay') }))
vi.mock('./loomEngine', () => ({ createLoom: async () => edge.recorder('loom') }))
vi.mock('./blackholeEngine', () => ({ createBlackHole: async () => edge.recorder('blackhole') }))
vi.mock('./mirrorEngine', () => ({
  createMirror: async (_d: unknown, _c: unknown, _f: unknown, size0: readonly number[]) => {
    let size = size0
    return edge.recorder('mirror', {
      get size() {
        return size
      },
      resize(next: readonly number[]) {
        size = next
        edge.calls.push({ engine: 'mirror', method: 'resize', args: [next] })
      },
    })
  },
}))
vi.mock('../ui/pointerKind', () => ({ touchOnly: () => edge.touch }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  edge.touch = false
  edge.calls.length = 0
  edge.box = { w: 600, h: 400, dpr: 1 }
})

/** the toy, built and live, with the room still unless a case says otherwise */
async function open(toy: ReactElement) {
  render(toy)
  await act(async () => {
    for (let i = 0; i < 50 && !edge.demo; i++) await new Promise((r) => setTimeout(r, 2))
  })
  expect(edge.demo).not.toBeNull()
}
/** what an engine was asked to do, in order */
const asked = (engine: string, method: string) =>
  edge.calls.filter((c) => c.engine === engine && c.method === method).map((c) => c.args)
/** the box changes as LabStage sees it: the backing store follows, resize, and a still toy redraws */
const resizeTo = (w: number, h: number, dpr = 1) =>
  act(() => {
    size(edge.canvas!, w, h, dpr)
    edge.demo!.resize?.()
    edge.demo!.frame(0)
  })

describe('a resize keeps what is on the stage', () => {
  it('Sand: a new size brings back the box that was chosen, not the one it opened on', async () => {
    const { SandDemo } = await import('./SandDemo')
    await open(<SandDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Shelves' }))
    expect(screen.getByRole('button', { name: 'Shelves' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    await resizeTo(900, 400)
    const [cells, w, h] = asked('sand', 'load').at(-1) as [Uint32Array, number, number]
    /* a wider box, so a new grid: three CSS px a cell, in 2×2 blocks */
    expect([w, h]).toEqual([300, 132])
    const same = (a: Uint32Array, b: Uint32Array) => a.every((x, i) => x === b[i])
    expect(same(preset('shelves', w, h, 1), preset('hourglass', w, h, 1))).toBe(false)
    expect(same(cells, preset('shelves', w, h, 1))).toBe(true)
  })

  it('Sand: a size that leaves the grid as it was leaves the sand where it was', async () => {
    const { SandDemo } = await import('./SandDemo')
    await open(<SandDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Empty box' }))
    const loads = asked('sand', 'load').length
    /* one CSS px wider, and the same box on a denser screen: neither changes a 3 px cell */
    await resizeTo(601, 400)
    await resizeTo(601, 400, 2)
    expect(asked('sand', 'load').length).toBe(loads)
  })

  it('Marbles: a size that keeps the board keeps the game', async () => {
    const { MarblesDemo } = await import('./MarblesDemo')
    edge.box = { w: 1000, h: 560, dpr: 1 }
    await open(<MarblesDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    /* the board is cut from the box's shape, so two px wider is the same board */
    expect(boardFor(1002, 560)).toEqual(boardFor(1000, 560))
    const loads = asked('marbles', 'load').length
    const pours = asked('marbles', 'pour').length
    await resizeTo(1002, 560)
    await resizeTo(1002, 560, 1.5)
    expect(asked('marbles', 'load').length).toBe(loads)
    expect(asked('marbles', 'pour').length).toBe(pours)
    /* a box of another shape is another board: the walls cannot stay where they were */
    expect(boardFor(985, 560)).not.toEqual(boardFor(1002, 560))
    await resizeTo(985, 560)
    expect(asked('marbles', 'load').length).toBe(loads + 1)
    expect(asked('marbles', 'load').at(-1)![0]).toEqual(boardFor(985, 560))
  })

  it('Growth: a new shape is drawn in square cells, not the old grid squeezed into it', async () => {
    const { GrowthDemo } = await import('./GrowthDemo')
    edge.box = { w: 1000, h: 560, dpr: 1 }
    await open(<GrowthDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    /* a cell's width over its height, on screen: the draw spreads the engine's grid over whatever
       the canvas is, so that is the box's width a column against its height a row */
    const [grid] = asked('rd', 'made')[0] as [{ cols: number; rows: number }]
    const squareness = () =>
      edge.canvas!.clientWidth / grid.cols / (edge.canvas!.clientHeight / grid.rows)
    /* the verifier's window, 1100 to 800 wide: the stage went from 988 to 698 */
    await resizeTo(698, 560)
    expect(squareness()).toBeGreaterThan(0.98)
    expect(squareness()).toBeLessThan(1.02)
    await resizeTo(390, 241)
    expect(squareness()).toBeGreaterThan(0.98)
    expect(squareness()).toBeLessThan(1.02)
    /* a box folded away to nothing is not a shape: a 16-cell grid would keep almost none of it */
    const resizes = asked('rd', 'resize').length
    await resizeTo(0, 0)
    await resizeTo(390, 0)
    expect(asked('rd', 'resize').length).toBe(resizes)
    expect([grid.cols, grid.rows]).toEqual([156, 96])
  })

  it('Marbling: a box folded away to nothing leaves the sheet as it was', async () => {
    const { MarbleDemo } = await import('./MarbleDemo')
    await open(<MarbleDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    await resizeTo(640, 400)
    expect(asked('marble', 'resize')).toHaveLength(1)
    /* the engine carries a sheet into the new size, so a one-pixel tray would keep one pixel of it */
    await resizeTo(0, 0)
    expect(asked('marble', 'resize')).toHaveLength(1)
  })

  /* ⚠️ THESE THREE KEEP THE WORK ONLY WHILE THE GRID IS THE SAME. A grid of another size still
     starts again, as before: carrying a grid into one of another size is its own piece of work */
  it('Stained glass: a size that keeps the grid keeps the window', async () => {
    const { GlassDemo } = await import('./GlassDemo')
    await open(<GlassDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    /* N: an empty window, so the rose it opens on is not what a reload would look like */
    fireEvent.keyDown(screen.getByLabelText('Stained glass'), { key: 'n' })
    const [grid, lead] = asked('glass', 'load').at(-1) as [number[], Uint8Array]
    expect(lead.every((cell) => cell === 0)).toBe(true)
    const loads = asked('glass', 'load').length
    /* a pixel narrower and a denser screen: the same 320 cells across, the same rows down */
    await resizeTo(599, 400)
    await resizeTo(599, 400, 1.5)
    expect(asked('glass', 'load').length).toBe(loads)
    await resizeTo(900, 400)
    expect(asked('glass', 'load').length).toBe(loads + 1)
    expect(asked('glass', 'load').at(-1)![0]).not.toEqual(grid)
  })

  it('Mirror: a size that keeps the history keeps the painted time and the past', async () => {
    const { MirrorDemo } = await import('./MirrorDemo')
    await open(<MirrorDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ripple' }))
    const delays = asked('mirror', 'setDelay').length
    const fills = asked('mirror', 'fill').length
    /* the history is shaped by the box's aspect alone: a pixel wider, or twice the pixels, is it */
    await resizeTo(601, 400)
    await resizeTo(601, 400, 2)
    expect(asked('mirror', 'setDelay').length).toBe(delays)
    expect(asked('mirror', 'fill').length).toBe(fills)
    expect(asked('mirror', 'resize')).toEqual([])
    /* a new shape starts the past again, from the map that was chosen */
    await resizeTo(900, 400)
    const shape = historyFor(900 / 400)
    expect(asked('mirror', 'resize')).toEqual([[shape]])
    expect(asked('mirror', 'setDelay').at(-1)![0]).toEqual(delayMap('ripple', ...shape))
  })

  it('Slime: a size that keeps the grid keeps the grown network', async () => {
    const { SlimeDemo } = await import('./SlimeDemo')
    await open(<SlimeDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Maze' }))
    const loads = asked('slime', 'load').length
    /* two CSS px a cell: a pixel narrower rounds to the same grid, and so does a denser screen */
    await resizeTo(599, 400)
    await resizeTo(599, 400, 2)
    expect(asked('slime', 'load').length).toBe(loads)
    await resizeTo(900, 400)
    expect(asked('slime', 'load').length).toBe(loads + 1)
    expect(asked('slime', 'load').at(-1)!.slice(2)).toEqual([450, 200])
  })
})

describe('a still room stays still until somebody asks', () => {
  /* GpuLab: STILL UNTIL ASKED under reduced motion, and `running` is one switch for the room, so a
     toy that sets it from its own start moves every toy opened after it as well */
  it('Marble: opening the tray in a still room leaves the room still, on the finished sheet', async () => {
    const { MarbleDemo } = await import('./MarbleDemo')
    const setRunning = vi.fn()
    edge.box = { w: 700, h: 400, dpr: 1 }
    await open(<MarbleDemo running={false} setRunning={setRunning} onAdapter={() => {}} />)
    expect(setRunning).not.toHaveBeenCalled()
    /* nothing will play it, so the still tray is the recipe already laid down, for this tray's
       shape, and in batches the engine can take */
    const frames = asked('marble', 'frame').map(([ops]) => ops as MarbleOp[])
    expect(frames.every((ops) => ops.length <= OPS_PER_FRAME)).toBe(true)
    expect(frames.flat()).toEqual(recipe(700 / 400, INKS.ebru.inks).map((step) => step.o))
    /* and a held drop only grows while the room moves, so the still tray does not promise it */
    expect(screen.getByText(/Tap to float a drop/).textContent).not.toMatch(/spreading/)
  })

  it('Marble: ✨ Marble is somebody asking, so it plays', async () => {
    const { MarbleDemo } = await import('./MarbleDemo')
    const setRunning = vi.fn()
    await open(<MarbleDemo running={false} setRunning={setRunning} onAdapter={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '✨ Marble' }))
    expect(setRunning).toHaveBeenCalledWith(true)
  })

  it('Marble: in a moving room it plays the recipe as it always has', async () => {
    const { MarbleDemo } = await import('./MarbleDemo')
    const setRunning = vi.fn()
    await open(<MarbleDemo running={true} setRunning={setRunning} onAdapter={() => {}} />)
    /* a step at a time, each when it is due: the first frame has only what is due at once */
    const steps = recipe(600 / 400, INKS.ebru.inks)
    const applied = () => asked('marble', 'frame').flatMap(([ops]) => ops as MarbleOp[])
    expect(applied()).toEqual(steps.filter((s) => s.t <= 0).map((s) => s.o))
    act(() => edge.demo!.frame(0.5))
    expect(applied()).toEqual(steps.filter((s) => s.t <= 0.5).map((s) => s.o))
    expect(applied().length).toBeLessThan(steps.length)
    expect(setRunning).not.toHaveBeenCalled()
  })
})

describe('a still room draws the change that was asked for', () => {
  /* still, nothing draws but the toy's own redraw — and a redraw made in the same breath as the
     setState that asked for it reads the ref the NEXT render refreshes, so the picture showed the
     choice before last: the verifier clicked Moss and saw Neon, Neon and saw Moss */
  const drawn = (engine: string) => asked(engine, 'frame').at(-1)![0] as Record<string, unknown>
  const key = (label: string, k: string) =>
    fireEvent.keyDown(screen.getByLabelText(label), { key: k })
  const DEG = Math.PI / 180

  it('Slime: the colour chosen is the colour drawn', async () => {
    const { SlimeDemo } = await import('./SlimeDemo')
    await open(<SlimeDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    expect(drawn('slime').palette).toBe('gold')
    fireEvent.click(screen.getByRole('button', { name: 'Neon' }))
    expect(drawn('slime').palette).toBe('neon')
    fireEvent.click(screen.getByRole('button', { name: 'Moss' }))
    expect(drawn('slime').palette).toBe('moss')
  })

  it('Clay: the glaze chosen is the glaze drawn, by button and by key', async () => {
    const { ClayDemo } = await import('./ClayDemo')
    await open(<ClayDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    expect(drawn('clay').glaze).toBe('terracotta')
    fireEvent.click(screen.getByRole('button', { name: 'Porcelain' }))
    expect(drawn('clay').glaze).toBe('porcelain')
    key('Clay', '3')
    expect(drawn('clay').glaze).toBe('jade')
  })

  it('Mirror: 🎨 Show time shows what it says, by button and by key', async () => {
    const { MirrorDemo } = await import('./MirrorDemo')
    await open(<MirrorDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    expect(drawn('mirror').tint).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '🎨 Show time' }))
    expect(drawn('mirror').tint).toBe(true)
    key('Mirror', 't')
    expect(drawn('mirror').tint).toBe(false)
  })

  it('Loom: the thread size and the floats asked for are the ones drawn', async () => {
    const { LoomDemo } = await import('./LoomDemo')
    await open(<LoomDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    /* one canvas pixel a CSS pixel here, so a cell is exactly the Size slider's value */
    expect(drawn('loom').cell).toBe(11)
    const [, sizeSlider] = document.querySelectorAll<HTMLInputElement>('input[type=range]')
    fireEvent.change(sizeSlider, { target: { value: '15' } })
    expect(drawn('loom').cell).toBe(15)
    key('Loom', '-')
    expect(drawn('loom').cell).toBe(14)
    expect(drawn('loom').floats).toBe(0)
    key('Loom', 'f')
    expect(drawn('loom').floats).toBe(3)
    fireEvent.click(screen.getByRole('button', { name: '🔍 Long floats' }))
    expect(drawn('loom').floats).toBe(0)
  })

  it('Black hole: the sky, the disk and the view chosen are the ones drawn', async () => {
    const { BlackHoleDemo } = await import('./BlackHoleDemo')
    await open(<BlackHoleDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    expect(drawn('blackhole')).toMatchObject({ sky: 'stars', disk: true })
    fireEvent.click(screen.getByRole('button', { name: 'Grid' }))
    expect(drawn('blackhole').sky).toBe('grid')
    fireEvent.click(screen.getByRole('button', { name: '💫 Disk' }))
    expect(drawn('blackhole').disk).toBe(false)
    fireEvent.change(document.querySelector('input[type=range]')!, { target: { value: '40' } })
    expect(drawn('blackhole').tilt).toBeCloseTo(40 * DEG)
    key('Black hole', 'ArrowUp')
    expect(drawn('blackhole').tilt).toBeCloseTo(45 * DEG)
  })

  it('Black hole: the phone held still is the view drawn', async () => {
    edge.touch = true
    vi.stubGlobal('DeviceOrientationEvent', class extends Event {})
    const { BlackHoleDemo } = await import('./BlackHoleDemo')
    await open(<BlackHoleDemo running={false} setRunning={() => {}} onAdapter={() => {}} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '📱 Tilt' })))
    const tip = (beta: number, gamma = 0) =>
      act(() => {
        window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta, gamma }))
      })
    /* the first reading is where it was held; twenty degrees further back looks twenty further down */
    await tip(30)
    await tip(50)
    expect(drawn('blackhole').tilt).toBeCloseTo((8 + 20) * DEG)
    /* and turned sideways without tipping, the disk rolls: 0.6° of roll a degree */
    await tip(50, 10)
    expect(drawn('blackhole')).toMatchObject({ tilt: expect.closeTo(28 * DEG) })
    expect(drawn('blackhole').roll).toBeCloseTo(6 * DEG)
  })
})
