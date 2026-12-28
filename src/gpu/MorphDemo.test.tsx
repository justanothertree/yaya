// @vitest-environment happy-dom
/**
 * The Morph toy as a person meets it, with no GPU — happy-dom has no `navigator.gpu`, which is
 * exactly the visitor whose browser has no WebGPU. Everything but the stage must work for them:
 * the pads, the pairs, the playback and the filmstrip are plain canvases and DOM.
 *
 * ⚠️ HAPPY-DOM HAS NO 2D CANVAS EITHER (`getContext('2d')` is null), so no pixel is read here. Two
 * things can be asked instead. WHEN a canvas is painted, by counting the calls that ask for its
 * context: "thumbnails repaint when the drawings, F, easing or style change, never per frame" is a
 * claim about exactly that. And WHAT is on it, by handing it a context that records its marks
 * (`recordCanvases`), so a pad's ink can be put beside its own label. What the pixels look like is
 * a browser's question. Measured 22 Dec 2026 in headless Chromium with a SwiftShader adapter,
 * reading the stage back from an unpresented texture: a horizontal line morphing into a vertical
 * one matched each line, drawn by Canvas 2D, at its own end (IoU 0.999, in Glide and in Melt),
 * after a device loss and Try again. The GPU path's timing is MorphDemo.gpu.test.tsx's.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import labCss from './lab.css?raw'
import { PRESETS } from './morph'
import { MorphDemo } from './MorphDemo'
import { PALETTE, mixTint, swatch, tintCss } from './morphTint'

type SetRunning = (r: boolean | ((r: boolean) => boolean)) => void

/** the room's own `running`, as GpuLab keeps it, with every value it is set to written down */
function Room({ start, seen }: { start: boolean; seen: boolean[] }) {
  const [running, setRunningState] = useState(start)
  const setRunning: SetRunning = (r) =>
    setRunningState((was) => {
      const next = typeof r === 'function' ? r(was) : r
      seen.push(next)
      return next
    })
  return <MorphDemo running={running} setRunning={setRunning} onAdapter={() => {}} />
}

function open(start = false) {
  const seen: boolean[] = []
  const view = render(<Room start={start} seen={seen} />)
  return { seen, root: view.container.querySelector<HTMLElement>('.morph')! }
}

const pad = (name: string) => screen.getByRole('img', { name: new RegExp(`^${name}, `) })
const scrub = () => screen.getByRole('slider', { name: 'Scrub through the morph' })
/** the words beside the slider: where the playhead is */
const readout = () => document.querySelector('.morph-scrub-at')?.textContent
const thumbs = () => screen.queryAllByRole('button', { name: /^frame \d+ of \d+$/ })

/**
 * ⚠️ HAPPY-DOM HAS AN IntersectionObserver, AND IT NEVER SPEAKS: in 21.0 `observe` is a TODO.
 * That is the embedded view HomeSnake.tsx measured, and the filmstrip's backstop case — nothing
 * painted until SILENT_MS has passed. Most tests here are about WHAT a thumbnail paints, so they
 * run as a browser with no observer at all runs, every frame painted at once; 'the filmstrip,
 * painted as it comes into view' puts each kind of observer back in turn.
 */
const silentObserver = globalThis.IntersectionObserver
beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', undefined)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** a press at (x, y) in a 100 px pad's own pixels, as one pointer */
const at = (id: number, x: number, y: number) => ({ pointerId: id, clientX: x, clientY: y })
/** a pad of 100 × 100 px at the page's corner, so `at` lands where it says */
function sized(c: HTMLElement) {
  c.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
  return c
}

/** a mark: what kind, how wide, in what colour, and through how many points — so a pad holding
 *  the circle (97 points) can be told from one holding the square (5) without a pixel — how faint,
 *  whether it is dashed, and where across the canvas its points are */
type Mark = {
  kind: 'line' | 'dot' | 'image'
  width: number
  colour: string
  points: number
  alpha: number
  dashed: boolean
  xs: number[]
}

/**
 * A 2D context that remembers what is ON its canvas, which happy-dom's (null) cannot. It keeps
 * every mark laid down since the canvas was last cleared — a full-size `fillRect` or `clearRect` —
 * so "what is on the pad" can be put beside "what is in the drawing". A mark is a stroke or a fill
 * in an opaque colour, or an image put whole; the pad's centring cross is drawn translucent and is
 * not ink. `wipe` is the browser dropping a canvas's pixels, which is what a lost 2D context does,
 * and `paints` counts how many times a canvas was cleared to be painted afresh.
 */
function recordCanvases() {
  const marks = new Map<HTMLCanvasElement, Mark[]>()
  const paints = new Map<HTMLCanvasElement, number>()
  const contexts = new Map<HTMLCanvasElement, object>()
  const opaque = (colour: string) => {
    const rgba = /^rgba\((.*)\)$/.exec(colour)
    return !rgba || Number(rgba[1].split(',').at(-1)) >= 1
  }
  const on = (c: HTMLCanvasElement) => {
    if (!marks.has(c)) marks.set(c, [])
    return marks.get(c)!
  }
  const clear = (c: HTMLCanvasElement, x: number, y: number, w: number, h: number) => {
    if (x > 0 || y > 0 || x + w < c.width || y + h < c.height) return
    marks.set(c, [])
    paints.set(c, (paints.get(c) ?? 0) + 1)
  }
  const fake = (c: HTMLCanvasElement) => ({
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    dash: [] as number[],
    path: 0,
    xs: [] as number[],
    fillRect(x: number, y: number, w: number, h: number) {
      clear(c, x, y, w, h)
    },
    clearRect(x: number, y: number, w: number, h: number) {
      clear(c, x, y, w, h)
    },
    setLineDash(d: number[]) {
      this.dash = [...d]
    },
    beginPath() {
      this.path = 0
      this.xs = []
    },
    moveTo(x: number) {
      this.path++
      this.xs.push(x)
    },
    lineTo(x: number) {
      this.path++
      this.xs.push(x)
    },
    arc(x: number) {
      this.path++
      this.xs.push(x)
    },
    mark(kind: 'line' | 'dot', colour: string) {
      return {
        kind,
        width: kind === 'line' ? this.lineWidth : 0,
        colour,
        points: this.path,
        alpha: this.globalAlpha,
        dashed: this.dash.length > 0,
        xs: [...this.xs],
      }
    },
    stroke() {
      if (opaque(this.strokeStyle)) on(c).push(this.mark('line', this.strokeStyle))
    },
    fill() {
      if (opaque(this.fillStyle)) on(c).push(this.mark('dot', this.fillStyle))
    },
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }),
    /* an image's colour is its most inked pixel's: full ink is the tint itself */
    putImageData(image: { width: number; data: Uint8ClampedArray }) {
      let best = 0
      for (let k = 0; k < image.data.length; k += 4) {
        const sum = image.data[k] + image.data[k + 1] + image.data[k + 2]
        const was = image.data[best] + image.data[best + 1] + image.data[best + 2]
        if (sum > was) best = k
      }
      const rgb = [0, 1, 2].map((ch) => image.data[best + ch]).join(' ')
      on(c).push({
        kind: 'image',
        width: image.width,
        colour: `rgb(${rgb})`,
        points: 0,
        alpha: 1,
        dashed: false,
        xs: [],
      })
    },
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string,
  ) {
    if (kind !== '2d') return null
    if (!contexts.has(this)) contexts.set(this, fake(this))
    return contexts.get(this)
  } as never)
  return {
    marks: (c: Element) => marks.get(c as HTMLCanvasElement) ?? [],
    wipe: (c: Element) => marks.set(c as HTMLCanvasElement, []),
    paints: (c: Element) => paints.get(c as HTMLCanvasElement) ?? 0,
  }
}
/** how many strokes a pad's own label says it holds */
const strokesIn = (c: Element) => Number(/(\d+) stroke/.exec(c.getAttribute('aria-label')!)![1])

describe('with no WebGPU', () => {
  it('says so in the stage, says what still works under it, and shows all of that', async () => {
    expect('gpu' in navigator).toBe(false)
    open()
    expect(await screen.findByText(/This browser does not offer WebGPU/)).toBeTruthy()
    expect(screen.getByText(/all work without it/)).toBeTruthy()
    expect(pad('Shape A').getAttribute('aria-label')).toBe('Shape A, 1 stroke')
    expect(pad('Shape B').getAttribute('aria-label')).toBe('Shape B, 1 stroke')
    for (const name of ['Square → Star', 'Circle → Heart', 'Triangle → Spiral', '⇄ Swap'])
      expect(screen.getByRole('button', { name })).toBeTruthy()
    expect(screen.getByRole('button', { name: '▶ Play' })).toBeTruthy()
    expect(scrub()).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Filmstrip' })).toBeTruthy()
  })

  it('draws with onion skin and Mirror while the stage says it cannot run', async () => {
    const { marks } = recordCanvases()
    open()
    expect(await screen.findByText(/This browser does not offer WebGPU/)).toBeTruthy()
    fireEvent.click(button('Onion skin'))
    fireEvent.click(button('Mirror'))
    const b = sized(pad('Shape B'))
    fireEvent.pointerDown(b, at(1, 15, 85))
    fireEvent.pointerMove(b, at(1, 35, 80))
    fireEvent.pointerUp(b, at(1, 35, 80))
    expect(b.getAttribute('aria-label')).toBe('Shape B, 3 strokes')
    /* A's ghost of B follows the new drawing: the star and both halves of the stroke, dashed */
    const g = pad('Shape A').closest('.morph-pad-sheet')!.querySelector('.morph-pad-ghosts')!
    expect(marks(g).filter((m) => m.dashed)).toHaveLength(3)
    expect(screen.getByText(/all work without it/)).toBeTruthy()
  })

  /**
   * ⚠️ OFF, NOT GONE (80i): a look is how the stage draws, and there is no stage — but a visitor
   * who reads about the looks should find them, see that they wait for something, and be told
   * what in words, not by a tooltip a phone never shows. And the room under them still works.
   */
  it('shows the four looks off, Soft chosen, each saying in words why, and the rest still works', async () => {
    const { marks } = recordCanvases()
    open()
    expect(await screen.findByText(/This browser does not offer WebGPU/)).toBeTruthy()
    const group = screen.getByRole('group', { name: 'Look' })
    const looks = [...group.querySelectorAll('button')]
    expect(looks.map((b) => [b.textContent, b.getAttribute('aria-pressed'), b.disabled])).toEqual([
      ['Soft', 'true', true],
      ['Clean', 'false', true],
      ['Neon', 'false', true],
      ['Liquid', 'false', true],
    ])
    for (const b of looks) {
      const why = document.getElementById(b.getAttribute('aria-describedby')!)
      /* ⚠️ NOT "WAITS": no stage is coming in this browser, and a sentence saying the looks
         wait for it promised one beside a notice saying to open the page somewhere else */
      expect(why?.textContent).toBe(
        'The looks are for the stage, which this browser cannot show; the filmstrip and the export draw plain ink.',
      )
      /* on the page, not in a tooltip */
      expect(b.hasAttribute('title')).toBe(false)
    }
    fireEvent.click(looks[2])
    expect(looks[0].getAttribute('aria-pressed')).toBe('true')

    /* the pads draw, the filmstrip opens and paints, and the export is there to fold open */
    const a = sized(pad('Shape A'))
    fireEvent.pointerDown(a, at(1, 20, 20))
    fireEvent.pointerMove(a, at(1, 60, 30))
    fireEvent.pointerUp(a, at(1, 60, 30))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 2 strokes')
    fireEvent.click(button('Filmstrip'))
    expect(thumbs()).toHaveLength(24)
    expect(marks(thumbs()[23].querySelector('canvas')!).length).toBeGreaterThan(0)
    expect(button('⬇ PNG sheet').disabled).toBe(false)
    expect(button('⬇ GIF').disabled).toBe(false)
  })

  it('opens paused on the middle frame, because frame one is only drawing A', async () => {
    open(false)
    await screen.findByText(/all work without it/)
    expect(readout()).toBe('frame 12 of 24')
    const hint = () => document.querySelector('.morph .lab-hint')!.textContent
    expect(hint()).toMatch(
      /Paused on frame 12 of 24 — ▶ Play to watch it move, or open the Filmstrip/,
    )
    /* with the filmstrip open, it is not pointed at as if it were shut */
    fireEvent.click(screen.getByRole('button', { name: 'Filmstrip' }))
    expect(hint()).toMatch(/Paused on frame 12 of 24 — ▶ Play to watch it move\./)
    expect(hint()).not.toMatch(/open the Filmstrip/)
  })
})

