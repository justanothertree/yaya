// @vitest-environment happy-dom
/**
 * The hero's instrument, played: when the page asks for the synth, what a finger coming up does,
 * and what the strings over it and the picture under it do when less motion is asked for or the
 * theme is changed.
 *
 * ⚠️ NOTHING HAD EVER DRAWN THE STRINGS IN A TEST. They take their size from the band they lie in,
 * happy-dom gives every box a size of nought, and with no size they neither draw nor run. So "the
 * whole front door comes to rest" (landing.snake.test.tsx) was being said of a page without them,
 * and three faults in this toy were found by reading it instead, on 24 Dec 2026. In a window of
 * canvas mode the waves went on after less motion was asked for. Strings lying still kept the old
 * theme's colour. And a finger coming up, which is when a phone lets a page start its sound,
 * asked for nothing.
 *
 * ⚠️ EACH TEST IS A VISIT OF ITS OWN: the page, React and the testing library are imported again
 * inside it, together, as in landing.pictures.test.tsx. homeSynth.ts asks for the synth once a
 * page load and remembers, so "nobody has asked yet" can be seen once in a module's life.
 *
 * ⚠️ THE SYNTH HERE WRITES DOWN WHAT IT IS TOLD AND MAKES NO SOUND. What a browser does when it is
 * asked was measured in Chrome with a touch screen (docs/2026-12-22-landing-front-door.md), and
 * Safari on a phone has not been tried.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

/** one picture of the strings: what each was inked with, and how far it is from lying flat */
type Picture = { inks: string[]; bends: number[] }

/**
 * Three accents nobody could mistake for one another: the page's, the alt theme's, and one
 * somebody chose for themselves, which the app writes on <html> as an inline property.
 */
const PAGE = 'rgb(1, 1, 1)'
const ALT = 'rgb(2, 2, 2)'
const OWN = 'rgb(3, 3, 3)'

/** which of them reaches the strings, from <html> as it stands at this moment */
function accent(): string {
  const html = document.documentElement
  const theirs = html.style.getPropertyValue('--accent')
  return theirs || (html.getAttribute('data-theme') === 'alt' ? ALT : PAGE)
}

let tidy: (() => void) | undefined

