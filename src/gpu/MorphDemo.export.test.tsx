// @vitest-environment happy-dom
/**
 * The morph's Export, as a person meets it: what it says each file will be, what it does while one
 * is being made, and what it leaves behind once one has been handed over.
 *
 * ⚠️ THE RUNNERS ARE A STAND-IN HERE, EXCEPT WHERE A TEST SAYS OTHERWISE, and the stand-in keeps
 * the real ones' contract in their own terms (morphExport.ts, tested in morphExport.test.ts): it
 * counts progress up to `done === of`, resolves null once its job is aborted, and throws when a
 * file cannot be made. That lets a test hold an export open half way — which a real one, finishing
 * in milliseconds here, never stays — and ask what the room says and offers meanwhile. One test
 * runs the REAL GIF runner end to end, over canvases that keep pixels (morphTestCanvas.ts), to see
 * an actual file handed to the browser.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MorphDemo } from './MorphDemo'
import type { Gif, Job, Morph } from './morphExport'
import { testCanvas, type TestCanvas } from './morphTestCanvas'

type Run = {
  kind: 'gif' | 'sheet'
  morph: Morph
  job: Job
  progress: (done: number, of: number) => void
  /** `short`: a GIF's hundredths the format could not hold, as the real one reports them */
  finish: (b: Blob, short?: number) => void
  fail: (e: Error) => void
}
const runs = vi.hoisted(() => ({ real: false, all: [] as Run[] }))

vi.mock('./morphExport', async (importActual) => {
  const actual = await importActual<typeof import('./morphExport')>()
  const standIn =
    (kind: Run['kind']) =>
    (morph: Morph, job: Job = {}): Promise<Blob | Gif | null> => {
      if (runs.real) return (kind === 'gif' ? actual.makeGif : actual.makeSheet)(morph, job)
      return new Promise((resolve, reject) => {
        /* aborted, the real one stops at its next pause and resolves null */
        job.signal?.addEventListener('abort', () => resolve(null))
        runs.all.push({
          kind,
          morph,
          job,
          progress: (done, of) => job.onProgress?.(done, of),
          finish: (b, short = 0) =>
            resolve(job.signal?.aborted ? null : kind === 'gif' ? { blob: b, short } : b),
          fail: reject,
        })
      })
    }
  return { ...actual, makeGif: standIn('gif'), makeSheet: standIn('sheet') }
})

type SetRunning = (r: boolean | ((r: boolean) => boolean)) => void
function Room() {
  const [running, setRunningState] = useState(false)
  const setRunning: SetRunning = (r) =>
    setRunningState((was) => (typeof r === 'function' ? r(was) : r))
  return <MorphDemo running={running} setRunning={setRunning} onAdapter={() => {}} />
}

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const status = () => document.querySelector('.morph-export-status')
const plan = () =>
  [...document.querySelectorAll('.morph-export-plan li')].map((l) => l.textContent ?? '')
const exports = () => [button('⬇ PNG sheet'), button('⬇ GIF')] as HTMLButtonElement[]

/**
 * ⚠️ EVERY TEST'S URLS ARE NAMED AFRESH, AND ONLY ITS OWN ARE COUNTED AS LET GO OF. A test that
 * saves leaves its one-second let-go behind it, and that timer fires in whichever test is running
 * a second later. While every test called its first URL blob:morph-1, the first test's leftover
 * let-go was indistinguishable from the GIF test's own: it could satisfy "let go of afterwards" on
 * the GIF's behalf, and on a loaded machine, arriving before the GIF's click, fail "not in the
 * same tick" for something the GIF never did.
 */
let named = 0