describe('the pads', () => {
  it('a pair sets both pads at once, and starts the morph from its first frame', () => {
    const { seen } = open(false)
    fireEvent.click(screen.getByRole('button', { name: 'Clear Shape A' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear Shape B' }))
    expect(pad('Shape A').getAttribute('aria-label')).toBe('Shape A, empty')
    expect(pad('Shape B').getAttribute('aria-label')).toBe('Shape B, empty')
    expect(screen.getByText(/Both pads are empty/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Circle → Heart' }))
    expect(pad('Shape A').getAttribute('aria-label')).toBe('Shape A, 1 stroke')
    expect(pad('Shape B').getAttribute('aria-label')).toBe('Shape B, 1 stroke')
    expect(seen).toEqual([true])
    expect(readout()).toBe('frame 1 of 24')
  })

  it('brings a drawing back with Undo after Clear, and has nothing to undo at first', () => {
    open()
    const undoA = screen.getByRole('button', { name: 'Undo in Shape A' }) as HTMLButtonElement
    expect(undoA.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Clear Shape A' }))
    expect(pad('Shape A').getAttribute('aria-label')).toBe('Shape A, empty')
    expect(screen.getByText(/Shape A is empty, so Shape B fades in/)).toBeTruthy()
    fireEvent.click(undoA)
    expect(pad('Shape A').getAttribute('aria-label')).toBe('Shape A, 1 stroke')
    expect(undoA.disabled).toBe(true)
  })

  it('takes back one pad’s half of a pair with that pad’s Undo, as the hint says', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Clear Shape B' }))
    fireEvent.click(screen.getByRole('button', { name: 'Circle → Heart' }))
    expect(document.querySelector('.morph .lab-hint')!.textContent).toMatch(
      /a pad’s Undo takes back its own last change — a stroke, a Clear, or its half of a pair/,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Undo in Shape A' }))
    /* A has its square back; B still has the heart, not the empty pad it had before the pair */
    expect(pad('Shape A').getAttribute('aria-label')).toBe('Shape A, 1 stroke')
    expect(pad('Shape B').getAttribute('aria-label')).toBe('Shape B, 1 stroke')
    fireEvent.click(screen.getByRole('button', { name: 'Undo in Shape B' }))
    expect(pad('Shape B').getAttribute('aria-label')).toBe('Shape B, empty')
  })

  it('swaps the two drawings, each pad able to undo its own half', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Clear Shape B' }))
    fireEvent.click(screen.getByRole('button', { name: '⇄ Swap' }))
    expect(pad('Shape A').getAttribute('aria-label')).toBe('Shape A, empty')
    expect(pad('Shape B').getAttribute('aria-label')).toBe('Shape B, 1 stroke')
    fireEvent.click(screen.getByRole('button', { name: 'Undo in Shape A' }))
    expect(pad('Shape A').getAttribute('aria-label')).toBe('Shape A, 1 stroke')
  })

  it('draws one stroke per finger: two fingers down together are two strokes, not one', () => {
    open()
    const a = sized(pad('Shape A'))
    fireEvent.pointerDown(a, at(1, 10, 10))
    fireEvent.pointerDown(a, at(2, 90, 90))
    fireEvent.pointerMove(a, at(1, 30, 10))
    fireEvent.pointerMove(a, at(2, 90, 70))
    fireEvent.pointerUp(a, at(1, 30, 10))
    fireEvent.pointerUp(a, at(2, 90, 70))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 3 strokes')
    /* a cancelled stroke was never finished, so it does not join the drawing */
    fireEvent.pointerDown(a, at(3, 50, 50))
    fireEvent.pointerMove(a, at(3, 60, 60))
    fireEvent.pointerCancel(a, at(3, 60, 60))
    fireEvent.pointerUp(a, at(3, 60, 60))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 3 strokes')
  })

  it('keeps a stroke whose pad moved under it, rather than leaving its ink uncounted', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(screen.getByRole('button', { name: '+ Add keyframe' }))
    const b = sized(pad('Shape B'))
    /* the star is one stroke, so B starts at one */
    expect(strokesIn(b)).toBe(1)
    fireEvent.pointerDown(b, at(1, 20, 20))
    fireEvent.pointerMove(b, at(1, 40, 30))
    fireEvent.pointerMove(b, at(1, 60, 40))
    /* the pad moves while the pen is down: its node moves with it, the browser lets go of the
       pointer, and the lift lands on the pad that now sits under it — C, with no pen for it */
    fireEvent.click(screen.getByRole('button', { name: 'Move Shape B later' }))
    const moved = pad('Shape C')
    expect(moved).toBe(b)
    fireEvent.lostPointerCapture(moved, at(1, 60, 40))
    fireEvent.pointerUp(pad('Shape B'), at(1, 60, 40))
    /* what was drawn up to then joins the drawing, counted and shown alike */
    expect(strokesIn(moved)).toBe(2)
    /* and no pen is left down on it: a repaint shows the drawing and nothing besides */
    fireEvent.click(screen.getByRole('button', { name: 'Shape C tint: Gold' }))
    expect(marks(moved)).toHaveLength(strokesIn(moved))
    /* the pad the lift landed on drew nothing of it */
    expect(pad('Shape B').getAttribute('aria-label')).toBe('Shape B, empty')
  })

  it('shows on each pad what the drawing holds — ink and strokes agree once a pen lifts', () => {
    const { marks } = recordCanvases()
    open()
    const a = sized(pad('Shape A'))
    /* the check every test below leans on: the opening square is one stroke and one mark */
    expect(marks(a)).toHaveLength(strokesIn(a))
    fireEvent.pointerDown(a, at(1, 20, 20))
    fireEvent.pointerMove(a, at(1, 40, 20))
    fireEvent.pointerUp(a, at(1, 40, 20))
    expect(strokesIn(a)).toBe(2)
    expect(marks(a)).toHaveLength(2)
  })

  it('refuses a stroke on a full pad from the first touch, leaving no ink the morph has not got', () => {
    const { marks } = recordCanvases()
    open()
    const a = sized(pad('Shape A'))
    /* the square and 127 taps: as many strokes as a morph can follow */
    for (let i = 0; i < 127; i++) {
      const p = at(1, 4 + (i % 30) * 3, 4 + Math.floor(i / 30) * 3)
      fireEvent.pointerDown(a, p)
      fireEvent.pointerUp(a, p)
    }
    expect(a.getAttribute('aria-label')).toBe('Shape A, 128 strokes, full')
    expect(marks(a)).toHaveLength(128)

    fireEvent.pointerDown(a, at(1, 30, 50))
    /* on the page, and said aloud (80c) */
    expect(document.querySelector('.morph .lab-warn')!.textContent).toMatch(/Shape A is full/)
    expect(said()).toMatch(/Shape A is full/)
    fireEvent.pointerMove(a, at(1, 50, 50))
    fireEvent.pointerMove(a, at(1, 70, 50))
    /* nothing drawn while the finger is down, either: ink that vanishes on lifting is a lie too */
    expect(marks(a)).toHaveLength(128)
    fireEvent.pointerUp(a, at(1, 70, 50))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 128 strokes, full')
    expect(marks(a)).toHaveLength(128)
  })

  /* a browser with WebGPU may hand over a GPU the second time it is asked: right after one is lost
     there may be none until its GPU process is back, which is what the veil's Try again is for */
  it('says the looks wait where the browser has WebGPU but handed over no GPU', async () => {
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      value: { requestAdapter: async () => null },
    })
    try {
      open()
      expect(await screen.findByText(/would not hand over a GPU/)).toBeTruthy()
      const soft = button('Soft')
      expect(button('Try again')).toBeTruthy()
      /* the room hears of the stage's phase a render after the stage shows it */
      await waitFor(() => expect(soft.disabled).toBe(true))
      expect(document.getElementById(soft.getAttribute('aria-describedby')!)?.textContent).toMatch(
        /^A look is how the stage draws, so it waits for the stage/,
      )
    } finally {
      delete (navigator as { gpu?: unknown }).gpu
    }
  })

  it('takes back the ink of a stroke refused because another finger filled the pad first', () => {
    const { marks } = recordCanvases()
    open()
    const a = sized(pad('Shape A'))
    for (let i = 0; i < 126; i++) {
      const p = at(1, 4 + (i % 30) * 3, 4 + Math.floor(i / 30) * 3)
      fireEvent.pointerDown(a, p)
      fireEvent.pointerUp(a, p)
    }
    expect(strokesIn(a)).toBe(127)
    /* two fingers down on a pad with room for one more stroke: both are drawing … */
    fireEvent.pointerDown(a, at(1, 20, 80))
    fireEvent.pointerDown(a, at(2, 80, 80))
    fireEvent.pointerMove(a, at(1, 30, 80))
    fireEvent.pointerMove(a, at(2, 70, 80))
    /* … the first to lift takes the last place, and the second is refused */
    fireEvent.pointerUp(a, at(1, 30, 80))
    fireEvent.pointerUp(a, at(2, 70, 80))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 128 strokes, full')
    expect(marks(a)).toHaveLength(128)
  })

  it('draws with the brush chosen, and Medium is as thick as the pairs’ own Medium lines', () => {
    const { marks } = recordCanvases()
    open()
    const a = sized(pad('Shape A'))
    const width: Record<string, number> = {}
    for (const [i, brush] of ['Fine', 'Bold', 'Medium'].entries()) {
      fireEvent.click(screen.getByRole('button', { name: brush }))
      expect(screen.getByRole('button', { name: brush }).getAttribute('aria-pressed')).toBe('true')
      const y = 20 + i * 20
      fireEvent.pointerDown(a, at(1, 20, y))
      fireEvent.pointerMove(a, at(1, 60, y))
      /* the line under the finger, and the stroke it leaves, are the same width */
      const drawing = marks(a).at(-1)!.width
      fireEvent.pointerUp(a, at(1, 60, y))
      width[brush] = marks(a).at(-1)!.width
      expect(drawing).toBe(width[brush])
    }
    expect(width.Fine).toBeLessThan(width.Medium)
    expect(width.Medium).toBeLessThan(width.Bold)
    /* the opening square: a preset, drawn in Medium (morph.ts) */
    expect(marks(a)[0].width).toBe(width.Medium)
  })

  it('takes the screen’s new pixels when only the ratio changes and the box stays put', () => {
    /* a media query list per query asked, with its listeners: the browser's side of
       `(resolution: Ndppx)` no longer matching once a window is on a denser screen */
    const asked: { query: string; on: Set<() => void> }[] = []
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = { query, on: new Set<() => void>() }
      asked.push(list)
      return {
        matches: false,
        media: query,
        addEventListener: (_: string, f: () => void) => list.on.add(f),
        removeEventListener: (_: string, f: () => void) => list.on.delete(f),
      } as unknown as MediaQueryList
    })
    const had = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
    const ratio = (r: number) =>
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: r })
    const change = () => act(() => asked.flatMap((l) => [...l.on]).forEach((f) => f()))
    try {
      ratio(1)
      open()
      const a = pad('Shape A') as HTMLCanvasElement
      /* a 188 css px box, which nothing here will ever change */
      Object.defineProperty(a, 'clientWidth', { configurable: true, value: 188 })
      change()
      expect([a.width, a.height]).toEqual([188, 188])
      /* dragged to a screen of twice the pixels: the same box, twice the backing store */
      ratio(2)
      change()
      expect([a.width, a.height]).toEqual([376, 376])
      /* and it now waits on the new ratio, having let go of the old */
      const live = asked.filter((l) => l.on.size > 0).map((l) => l.query)
      expect(new Set(live)).toEqual(new Set(['(resolution: 2dppx)']))
      /* one listener a pad, and a pad that goes takes its own with it: kept, the next change
         would re-arm it for ever and size a canvas nobody can see */
      const listening = () =>
        asked.filter((l) => l.query.startsWith('(resolution')).reduce((n, l) => n + l.on.size, 0)
      expect(listening()).toBe(2)
      fireEvent.click(button('+ Add keyframe'))
      expect(listening()).toBe(3)
      fireEvent.click(button('Remove Shape C'))
      expect(listening()).toBe(2)
      cleanup()
      expect(listening()).toBe(0)
    } finally {
      if (had) Object.defineProperty(window, 'devicePixelRatio', had)
      else delete (window as { devicePixelRatio?: number }).devicePixelRatio
    }
  })

  it('repaints a pad the browser hands back blank, from the drawing it still has', () => {
    const { marks, wipe } = recordCanvases()
    open()
    for (const name of ['Shape A', 'Shape B'] as const) {
      const c = pad(name)
      expect(marks(c)).toHaveLength(1)
      /* a GPU reset: Chrome drops every 2D canvas's pixels and gives each back empty */
      wipe(c)
      fireEvent(c, new Event('contextrestored'))
      expect(marks(c)).toHaveLength(strokesIn(c))
    }
  })
})

/* ---------------------------------------------------------------------------- keyframes -- */

const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const pressed = (name: string) => button(name).getAttribute('aria-pressed')
const said = () => document.querySelector('.morph [aria-live="polite"]')?.textContent
const padNames = () =>
  screen.getAllByRole('img', { name: /^Shape [A-H], / }).map((c) => c.getAttribute('aria-label'))