/** a page load: a synth nobody has asked for, strings with a size, and a clock run by hand */
async function visit({ reduced = false } = {}) {
  vi.resetModules()
  let asked = 0
  const told: string[] = []
  vi.doMock('../audio/synth', () => {
    asked++
    return {
      noteOn: (id: string) => void told.push(`on ${id}`),
      noteOff: (id: string) => void told.push(`off ${id}`),
      partInput: (part: string) => void told.push(`awake ${part}`),
      allNotesOff: () => {},
      onStopAll: () => () => {},
    }
  })

  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: reduced && /prefers-reduced-motion:\s*reduce/.test(q),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(480)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(96)
  /* everything is on screen: the note grid only plays its line where somebody can see it */
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    ...{ x: 0, y: 100, left: 0, top: 100, right: 480, bottom: 220, width: 480, height: 120 },
    toJSON: () => ({}),
  })

  /* ⚠️ THE ACCENT IS ANSWERED BY THIS FILE. happy-dom hands a custom property down to nobody
     (toyInk.ts found it), and given a rule for the band by name it went on answering with the old
     theme's colour after <html> had changed. */
  const computed = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
    if (el.matches('.hero-strings'))
      return { getPropertyValue: (name: string) => (name === '--accent' ? accent() : '') } as never
    /* the picture under the keys asks for its colour, which index.css makes the accent */
    if (el.matches('.hag-viz-cv')) return { color: accent() } as never
    return computed(el, pseudo)
  })

  const pictures: Picture[] = []
  let line: number[] = []
  const pen = {
    strokeStyle: '',
    lineWidth: 1,
    lineCap: '',
    globalAlpha: 1,
    setTransform: () => {},
    clearRect: () => void pictures.push({ inks: [], bends: [] }),
    beginPath: () => void (line = []),
    moveTo: (_x: number, y: number) => void line.push(y),
    lineTo: (_x: number, y: number) => void line.push(y),
    stroke: () => {
      const now = pictures[pictures.length - 1]
      now.inks.push(pen.strokeStyle)
      now.bends.push(Math.max(...line) - Math.min(...line))
    },
  }
  /** what each bar of the picture under the keys was filled with */
  const bars: string[] = []
  const brush = {
    fillStyle: '',
    globalAlpha: 1,
    setTransform: () => {},
    clearRect: () => {},
    fillRect: () => void bars.push(brush.fillStyle),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    if (this.closest('.hero-strings')) return pen as never
    return (this.matches('.hag-viz-cv') ? brush : null) as never
  })

  let queue: Array<{ id: number; cb: FrameRequestCallback }> = []
  let lastId = 0
  /* one clock: a pluck is timed by the same one the frames are, or it is plucked in the future */
  let clock = 10_000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    queue.push({ id: ++lastId, cb })
    return lastId
  })
  /* a cancel that cancels, or a loop the component tore down goes on drawing here */
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queue = queue.filter((q) => q.id !== id)
  })

  /* happy-dom has one of these and it never speaks, so scrolling is done by hand (`scrolled`) */
  const watching: Array<{ el: Element; tell: (on: boolean) => void }> = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private hear: (e: Array<{ isIntersecting: boolean }>) => void
      constructor(hear: (e: Array<{ isIntersecting: boolean }>) => void) {
        this.hear = hear
      }
      observe(el: Element) {
        watching.push({ el, tell: (on) => this.hear([{ isIntersecting: on }]) })
      }
      unobserve() {}
      disconnect() {}
    },
  )

  const rtl = await import('@testing-library/react')
  const { EvanCook, homePanes } = await import('../sections/EvanCook')
  const { setMotionReduced } = await import('../ui/motion')
  const { registerTap } = await import('../audio/audioTap')
  tidy = () => rtl.cleanup()

  return {
    rtl,
    EvanCook,
    setMotionReduced,
    pictures,
    bars,
    /** the instrument is sounding, and goes on sounding: a real tap with a loud node on it */
    sounding: () =>
      registerTap('instrument', {
        frequencyBinCount: 1024,
        fftSize: 2048,
        context: { sampleRate: 48_000 },
        getByteFrequencyData: (into: Uint8Array) => void into.fill(200),
      } as never),
    told,
    asked: () => asked,
    /** the hero as canvas mode has it: an element made once, that nobody renders again */
    pane: () => homePanes().find((p) => p.id === 'home:hero')!.node,
    waiting: () => queue.length,
    /** the strings are scrolled out of sight, or back into it */
    scrolled: (on: boolean) =>
      rtl.act(() => {
        for (const w of watching) if (w.el.matches('.hero-strings')) w.tell(on)
      }),
    /** let `seconds` pass on the page's clock, a sixtieth at a time */
    frames: (seconds: number) =>
      rtl.act(() => {
        for (let t = 0; t < seconds; t += 1 / 60) {
          clock += 1000 / 60
          const due = queue
          queue = []
          for (const q of due) q.cb(clock)
        }
      }),
    /** something happens, and whatever was waiting for its turn has had it */
    after: (what: () => void = () => {}) =>
      rtl.act(async () => {
        what()
        for (let turn = 0; turn < 3; turn++) await new Promise((done) => setTimeout(done, 0))
      }),
  }
}

const key = (n: number) => document.querySelector(`[data-note="${n}"]`) as HTMLElement
const grid = () => document.querySelector('.hero-play .hag-seq') as SVGSVGElement
const FLAT = [0, 0, 0, 0]

afterEach(() => {
  tidy?.()
  tidy = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.doUnmock('../audio/synth')
  localStorage.clear()
  for (const attr of ['data-theme', 'data-motion', 'style'])
    document.documentElement.removeAttribute(attr)
})

