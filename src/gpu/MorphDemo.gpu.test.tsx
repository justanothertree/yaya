// @vitest-environment happy-dom
/**
 * The Morph with a GPU — or as much of one as LabStage asks for. MorphDemo.test.tsx is the visitor
 * with no WebGPU; this is the other one, and the only place the morph's own drawing is reached:
 * the REAL LabStage runs here, its phases, its veil and its loop, over a device that is an
 * EventTarget. Only the engine is a stand-in, because it is the thing being counted.
 *
 * ⚠️ THE STAND-IN DRAWS ON THE REAL ENGINE'S RULE, in its words (morphEngine.ts): `show` makes the
 * next frame due only if t or the style moved, `setPair` always does, and `frame` draws only if
 * one is due. Counting `frame()` calls instead would count LabStage's own loop asking sixty times a
 * second, which draws nothing and is not what the veil is about.
 */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LabStage } from './LabStage'
import { MorphDemo } from './MorphDemo'

type Stub = { draws: number; frame(): void }
const engines = vi.hoisted(() => [] as Stub[])

vi.mock('./morphEngine', () => ({
  createMorph: async () => {
    let due = false
    let shown: [number, string] | null = null
    const e = {
      draws: 0,
      setPair() {
        due = true
      },
      show(t: number, style: string) {
        if (shown && shown[0] === t && shown[1] === style) return
        shown = [t, style]
        due = true
      },
      frame() {
        if (!due) return
        due = false
        e.draws++
      },
      resize() {
        due = true
      },
      destroy() {},
    }
    engines.push(e)
    return e
  },
}))

/**
 * What LabStage asks of a browser with WebGPU, and nothing more: an adapter, a device that can
 * report an error, a canvas context that can be configured. `fail` is the device's own
 * `uncapturederror`, the event LabStage puts the "Something went wrong" veil up for.
 */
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
  return {
    fail: (message: string) =>
      device.dispatchEvent(Object.assign(new Event('uncapturederror'), { error: { message } })),
  }
}

function Room({ start }: { start: boolean }) {
  const [running, setRunning] = useState(start)
  return <MorphDemo running={running} setRunning={setRunning} onAdapter={() => {}} />
}

const veil = () => document.querySelector('.lab-veil')
const readout = () => document.querySelector('.morph-scrub-at')?.textContent
/**
 * Time passing as a browser passes it: a frame every 16 ms, and React rendering between frames.
 * ⚠️ ONE act() PER FRAME, not one for the whole wait: act batches every state change inside it
 * into a single render, so a second in one act moved the playhead eleven frames and drew once.
 */
function wait(ms: number) {
  for (let t = 0; t < ms; t += 16) act(() => vi.advanceTimersByTime(16))
}

beforeEach(() => {
  engines.length = 0
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (navigator as { gpu?: unknown }).gpu
})

describe('the morph on a GPU', () => {
  it('stops drawing the moment the stage fails, while the clock plays on for the pads', async () => {
    const { fail } = fakeGpu()
    render(<Room start />)
    await waitFor(() => expect(veil()).toBeNull())
    const e = engines.at(-1)!

    /* the control: playing, the stage draws a frame each time the playhead moves — twelve a
       second at the toy's opening speed, give or take the second's edges */
    const opened = e.draws
    wait(1000)
    expect(e.draws - opened).toBeGreaterThanOrEqual(11)
    expect(e.draws - opened).toBeLessThanOrEqual(13)

    act(() => {
      fail('a pipeline the morph broke')
    })
    await waitFor(() => expect(veil()?.textContent).toMatch(/Something went wrong/))
    const at = readout()
    const drawn = e.draws
    /* ⚠️ not two seconds: at 12 fps that is 24 frames, one whole lap, and the playhead is back */
    wait(1500)
    /* the playhead still moves, because the filmstrip and the slider play without a GPU … */
    expect(readout()).not.toBe(at)
    /* … and nothing more is put to a device that has said it is broken */
    expect(e.draws).toBe(drawn)
  })

  it('carries no fps badge, because it draws when its frame changes and its Speed says how often', async () => {
    fakeGpu()
    render(<Room start />)
    await waitFor(() => expect(veil()).toBeNull())
    wait(1000)
    expect(document.querySelector('.lab-fps')).toBeNull()
    expect(screen.getByText('12 fps')).toBeTruthy()
  })
})

describe('LabStage', () => {
  it('still shows the loop’s rate for a toy that draws every frame', async () => {
    fakeGpu()
    render(
      <LabStage
        label="a toy that draws every frame"
        running
        make={async () => ({ frame() {}, destroy() {} })}
      />,
    )
    await waitFor(() => expect(veil()).toBeNull())
    wait(1000)
    expect(document.querySelector('.lab-fps')?.textContent).toMatch(/^\d+ fps$/)
  })
})