/** a drag across a pad: one finished stroke */
function draw(c: HTMLElement, y: number) {
  sized(c)
  fireEvent.pointerDown(c, at(1, 20, y))
  fireEvent.pointerMove(c, at(1, 70, y))
  fireEvent.pointerUp(c, at(1, 70, y))
}
const step = () => document.querySelector('.morph-scrub-step')?.textContent ?? null

describe('the keyframes', () => {
  it('opens on two, Square → Star, as it always has, with one button to add a third', () => {
    const { marks } = recordCanvases()
    open(false)
    expect(padNames()).toEqual(['Shape A, 1 stroke', 'Shape B, 1 stroke'])
    expect(marks(pad('Shape A'))[0].points).toBe(PRESETS.square[0].points.length)
    expect(marks(pad('Shape B'))[0].points).toBe(PRESETS.star[0].points.length)
    expect(readout()).toBe('frame 12 of 24')
    expect(step()).toBeNull()
    expect(screen.getByRole('img', { name: /^The morph:/ }).getAttribute('aria-label')).toBe(
      'The morph: Shape A becoming Shape B, frame by frame',
    )
    expect(button('⇄ Swap')).toBeTruthy()
    expect(button('+ Add keyframe').disabled).toBe(false)
    /* the two can change places, but neither can go: a morph is two drawings at least */
    expect(button('Remove Shape A').disabled).toBe(true)
    expect(button('Remove Shape B').disabled).toBe(true)
    expect(button('Move Shape A earlier').disabled).toBe(true)
    expect(button('Move Shape B later').disabled).toBe(true)
  })

  it('adds an empty pad after the last, in the next tint, says so, and plays through it', () => {
    open(false)
    fireEvent.click(button('+ Add keyframe'))
    expect(padNames()).toEqual(['Shape A, 1 stroke', 'Shape B, 1 stroke', 'Shape C, empty'])
    expect(pressed('Shape C tint: Coral')).toBe('true')
    expect(said()).toBe('Shape C added at the end: an empty pad, drawing in Coral.')
    /* 24 frames a step, the shared one counted once: 47, and the playhead stays where it was */
    expect(readout()).toBe('frame 12 of 47A → B')
    expect(step()).toBe('A → B')
    expect(scrub().getAttribute('aria-valuetext')).toBe('frame 12 of 47, Shape A becoming Shape B')
    expect(screen.getByRole('img', { name: /^The morph:/ }).getAttribute('aria-label')).toBe(
      'The morph: Shape A becoming Shape B, then Shape C, frame by frame',
    )
    expect(document.querySelector('.morph .lab-hint')!.textContent).toMatch(
      /^Shape C is empty, so the morph fades there/,
    )
    expect(button('⇄ Reverse')).toBeTruthy()
    /* and the glyphs under each pad are said once on screen, beside the drawing they move */
    expect(document.querySelector('.morph .lab-hint')!.textContent).toContain(
      'Under each pad, ← and → move that drawing earlier or later, and ✕ takes it out (Put it back brings it back).',
    )
    for (const name of ['Shape A', 'Shape B', 'Shape C'])
      expect(button(`Remove ${name}`).disabled).toBe(false)
  })

  it('stops at eight, saying why where it can be read, and takes focus off the button it turns off', () => {
    open()
    const add = button('+ Add keyframe')
    for (let i = 0; i < 5; i++) fireEvent.click(add)
    add.focus()
    fireEvent.click(add)
    expect(padNames().map((n) => n!.slice(0, 7))).toEqual(
      ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((l) => `Shape ${l}`),
    )
    expect(add.disabled).toBe(true)
    const why = document.getElementById(add.getAttribute('aria-describedby')!)
    expect(why?.textContent).toMatch(/^Eight drawings is as many as one morph holds/)
    /* a disabled button cannot hold focus: it goes to the pad that was just added */
    expect(document.activeElement).toBe(button('Remove Shape H'))
    /* each new pad the swatch after the last pad's: C to H are Coral to Lime, after B's Sky */
    expect(pressed('Shape C tint: Coral')).toBe('true')
    expect(pressed('Shape H tint: Lime')).toBe('true')
  })

  it('moves a keyframe whole — its drawing, its Undo and its tint — with focus following it', () => {
    open()
    fireEvent.click(button('+ Add keyframe'))
    draw(pad('Shape C'), 30)
    draw(pad('Shape C'), 60)
    fireEvent.click(button('Shape C tint: Gold'))
    const moving = button('Move Shape C earlier')
    moving.focus()
    fireEvent.click(moving)
    expect(padNames()).toEqual(['Shape A, 1 stroke', 'Shape B, 2 strokes', 'Shape C, 1 stroke'])
    expect(pressed('Shape B tint: Gold')).toBe('true')
    expect(pressed('Shape C tint: Sky')).toBe('true')
    expect(said()).toBe('Shape C moved earlier: it is Shape B now.')
    expect(document.activeElement).toBe(button('Move Shape B earlier'))
    /* its Undo is its own: the stroke it was given last comes off, not the star's history */
    fireEvent.click(button('Undo in Shape B'))
    expect(padNames()).toEqual(['Shape A, 1 stroke', 'Shape B, 1 stroke', 'Shape C, 1 stroke'])
    fireEvent.click(button('Undo in Shape B'))
    expect(padNames()[1]).toBe('Shape B, empty')
    expect(button('Undo in Shape C').disabled).toBe(true)

    /* to the front, where "earlier" is a wall: focus to the arrow that still goes somewhere */
    fireEvent.click(button('Move Shape B earlier'))
    expect(padNames()[0]).toBe('Shape A, empty')
    expect(button('Move Shape A earlier').disabled).toBe(true)
    expect(document.activeElement).toBe(button('Move Shape A later'))
  })

  it('takes a keyframe out with a way back that restores its drawing, Undo, tint and place', () => {
    open()
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('+ Add keyframe'))
    draw(pad('Shape C'), 30)
    draw(pad('Shape C'), 60)
    fireEvent.click(button('Shape C tint: Mint'))
    fireEvent.click(button('Remove Shape C'))
    expect(padNames()).toEqual(['Shape A, 1 stroke', 'Shape B, 1 stroke', 'Shape C, empty'])
    expect(document.querySelector('.morph-removed')?.textContent).toBe(
      'Shape C removed — Put it back',
    )
    expect(said()).toBe('Shape C removed. Put it back is after the pads.')
    /* focus where a second press cannot take a second keyframe */
    expect(document.activeElement).toBe(button('Put it back'))

    fireEvent.click(button('Put it back'))
    expect(padNames()).toEqual([
      'Shape A, 1 stroke',
      'Shape B, 1 stroke',
      'Shape C, 2 strokes',
      'Shape D, empty',
    ])
    expect(pressed('Shape C tint: Mint')).toBe('true')
    expect(said()).toBe('Shape C put back, with its drawing and its Undo.')
    expect(document.activeElement).toBe(button('Remove Shape C'))
    expect(screen.queryByRole('button', { name: 'Put it back' })).toBeNull()
    fireEvent.click(button('Undo in Shape C'))
    expect(padNames()[2]).toBe('Shape C, 1 stroke')
  })

  it('keeps the playhead inside the morph when the drawing it stood on is taken away', () => {
    open()
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.change(scrub(), { target: { value: '1' } })
    expect([readout(), step()]).toEqual(['frame 70 of 70D', 'D'])
    fireEvent.click(button('Remove Shape D'))
    /* the end it was on has gone: it is on the new end, not on a frame the morph has not got */
    expect([readout(), step()]).toEqual(['frame 47 of 47C', 'C'])
    /* and a drawing added after the playhead leaves it on the very picture it was showing */
    fireEvent.change(scrub(), { target: { value: String(30 / 46) } })
    fireEvent.click(button('+ Add keyframe'))
    expect([readout(), step()]).toEqual(['frame 31 of 70B → C', 'B → C'])
  })

  it('keeps every keyframe taken out until it is put back, whatever changes in between', () => {
    open()
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('+ Add keyframe'))
    /* two drawings somebody made: C one line, D two */
    draw(pad('Shape C'), 40)
    draw(pad('Shape D'), 30)
    draw(pad('Shape D'), 60)
    const line = () => document.querySelector('.morph-removed')?.textContent ?? null
    fireEvent.click(button('Remove Shape C'))
    fireEvent.click(button('Shape A tint: Rose'))
    /* D stands third now, so it is Shape C that goes: both are waiting, the newest named */
    fireEvent.click(button('Remove Shape C'))
    expect(padNames()).toEqual(['Shape A, 1 stroke', 'Shape B, 1 stroke'])
    expect(line()).toBe('Shape C removed (2 waiting) — Put it back')
    /* ⚠️ THE CHANGE THAT USED TO END THE OFFER, and both drawings with it: a new pad */
    fireEvent.click(button('+ Add keyframe'))
    expect(line()).toBe('Shape C removed (2 waiting) — Put it back')

    /* the newest first, back in its place */
    fireEvent.click(button('Put it back'))
    expect(said()).toBe('Shape C put back, with its drawing and its Undo.')
    expect(padNames()).toEqual([
      'Shape A, 1 stroke',
      'Shape B, 1 stroke',
      'Shape C, 2 strokes',
      'Shape D, empty',
    ])
    expect(line()).toBe('Shape C removed — Put it back')
    /* and the one before it, in front of it again: C and D as drawn, the new pad after them */
    fireEvent.click(button('Put it back'))
    expect(padNames()).toEqual([
      'Shape A, 1 stroke',
      'Shape B, 1 stroke',
      'Shape C, 1 stroke',
      'Shape D, 2 strokes',
      'Shape E, empty',
    ])
    expect(line()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Put it back' })).toBeNull()
  })

  it('keeps a drawing waiting across a move, and across a preset that adds a keyframe', () => {
    open()
    fireEvent.click(button('+ Add keyframe'))
    draw(pad('Shape C'), 40)
    fireEvent.click(button('+ Add keyframe'))
    const line = () => document.querySelector('.morph-removed')?.textContent ?? null
    fireEvent.click(button('Remove Shape C'))
    expect(line()).toBe('Shape C removed — Put it back')
    /* a move is a change to the keyframes, and the drawing still waits */
    fireEvent.click(button('Move Shape A later'))
    expect(line()).toBe('Shape C removed — Put it back')
    /* the empty pad goes without an offer, so two remain, and three shapes need a third pad */
    fireEvent.click(button('Remove Shape C'))
    fireEvent.click(button('Circle → Square → Star'))
    expect(padNames()).toHaveLength(3)
    expect(line()).toBe('Shape C removed — Put it back')
    fireEvent.click(button('Put it back'))
    expect(padNames()).toContain('Shape C, 1 stroke')
  })

  it('hides the way back while the morph is full, and reaches a drawing behind it', () => {
    open()
    fireEvent.click(button('+ Add keyframe'))
    draw(pad('Shape C'), 40)
    fireEvent.click(button('Remove Shape C'))
    for (let i = 0; i < 6; i++) fireEvent.click(button('+ Add keyframe'))
    expect(padNames()).toHaveLength(8)
    /* no room to put one back: the offer is not made, rather than made and refused */
    expect(document.querySelector('.morph-removed')).toBeNull()
    /* making room with a pad nobody drew in: that pad has nothing to lose, so it does not stand
       in front of the drawing waiting — which is the one that comes back */
    fireEvent.click(button('Remove Shape H'))
    expect(said()).toBe(
      'Shape H removed: nothing was drawn in it, so there is nothing to put back.',
    )
    expect(document.querySelector('.morph-removed')?.textContent).toBe(
      'Shape C removed — Put it back',
    )
    expect(document.activeElement).toBe(button('Put it back'))
    fireEvent.click(button('Put it back'))
    expect(padNames()).toHaveLength(8)
    expect(padNames()[2]).toBe('Shape C, 1 stroke')
    expect(document.querySelector('.morph-removed')).toBeNull()
    /* and with nothing waiting, focus after removing an empty pad goes to + Add keyframe, never
       to the next pad's ✕ */
    fireEvent.click(button('Remove Shape H'))
    expect(document.activeElement).toBe(button('+ Add keyframe'))
  })

  it('puts a keyframe taken out back where it stands in the order turned round', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('+ Add keyframe'))
    draw(pad('Shape C'), 40)
    draw(pad('Shape D'), 30)
    draw(pad('Shape D'), 60)
    /* A the square in Sky, B the star in Sky, C a line in Coral, D two lines in Gold */
    fireEvent.click(button('Remove Shape B'))
    fireEvent.click(button('⇄ Reverse'))
    fireEvent.click(button('Put it back'))
    /* A B C D turned round is D C B A: the star third, not second where it stood before */
    expect(padNames()).toEqual([
      'Shape A, 2 strokes',
      'Shape B, 1 stroke',
      'Shape C, 1 stroke',
      'Shape D, 1 stroke',
    ])
    expect(marks(pad('Shape C'))[0].points).toBe(PRESETS.star[0].points.length)
    expect(marks(pad('Shape D'))[0].points).toBe(PRESETS.square[0].points.length)
    expect(
      ['Gold', 'Coral', 'Sky', 'Sky'].map((c, i) => pressed(`Shape ${'ABCD'[i]} tint: ${c}`)),
    ).toEqual(['true', 'true', 'true', 'true'])
  })

  it('runs a preset from A on, adding keyframes it needs and never taking one away', () => {
    const { marks } = recordCanvases()
    const { seen } = open(false)
    const shows = (name: string) => marks(pad(name))[0]?.points
    fireEvent.click(button('Circle → Square → Star'))
    expect(padNames()).toEqual(['Shape A, 1 stroke', 'Shape B, 1 stroke', 'Shape C, 1 stroke'])
    expect([shows('Shape A'), shows('Shape B'), shows('Shape C')]).toEqual(
      [PRESETS.circle, PRESETS.square, PRESETS.star].map((d) => d[0].points.length),
    )
    expect(said()).toBe('Circle → Square → Star: Shape C added for it.')
    expect(seen).toEqual([true])
    expect(readout()).toBe('frame 1 of 47A')
    /* a new pad takes a new tint, and a preset leaves the tints alone */
    expect(pressed('Shape C tint: Coral')).toBe('true')

    /* a shorter run sets A and B and leaves C as it stands */
    fireEvent.click(button('Circle → Heart'))
    expect([shows('Shape A'), shows('Shape B'), shows('Shape C')]).toEqual(
      [PRESETS.circle, PRESETS.heart, PRESETS.star].map((d) => d[0].points.length),
    )
    expect(padNames()).toHaveLength(3)
    /* each pad it changed can take its own part back: B the square, A nothing (it was already
       the circle, which is no change at all), C the empty pad it was added as */
    fireEvent.click(button('Undo in Shape B'))
    expect(shows('Shape B')).toBe(PRESETS.square[0].points.length)
    fireEvent.click(button('Undo in Shape A'))
    expect(shows('Shape A')).toBe(PRESETS.square[0].points.length)
    fireEvent.click(button('Undo in Shape C'))
    expect(padNames()[2]).toBe('Shape C, empty')
  })

  it('turns the order round for more than two, each drawing taking its tint, each pad its Undo', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(button('Circle → Square → Star'))
    fireEvent.click(button('Shape A tint: Lilac'))
    fireEvent.click(button('⇄ Reverse'))
    const shows = (name: string) => marks(pad(name))[0]?.points
    expect([shows('Shape A'), shows('Shape B'), shows('Shape C')]).toEqual(
      [PRESETS.star, PRESETS.square, PRESETS.circle].map((d) => d[0].points.length),
    )
    expect(
      ['A', 'B', 'C'].map(
        (l) => PALETTE.find((p) => pressed(`Shape ${l} tint: ${p.name}`) === 'true')?.name,
      ),
    ).toEqual(['Coral', 'Sky', 'Lilac'])
    expect(said()).toBe('Order reversed: Shape A is what Shape C was.')
    fireEvent.click(button('Undo in Shape A'))
    expect(shows('Shape A')).toBe(PRESETS.circle[0].points.length)
  })

  it('draws each pad in its own tint, chosen from named swatches with one tab stop', () => {
    const { marks } = recordCanvases()
    open()
    const b = pad('Shape B')
    const sky = 'rgb(140 217 255)'
    expect(marks(b)[0].colour).toBe(sky)
    fireEvent.click(button('Shape B tint: Coral'))
    expect(marks(b)[0].colour).toBe('rgb(255 128 112)')
    expect(marks(pad('Shape A'))[0].colour).toBe(sky)
    /* one of eight pressed, and only it in the Tab order */
    const group = screen.getByRole('group', { name: 'Shape B tint' })
    const swatches = [...group.querySelectorAll('button')]
    expect(swatches.map((s) => s.getAttribute('aria-label'))).toEqual(
      PALETTE.map((p) => `Shape B tint: ${p.name}`),
    )
    expect(swatches.filter((s) => s.getAttribute('aria-pressed') === 'true')).toEqual([swatches[1]])
    expect(swatches.filter((s) => s.tabIndex === 0)).toEqual([swatches[1]])
    /* ← and → choose the next and are taken, so the page's own arrows do not leave the Lab */
    swatches[1].focus()
    expect(fireEvent.keyDown(swatches[1], { key: 'ArrowRight' })).toBe(false)
    expect(pressed('Shape B tint: Gold')).toBe('true')
    expect(document.activeElement).toBe(button('Shape B tint: Gold'))
    expect(marks(b)[0].colour).toBe('rgb(255 204 77)')
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(pressed('Shape B tint: Snow')).toBe('true')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(pressed('Shape B tint: Snow')).toBe('true')
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(pressed('Shape B tint: Sky')).toBe('true')
    /* a tint is not a drawing: nothing to undo for it */
    expect(button('Undo in Shape B').disabled).toBe(true)
  })

  it('scrubs and steps the whole sequence, saying which drawing or which two it is between', () => {
    const { seen } = open(true)
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.change(scrub(), { target: { value: String(23 / 46) } })
    expect(seen).toEqual([false])
    expect([readout(), step()]).toEqual(['frame 24 of 47B', 'B'])
    expect(scrub().getAttribute('aria-valuetext')).toBe('frame 24 of 47, Shape B')
    fireEvent.click(button('Next frame'))
    expect(step()).toBe('B → C')
    expect(said()).toBe('frame 25 of 47, Shape B becoming Shape C')
    fireEvent.click(button('Back a frame'))
    fireEvent.click(button('Back a frame'))
    expect([readout(), step()]).toEqual(['frame 23 of 47A → B', 'A → B'])
    fireEvent.change(scrub(), { target: { value: '1' } })
    expect([readout(), step()]).toEqual(['frame 47 of 47C', 'C'])
    /* the Frames control is per step now, and says the whole as well */
    const frames = screen.getByRole('slider', { name: /Frames per step/ })
    fireEvent.change(frames, { target: { value: '5' } })
    expect(frames.getAttribute('aria-valuetext')).toBe('5 frames a step, 9 in all')
    expect(readout()).toBe('frame 9 of 9C')
  })
})