describe('the synth, on the front page', () => {
  it('is not asked for by a page nobody has touched: the first key pressed is what asks', async () => {
    const { rtl, EvanCook, asked, frames, after } = await visit()
    rtl.render(<EvanCook />)
    frames(1)
    await after()
    /* the whole page, a second after it arrived, with every toy on it mounted and running */
    expect(asked()).toBe(0)
    /* the control, or the line above is a count of nothing */
    await after(() => rtl.fireEvent.keyDown(key(0), { key: 'Enter' }))
    expect(asked()).toBe(1)
  })

  it('is not asked for by a finger lifted off the words under the grid', async () => {
    const { rtl, EvanCook, asked, after } = await visit()
    rtl.render(<EvanCook />)
    const words = document.querySelector('.hero-play-hint') as HTMLElement
    await after(() => {
      rtl.fireEvent.pointerDown(words, { pointerId: 1 })
      rtl.fireEvent.pointerUp(words, { pointerId: 1 })
    })
    expect(asked()).toBe(0)
  })
})

describe('a finger coming up, which is when a phone lets a page make a sound', () => {
  it('wakes the sound as it leaves a key, there and then', async () => {
    const { rtl, EvanCook, told, after } = await visit()
    rtl.render(<EvanCook />)
    /* which key is under the finger is asked of the page, and happy-dom lays nothing out */
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => key(0))
    await after(() => rtl.fireEvent.pointerDown(key(0), { pointerId: 1 }))
    expect(told).toEqual(['on hero:0'])
    rtl.fireEvent.pointerUp(key(0), { pointerId: 1 })
    /* ⚠️ READ WITH NO WAIT, WHICH IS THE POINT: a browser gives leave to whatever asks while the
       finger's own event is being handled, and may not to something that asks a moment later */
    expect(told).toEqual(['on hero:0', 'off hero:0', 'awake home-hero'])
  })

  it('and as it leaves the note grid, which has the same first tap', async () => {
    const { rtl, EvanCook, told, after } = await visit()
    rtl.render(<EvanCook />)
    await after(() =>
      rtl.fireEvent.pointerDown(grid(), { pointerId: 1, clientX: 20, clientY: 104 }),
    )
    expect(told.filter((t) => t.startsWith('on seq:tap')).length).toBe(1)
    expect(told).not.toContain('awake home-hero')
    rtl.fireEvent.pointerUp(grid(), { pointerId: 1 })
    expect(told).toContain('awake home-hero')
  })
})

