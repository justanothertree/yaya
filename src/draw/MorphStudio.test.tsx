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
/** set to hold an export open part-way, as a big one is for seconds — or after its last picture */
let hold: Promise<void> | null = null
let tail: Promise<void> | null = null
let finished = false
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
      if (hold) {
        await hold
        onStep?.(2, steps.length)
        finished = true
      }
      if (tail) await tail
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
  hold = null
  tail = null
  finished = false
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

  it('keeps focus where it is when the room re-renders under it', () => {
    stillPlease()
    const art = drawing(2)
    const { rerender } = render(<MorphStudio art={art} onClose={() => {}} />)
    expect(document.activeElement?.textContent).toBe('← Back to drawing')
    scrub().focus()
    /* the room passes a new arrow every render — a replay ticking, a friend's stroke arriving */
    rerender(<MorphStudio art={art} onClose={() => {}} />)
    rerender(<MorphStudio art={art} onClose={() => {}} />)
    expect(document.activeElement).toBe(scrub())
  })

  it('leaves an Escape meant for something else on the page alone', () => {
    stillPlease()
    const onClose = vi.fn()
    render(<MorphStudio art={drawing(2)} onClose={onClose} />)
    const menu = document.body.appendChild(document.createElement('button'))
    try {
      fireEvent.keyDown(menu, { key: 'Escape' })
      expect(onClose).not.toHaveBeenCalled()
      fireEvent.keyDown(scrub(), { key: 'Escape' })
      expect(onClose).toHaveBeenCalledTimes(1)
    } finally {
      menu.remove()
    }
  })

  it('stops saying it saved once a setting changes, and says how long a lap is again', async () => {
    stillPlease()
    render(<MorphStudio art={drawing(3)} onClose={() => {}} />)
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '⤓ Save GIF' })))
    expect(screen.getByRole('status').textContent).toBe('Saved, 2 KB.')
    expect(document.querySelector('.paint-save-made img')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '↔ Ping-pong' }))
    expect(screen.getByRole('status').textContent).toBe(
      `${pictureCount(3, 6, 'pingpong')} pictures, ${Math.round((pictureCount(3, 6, 'pingpong') / 12) * 10) / 10} seconds a lap.`,
    )
    expect(document.querySelector('.paint-save-made img')).toBeNull()
  })

  it('stops making the GIF when the room is left halfway through, and downloads nothing', async () => {
    stillPlease()
    let release = () => {}
    hold = new Promise<void>((r) => (release = r))
    const { unmount } = render(<MorphStudio art={drawing(3)} onClose={() => {}} />)
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '⤓ Save GIF' })))
    expect(made).toHaveLength(1)
    unmount()
    release()
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))))
    expect(finished).toBe(false)
    expect(saved).toEqual([])
  })

  it('downloads nothing when the room is left after the last picture but before the file', async () => {
    stillPlease()
    let release = () => {}
    tail = new Promise<void>((r) => (release = r))
    const { unmount } = render(<MorphStudio art={drawing(3)} onClose={() => {}} />)
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '⤓ Save GIF' })))
    unmount()
    release()
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))))
    expect(saved).toEqual([])
  })

  /** the line beside Bake, and whether it can be pressed */
  const bake = () => {
    const row = document.querySelector('.paint-morph-bake')!
    const button = row.querySelector('button')!
    return { says: row.querySelector('[role="status"]')?.textContent, off: button.disabled, button }
  }

  it('has no Bake where nobody is there to take it, and a counted one where somebody is', () => {
    stillPlease()
    const { unmount } = render(<MorphStudio art={drawing(3)} onClose={() => {}} />)
    expect(document.querySelector('.paint-morph-bake')).toBeNull()
    unmount()
    /* three keys and the way back round, six between each — and a frame called "hurt" that no morph
       has in it, which is still a frame of the drawing and still has to fit */
    const four = drawing(4, { poses: { '1': 'hurt' } })
    render(<MorphStudio art={four} onClose={() => {}} onBake={() => null} />)
    expect(readout()).toBe('1 / 21 · key 1')
    expect(bake()).toMatchObject({
      says: 'Makes 22 frames. A drawing holds 60. Undo takes it back.',
      off: false,
    })
  })

  it('will not be pressed past sixty frames, and says what to turn down', () => {
    stillPlease()
    render(<MorphStudio art={drawing(3)} onClose={() => {}} onBake={() => null} />)
    fireEvent.change(dial(/Between/), { target: { value: '19' } })
    expect(bake()).toMatchObject({
      says: 'Makes 60 frames. A drawing holds 60. Undo takes it back.',
      off: false,
    })
    fireEvent.change(dial(/Between/), { target: { value: '20' } })
    expect(bake()).toMatchObject({
      says: 'That is 63 frames. A drawing holds 60. Use fewer in-betweens.',
      off: true,
    })
  })

  it('hands over the settings you were watching, and says so when it is refused', () => {
    stillPlease()
    const asked: unknown[] = []
    render(
      <MorphStudio
        art={drawing(2)}
        onClose={() => {}}
        onBake={(how) => {
          asked.push(how)
          return 'That would make 4400 lines. A drawing holds 4000. Use fewer in-betweens.'
        }}
      />,
    )
    fireEvent.change(dial(/Between/), { target: { value: '9' } })
    fireEvent.change(dial(/Speed/), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: '↔ Ping-pong' }))
    /* the drawing cannot go as fast as the morph can, and finding out afterwards is too late */
    expect(bake().says).toMatch(/Plays at 24 fps, the most a drawing can\.$/)
    fireEvent.click(bake().button)
    expect(asked).toEqual([{ each: 9, mode: 'pingpong', eased: true, fps: 30 }])
    expect(bake().says).toBe(
      'That would make 4400 lines. A drawing holds 4000. Use fewer in-betweens.',
    )
    /* about those settings, so it goes when they do */
    fireEvent.change(dial(/Between/), { target: { value: '2' } })
    expect(bake().says).toMatch(/^Makes \d+ frames\./)
  })

  it('does not offer to bake an example into your drawing, nor anything while it is switched off', () => {
    stillPlease()
    const off = 'Not while drawing together. Stop sharing first.'
    const { rerender } = render(
      <MorphStudio art={drawing(1)} onClose={() => {}} onBake={() => null} />,
    )
    expect(bake()).toMatchObject({
      says: 'Examples cannot be baked. Pick your own frames.',
      off: true,
    })
    rerender(<MorphStudio art={drawing(3)} onClose={() => {}} onBake={() => null} bakeOff={off} />)
    expect(bake()).toMatchObject({ says: off, off: true })
  })

  it('asks for a smaller size when the GIF would be too tall to hold, rather than trying', () => {
    stillPlease()
    /* Phone 9:16 paper, and 20 frames looping with 5 in-betweens each — 120 pictures */
    render(<MorphStudio art={drawing(20, { ratio: 9 / 16 })} onClose={() => {}} />)
    fireEvent.change(dial(/Between/), { target: { value: '5' } })
    expect(readout()).toMatch(/ \/ 120/)
    const save = () => screen.getByRole('button', { name: '⤓ Save GIF' }) as HTMLButtonElement
    fireEvent.click(screen.getByRole('button', { name: 'Big' }))
    expect(save().disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toMatch(/Pick a smaller size/)
    fireEvent.click(screen.getByRole('button', { name: 'Medium' }))
    expect(save().disabled).toBe(false)
  })
})