describe('playback', () => {
  it('plays and pauses through the room’s own running', () => {
    const { seen } = open(false)
    fireEvent.click(screen.getByRole('button', { name: '▶ Play' }))
    expect(screen.getByRole('button', { name: '⏸ Pause' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '⏸ Pause' }))
    expect(screen.getByRole('button', { name: '▶ Play' })).toBeTruthy()
    expect(seen).toEqual([true, false])
  })

  it('pauses when scrubbed, and says which frame it is on, the ends being the drawings', () => {
    const { seen } = open(true)
    fireEvent.change(scrub(), { target: { value: '1' } })
    expect(seen).toEqual([false])
    expect(screen.getByRole('button', { name: '▶ Play' })).toBeTruthy()
    expect(readout()).toBe('frame 24 of 24')
    expect(scrub().getAttribute('aria-valuetext')).toBe('frame 24 of 24')
    fireEvent.change(scrub(), { target: { value: '0' } })
    expect(readout()).toBe('frame 1 of 24')
    expect(scrub().getAttribute('aria-valuetext')).toBe('frame 1 of 24')
  })

  it('offers Loop or Ping-pong and Glide or Melt as switches that say which is on', () => {
    open()
    for (const [on, off] of [
      ['Loop', 'Ping-pong'],
      ['Glide', 'Melt'],
    ]) {
      expect(screen.getByRole('button', { name: on }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByRole('button', { name: off }).getAttribute('aria-pressed')).toBe('false')
      fireEvent.click(screen.getByRole('button', { name: off }))
      expect(screen.getByRole('button', { name: on }).getAttribute('aria-pressed')).toBe('false')
      expect(screen.getByRole('button', { name: off }).getAttribute('aria-pressed')).toBe('true')
    }
  })

  it('answers its keys once it has focus, and not keys meant for a control inside it', () => {
    const { root, seen } = open(false)
    fireEvent.keyDown(root, { key: 'ArrowRight' })
    expect(readout()).toBe('frame 13 of 24')
    /* said aloud: a step by hand is the one move nothing else announces */
    expect(root.querySelector('[aria-live="polite"]')?.textContent).toBe('frame 13 of 24')
    fireEvent.keyDown(root, { key: 'ArrowLeft' })
    fireEvent.keyDown(root, { key: 'ArrowLeft' })
    expect(readout()).toBe('frame 11 of 24')
    fireEvent.keyDown(root, { key: 'm' })
    expect(screen.getByRole('button', { name: 'Melt' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(root, { key: 'L' })
    expect(screen.getByRole('button', { name: 'Ping-pong' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    fireEvent.keyDown(root, { key: 'f' })
    expect(thumbs()).toHaveLength(24)
    fireEvent.keyDown(root, { key: ' ' })
    expect(seen.at(-1)).toBe(true)
    /* Space on the Play button is the button's, not the wrapper's as well */
    const before = seen.length
    fireEvent.keyDown(screen.getByRole('button', { name: '⏸ Pause' }), { key: ' ' })
    expect(seen).toHaveLength(before)
    /* nor a key held with a modifier, which belongs to the browser */
    fireEvent.keyDown(root, { key: 'f', ctrlKey: true })
    expect(thumbs()).toHaveLength(24)
  })

  it('is reached with Tab, and a frame stepped by key pauses the room as the buttons do', () => {
    const { root, seen } = open(true)
    /* a wrapper Tab skips has keys nobody can press */
    expect(root.tabIndex).toBe(0)
    root.focus()
    expect(document.activeElement).toBe(root)
    fireEvent.keyDown(root, { key: 'ArrowRight' })
    expect(seen).toEqual([false])
    expect(readout()).toBe('frame 2 of 24')
    expect(screen.getByRole('button', { name: '▶ Play' })).toBeTruthy()
  })

  it('names its keys only where there is a keyboard to press them', () => {
    const hint = () => document.querySelector('.morph .lab-hint')!.textContent
    open()
    expect(hint()).toMatch(/Keys, once it has focus: Space plays/)
    cleanup()
    /* a phone or a tablet in the hand: the query pointerKind.ts asks */
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query === '(hover: none) and (pointer: coarse)',
          media: query,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList,
    )
    open()
    expect(hint()).toMatch(/Draw in either pad/)
    expect(hint()).not.toMatch(/Keys|Space/)
    /* the pads' own ← → ✕ are not keys, and a phone is where they most need words */
    fireEvent.click(button('+ Add keyframe'))
    draw(pad('Shape C'), 40)
    expect(hint()).toMatch(/^Draw in any pad: .* Under each pad, ← and → move that drawing/)
  })

  it('says what the arrows under two pads do, since they act there, and leaves out the ✕', () => {
    open()
    const hint = () => document.querySelector('.morph .lab-hint')!.textContent
    expect(hint()).toMatch(
      /^Draw in either pad: .*Melt blends one outline into the other\. Under each pad, ← and → move that drawing, with its tint and its Undo, to the other place\. Paused/,
    )
    /* the ✕ is off at two, so the hint does not offer it */
    expect(button('Remove Shape A').disabled).toBe(true)
    expect(hint()).not.toContain('✕')
    /* and what it says is so: A's arrow sends its Coral, and an Undo holding the square, to B */
    fireEvent.click(button('Shape A tint: Coral'))
    fireEvent.click(button('Clear Shape A'))
    fireEvent.click(button('Move Shape A later'))
    expect(padNames()).toEqual(['Shape A, 1 stroke', 'Shape B, empty'])
    expect(pressed('Shape B tint: Coral')).toBe('true')
    /* ⚠️ BOTH DRAWINGS ARE ONE STROKE, so the counts below cannot tell whose Undo is whose: the
       star, now in A, came with no history, which ⇄ Swap's way (each pad keeping its own) would
       not give — A's Undo would still hold the Clear */
    expect(button('Undo in Shape A').disabled).toBe(true)
    fireEvent.click(button('Undo in Shape B'))
    expect(padNames()).toEqual(['Shape A, 1 stroke', 'Shape B, 1 stroke'])
    /* with an empty pad the opening words change, and the row's sentence stays */
    fireEvent.click(button('Clear Shape B'))
    expect(hint()).toMatch(/^Shape B is empty, .* Under each pad, ← and → move that drawing/)
  })
})

/**
 * The playhead in time. ⚠️ ONE act() PER FRAME: act batches every state change inside it into one
 * render, so a second in one act would move the readout once however far the clock went.
 */
describe('the playhead, as time passes', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  })
  afterEach(() => vi.useRealTimers())
  const wait = (ms: number) => {
    for (let t = 0; t < ms; t += 16) act(() => vi.advanceTimersByTime(16))
  }

  it('stands still while paused — a reduced-motion visitor’s one frame stays one frame', () => {
    open(false)
    expect(readout()).toBe('frame 12 of 24')
    wait(1500)
    expect(readout()).toBe('frame 12 of 24')
  })

  it('moves at the speed it says: a second at 12 frames a second is twelve frames on', () => {
    open(true)
    expect(readout()).toBe('frame 1 of 24')
    /* a little over the second, for the first frame, which only starts the clock */
    wait(1050)
    expect(readout()).toBe('frame 13 of 24')
  })

  it('keeps the filmstrip’s one tab stop where focus is while it plays, so Tab can leave it', () => {
    open(true)
    fireEvent.click(screen.getByRole('button', { name: 'Filmstrip' }))
    const stops = () => thumbs().filter((b) => b.tabIndex === 0)
    const current = () => thumbs().find((b) => b.getAttribute('aria-current') === 'true')
    stops()[0].focus()
    const focused = document.activeElement
    expect(focused?.getAttribute('aria-label')).toBe('frame 1 of 24')
    /* ⚠️ MEASURED 22 Dec 2026 in Chromium: with the stop on the playhead, each Tab from a focused
       thumbnail landed on whichever thumbnail the playhead had reached since, 39 presses at 120
       frames before one left the strip. Focusing does not pause, so the playhead moves on */
    wait(1000)
    expect(current()?.getAttribute('aria-label')).not.toBe('frame 1 of 24')
    expect(stops()).toEqual([focused])
    /* once focus has left the row, the stop goes back to the frame on show */
    act(() => screen.getByRole('button', { name: 'Filmstrip' }).focus())
    expect(stops()).toEqual([current()])
  })
})

describe('the filmstrip', () => {
  it('shows every frame, follows the frame count, and jumps where a thumbnail is tapped', () => {
    open()
    expect(thumbs()).toHaveLength(0)
    const toggle = screen.getByRole('button', { name: 'Filmstrip' })
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(thumbs()).toHaveLength(24)
    expect(
      screen.getByRole('button', { name: 'frame 12 of 24' }).getAttribute('aria-current'),
    ).toBe('true')

    fireEvent.change(screen.getByRole('slider', { name: /Frames/ }), { target: { value: '5' } })
    expect(thumbs()).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'frame 5 of 5' }))
    expect(screen.getByRole('button', { name: 'frame 5 of 5' }).getAttribute('aria-current')).toBe(
      'true',
    )
    expect(thumbs().filter((b) => b.getAttribute('aria-current') === 'true')).toHaveLength(1)
    expect(scrub().getAttribute('aria-valuetext')).toBe('frame 5 of 5')
  })

  it('repaints a thumbnail when its frame changes, and never because the playhead moved', () => {
    const asked = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    const paintedIn = (selector: string) =>
      asked.mock.contexts.filter((c) => (c as HTMLElement).closest(selector)).length
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Filmstrip' }))
    expect(paintedIn('.morph-thumb')).toBe(24)

    const thumbsBefore = paintedIn('.morph-thumb')
    const padsBefore = paintedIn('.morph-pad')
    for (let k = 0; k < 3; k++) fireEvent.click(screen.getByRole('button', { name: 'Next frame' }))
    fireEvent.change(scrub(), { target: { value: '1' } })
    expect(paintedIn('.morph-thumb')).toBe(thumbsBefore)
    expect(paintedIn('.morph-pad')).toBe(padsBefore)

    /* a new style is a new picture in every frame */
    fireEvent.click(screen.getByRole('button', { name: 'Melt' }))
    expect(paintedIn('.morph-thumb')).toBe(thumbsBefore + 24)
    /* a new easing moves every frame but the two ends, which are the drawings whatever the curve */
    const melted = paintedIn('.morph-thumb')
    fireEvent.change(screen.getByRole('combobox', { name: /Easing/ }), {
      target: { value: 'linear' },
    })
    expect(paintedIn('.morph-thumb')).toBe(melted + 22)
    fireEvent.click(screen.getByRole('button', { name: 'Back a frame' }))
    expect(paintedIn('.morph-thumb')).toBe(melted + 22)
  })

  it('is one stop for Tab however many frames it holds, with the arrows moving inside it', () => {
    const { seen } = open(true)
    fireEvent.click(screen.getByRole('button', { name: 'Filmstrip' }))
    fireEvent.change(screen.getByRole('slider', { name: /Frames/ }), { target: { value: '120' } })
    expect(thumbs()).toHaveLength(120)
    /* 120 thumbnails as 120 tab stops was 120 presses between Play and the pads */
    const stops = () => thumbs().filter((b) => b.tabIndex === 0)
    expect(stops()).toHaveLength(1)
    expect(stops()[0].getAttribute('aria-current')).toBe('true')

    const press = (key: string) => {
      const on = document.activeElement!
      /* ⚠️ TAKEN, OR THE SITE'S OWN ARROWS (App.tsx) WALK THE VISITOR OUT OF THE LAB: measured,
         ArrowRight on a thumbnail went from #lab?demo=morph to #contact */
      expect(fireEvent.keyDown(on, { key }), key).toBe(false)
    }
    stops()[0].focus()
    press('ArrowRight')
    expect(seen.at(-1)).toBe(false)
    const where = () => [readout(), document.activeElement?.getAttribute('aria-label')]
    expect(where()).toEqual(['frame 2 of 120', 'frame 2 of 120'])
    press('End')
    expect(where()).toEqual(['frame 120 of 120', 'frame 120 of 120'])
    /* a row has ends: the last frame is a wall, not a way round to the first */
    press('ArrowRight')
    expect(where()).toEqual(['frame 120 of 120', 'frame 120 of 120'])
    press('Home')
    expect(where()).toEqual(['frame 1 of 120', 'frame 1 of 120'])
    press('ArrowLeft')
    expect(where()).toEqual(['frame 1 of 120', 'frame 1 of 120'])
    expect(stops()).toEqual([document.activeElement])
  })

  it('pauses where a thumbnail is tapped, as any frame chosen by hand does', () => {
    const { seen } = open(true)
    fireEvent.click(screen.getByRole('button', { name: 'Filmstrip' }))
    fireEvent.click(screen.getByRole('button', { name: 'frame 5 of 24' }))
    expect(seen).toEqual([false])
    expect(readout()).toBe('frame 5 of 24')
  })

  it('keeps the current frame in view by scrolling itself, never the page', () => {
    /* happy-dom lays nothing out, so the strip is given one: thumbnails 60 px wide with 6 between,
       in a strip 272 px across — the room at 320 */
    const into = vi.fn()
    const had = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = into
    try {
      open()
      fireEvent.click(screen.getByRole('button', { name: 'Filmstrip' }))
      const strip = document.querySelector<HTMLElement>('.morph-strip')!
      Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 272 })
      thumbs().forEach((t, k) => {
        Object.defineProperty(t, 'offsetLeft', { configurable: true, value: k * 66 })
        Object.defineProperty(t, 'offsetWidth', { configurable: true, value: 60 })
      })
      const inView = (k: number) => {
        const t = thumbs()[k]
        return (
          t.offsetLeft >= strip.scrollLeft &&
          t.offsetLeft + t.offsetWidth <= strip.scrollLeft + strip.clientWidth
        )
      }
      fireEvent.change(scrub(), { target: { value: '1' } })
      expect(readout()).toBe('frame 24 of 24')
      expect(inView(23)).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: 'Next frame' }))
      expect(readout()).toBe('frame 1 of 24')
      expect(inView(0)).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: 'Back a frame' }))
      expect(inView(23)).toBe(true)
      expect(into).not.toHaveBeenCalled()
    } finally {
      Element.prototype.scrollIntoView = had
    }
  })

  it('paints Melt’s thumbnails as the melt, one blended field each, and Glide’s as segments', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Filmstrip' }))
    const kinds = () =>
      thumbs().map((b) => [...new Set(marks(b.querySelector('canvas')!).map((m) => m.kind))])
    expect(new Set(kinds().map(String))).toEqual(new Set(['line']))
    fireEvent.click(screen.getByRole('button', { name: 'Melt' }))
    expect(new Set(kinds().map(String))).toEqual(new Set(['image']))
    for (const b of thumbs()) expect(marks(b.querySelector('canvas')!)).toHaveLength(1)
  })

  it('repaints a thumbnail the browser hands back blank, as it was', () => {
    const { marks, wipe } = recordCanvases()
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Filmstrip' }))
    const c = screen.getByRole('button', { name: 'frame 12 of 24' }).querySelector('canvas')!
    const before = [...marks(c)]
    expect(before.length).toBeGreaterThan(0)
    wipe(c)
    fireEvent(c, new Event('contextrestored'))
    expect(marks(c)).toEqual(before)
  })
})

