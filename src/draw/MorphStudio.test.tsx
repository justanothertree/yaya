// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Drawing, Stroke } from './strokes'
import { MORPH_PRESETS } from './morphPresets'
import { pictureCount } from './tween'

/**
 * The morph studio as somebody uses it: which keys it offers, what its counts say, how it plays,
 * and what it hands the exporter.
 *
 * ⚠️ happy-dom HAS NO CANVAS, so the stage paints nothing here and every picture is asked of the
 * numbers on screen instead — the readout, the scrubber, and the arguments the GIF is made with.
 * What the pictures LOOK like is tween.test.ts and the Browser pane.
 */

const made: Array<{ steps: number; fps: number; width: number; eased: boolean; once: boolean }> = []
const saved: string[] = []
vi.mock('./export', async (load) => {
  const real = await load<typeof import('./export')>()
  return {
    ...real,
    morphGifOf: async (
      _b: unknown,
      _k: unknown,
      steps: unknown[],
      how: { eased: boolean; width: number; fps: number; once: boolean },
      onStep?: (a: number, b: number) => void,
    ) => {
      made.push({ steps: steps.length, ...how })
      onStep?.(1, steps.length)
      return new Blob([new Uint8Array(2048)], { type: 'image/gif' })
    },
    save: (_b: Blob, name: string) => void saved.push(name),
  }
})

const { MorphStudio } = await import('./MorphStudio')

afterEach(() => {
  cleanup()
  made.length = 0
  saved.length = 0
  vi.useRealTimers()
})

const s = (f: number | undefined, x: number): Stroke => ({
  t: 'brush',
  c: '#336699',
  a: 1,
  w: 0.03,
  p: [x, 0.2, x + 0.1, 0.4],
  ...(f === undefined ? {} : { f }),
})
const drawing = (frames: number, over: Partial<Drawing> = {}): Drawing => ({
  v: 1,
  name: 'hop',
  ratio: 1.5,
  bg: '#fafafa',
  strokes: [s(undefined, 0.8), ...Array.from({ length: frames }, (_, i) => s(i, i * 0.1))],
  ...over,
})

const readout = () => document.querySelector('.paint-morph-at')?.textContent ?? ''
const scrub = () => screen.getByRole('slider', { name: 'Picture' }) as HTMLInputElement
const dial = (word: RegExp) =>
  [...document.querySelectorAll<HTMLLabelElement>('.paint-morph-dial')]
    .find((l) => word.test(l.textContent ?? ''))
    ?.querySelector('input') as HTMLInputElement