/** the browser's side of a download: object URLs made and let go of, and the links clicked */
function downloads() {
  const made: Blob[] = []
  const urls: string[] = []
  const freed: string[] = []
  /* ⚠️ WHAT HAD BEEN LET GO OF WHEN THE CLICK'S OWN TICK ENDED, read there rather than later:
     the real let-go is a one-second timer, and a check made after the status line has been
     polled for lands an unknown time after the click — on a loaded machine, past that second.
     A microtask runs after everything the click's tick does synchronously and before any timer,
     so it sees a let-go in the same tick and never one that waited. */
  const freedByTickEnd: string[][] = []
  const clicked: { href: string; download: string }[] = []
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    made.push(b as Blob)
    urls.push(`blob:morph-${++named}`)
    return urls[urls.length - 1]
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => {
    if (urls.includes(u)) freed.push(u)
  })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push({ href: this.getAttribute('href') ?? '', download: this.download })
    queueMicrotask(() => freedByTickEnd.push([...freed]))
  })
  return { made, urls, freed, freedByTickEnd, clicked }
}

let view: ReturnType<typeof render>
beforeEach(() => {
  runs.real = false
  runs.all.length = 0
  view = render(<Room />)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the export', () => {
  it('says how it went under the fold, where a fold closed mid-run does not hide it', async () => {
    const { clicked } = downloads()
    const fold = document.querySelector('details.morph-export') as HTMLDetailsElement
    fold.open = true
    fireEvent.click(button('⬇ GIF'))
    expect(status()?.textContent).toBe('Making the GIF… 0%')
    /* closed while it works: a person tidying up, or a summary pressed by mistake */
    fold.open = false
    const run = runs.all[0]
    act(() => run.progress(5, 10))
    expect(status()?.textContent).toBe('Making the GIF… 50%')
    await act(async () => run.finish(new Blob(['GIF89a'])))
    expect(clicked).toHaveLength(1)
    expect(status()?.textContent).toMatch(/^Saved morph-2keys-24f-glide\.gif, /)
    /* ⚠️ AND NOT INSIDE A CLOSED FOLD, which is not rendered: neither shown nor read */
    expect(status()!.closest('details:not([open])')).toBeNull()
    expect(status()!.getAttribute('aria-live')).toBe('polite')
  })

  it('says what each file will be before it is made — and what gives, when something must', () => {
    expect(document.querySelector('details.morph-export summary')?.textContent).toBe('Export')
    /* 24 frames: a 5 × 5 sheet of 128 px cells; a GIF of all 24 at 12 fps, 8 hundredths each */
    expect(plan()).toEqual([
      'Sheet: 24 frames in 5 × 5, 128 px each — 640 × 640 px.',
      'GIF: 240 × 240 px, 24 frames, 1.9 s a lap, looping for ever.',
    ])
    /* eight drawings at 120 frames a step: 834 frames — a 29 × 29 sheet, and more than a GIF
       here holds, so it says which it keeps before anything is made */
    for (let i = 0; i < 6; i++) fireEvent.click(button('+ Add keyframe'))
    fireEvent.change(screen.getByRole('slider', { name: /Frames per step/ }), {
      target: { value: '120' },
    })
    expect(plan()[0]).toBe('Sheet: 834 frames in 29 × 29, 128 px each — 3712 × 3712 px.')
    /* 834 frames of 8 hundredths: 66.7 seconds */
    expect(plan()[1]).toMatch(/^GIF: 240 × 240 px, 239 frames, 1 min 6\.7 s a lap/)
    expect(plan()[1]).toMatch(
      /834 frames is more than a GIF here holds \(240 pictures\), so it keeps 239: every drawing/,
    )
    /* and faster than a GIF can play */
    expect(plan()[1]).not.toMatch(/at most/)
    fireEvent.change(screen.getByRole('slider', { name: /^Speed/ }), { target: { value: '60' } })
    expect(plan()[1]).toMatch(/A GIF plays at 50 fps at most, so at 60 fps it runs slower/)
    /* a ping-pong goes there and back, which is twice the pictures for the same frames */
    fireEvent.click(button('Ping-pong'))
    expect(plan()[1]).toMatch(/120 frames there and back/)
  })

  it('counts a ping-pong’s pictures there and back when it says a GIF cannot hold them', () => {
    /* three drawings at 62 frames a step: 123 frames, under the ceiling, but there and back
       they are 2 × 122 = 244 pictures, which is over it */
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.change(screen.getByRole('slider', { name: /Frames per step/ }), {
      target: { value: '62' },
    })
    fireEvent.click(button('Ping-pong'))
    expect(plan()[1]).toMatch(/^GIF: 240 × 240 px, 121 frames there and back/)
    expect(plan()[1]).toMatch(
      /123 frames there and back is 244 pictures, more than a GIF here holds \(240\), so it keeps 121: every drawing/,
    )
    /* and never a count that is under the ceiling called more than it */
    expect(plan()[1]).not.toMatch(/123 frames is more than/)
  })

  it('says when a GIF plays at a different speed from the stage, which way, and at what', () => {
    const speed = (fps: number) =>
      fireEvent.change(screen.getByRole('slider', { name: /^Speed/ }), {
        target: { value: String(fps) },
      })
    const note = () => /A GIF (times|plays).*$/.exec(plan()[1])?.[0] ?? null
    /* 12 fps holds a frame 8 hundredths: 12.5 fps, 4% off, and nothing said */
    expect(note()).toBeNull()
    /* 40 fps holds a frame 3 hundredths — 33.3 fps, a lap 20% longer than the stage's */
    speed(40)
    expect(note()).toBe(
      'A GIF times its frames in whole hundredths of a second, so at 40 fps it plays at 33.3 fps and runs slower than the stage.',
    )
    /* and the lap it states is the GIF's: 24 frames of 3 hundredths, not the stage's 0.6 s */
    expect(plan()[1]).toMatch(/0\.7 s a lap/)
    /* 29 fps rounds the other way: 3 hundredths again, 13% faster */
    speed(29)
    expect(note()).toMatch(/at 29 fps it plays at 33\.3 fps and runs faster than the stage\.$/)
    /* 25 fps is a whole 4 hundredths: exactly the stage's, and nothing said */
    speed(25)
    expect(note()).toBeNull()
    /* above 50 the reason is the ceiling, and that is what it says */
    speed(51)
    expect(note()).toBe(
      'A GIF plays at 50 fps at most, so at 51 fps it runs slower than the stage.',
    )
  })

  it('makes a real GIF, hands it to the browser by name, and lets go of it afterwards', async () => {
    runs.real = true
    const { made, urls, freed, freedByTickEnd, clicked } = downloads()
    /* the export's canvases are its own, never in the page: those get pixels; the pads keep
       happy-dom's (none) */
    const real = HTMLCanvasElement.prototype.getContext as (
      this: HTMLCanvasElement,
      kind: string,
    ) => unknown
    const kept = new Map<HTMLCanvasElement, TestCanvas>()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      if (this.isConnected) return real.call(this, kind)
      let t = kept.get(this)
      if (!t) kept.set(this, (t = testCanvas(this.width, this.height)))
      return t.getContext('2d')
    } as never)

    fireEvent.click(button('⬇ GIF'))
    await waitFor(() => expect(status()?.textContent).toMatch(/^Saved /), { timeout: 5000 })
    expect(status()?.textContent).toMatch(/^Saved morph-2keys-24f-glide\.gif, \d+ KB\.$/)
    expect(made).toHaveLength(1)
    expect(made[0].type).toBe('image/gif')
    const head = new Uint8Array(await made[0].slice(0, 6).arrayBuffer())
    expect(String.fromCharCode(...head)).toBe('GIF89a')
    expect(urls).toHaveLength(1)
    expect(clicked).toEqual([{ href: urls[0], download: 'morph-2keys-24f-glide.gif' }])
    /* ⚠️ let go of — but not in the same tick as the click, which can beat the download */
    expect(freedByTickEnd).toEqual([[]])
    await waitFor(() => expect(freed).toEqual(urls), { timeout: 3000 })
  })

  it('says how far it has got in tens, turns both buttons off, and puts Cancel in reach', async () => {
    const { made, clicked } = downloads()
    const gif = button('⬇ GIF')
    gif.focus()
    fireEvent.click(gif)
    const region = status()!
    expect(region.getAttribute('aria-live')).toBe('polite')
    expect(region.textContent).toBe('Making the GIF… 0%')
    expect(exports().map((b) => b.disabled)).toEqual([true, true])
    /* the button pressed has just turned itself off: focus goes to the way out, not the page */
    expect(document.activeElement).toBe(button('Cancel the GIF'))

    /* a hundred steps, said ten times: a polite region read at every percent would still be
       talking when the file arrived */
    const said = [region.textContent]
    const [run] = runs.all
    expect(run.kind).toBe('gif')
    for (let done = 1; done <= 100; done++) {
      act(() => run.progress(done, 100))
      if (region.textContent !== said.at(-1)) said.push(region.textContent)
      /* ⚠️ A TEN ONCE IT IS REACHED, NOT ONCE IT IS NEAR: the distinct words alone cannot tell
         "10%" said at 5% from "10%" said at 10%, nor "finishing" with a tenth still to paint */
      if (done === 9) expect(region.textContent).toBe('Making the GIF… 0%')
      if (done === 99) expect(region.textContent).toBe('Making the GIF… 90%')
    }
    expect(said).toEqual([
      ...[0, 10, 20, 30, 40, 50, 60, 70, 80, 90].map((p) => `Making the GIF… ${p}%`),
      'Making the GIF… finishing',
    ])
    expect(made).toHaveLength(0)

    await act(async () => run.finish(new Blob([new Uint8Array(3000)], { type: 'image/gif' })))
    expect(region.textContent).toBe('Saved morph-2keys-24f-glide.gif, 3 KB.')
    expect(clicked.map((c) => c.download)).toEqual(['morph-2keys-24f-glide.gif'])
    expect(exports().map((b) => b.disabled)).toEqual([false, false])
    expect(screen.queryByRole('button', { name: /^Cancel/ })).toBeNull()
    /* and focus back where it started */
    expect(document.activeElement).toBe(button('⬇ GIF'))
  })

  it('stops when cancelled, and nothing is downloaded', async () => {
    const { made, clicked } = downloads()
    fireEvent.click(button('⬇ PNG sheet'))
    const [run] = runs.all
    expect(run.kind).toBe('sheet')
    act(() => run.progress(3, 24))
    await act(async () => fireEvent.click(button('Cancel the sheet')))
    expect(run.job.signal?.aborted).toBe(true)
    expect(status()?.textContent).toBe('Cancelled — no sheet was made.')
    expect(made).toHaveLength(0)
    expect(clicked).toHaveLength(0)
    expect(exports().map((b) => b.disabled)).toEqual([false, false])
  })

  it('stops when the room is left half way, and nothing is downloaded', async () => {
    const { made } = downloads()
    fireEvent.click(button('⬇ GIF'))
    const [run] = runs.all
    act(() => run.progress(5, 24))
    view.unmount()
    expect(run.job.signal?.aborted).toBe(true)
    await act(async () => run.finish(new Blob([new Uint8Array(10)])))
    expect(made).toHaveLength(0)
  })

  it('says so when a still stretch was longer than one GIF picture can be held', async () => {
    const { clicked } = downloads()
    fireEvent.click(button('⬇ GIF'))
    /* 725 s of one picture: a GIF can hold it 655.35 s, so 69.65 s of the lap is gone */
    await act(async () =>
      runs.all[0].finish(new Blob([new Uint8Array(2048)], { type: 'image/gif' }), 72500 - 65535),
    )
    expect(clicked).toHaveLength(1)
    expect(status()?.textContent).toBe(
      'Saved morph-2keys-24f-glide.gif, 2 KB. A GIF holds one picture for 10 min 55.4 s at most, so a still stretch longer than that is cut to it, and the file runs 1 min 9.7 s shorter a lap than the stage.',
    )
  })

  it('says why a file could not be made, and can be asked again', async () => {
    downloads()
    fireEvent.click(button('⬇ PNG sheet'))
    await act(async () =>
      runs.all[0].fail(new Error('the browser could not encode a sheet this big')),
    )
    expect(status()?.textContent).toBe(
      'Could not make the sheet: the browser could not encode a sheet this big.',
    )
    expect(exports().map((b) => b.disabled)).toEqual([false, false])
    fireEvent.click(button('⬇ PNG sheet'))
    expect(runs.all).toHaveLength(2)
  })

  it('names a thinned GIF by the frames it holds, and a sheet by every frame of the morph', async () => {
    const { clicked } = downloads()
    /* eight drawings at 120 frames a step: 834 frames, of which a GIF here keeps 239 — what the
       plan says, and so what the file is called (a sheet holds them all) */
    for (let i = 0; i < 6; i++) fireEvent.click(button('+ Add keyframe'))
    fireEvent.change(screen.getByRole('slider', { name: /Frames per step/ }), {
      target: { value: '120' },
    })
    expect(plan()[1]).toMatch(/^GIF: 240 × 240 px, 239 frames/)
    fireEvent.click(button('⬇ GIF'))
    await act(async () => runs.all[0].finish(new Blob([new Uint8Array(10)], { type: 'image/gif' })))
    fireEvent.click(button('⬇ PNG sheet'))
    await act(async () => runs.all[1].finish(new Blob([new Uint8Array(10)], { type: 'image/png' })))
    expect(clicked.map((c) => c.download)).toEqual([
      'morph-8keys-239f-glide.gif',
      'morph-8keys-834f-glide-sheet.png',
    ])
  })

  it('makes its files from the drawings alone, whatever onion skin or Mirror shows over the pads', async () => {
    downloads()
    fireEvent.click(button('⬇ PNG sheet'))
    await act(async () => runs.all[0].finish(new Blob([new Uint8Array(4)], { type: 'image/png' })))
    fireEvent.click(button('Onion skin'))
    fireEvent.click(button('Mirror'))
    fireEvent.click(button('⬇ PNG sheet'))
    await act(async () => runs.all[1].finish(new Blob([new Uint8Array(4)], { type: 'image/png' })))
    /* the very drawings and steps it had with both off: no ghost and no line in them */
    expect(runs.all[1].morph.keys).toBe(runs.all[0].morph.keys)
    expect(runs.all[1].morph.pairs).toBe(runs.all[0].morph.pairs)
    /* and a stroke drawn with Mirror on is in the next file, both halves of it */
    const b = screen.getByRole('img', { name: /^Shape B, / })
    b.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
    fireEvent.pointerDown(b, { pointerId: 1, clientX: 15, clientY: 30 })
    fireEvent.pointerMove(b, { pointerId: 1, clientX: 40, clientY: 70 })
    fireEvent.pointerUp(b, { pointerId: 1, clientX: 40, clientY: 70 })
    fireEvent.click(button('⬇ PNG sheet'))
    expect(runs.all[2].morph.keys.map((k) => k.pad.strokes.length)).toEqual([1, 3])
  })

  it('makes the file from the morph as it was when asked, whatever changes meanwhile', async () => {
    const { clicked } = downloads()
    fireEvent.click(button('⬇ GIF'))
    const [run] = runs.all
    /* the frames change half way through */
    fireEvent.change(screen.getByRole('slider', { name: /Frames per step/ }), {
      target: { value: '10' },
    })
    expect(plan()[1]).toMatch(/^GIF: 240 × 240 px, 10 frames/)
    expect(run.morph.playback.frames).toBe(24)
    await act(async () => run.finish(new Blob([new Uint8Array(10)], { type: 'image/gif' })))
    expect(clicked.map((c) => c.download)).toEqual(['morph-2keys-24f-glide.gif'])
  })
})