describe('the filmstrip through several drawings', () => {
  it('shows every frame of the whole sequence, each in the tint the stage blends for it', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('Circle → Square → Star'))
    /* ⚠️ THREE TINTS, NO TWO ALIKE — A Sky, B Gold, C Coral — or B's own frame cannot tell its
       own tint from A's, which is what the opening's Sky and Sky would leave it */
    fireEvent.click(button('Shape B tint: Gold'))
    fireEvent.click(button('Filmstrip'))
    expect(thumbs()).toHaveLength(47)
    /* 25 frames a step, so one frame sits exactly halfway: B is frame 24, C frame 48 */
    fireEvent.change(screen.getByRole('slider', { name: /Frames per step/ }), {
      target: { value: '25' },
    })
    expect(thumbs()).toHaveLength(49)
    const ink = (k: number) => marks(thumbs()[k].querySelector('canvas')!)[0]?.colour
    const [sky, coral, gold] = [0, 1, 2].map(swatch)
    /* on its own frame each drawing is its own tint, and between, the blend at the EASED t: a
       quarter of the way from B to C in frames is Smooth's 4 · (¼)³ = 1/16 of the way in t, and
       halfway is halfway either way (Smooth is symmetric), so only the quarter tells them apart */
    expect(ink(0)).toBe(tintCss(sky))
    expect(ink(24)).toBe(tintCss(gold))
    expect(ink(48)).toBe(tintCss(coral))
    expect(ink(30)).toBe(tintCss(mixTint(gold, coral, 1 / 16)))
    expect(ink(36)).toBe(tintCss(mixTint(gold, coral, 0.5)))
    expect(ink(36)).not.toBe(ink(24))
    /* and Melt's, the same blend on its most inked pixel */
    fireEvent.click(button('Melt'))
    expect(ink(24)).toBe(tintCss(gold))
    expect(ink(48)).toBe(tintCss(coral))
    expect(ink(30)).toBe(tintCss(mixTint(gold, coral, 1 / 16)))
    expect(ink(36)).toBe(tintCss(mixTint(gold, coral, 0.5)))
  })

  it('repaints only the frames a tint reaches: those of the steps beside its drawing', () => {
    const asked = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    const paints = () =>
      thumbs().map(
        (b) =>
          asked.mock.contexts.filter((c) => (c as HTMLElement).closest('.morph-thumb') === b)
            .length,
      )
    open()
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('Circle → Square → Star'))
    fireEvent.click(button('Filmstrip'))
    const before = paints()
    fireEvent.click(button('Shape C tint: Mint'))
    const again = paints().flatMap((n, k) => (n > before[k] ? [k] : []))
    /* C's tint reaches from just after B (frame 23) to C (frame 46). ⚠️ NOT frame 24: Smooth
       (4x³ at the start) puts it 4/23³ = 0.0003 of the way from B, and a blend of Sky that far
       towards Coral or towards Mint is Sky to the byte either way — the same picture, so it
       keeps it. A to B is untouched */
    expect(again).toEqual(Array.from({ length: 22 }, (_, j) => 25 + j))
  })
})