/** keep still, as a reduced-motion visitor asks, so a test can step it by hand */
function stillPlease() {
  window.matchMedia = ((q: string) => ({
    matches: q.includes('reduce'),
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
}

describe('the morph studio', () => {
  it('morphs your frames when there are two or more, and counts the pictures it makes', () => {
    stillPlease()
    render(<MorphStudio art={drawing(3)} onClose={() => {}} />)
    const pick = screen.getByRole('combobox') as HTMLSelectElement
    expect(pick.value).toBe('frames')
    expect(pick.selectedOptions[0].textContent).toBe('Your 3 frames')
    /* three keys, six between each, round again to the first */
    expect(readout()).toBe(`1 / ${pictureCount(3, 6, 'loop')} · key 1`)
    expect(scrub().max).toBe(String(pictureCount(3, 6, 'loop') - 1))
  })

  it('says which key a picture is as you scrub, and nothing for an in-between', () => {
    stillPlease()
    render(<MorphStudio art={drawing(3)} onClose={() => {}} />)
    fireEvent.change(scrub(), { target: { value: '7' } })
    expect(readout()).toBe('8 / 21 · key 2')
    fireEvent.change(scrub(), { target: { value: '8' } })
    expect(readout()).toBe('9 / 21')
  })

  it('changes the count when the mode or the in-betweens change, and marks the mode chosen', () => {
    stillPlease()
    render(<MorphStudio art={drawing(3)} onClose={() => {}} />)
    const ping = screen.getByRole('button', { name: '↔ Ping-pong' })
    expect(ping.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(ping)
    expect(ping.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '🔁 Loop' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    expect(readout()).toMatch(new RegExp(`^1 / ${pictureCount(3, 6, 'pingpong')}`))
    fireEvent.change(dial(/Between/), { target: { value: '2' } })
    expect(readout()).toMatch(new RegExp(`^1 / ${pictureCount(3, 2, 'pingpong')}`))
    fireEvent.click(screen.getByRole('button', { name: '→ Once' }))
    expect(readout()).toMatch(new RegExp(`^1 / ${pictureCount(3, 2, 'once')}`))
  })

  it('offers the examples, and says how to make your own, when the drawing has no frames', () => {
    stillPlease()
    render(<MorphStudio art={drawing(0)} onClose={() => {}} />)
    const pick = screen.getByRole('combobox') as HTMLSelectElement
    expect(pick.value).toBe(MORPH_PRESETS[0].id)
    const own = [...pick.options].find((o) => o.value === 'frames')
    expect(own?.disabled).toBe(true)
    expect(document.querySelector('.paint-morph-hint')?.textContent).toMatch(/🎬 Frames/)
    fireEvent.change(pick, { target: { value: 'face' } })
    expect(readout()).toBe(`1 / ${pictureCount(2, 6, 'loop')} · key 1`)
  })

  it('counts a frame given to a pose out of the morph, as the animation does', () => {
    stillPlease()
    render(<MorphStudio art={drawing(3, { poses: { '2': 'down' } })} onClose={() => {}} />)
    expect((screen.getByRole('combobox') as HTMLSelectElement).selectedOptions[0].textContent).toBe(
      'Your 2 frames',
    )
  })

  it('plays on its own, round and round', () => {
    vi.useFakeTimers()
    window.matchMedia = undefined as unknown as typeof window.matchMedia
    render(<MorphStudio art={drawing(2)} onClose={() => {}} />)
    const n = pictureCount(2, 6, 'loop')
    act(() => void vi.advanceTimersByTime(Math.round(1000 / 12) * 3 + 5))
    expect(readout()).toBe(`4 / ${n}`)
    act(() => void vi.advanceTimersByTime(Math.round(1000 / 12) * (n - 3)))
    expect(readout()).toBe(`1 / ${n} · key 1`) // wrapped, not stopped
  })

  it('holds still when the site’s own less-motion switch is on, which the media query cannot see', () => {
    vi.useFakeTimers()
    window.matchMedia = undefined as unknown as typeof window.matchMedia
    localStorage.setItem('reduce_motion_v1', '1')
    try {
      render(<MorphStudio art={drawing(2)} onClose={() => {}} />)
      act(() => void vi.advanceTimersByTime(1000))
      expect(readout()).toBe(`1 / ${pictureCount(2, 6, 'loop')} · key 1`)
      expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    } finally {
      localStorage.removeItem('reduce_motion_v1')
    }
  })

  it('stops on the last key when it plays once, and ▶ starts it again from the top', () => {
    vi.useFakeTimers()
    stillPlease()
    render(<MorphStudio art={drawing(2)} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '→ Once' }))
    const n = pictureCount(2, 6, 'once')
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    act(() => void vi.advanceTimersByTime(Math.round(1000 / 12) * (n + 4)))
    expect(readout()).toBe(`${n} / ${n} · key 2`)
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(readout()).toBe(`1 / ${n} · key 1`)
  })

  it('makes the GIF from the pictures, speed and size on screen, and says it saved', async () => {
    stillPlease()
    render(<MorphStudio art={drawing(3)} onClose={() => {}} />)
    fireEvent.change(dial(/Speed/), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Big' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ease in and out' }))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '⤓ Save GIF' })))
    expect(made).toEqual([
      { steps: pictureCount(3, 6, 'loop'), fps: 20, width: 640, eased: false, once: false },
    ])
    expect(saved[0]).toMatch(/^hop-morph-\d{8}\.gif$/)
    expect(screen.getByRole('status').textContent).toBe('Saved, 2 KB.')
  })

  it('refuses a GIF of more pictures than it can hold, and says so instead of thinning them', () => {
    stillPlease()
    render(<MorphStudio art={drawing(60)} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '↔ Ping-pong' }))
    const save = screen.getByRole('button', { name: '⤓ Save GIF' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toMatch(/236 pictures is more than one GIF/)
  })

  it('goes back with its button or Escape, and nothing else it does is an edit', () => {
    stillPlease()
    const art = drawing(2)
    const before = JSON.stringify(art)
    const onClose = vi.fn()
    render(<MorphStudio art={art} onClose={onClose} />)
    fireEvent.change(scrub(), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: '↔ Ping-pong' }))
    fireEvent.keyDown(screen.getByRole('button', { name: '← Back to drawing' }), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '← Back to drawing' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(art)).toBe(before)
  })
})