describe('the strings', () => {
  it('move by themselves, or nothing below is about anything', async () => {
    const { rtl, pane, pictures, frames } = await visit()
    rtl.render(pane())
    frames(0.5)
    expect(pictures.length).toBeGreaterThan(20)
    const now = pictures[pictures.length - 1]
    expect(now.inks).toEqual([PAGE, PAGE, PAGE, PAGE])
    for (const bend of now.bends) expect(bend).toBeGreaterThan(1)
  })

  it('are one picture, lying flat, for somebody who asked for less motion', async () => {
    const { rtl, pane, pictures, frames, waiting } = await visit({ reduced: true })
    rtl.render(pane())
    expect(pictures.length).toBe(1)
    expect(pictures[0].bends).toEqual(FLAT)
    frames(1)
    expect(pictures.length).toBe(1)
    expect(waiting()).toBe(0)
  })

  it('ring when a key is pressed, even for them, and lie flat again when it has died away', async () => {
    /* less motion is about what moves by itself; this is the answer to something they pressed */
    const { rtl, pane, pictures, frames, waiting } = await visit({ reduced: true })
    rtl.render(pane())
    rtl.fireEvent.keyDown(key(0), { key: 'Enter' })
    frames(0.5)
    const { bends } = pictures[pictures.length - 1]
    /* the lowest note is on the lowest string, and the other three do not stir */
    expect(bends.slice(0, 3)).toEqual([0, 0, 0])
    expect(bends[3]).toBeGreaterThan(1)
    frames(3)
    expect(pictures[pictures.length - 1].bends).toEqual(FLAT)
    expect(waiting()).toBe(0)
  })

  it('stop while they are scrolled out of sight, and go on when they are back', async () => {
    const { rtl, pane, pictures, frames, waiting, scrolled } = await visit()
    rtl.render(pane())
    frames(0.5)
    scrolled(false)
    frames(0.1)
    const drawn = pictures.length
    expect(waiting()).toBe(0)
    frames(1)
    expect(pictures.length).toBe(drawn)
    scrolled(true)
    frames(0.5)
    expect(pictures.length).toBeGreaterThan(drawn + 20)
  })

  it('come to rest in a window of canvas mode, which nobody renders again, and so does the grid', async () => {
    /* ⚠️ THE APP IS LEFT OUT ON PURPOSE. It renders the page again when the answer changes, and in
       canvas mode it keeps each window's contents as they were made, so a toy that only asks as
       it is rendered is never told. */
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { rtl, pane, pictures, frames, waiting, setMotionReduced } = await visit()
    rtl.render(pane())
    const head = () => grid().querySelector('.hag-seq-head')!.getAttribute('x')
    const beats = () => rtl.act(() => void vi.advanceTimersByTime(450))
    frames(0.5)
    let was = head()
    beats()
    expect(head()).not.toBe(was)

    rtl.act(() => setMotionReduced(true))
    expect(pictures[pictures.length - 1].bends).toEqual(FLAT)
    expect(waiting()).toBe(0)
    const drawn = pictures.length
    was = head()
    frames(1)
    beats()
    expect(pictures.length).toBe(drawn)
    expect(head()).toBe(was)

    /* and both go again when they are allowed to */
    rtl.act(() => setMotionReduced(false))
    frames(0.5)
    beats()
    expect(pictures.length).toBeGreaterThan(drawn + 20)
    expect(head()).not.toBe(was)
  })

  it('lying still, take a new theme’s colour when it is chosen', async () => {
    const { rtl, pane, pictures, waiting, after } = await visit({ reduced: true })
    rtl.render(pane())
    expect(pictures.map((p) => p.inks[0])).toEqual([PAGE])
    await after(() => document.documentElement.setAttribute('data-theme', 'alt'))
    /* one more picture, in the new colour, and nothing set going to draw it */
    expect(pictures.map((p) => p.inks[0])).toEqual([PAGE, ALT])
    expect(pictures[1].bends).toEqual(FLAT)
    expect(waiting()).toBe(0)
  })

  it('and the colour somebody chose for themselves, which reaches the page after they are drawn', async () => {
    const { rtl, pane, pictures, after } = await visit({ reduced: true })
    rtl.render(pane())
    await after(() => document.documentElement.style.setProperty('--accent', OWN))
    expect(pictures.map((p) => p.inks[0])).toEqual([PAGE, OWN])
  })

  it('and stop listening for one when the page is left', async () => {
    const { rtl, pane, pictures, after } = await visit({ reduced: true })
    const { unmount } = rtl.render(pane())
    unmount()
    await after(() => document.documentElement.setAttribute('data-theme', 'alt'))
    expect(pictures.length).toBe(1)
  })
})

describe('the picture under the keys', () => {
  it('goes over to a new theme while it is moving, whoever chose it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { rtl, pane, bars, sounding, frames, after } = await visit()
    rtl.render(pane())
    /* nothing is drawn until something sounds */
    rtl.act(() => void vi.advanceTimersByTime(500))
    frames(0.1)
    expect(bars).toEqual([])
    rtl.act(() => {
      sounding()
      vi.advanceTimersByTime(500)
    })
    /** the colours it has used since it was last asked */
    const now = () => {
      frames(0.1)
      return [...new Set(bars.splice(0))]
    }
    expect(now()).toEqual([PAGE])
    await after(() => document.documentElement.setAttribute('data-theme', 'alt'))
    expect(now()).toEqual([ALT])
    await after(() => document.documentElement.style.setProperty('--accent', OWN))
    expect(now()).toEqual([OWN])
  })
})