describe('the filmstrip, painted as it comes into view', () => {
  /** an observer that answers when asked: `show` says which frames are near the strip's view */
  function speakingObserver() {
    const all: { told: IntersectionObserverCallback; watched: Set<Element> }[] = []
    class Fake {
      watched = new Set<Element>()
      told: IntersectionObserverCallback
      constructor(told: IntersectionObserverCallback) {
        this.told = told
        all.push(this)
      }
      observe(el: Element) {
        this.watched.add(el)
      }
      unobserve(el: Element) {
        this.watched.delete(el)
      }
      disconnect() {
        this.watched.clear()
      }
    }
    vi.stubGlobal('IntersectionObserver', Fake)
    return {
      show(near: (k: number) => boolean) {
        const live = all.at(-1)!
        const entries = thumbs()
          .filter((b) => live.watched.has(b))
          .map((b, k) => ({ target: b, isIntersecting: near(k) }))
        act(() => live.told(entries as unknown as IntersectionObserverEntry[], live as never))
      },
    }
  }
  const paintedNow = (marks: (c: Element) => Mark[]) =>
    thumbs().map((b) => marks(b.querySelector('canvas')!).length > 0)

  it('paints the frames near the view, and each frame further on as it comes near', () => {
    const { marks } = recordCanvases()
    const io = speakingObserver()
    open()
    fireEvent.click(button('Filmstrip'))
    fireEvent.change(screen.getByRole('slider', { name: /Frames per step/ }), {
      target: { value: '120' },
    })
    /* nothing yet: nothing has said where the view is */
    expect(paintedNow(marks).filter(Boolean)).toHaveLength(0)
    io.show((k) => k < 10)
    expect(paintedNow(marks).map((p, k) => p === k < 10)).not.toContain(false)
    io.show((k) => k >= 30 && k < 40)
    expect(paintedNow(marks).filter(Boolean)).toHaveLength(20)
    /* one tab stop however few are painted */
    expect(thumbs().filter((b) => b.tabIndex === 0)).toHaveLength(1)
  })

  it('repaints a frame that changed while it was away only when it comes back', () => {
    const asked = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    const painted = (k: number) =>
      asked.mock.contexts.filter((c) => (c as HTMLElement).closest('.morph-thumb') === thumbs()[k])
        .length
    const io = speakingObserver()
    open()
    fireEvent.click(button('Filmstrip'))
    io.show((k) => k < 5)
    expect([painted(2), painted(20)]).toEqual([1, 0])
    io.show(() => false)
    fireEvent.click(button('Melt'))
    /* away: nothing painted for a change nobody can see */
    expect([painted(2), painted(20)]).toEqual([1, 0])
    io.show((k) => k < 5)
    expect(painted(2)).toBe(2)
    /* back again with nothing new: the picture it has is the right one */
    io.show(() => false)
    io.show((k) => k < 5)
    expect(painted(2)).toBe(2)
  })

  it('stays lazy once its observer has spoken, however long the strip stays open', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const asked = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      const painted = (k: number) =>
        asked.mock.contexts.filter(
          (c) => (c as HTMLElement).closest('.morph-thumb') === thumbs()[k],
        ).length
      const io = speakingObserver()
      open()
      fireEvent.click(button('Filmstrip'))
      io.show((k) => k < 5)
      expect([painted(2), painted(20)]).toEqual([1, 0])
      /* ⚠️ THE BACKSTOP IS FOR AN OBSERVER THAT NEVER SPEAKS. One that has spoken is working, and
         painting every frame anyway once the wait is over would be the whole cost of opening the
         strip — 834 thumbnails — a second and a half late */
      act(() => vi.advanceTimersByTime(3000))
      expect(painted(20)).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('paints every frame once its observer has stayed silent too long, as happy-dom’s does', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { marks } = recordCanvases()
      /* happy-dom's own: `observe` is a TODO, so it never says a word — HomeSnake.tsx's case */
      vi.stubGlobal('IntersectionObserver', silentObserver)
      open()
      fireEvent.click(button('Filmstrip'))
      expect(paintedNow(marks).filter(Boolean)).toHaveLength(0)
      act(() => vi.advanceTimersByTime(1400))
      expect(paintedNow(marks).filter(Boolean)).toHaveLength(0)
      act(() => vi.advanceTimersByTime(200))
      expect(paintedNow(marks)).not.toContain(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

/* -------------------------------------------------------------------- the drawing aids -- */

/** how many strokes a pad's label says it holds, an empty one included */
const drawnIn = (c: Element) => (/, empty$/.test(c.getAttribute('aria-label')!) ? 0 : strokesIn(c))
/** two lists of pixels the same to well under a pixel: a reflection is a subtraction in floats */
const near = (got: number[], want: number[]) => {
  expect(got).toHaveLength(want.length)
  got.forEach((x, i) => expect(x).toBeCloseTo(want[i], 9))
}
/** the layer of ghosts under a pad, if it has one */
const ghostsUnder = (name: string) =>
  pad(name).closest('.morph-pad-sheet')!.querySelector<HTMLCanvasElement>('.morph-pad-ghosts')
/** a pad's ink as its chosen swatch shows it — read off the button, not worked out from a tint */
const inkOf = (c: Element) =>
  (c.closest('.morph-pad')!.querySelector('.morph-swatch[aria-pressed="true"]') as HTMLElement)
    .style.background
/** a stroke on a 100 × 100 pad from (x0, y) to (x1, y), as one pointer */
function drag(c: HTMLElement, x0: number, x1: number, y: number, id = 1) {
  sized(c)
  fireEvent.pointerDown(c, at(id, x0, y))
  fireEvent.pointerMove(c, at(id, (x0 + x1) / 2, y))
  fireEvent.pointerMove(c, at(id, x1, y))
  fireEvent.pointerUp(c, at(id, x1, y))
}

describe('onion skin', () => {
  it('is off at first, and while on lays a faint layer under every pad and says which ghost is which', () => {
    open()
    expect(pressed('Onion skin')).toBe('false')
    expect(document.querySelectorAll('.morph-pad-ghosts')).toHaveLength(0)
    expect(document.querySelector('.morph-aids-say')).toBeNull()

    fireEvent.click(button('Onion skin'))
    expect(pressed('Onion skin')).toBe('true')
    for (const name of ['Shape A', 'Shape B']) {
      const g = ghostsUnder(name)!
      /* a picture only: hidden from a screen reader, in the pad's own sheet, and UNDER its canvas */
      expect(g.getAttribute('aria-hidden')).toBe('true')
      expect(g.getAttribute('role')).toBeNull()
      expect(g.compareDocumentPosition(pad(name)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    const words = document.querySelector('.morph-aids-say')!.textContent
    expect(words).toMatch(/solid is the drawing before it/)
    expect(words).toMatch(/dashed the drawing after/)

    fireEvent.click(button('Onion skin'))
    expect(pressed('Onion skin')).toBe('false')
    expect(document.querySelectorAll('.morph-pad-ghosts')).toHaveLength(0)
    expect(document.querySelector('.morph-aids-say')).toBeNull()
  })

  it('ghosts each pad’s neighbours in their own tints, the one before solid and the one after dashed', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(button('+ Add keyframe'))
    /* three tints, none of them the opening's, and three different stroke counts */
    fireEvent.click(button('Shape A tint: Gold'))
    fireEvent.click(button('Shape B tint: Lilac'))
    drag(pad('Shape B'), 10, 40, 80)
    const c = pad('Shape C')
    drag(c, 10, 60, 20)
    drag(c, 30, 90, 50)
    drag(c, 15, 85, 75)
    expect([pad('Shape A'), pad('Shape B'), c].map(strokesIn)).toEqual([1, 2, 3])
    fireEvent.click(button('Onion skin'))

    const solid = (name: string) => marks(ghostsUnder(name)!).filter((m) => !m.dashed)
    const dashed = (name: string) => marks(ghostsUnder(name)!).filter((m) => m.dashed)
    /* A: nothing before it, B after it */
    expect(solid('Shape A')).toHaveLength(0)
    expect(dashed('Shape A')).toHaveLength(2)
    /* B: A before it, C after it */
    expect(solid('Shape B')).toHaveLength(1)
    expect(dashed('Shape B')).toHaveLength(3)
    /* C: B before it, and nothing after the last pad — the row does not wrap round to A */
    expect(solid('Shape C')).toHaveLength(2)
    expect(dashed('Shape C')).toHaveLength(0)
    for (const m of solid('Shape B')) expect(m.colour).toBe(inkOf(pad('Shape A')))
    for (const m of dashed('Shape B')) expect(m.colour).toBe(inkOf(c))
    for (const m of [...solid('Shape C'), ...dashed('Shape A')])
      expect(m.colour).toBe(inkOf(pad('Shape B')))
    /* faint, every one, where the pads' own ink is whole */
    for (const name of ['Shape A', 'Shape B', 'Shape C']) {
      for (const m of marks(ghostsUnder(name)!)) expect(m.alpha).toBeLessThanOrEqual(0.5)
      for (const m of marks(pad(name))) {
        expect(m.alpha).toBe(1)
        expect(m.dashed).toBe(false)
      }
    }
  })

  it('repaints only the ghosts a stroke moved: on C of five, B’s and D’s, and C its own ink', () => {
    const { paints } = recordCanvases()
    open()
    for (let i = 0; i < 3; i++) fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('Onion skin'))
    const names = ['Shape A', 'Shape B', 'Shape C', 'Shape D', 'Shape E']
    const count = () =>
      Object.fromEntries(
        names.flatMap((n) => [
          [n, paints(pad(n))],
          [`${n} ghosts`, paints(ghostsUnder(n)!)],
        ]),
      )
    const was = count()
    const c = sized(pad('Shape C'))
    fireEvent.pointerDown(c, at(1, 20, 30))
    fireEvent.pointerMove(c, at(1, 40, 35))
    fireEvent.pointerMove(c, at(1, 60, 40))
    /* the pen paints as it goes, a segment at a time: no pad and no ghost is painted afresh */
    expect(count()).toEqual(was)
    fireEvent.pointerUp(c, at(1, 60, 40))
    const moved = Object.fromEntries(
      Object.entries(count())
        .map(([k, v]) => [k, v - was[k]])
        .filter(([, d]) => d !== 0),
    )
    expect(moved).toEqual({ 'Shape C': 1, 'Shape B ghosts': 1, 'Shape D ghosts': 1 })
  })

  it('follows every change that moves a neighbour, and shows each pad exactly its neighbours', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('+ Add keyframe'))
    drag(pad('Shape C'), 10, 60, 20)
    drag(pad('Shape C'), 10, 60, 70)
    for (const y of [15, 45, 85]) drag(pad('Shape D'), 20, 80, y)
    fireEvent.click(button('Onion skin'))
    /* the world as the pads show it: each pad's ghosts are the strokes its neighbours' labels
       count, in the inks their swatches show — solid from the one before, dashed from the one
       after, and nothing past either end */
    const looks = () => {
      const pads = screen.getAllByRole('img', { name: /^Shape [A-H], / })
      return pads.map((p, i) => {
        const g = marks(p.closest('.morph-pad-sheet')!.querySelector('.morph-pad-ghosts')!)
        const want = (j: number) => (pads[j] ? { n: drawnIn(pads[j]), ink: inkOf(pads[j]) } : null)
        const got = (dashed: boolean) => {
          const ms = g.filter((m) => m.dashed === dashed)
          return ms.length
            ? { n: ms.length, ink: [...new Set(ms.map((m) => m.colour))].join() }
            : null
        }
        const empty = (w: ReturnType<typeof want>) => (w && w.n > 0 ? w : null)
        return {
          pad: p.getAttribute('aria-label'),
          before: [got(false), empty(want(i - 1))],
          after: [got(true), empty(want(i + 1))],
        }
      })
    }
    const check = (what: string) => {
      for (const p of looks()) {
        expect(p.before[0], `${what}: before ${p.pad}`).toEqual(p.before[1])
        expect(p.after[0], `${what}: after ${p.pad}`).toEqual(p.after[1])
      }
    }
    check('opening')
    drag(pad('Shape B'), 5, 95, 50)
    check('a stroke on B')
    fireEvent.click(button('Undo in Shape B'))
    check('Undo on B')
    fireEvent.click(button('Clear Shape C'))
    check('Clear on C')
    fireEvent.click(button('Undo in Shape C'))
    fireEvent.click(button('Move Shape D earlier'))
    check('D moved earlier')
    fireEvent.click(button('Remove Shape B'))
    check('B removed')
    fireEvent.click(button('Put it back'))
    check('put back')
    fireEvent.click(button('⇄ Reverse'))
    check('reversed')
    fireEvent.click(button('Circle → Square → Star'))
    check('a preset')
    fireEvent.click(button('Shape C tint: Mint'))
    check('a tint on C')
    fireEvent.click(button('+ Add keyframe'))
    check('a keyframe added')
    expect(padNames()).toHaveLength(5)
  })

  it('is never part of a drawing: not a stroke, not a count, not an Undo, not the filmstrip', () => {
    const { marks, paints } = recordCanvases()
    open()
    fireEvent.click(button('Filmstrip'))
    drag(pad('Shape B'), 10, 90, 30)
    const before = {
      labels: padNames(),
      undo: ['Shape A', 'Shape B'].map((n) => button(`Undo in ${n}`).disabled),
      pads: ['Shape A', 'Shape B'].map((n) => [paints(pad(n)), marks(pad(n)).length]),
      thumbs: thumbs().map((b) => paints(b.querySelector('canvas')!)),
      frame: readout(),
    }
    fireEvent.click(button('Onion skin'))
    expect(marks(ghostsUnder('Shape A')!).length).toBeGreaterThan(0)
    const after = {
      labels: padNames(),
      undo: ['Shape A', 'Shape B'].map((n) => button(`Undo in ${n}`).disabled),
      pads: ['Shape A', 'Shape B'].map((n) => [paints(pad(n)), marks(pad(n)).length]),
      thumbs: thumbs().map((b) => paints(b.querySelector('canvas')!)),
      frame: readout(),
    }
    /* the pads were not even repainted, and nothing in the morph moved */
    expect(after).toEqual(before)
    /* and Undo on the pad with ghosts takes back its own stroke, not a ghost */
    fireEvent.click(button('Undo in Shape B'))
    expect(pad('Shape B').getAttribute('aria-label')).toBe('Shape B, 1 stroke')
    expect(marks(pad('Shape B'))).toHaveLength(1)
  })

  it('matches its pad’s backing pixels, follows a new screen ratio, and repaints when handed back blank', () => {
    const { marks, paints, wipe } = recordCanvases()
    const asked: Set<() => void>[] = []
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const on = new Set<() => void>()
      asked.push(on)
      return {
        matches: false,
        media: query,
        addEventListener: (_: string, f: () => void) => on.add(f),
        removeEventListener: (_: string, f: () => void) => on.delete(f),
      } as unknown as MediaQueryList
    })
    const had = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
    const ratio = (r: number) =>
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: r })
    const change = () => act(() => asked.flatMap((l) => [...l]).forEach((f) => f()))
    try {
      ratio(1)
      open()
      const a = pad('Shape A') as HTMLCanvasElement
      Object.defineProperty(a, 'clientWidth', { configurable: true, value: 188 })
      change()
      fireEvent.click(button('Onion skin'))
      const g = ghostsUnder('Shape A')!
      expect([g.width, g.height]).toEqual([188, 188])
      expect(marks(g)).toHaveLength(1)
      /* a denser screen: the pad doubles its backing store, and its ghosts with it, repainted */
      ratio(2)
      const painted = paints(g)
      change()
      expect([a.width, a.height]).toEqual([376, 376])
      expect([g.width, g.height]).toEqual([a.width, a.height])
      expect(paints(g)).toBe(painted + 1)
      expect(marks(g)).toHaveLength(1)
      /* the browser drops the layer's pixels and gives it back empty */
      wipe(g)
      fireEvent(g, new Event('contextrestored'))
      expect(marks(g)).toHaveLength(1)
    } finally {
      if (had) Object.defineProperty(window, 'devicePixelRatio', had)
      else delete (window as { devicePixelRatio?: number }).devicePixelRatio
    }
  })
})

describe('mirror', () => {
  /** a pad with a backing store as wide as its 100 px box, so a mark's x is a pixel across it */
  const wide = (c: HTMLElement) => {
    const canvas = sized(c) as HTMLCanvasElement
    canvas.width = 100
    canvas.height = 100
    return canvas
  }
  /** the x of every point of a mark, reflected in a 100 px pad's middle */
  const across = (xs: number[]) => xs.map((x) => 100 - x)

  it('is off at first, and while on draws a line down every pad’s middle and says what it does', () => {
    open()
    expect(pressed('Mirror')).toBe('false')
    expect(document.querySelectorAll('.morph-pad-axis')).toHaveLength(0)
    fireEvent.click(button('Mirror'))
    expect(pressed('Mirror')).toBe('true')
    for (const name of ['Shape A', 'Shape B']) {
      const line = pad(name).closest('.morph-pad-sheet')!.querySelector('.morph-pad-axis')!
      expect(line.getAttribute('aria-hidden')).toBe('true')
    }
    expect(document.querySelector('.morph-aids-say')!.textContent).toMatch(
      /Mirror draws every stroke again, reflected across the line down the middle of the pad, and one Undo takes back both \(a stroke on the line itself is kept once\)\./,
    )
    fireEvent.click(button('Mirror'))
    expect(document.querySelectorAll('.morph-pad-axis')).toHaveLength(0)
    expect(document.querySelector('.morph-aids-say')).toBeNull()
  })

  it('draws every stroke twice as it goes, the second reflected, and one Undo takes back both', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(button('Mirror'))
    const a = wide(pad('Shape A'))
    fireEvent.pointerDown(a, at(1, 12, 30))
    /* the press: a dot, and its reflection */
    const [dot, dotM] = marks(a).slice(-2)
    near(dotM.xs, across(dot.xs))
    fireEvent.pointerMove(a, at(1, 25, 33))
    fireEvent.pointerMove(a, at(1, 41, 37))
    /* each step of the pen: a segment, and its reflection, painted as it goes */
    const [seg, segM] = marks(a).slice(-2)
    near(seg.xs, [25, 41])
    near(segM.xs, across(seg.xs))
    expect(segM.width).toBe(seg.width)
    fireEvent.pointerUp(a, at(1, 41, 37))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 3 strokes')
    expect(marks(a)).toHaveLength(3)
    const [stroke, reflected] = marks(a).slice(-2)
    near(reflected.xs, across(stroke.xs))
    /* one change: one press of Undo, and the square is all there is, with nothing left to undo */
    fireEvent.click(button('Undo in Shape A'))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 1 stroke')
    expect(marks(a)).toHaveLength(1)
    expect(button('Undo in Shape A').disabled).toBe(true)
  })

  it('gives each of two fingers drawing at once its own mirror', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(button('Mirror'))
    const b = wide(pad('Shape B'))
    fireEvent.pointerDown(b, at(1, 10, 10))
    fireEvent.pointerDown(b, at(2, 70, 90))
    fireEvent.pointerMove(b, at(1, 30, 12))
    fireEvent.pointerMove(b, at(2, 85, 60))
    const [one, oneM, two, twoM] = marks(b).slice(-4)
    near(one.xs, [10, 30])
    near(oneM.xs, across(one.xs))
    near(two.xs, [70, 85])
    near(twoM.xs, across(two.xs))
    fireEvent.pointerUp(b, at(2, 85, 60))
    fireEvent.pointerUp(b, at(1, 30, 12))
    expect(b.getAttribute('aria-label')).toBe('Shape B, 5 strokes')
    expect(marks(b)).toHaveLength(5)
    /* each finger's stroke is one change of its own */
    fireEvent.click(button('Undo in Shape B'))
    expect(b.getAttribute('aria-label')).toBe('Shape B, 3 strokes')
  })

  it('refuses a mirrored stroke where only one fits, saying why aloud — and draws it with Mirror off', () => {
    const { marks } = recordCanvases()
    open()
    const a = sized(pad('Shape A'))
    /* the square and 126 taps: room for one stroke more */
    for (let i = 0; i < 126; i++) {
      const p = at(1, 4 + (i % 30) * 3, 4 + Math.floor(i / 30) * 3)
      fireEvent.pointerDown(a, p)
      fireEvent.pointerUp(a, p)
    }
    expect(strokesIn(a)).toBe(127)
    fireEvent.click(button('Mirror'))
    fireEvent.pointerDown(a, at(1, 20, 80))
    const why = /Shape A has room for one more stroke, and a mirrored stroke is two/
    expect(said()).toMatch(why)
    expect(document.querySelector('.morph .lab-warn')!.textContent).toMatch(why)
    fireEvent.pointerMove(a, at(1, 40, 80))
    fireEvent.pointerUp(a, at(1, 40, 80))
    /* no ink from the touch on, and nothing kept: not the stroke, not half of it */
    expect(marks(a)).toHaveLength(127)
    expect(strokesIn(a)).toBe(127)
    fireEvent.click(button('Mirror'))
    drag(a, 20, 40, 80)
    expect(a.getAttribute('aria-label')).toBe('Shape A, 128 strokes, full')
  })

  it('takes back both halves of a second finger’s stroke when the first filled the pad', () => {
    const { marks } = recordCanvases()
    open()
    const a = sized(pad('Shape A'))
    for (let i = 0; i < 124; i++) {
      const p = at(1, 4 + (i % 30) * 3, 4 + Math.floor(i / 30) * 3)
      fireEvent.pointerDown(a, p)
      fireEvent.pointerUp(a, p)
    }
    /* room for three: each finger finds room for two at the touch */
    expect(strokesIn(a)).toBe(125)
    fireEvent.click(button('Mirror'))
    fireEvent.pointerDown(a, at(1, 20, 80))
    fireEvent.pointerDown(a, at(2, 70, 90))
    fireEvent.pointerMove(a, at(1, 30, 80))
    fireEvent.pointerMove(a, at(2, 80, 90))
    fireEvent.pointerUp(a, at(1, 30, 80))
    fireEvent.pointerUp(a, at(2, 80, 90))
    /* the first takes two places, and the second's two halves go together, ink and all */
    expect(strokesIn(a)).toBe(127)
    expect(marks(a)).toHaveLength(127)
    expect(said()).toMatch(/room for one more stroke, and a mirrored stroke is two/)
  })

  /** a pad holding the square and `taps` taps, each a stroke of its own */
  const filled = (taps: number) => {
    const a = sized(pad('Shape A'))
    for (let i = 0; i < taps; i++) {
      const p = at(1, 4 + (i % 30) * 3, 4 + Math.floor(i / 30) * 3)
      fireEvent.pointerDown(a, p)
      fireEvent.pointerUp(a, p)
    }
    expect(strokesIn(a)).toBe(1 + taps)
    return a
  }
  const press = (c: HTMLElement, x: number, y: number, id = 1) => {
    fireEvent.pointerDown(c, at(id, x, y))
    fireEvent.pointerUp(c, at(id, x, y))
  }

  /**
   * ⚠️ A LIVE REGION SPEAKS WHEN ITS TEXT CHANGES, so the same refusal twice was heard once: a
   * second refused press set the same sentence and nothing changed (a MutationObserver counted
   * none, 22 Dec 2026). And a pad found full said nothing aloud at all — only the room-for-one
   * sentence was spoken. Every refused press is now heard, the same one again included.
   */
  it('says every refused press aloud, the same refusal again too, and a full pad’s as well', () => {
    open()
    const a = filled(126)
    fireEvent.click(button('Mirror'))
    const room = /Shape A has room for one more stroke, and a mirrored stroke is two/
    press(a, 20, 80)
    const first = said()
    expect(first).toMatch(room)
    press(a, 20, 80)
    expect(said()).toMatch(room)
    expect(said()).not.toBe(first)
    /* one more, and it changes again: a third press is heard as well as the second */
    const second = said()
    press(a, 20, 80)
    expect(said()).not.toBe(second)
    /* a single stroke fills it; then a press on the full pad is said aloud, each time */
    fireEvent.click(button('Mirror'))
    press(a, 30, 80)
    expect(a.getAttribute('aria-label')).toBe('Shape A, 128 strokes, full')
    press(a, 40, 80)
    const full = said()
    expect(full).toMatch(/Shape A is full/)
    press(a, 40, 80)
    expect(said()).toMatch(/Shape A is full/)
    expect(said()).not.toBe(full)
  })

  it('tells a second mirrored finger aloud that the first one filled the pad', () => {
    open()
    const a = filled(125)
    fireEvent.click(button('Mirror'))
    /* room for two: each finger finds a mirrored stroke's room at the touch */
    fireEvent.pointerDown(a, at(1, 20, 80))
    fireEvent.pointerDown(a, at(2, 70, 90))
    fireEvent.pointerMove(a, at(1, 30, 80))
    fireEvent.pointerMove(a, at(2, 80, 90))
    fireEvent.pointerUp(a, at(1, 30, 80))
    fireEvent.pointerUp(a, at(2, 80, 90))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 128 strokes, full')
    expect(said()).toMatch(/Shape A is full/)
  })

  it('takes a refusal down when Mirror is switched, since it was about the press before', () => {
    open()
    const a = filled(126)
    fireEvent.click(button('Mirror'))
    press(a, 20, 80)
    expect(document.querySelector('.morph .lab-warn')!.textContent).toMatch(/turn Mirror off/)
    fireEvent.click(button('Mirror'))
    expect(pressed('Mirror')).toBe('false')
    expect(document.querySelector('.morph .lab-warn')).toBeNull()
    expect(said()).not.toMatch(/turn Mirror off/)
  })

  it('keeps a stroke on the middle line once, since its reflection would be the same ink', () => {
    open()
    fireEvent.click(button('Mirror'))
    const a = sized(pad('Shape A'))
    fireEvent.pointerDown(a, at(1, 50, 20))
    fireEvent.pointerMove(a, at(1, 50, 50))
    fireEvent.pointerMove(a, at(1, 50, 80))
    fireEvent.pointerUp(a, at(1, 50, 80))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 2 strokes')
    /* a tap beside it is not on the line, and is mirrored */
    fireEvent.pointerDown(a, at(1, 53, 50))
    fireEvent.pointerUp(a, at(1, 53, 50))
    expect(a.getAttribute('aria-label')).toBe('Shape A, 4 strokes')
  })

  it('keeps both halves of a stroke whose pad moved under it, and drops both when cancelled', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(button('+ Add keyframe'))
    fireEvent.click(button('Mirror'))
    const b = wide(pad('Shape B'))
    /* cancelled mid-stroke: never finished, so neither half stays, on the pad or in it */
    fireEvent.pointerDown(b, at(3, 20, 60))
    fireEvent.pointerMove(b, at(3, 35, 65))
    expect(marks(b)).toHaveLength(1 + 4)
    fireEvent.pointerCancel(b, at(3, 35, 65))
    expect(marks(b)).toHaveLength(1)
    expect(strokesIn(b)).toBe(1)
    /* moved while the pen is down: the browser lets go, and the stroke and its mirror join */
    fireEvent.pointerDown(b, at(1, 20, 20))
    fireEvent.pointerMove(b, at(1, 40, 30))
    fireEvent.click(button('Move Shape B later'))
    expect(pad('Shape C')).toBe(b)
    fireEvent.lostPointerCapture(b, at(1, 40, 30))
    fireEvent.pointerUp(pad('Shape B'), at(1, 40, 30))
    expect(strokesIn(b)).toBe(3)
    expect(marks(b)).toHaveLength(3)
    expect(pad('Shape B').getAttribute('aria-label')).toBe('Shape B, empty')
  })

  it('mirrors what was begun with it on, to the lift, though it is turned off meanwhile', () => {
    const { marks } = recordCanvases()
    open()
    fireEvent.click(button('Mirror'))
    const a = wide(pad('Shape A'))
    fireEvent.pointerDown(a, at(1, 20, 20))
    fireEvent.pointerMove(a, at(1, 40, 25))
    fireEvent.click(button('Mirror'))
    fireEvent.pointerMove(a, at(1, 60, 30))
    /* still painting both halves, as it began */
    near(marks(a).at(-1)!.xs, across([40, 60]))
    fireEvent.pointerUp(a, at(1, 60, 30))
    expect(strokesIn(a)).toBe(3)
    /* and the next stroke is drawn once */
    drag(a, 10, 30, 70)
    expect(strokesIn(a)).toBe(4)
  })
})

/* ------------------------------------------------------------------------------- at 320 -- */

/**
 * The toy on a 320 px phone, in the style of fit320.test.tsx: happy-dom lays nothing out, so this
 * asks what a layout is MADE of — the lengths lab.css declares — against the phone's own shape:
 *   - 272 px of room: `.lab`'s content box at 320 (fit320 measured it: the page keeps 24 a side);
 *   - 24 px, a fingertip: WCAG 2.5.8's floor.
 * Whether a browser then lays it out that way is measured in one, not here. On 22 Dec 2026, in
 * headless Chromium, the page's scrollWidth equalled the viewport at 320, 375, 820 and 1440 with
 * the filmstrip closed and open, and mobileAudit — first made to name an injected 16 px button and
 * a 600 px overflow — found nothing at any of them.
 */
type HappyWindow = { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }
const viewport = (width: number) =>
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height: 812 })
const ROOM = 272
const FINGER = 24
const REM = 16

function px(v: string): number {
  if (v === '' || v === 'auto' || v === 'normal' || v === '0') return 0
  const m = /^(-?\d*\.?\d+)(px|rem)$/.exec(v.trim())
  if (!m) throw new Error(`not a plain length: ${v}`)
  return parseFloat(m[1]) * (m[2] === 'rem' ? REM : 1)
}
const style = (e: Element | null) => {
  if (!e) throw new Error('not rendered')
  return getComputedStyle(e)
}

describe('at 320 px', () => {
  let sheet: HTMLStyleElement
  beforeEach(() => {
    sheet = document.head.appendChild(document.createElement('style'))
    /* ⚠️ on one line: happy-dom drops a declaration that breaks across lines (fit320's note).
       ⚠️ AND THE LAB'S TOUCH QUERY AS ITS WIDTH HALF: happy-dom (21.0) answers a single media
       query but never a list — `(max-width: 640px), (pointer: coarse)` matched nothing here at
       320, where a browser matches it by its width — so every touch size was invisible to this
       suite, and a test of one was a test of the desktop size (measured 22 Dec 2026) */
    sheet.textContent = labCss
      .replace(/\s+/g, ' ')
      .replaceAll('@media (max-width: 640px), (pointer: coarse)', '@media (max-width: 640px)')
    document.documentElement.style.fontSize = `${REM}px`
    viewport(320)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Filmstrip' }))
  })
  afterEach(() => {
    sheet.remove()
    document.documentElement.removeAttribute('style')
    viewport(1024)
  })

  it('puts the two pads side by side in the room, with Undo and Clear under each', () => {
    const row = style(document.querySelector('.morph-pads'))
    expect([row.display, row.flexWrap]).toEqual(['flex', 'wrap'])
    const one = style(document.querySelector('.morph-pad'))
    const pad = px(one.minWidth)
    expect(2 * pad + px(row.columnGap || row.gap)).toBeLessThanOrEqual(ROOM)
    /* a pad you can draw in with a finger: more than five fingertips across */
    expect(pad).toBeGreaterThan(5 * FINGER)
    /* and no bigger than a comfortable drawing, however wide the screen */
    expect(px(one.maxWidth)).toBe(260)
    expect(screen.getAllByRole('img', { name: /^Shape [AB], / })).toHaveLength(2)
    const tools = document.querySelectorAll('.morph-pad-tools .btn')
    expect(tools).toHaveLength(4)
    for (const b of tools) expect(px(style(b).minWidth)).toBe(0)
  })

  it('fits eight pads two a row, each with its tools and its tints a fingertip each', () => {
    const add = screen.getByRole('button', { name: '+ Add keyframe' })
    for (let i = 0; i < 6; i++) fireEvent.click(add)
    expect(screen.getAllByRole('img', { name: /^Shape [A-H], / })).toHaveLength(8)
    const pad = px(style(document.querySelector('.morph-pad')).minWidth)
    const row = style(document.querySelector('.morph-pads'))
    expect(2 * pad + px(row.columnGap || row.gap)).toBeLessThanOrEqual(ROOM)

    /* ←, → and ✕ share a pad's width: a third each, less the gaps between */
    const order = style(document.querySelector('.morph-pad-order'))
    const third = (pad - 2 * px(order.columnGap || order.gap)) / 3
    expect(third).toBeGreaterThanOrEqual(FINGER)
    for (const b of document.querySelectorAll('.morph-pad-order .btn')) {
      expect(px(style(b).minWidth)).toBe(0)
      expect(px(style(b).minHeight)).toBeGreaterThanOrEqual(FINGER)
    }

    /* eight tints a pad, wrapping at the pad's width, every one a fingertip and more here (a
       phone's width is the Lab's touch query) — and four of them a row fit the narrowest pad */
    const swatches = document.querySelectorAll('.morph-swatch')
    expect(swatches).toHaveLength(8 * 8)
    const tints = style(document.querySelector('.morph-swatches'))
    expect(tints.flexWrap).toBe('wrap')
    for (const b of swatches) {
      const box = style(b)
      expect(px(box.minWidth), b.getAttribute('aria-label')!).toBeGreaterThan(FINGER)
      expect(px(box.minHeight)).toBeGreaterThan(FINGER)
      expect(px(box.width)).toBe(px(box.minWidth))
    }
    const size = px(style(swatches[0]).width)
    expect(4 * size + 3 * px(tints.columnGap || tints.gap)).toBeLessThanOrEqual(pad)
  })

  it('fits the playhead row: where it is in words, and a slider a thumb can use', () => {
    const row = style(document.querySelector('.morph-scrub'))
    const words = px(style(document.querySelector('.morph-scrub-at')).minWidth)
    const track = px(style(document.querySelector('.morph-scrub input')).minWidth)
    expect(words + px(row.gap) + track).toBeLessThanOrEqual(ROOM)
    expect(track).toBeGreaterThanOrEqual(5 * FINGER)
    for (const s of document.querySelectorAll('.morph .lab-flow'))
      expect(px(style(s).minWidth)).toBeLessThanOrEqual(ROOM)
  })

  it('scrolls the filmstrip inside itself, so the page never goes sideways for it', () => {
    const strip = style(document.querySelector('.morph-strip'))
    expect(strip.overflowX).toBe('auto')
    expect(px(strip.minWidth)).toBe(0)
    expect(style(document.querySelector('.morph')).gridTemplateColumns).toBe('minmax(0, 1fr)')
  })

  it('makes every control at least a fingertip tall, and a thumbnail a fingertip wide', () => {
    const controls = document.querySelectorAll('.morph button, .morph input, .morph select')
    expect(controls.length).toBeGreaterThan(30)
    for (const c of controls) {
      const h = px(style(c).minHeight)
      expect(h, c.outerHTML.slice(0, 80)).toBeGreaterThanOrEqual(FINGER)
    }
    for (const t of document.querySelectorAll('.morph-thumb'))
      expect(px(style(t).minWidth)).toBeGreaterThanOrEqual(FINGER)
  })

  it('folds the export away behind a fingertip-tall summary, and wraps it inside the room', () => {
    const fold = document.querySelector('details.morph-export')!
    expect(fold.hasAttribute('open')).toBe(false)
    expect(px(style(fold.querySelector('summary')).minHeight)).toBeGreaterThanOrEqual(FINGER)
    /* its buttons wrap, and its lines are indented a bullet's width, not a column's */
    const row = style(fold.querySelector('.lab-controls'))
    expect([row.display, row.flexWrap]).toEqual(['flex', 'wrap'])
    expect(px(style(fold.querySelector('.morph-export-plan')).paddingLeft)).toBeLessThan(FINGER)
  })

  it('fits the drawing aids: two switches a fingertip tall that wrap, and words that wrap', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Onion skin' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mirror' }))
    const row = document.querySelector('.morph-aids')!
    expect([style(row).display, style(row).flexWrap]).toEqual(['flex', 'wrap'])
    const toggles = row.querySelectorAll('button')
    expect([...toggles].map((b) => b.textContent)).toEqual(['Onion skin', 'Mirror'])
    for (const b of toggles) {
      expect(px(style(b).minHeight)).toBeGreaterThanOrEqual(FINGER)
      expect(px(style(b).minWidth)).toBeLessThanOrEqual(ROOM)
    }
    /* the words wrap inside the room, and the two samples in them are a short line each */
    const say = style(document.querySelector('.morph-aids-say'))
    expect(say.whiteSpace).not.toBe('nowrap')
    expect(px(say.minWidth)).toBe(0)
    const keys = document.querySelectorAll('.morph-ghost-key')
    expect(keys).toHaveLength(2)
    for (const k of keys) {
      const box = style(k)
      expect(px(box.width) + px(box.marginLeft) + px(box.marginRight)).toBeLessThanOrEqual(FINGER)
    }
    expect([style(keys[0]).borderTopStyle, style(keys[1]).borderTopStyle]).toEqual([
      'solid',
      'dashed',
    ])
  })

  it('fits the looks: a word and four switches that wrap, each a fingertip tall, and why they wait', () => {
    const group = screen.getByRole('group', { name: 'Look' })
    expect(group.classList.contains('lab-group')).toBe(true)
    const box = style(group)
    expect([box.display, box.flexWrap]).toEqual(['inline-flex', 'wrap'])
    /* ⚠️ DECLARED, NOT DEFAULTED: px() reads 'auto' as 0 too, and a flex item's auto is its
       widest content — so ask for the value itself */
    expect(box.minWidth).toMatch(/^0(px)?$/)
    const looks = group.querySelectorAll('button')
    expect(looks).toHaveLength(4)
    for (const b of looks) {
      expect(px(style(b).minHeight)).toBeGreaterThanOrEqual(FINGER)
      expect(px(style(b).minWidth)).toBeLessThanOrEqual(ROOM)
    }
    /* the word is smaller than the switches' and takes no more room than its own letters */
    const word = style(group.querySelector('#morph-look-word'))
    expect(px(word.fontSize)).toBeLessThan(REM)
    expect(px(word.minWidth)).toBe(0)
    /* the reason is a sentence that wraps inside the room, in a row that wraps, not a line that
       pushes the room wider */
    const why = document.getElementById('morph-look-why')!
    expect(style(why).whiteSpace).not.toBe('nowrap')
    expect(style(why.parentElement).flexWrap).toBe('wrap')
  })

  it('lays the ghosts and the mirror’s line over the pad’s own box, and leaves both untouchable', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Onion skin' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mirror' }))
    const sheet = style(document.querySelector('.morph-pad-sheet'))
    expect(sheet.position).toBe('relative')
    expect(sheet.overflow).toBe('hidden')
    expect(px(sheet.minWidth)).toBe(0)
    /* the pad's dark is the sheet's, so a high-contrast theme must leave it be: a light one turned
       every pad white, and Mirror's line white on white */
    expect(sheet.getPropertyValue('forced-color-adjust')).toBe('none')
    const ghosts = style(document.querySelector('.morph-pad-ghosts'))
    expect([ghosts.position, ghosts.width, ghosts.height]).toEqual(['absolute', '100%', '100%'])
    expect(ghosts.pointerEvents).toBe('none')
    const line = style(document.querySelector('.morph-pad-axis'))
    expect(line.position).toBe('absolute')
    expect(line.pointerEvents).toBe('none')
    expect(px(line.width)).toBeLessThanOrEqual(2)
    /* and the pad's canvas stacks above both, so its ink covers them where it is drawn */
    expect(style(document.querySelector('.morph-pad canvas[role="img"]')).position).toBe('relative')
  })

  it('leaves the stage to scroll the page on a phone, and the pads to draw', () => {
    expect(style(document.querySelector('.morph .lab-canvas')).touchAction).toBe('auto')
    for (const c of document.querySelectorAll('.morph-pad canvas'))
      expect(style(c).touchAction).toBe('none')
  })
})
