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
 * asked was measured in Chrome with a touch screen (docs/OPEN-DECISIONS.md, §43w), and Safari on a
 * phone has not been tried.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { unheardIn } from './__fixtures__/unheard'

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

/** leaves the page that is up, and waits until the synth has heard it go (see `visit`) */
let tidy: (() => Promise<void>) | undefined

/** what a part of the instrument is set to: its name, its echo and the rest, and how loud it is */
type Voice = { key: string; fx: unknown; gain: number }

/** a page load: a synth nobody has asked for, strings with a size, and a clock run by hand */
async function visit({ reduced = false, mute = false } = {}) {
  vi.resetModules()
  let asked = 0
  const told: string[] = []
  /** how each note was to sound, and how the part was set when it was only woken */
  const voices: Voice[] = []
  const woken: Voice[] = []
  /** how often it has been told that somebody is leaving */
  let goodbyes = 0
  vi.doMock('../audio/synth', () => {
    asked++
    return {
      noteOn: (id: string, _what: string, _pitch: number, _how: unknown, voice: Voice) => {
        /* a browser that cannot make a sound, and says so to whoever asks for one */
        if (mute) throw new Error('no Web Audio in this browser')
        told.push(`on ${id}`)
        voices.push(voice)
      },
      noteOff: (id: string) => void told.push(`off ${id}`),
      partInput: (key: string, fx: unknown, gain: number) => {
        told.push(`awake ${key}`)
        woken.push({ key, fx, gain })
      },
      allNotesOff: () => void goodbyes++,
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
  let looks = 0
  const computed = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
    if (el.matches('.hero-strings')) {
      looks++
      return { getPropertyValue: (name: string) => (name === '--accent' ? accent() : '') } as never
    }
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
  const { withSynth } = await import('./homeSynth')
  /**
   * ⚠️ THE NOTE GRID SAYS GOODBYE TO THE SYNTH AS IT GOES, and on a page nobody has touched that is
   * what asks for it (homeSynth.ts). That was still on its way when the stand-in was taken down and
   * the next visit put up its own. So the page was handed the real synth (in six of the fifteen
   * tests about the strings) or a file with nothing in it: "s.allNotesOff is not a function", with
   * every test green and the run red. It passed here every time, and failed the first time GitHub's
   * slower machine ran it (25 Dec 2026).
   *
   * So a visit is over once its own stand-in has heard the goodbye. What is asked first is said
   * first (homeSynth.test.ts), so whatever asks after it is told after it. And nobody takes the
   * stand-in down any more: the next visit puts its own in its place.
   */
  tidy = async () => {
    rtl.cleanup()
    await new Promise<void>((heard) => withSynth(() => heard()))
    expect(goodbyes).toBeGreaterThan(0)
  }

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
    voices,
    woken,
    asked: () => asked,
    /** how often the strings have asked the browser what their colour works out to */
    looks: () => looks,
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
/** the keys that are lit, by number */
const lit = () =>
  [...document.querySelectorAll('.hero-key.is-down')].map((k) =>
    Number(k.getAttribute('data-note')),
  )

afterEach(async () => {
  try {
    await tidy?.()
  } finally {
    tidy = undefined
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
    for (const attr of ['data-theme', 'data-motion', 'style'])
      document.documentElement.removeAttribute(attr)
  }
})

describe('the synth, on the front page', () => {
  it('is not asked for by a page nobody has touched: the first key pressed is what asks', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { rtl, EvanCook, asked, frames, after } = await visit()
    rtl.render(<EvanCook />)
    const head = () => grid().querySelector('.hag-seq-head')!.getAttribute('x')
    const was = head()
    frames(1)
    /* the note grid keeps its own time, and nobody ran it here until 25 Dec 2026: a grid that asked
       for the synth at every column it passed would have gone unseen */
    rtl.act(() => void vi.advanceTimersByTime(1000))
    expect(head()).not.toBe(was)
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
    const { rtl, EvanCook, told, voices, woken, after } = await visit()
    rtl.render(<EvanCook />)
    /* which key is under the finger is asked of the page, and happy-dom lays nothing out */
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => key(0))
    await after(() => rtl.fireEvent.pointerDown(key(0), { pointerId: 1 }))
    expect(told).toEqual(['on hero:0'])
    rtl.fireEvent.pointerUp(key(0), { pointerId: 1 })
    /* ⚠️ READ WITH NO WAIT, WHICH IS THE POINT: a browser gives leave to whatever asks while the
       finger's own event is being handled, and may not to something that asks a moment later */
    expect(told).toEqual(['on hero:0', 'off hero:0', 'awake home-hero'])
    /* and as it was set for the note: waking a part sets it as well, so a lift that said something
       else would take the echo off the note still ringing */
    expect(voices.length).toBe(1)
    expect(voices[0].gain).toBeGreaterThan(0)
    expect(woken).toEqual(voices)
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

describe('more than one finger on the keys', () => {
  /* ⚠️ THERE WAS ONE SET OF HELD KEYS AND EVERY FINGER SPOKE FOR IT. Two fingers lit one key; the
     least movement of either put out the other's and struck its own again, 37 strikes in a second
     from two fingers doing nothing but rest; and whichever came up first let go of both (measured
     with two touches in Chrome, 25 Dec 2026). A chord is the second thing anybody tries. */

  /** the page, and a hand on it: which key each finger is over is asked of the page */
  async function hand() {
    const page = await visit()
    page.rtl.render(page.pane())
    let over: Element | null = null
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => over)
    const row = document.querySelector('.hero-keys')!
    const say = (
      what: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel',
      finger: number,
      on: number | null = null,
      more: PointerEventInit = {},
    ) => {
      over = on === null ? null : key(on)
      const buttons = what === 'pointerDown' || what === 'pointerMove' ? 1 : 0
      page.rtl.fireEvent[what](row, { pointerId: finger, button: 0, buttons, ...more })
    }
    /* the synth is here before anything is asked, so what it is told is told at once */
    await page.after(() => page.rtl.fireEvent.keyDown(key(11), { key: 'Enter' }))
    await page.after(() => page.rtl.fireEvent.keyUp(key(11), { key: 'Enter' }))
    page.told.length = 0
    expect(lit()).toEqual([])
    return { ...page, say }
  }

  it('lights a key for each, and a finger that only trembles strikes nothing again', async () => {
    const { told, say } = await hand()
    say('pointerDown', 1, 0)
    say('pointerDown', 2, 4)
    expect(lit()).toEqual([0, 4])
    for (let n = 0; n < 10; n++) {
      say('pointerMove', 1, 0)
      say('pointerMove', 2, 4)
    }
    expect(told).toEqual(['on hero:0', 'on hero:4'])
    expect(lit()).toEqual([0, 4])
  })

  it.each(['pointerUp', 'pointerCancel'] as const)(
    'and each lets go of its own key and no other (%s)',
    async (leaves) => {
      const { told, say } = await hand()
      say('pointerDown', 1, 0)
      say('pointerDown', 2, 4)
      say(leaves, 1)
      expect(lit()).toEqual([4])
      expect(told).toContain('off hero:0')
      expect(told).not.toContain('off hero:4')
      say(leaves, 2)
      expect(lit()).toEqual([])
      expect(told).toContain('off hero:4')
    },
  )

  it('keeps a key two fingers are on until the second has left it', async () => {
    const { told, say } = await hand()
    say('pointerDown', 1, 3)
    say('pointerDown', 2, 3)
    expect(told).toEqual(['on hero:3'])
    say('pointerUp', 1)
    expect(lit()).toEqual([3])
    expect(told).not.toContain('off hero:3')
    say('pointerUp', 2)
    expect(lit()).toEqual([])
    expect(told.filter((t) => t === 'off hero:3').length).toBe(1)
  })

  it('plays every note of a quick run, where the next finger lands before the last has left', async () => {
    const { told, say } = await hand()
    say('pointerDown', 1, 0)
    for (let n = 1; n < 6; n++) {
      const [next, last] = n % 2 ? [2, 1] : [1, 2]
      say('pointerDown', next, n)
      say('pointerUp', last)
    }
    say('pointerUp', 2)
    expect(told.filter((t) => t.startsWith('on '))).toEqual(
      [0, 1, 2, 3, 4, 5].map((n) => `on hero:${n}`),
    )
    expect(told.filter((t) => t.startsWith('off ')).length).toBe(6)
    expect(lit()).toEqual([])
  })

  it('and one finger drawn along them plays each as it comes to it, and leaves it', async () => {
    const { told, say } = await hand()
    say('pointerDown', 1, 0)
    say('pointerMove', 1, 1)
    expect(lit()).toEqual([1])
    /* off the end of the row, and back on */
    say('pointerMove', 1, null)
    expect(lit()).toEqual([])
    say('pointerMove', 1, 2)
    say('pointerUp', 1)
    expect(told.filter((t) => /^(on|off) /.test(t))).toEqual([
      'on hero:0',
      'off hero:0',
      'on hero:1',
      'off hero:1',
      'on hero:2',
      'off hero:2',
    ])
  })

  it('lets go of a key when the browser takes the finger back without a word', async () => {
    const { rtl, told, say } = await hand()
    say('pointerDown', 1, 0)
    rtl.fireEvent.lostPointerCapture(document.querySelector('.hero-keys')!, { pointerId: 1 })
    expect(lit()).toEqual([])
    expect(told).toContain('off hero:0')
  })

  it('forgets a finger whose lift it was never told of, once another is the first on the glass', async () => {
    /* rare, and it used to be for good: the finger that comes back has a new number, so nothing of
       its own would ever let that key go, and it was lit and silent until the page was left */
    const { told, say } = await hand()
    const first = { isPrimary: true, pointerType: 'touch' }
    say('pointerDown', 5, 2, first)
    say('pointerDown', 6, 4, first)
    expect(lit()).toEqual([4])
    say('pointerUp', 6)
    say('pointerDown', 7, 2, first)
    expect(told.filter((t) => t.startsWith('on '))).toEqual(['on hero:2', 'on hero:4', 'on hero:2'])
    say('pointerUp', 7)
    expect(lit()).toEqual([])
  })

  it('and a second finger is not the first: the one already down keeps its key', async () => {
    const { say } = await hand()
    say('pointerDown', 5, 2, { isPrimary: true, pointerType: 'touch' })
    say('pointerDown', 6, 4, { isPrimary: false, pointerType: 'touch' })
    expect(lit()).toEqual([2, 4])
    say('pointerUp', 5)
    say('pointerUp', 6)
  })

  it('nor is a hand beside a pen the only thing there, though a browser calls both of them first', async () => {
    /* it goes by kind, so the hand coming down put out the key the pen was on */
    const { told, say } = await hand()
    say('pointerDown', 5, 2, { isPrimary: true, pointerType: 'pen' })
    say('pointerDown', 6, 4, { isPrimary: true, pointerType: 'touch' })
    say('pointerDown', 1, 7, { isPrimary: true, pointerType: 'mouse' })
    expect(lit()).toEqual([2, 4, 7])
    /* and each still lets go of its own */
    say('pointerUp', 6)
    expect(lit()).toEqual([2, 7])
    say('pointerUp', 5)
    say('pointerUp', 1)
    expect(lit()).toEqual([])
    expect(told.filter((t) => t.startsWith('on '))).toEqual(['on hero:2', 'on hero:4', 'on hero:7'])
  })

  it('asks to go on hearing a finger that slides off the row, and plays on where it cannot', async () => {
    /* a browser may refuse, and the site as it was threw there and played nothing */
    const asked = vi
      .spyOn(HTMLElement.prototype, 'setPointerCapture')
      .mockImplementation((id: number) => {
        throw new DOMException(`no such pointer: ${id}`, 'NotFoundError')
      })
    const { told, say } = await hand()
    const threw = vi.fn((e: Event) => e.preventDefault())
    window.addEventListener('error', threw)
    say('pointerDown', 7, 2)
    window.removeEventListener('error', threw)
    expect(threw).not.toHaveBeenCalled()
    expect(asked.mock.calls).toEqual([[7]])
    expect(asked.mock.contexts[0]).toBe(document.querySelector('.hero-keys'))
    expect(told).toEqual(['on hero:2'])
    expect(lit()).toEqual([2])
    say('pointerUp', 7)
    expect(lit()).toEqual([])
    expect(told).toContain('off hero:2')
  })

  it('takes a mouse that moves with nothing pressed to have let go', async () => {
    const { told, say } = await hand()
    say('pointerDown', 1, 2)
    say('pointerMove', 1, 3, { buttons: 0 })
    expect(lit()).toEqual([])
    expect(told.filter((t) => /^(on|off) /.test(t))).toEqual(['on hero:2', 'off hero:2'])
  })

  it.each([
    ['the right button', { button: 2, buttons: 2 }],
    ['the main one with Ctrl held, which is a right click on a Mac', { ctrlKey: true }],
  ])('plays nothing for %s: that press is the browser’s', async (_what, press) => {
    /* on a Mac and on Linux its menu opens on the way down, and the page is never told it came up:
       the key stayed lit, and was silent the next time it was pressed */
    const { told, say } = await hand()
    say('pointerDown', 1, 2, press)
    expect(lit()).toEqual([])
    expect(told).toEqual([])
    /* and it is there to be played afterwards */
    say('pointerDown', 1, 2)
    expect(told).toEqual(['on hero:2'])
    say('pointerUp', 1)
  })

  it('or for a mouse dragged in from somewhere else, which this row would never hear let go', async () => {
    const { told, say } = await hand()
    say('pointerMove', 1, 2)
    say('pointerMove', 1, 3)
    expect(lit()).toEqual([])
    expect(told).toEqual([])
  })
})

describe('the keys, played with no finger on them', () => {
  /** the page, with its synth here already, so that what it is told is told at once */
  async function ready() {
    const page = await visit()
    page.rtl.render(page.pane())
    await page.after(() => page.rtl.fireEvent.keyDown(key(11), { key: 'Enter' }))
    await page.after(() => page.rtl.fireEvent.keyUp(key(11), { key: 'Enter' }))
    page.told.length = 0
    expect(lit()).toEqual([])
    return page
  }

  it.each(['Enter', ' '])('sound for as long as "%s" is held down', async (which) => {
    const { rtl, told } = await ready()
    rtl.fireEvent.keyDown(key(2), { key: which })
    /* a key held down says so again and again, and that is one note */
    rtl.fireEvent.keyDown(key(2), { key: which, repeat: true })
    expect(told).toEqual(['on hero:2'])
    expect(lit()).toEqual([2])
    rtl.fireEvent.keyUp(key(2), { key: which })
    expect(told).toEqual(['on hero:2', 'off hero:2'])
    expect(lit()).toEqual([])
  })

  it('and stop when the keyboard goes somewhere else with one still down', async () => {
    const { rtl, told } = await ready()
    rtl.fireEvent.keyDown(key(2), { key: 'Enter' })
    rtl.fireEvent.blur(key(2))
    expect(told).toEqual(['on hero:2', 'off hero:2'])
    expect(lit()).toEqual([])
  })

  it('but not while a finger is on it: Safari takes the keyboard off a button as it is pressed', async () => {
    const { rtl, told } = await ready()
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => key(2))
    const row = document.querySelector('.hero-keys')!
    rtl.fireEvent.pointerDown(row, { pointerId: 1, buttons: 1 })
    rtl.fireEvent.blur(key(2))
    expect(told).toEqual(['on hero:2'])
    expect(lit()).toEqual([2])
    rtl.fireEvent.pointerUp(row, { pointerId: 1 })
    expect(lit()).toEqual([])
    expect(told).toContain('off hero:2')
  })

  it.each([
    /* what Firefox sent when its own accessibility service was asked to press one */
    ['one press by no kind of pointer', { detail: 1, pointerType: '' }],
    ['a click made of no presses', { detail: 0, pointerType: '' }],
    /* an older browser's click is not a pointer's event, and does not say what made it */
    ['one that says only that nobody pressed', { detail: 0 }],
  ])('sound when they are pressed by name, and let themselves go (%s)', async (_what, how) => {
    const { rtl, told } = await ready()
    /* the page is up, and from here a quarter of a second is this test's to pass */
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const Click = 'pointerType' in how ? PointerEvent : MouseEvent
    rtl.act(() => void key(5).dispatchEvent(new Click('click', { bubbles: true, ...how })))
    expect(told).toEqual(['on hero:5'])
    expect(lit()).toEqual([5])
    rtl.act(() => void vi.advanceTimersByTime(300))
    expect(told).toEqual(['on hero:5', 'off hero:5'])
    expect(lit()).toEqual([])
  })

  it('and once, not twice, for the click that follows a finger or a mouse', async () => {
    const { rtl, told } = await ready()
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => key(5))
    const row = document.querySelector('.hero-keys')!
    rtl.fireEvent.pointerDown(row, { pointerId: 1, buttons: 1 })
    rtl.fireEvent.pointerUp(row, { pointerId: 1 })
    const after = [
      ...['mouse', 'touch', 'pen'].flatMap((pointerType) =>
        [1, 0].map((detail) => new PointerEvent('click', { bubbles: true, detail, pointerType })),
      ),
      new MouseEvent('click', { bubbles: true, detail: 1 }),
    ]
    for (const click of after) rtl.act(() => void key(5).dispatchEvent(click))
    expect(told.filter((t) => t.startsWith('on '))).toEqual(['on hero:5'])
    expect(lit()).toEqual([])
  })

  it('and none is left sounding when the page is left with one held', async () => {
    const page = await visit()
    const { unmount } = page.rtl.render(page.pane())
    await page.after(() => page.rtl.fireEvent.keyDown(key(2), { key: 'Enter' }))
    expect(page.told).toEqual(['on hero:2'])
    unmount()
    expect(page.told).toEqual(['on hero:2', 'off hero:2'])
  })
})

describe('in a browser that cannot make a sound', () => {
  it('the page is still there after the grid is tapped and its tune has gone round', async () => {
    /* ⚠️ IT WAS NOT. The grid plays from inside a React state update, so what the synth threw came
       up through React: the whole front page went, and the error card was in its place a quarter
       of a second after one tap (25 Dec 2026). */
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { rtl, EvanCook, asked, after } = await visit({ mute: true })
    const unheard = await unheardIn(async () => {
      const { container } = rtl.render(<EvanCook />)
      await after(() =>
        rtl.fireEvent.pointerDown(grid(), { pointerId: 1, clientX: 20, clientY: 104 }),
      )
      const head = () => grid().querySelector('.hag-seq-head')!
      const seen = new Set([head().getAttribute('x')])
      /* a column every 150ms, and one is as wide as the head: once round, every note asked for */
      const columns = Math.round(320 / Number(head().getAttribute('width')))
      expect(columns).toBeGreaterThan(5)
      for (let beat = 0; beat <= columns; beat++) {
        rtl.act(() => void vi.advanceTimersByTime(150))
        seen.add(head().getAttribute('x'))
      }
      expect(seen.size).toBe(columns)
      expect(container.querySelectorAll('h1').length).toBe(1)
      expect(container.querySelectorAll('.hero-key').length).toBe(12)
    })
    expect(asked()).toBe(1)
    /* and it was asked, and it did say no: the tap, and then the tune */
    expect(unheard.length).toBeGreaterThan(4)
    expect(new Set(unheard)).toEqual(new Set(['no Web Audio in this browser']))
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

  it('and are drawn again, still flat, when their window is made a little narrower', async () => {
    /* ⚠️ A CANVAS GIVEN A NEW SIZE IS A CLEARED ONE, and with nothing moving nobody draws it again:
       a window pulled from 1280 wide to 1270 was left with no strings at all (tried with the line
       this is for taken out, 25 Dec 2026). */
    let told: (() => void) | null = null
    const { rtl, pane, pictures, waiting } = await visit({ reduced: true })
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private hear: () => void
        constructor(hear: () => void) {
          this.hear = hear
        }
        observe(el: Element) {
          if (el.matches('.hero-strings')) told = this.hear
        }
        disconnect() {}
      },
    )
    rtl.render(pane())
    expect(told).not.toBeNull()
    expect(pictures.length).toBe(1)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(470)
    rtl.act(() => told!())
    expect(pictures.length).toBe(2)
    expect(pictures[1].bends).toEqual(FLAT)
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

  describe('for somebody who asked for less motion, a string cut off as it rang', () => {
    /* ⚠️ IT STAYED BENT. What starts the strings again asked about motion and never about a note
       still dying away, so a string that was ringing when the page was scrolled on was stopped in
       the middle of its wave, and lay there like that until the next press (25 Dec 2026). */
    const bent = (p: Picture) => p.bends.some((bend) => bend > 1)

    it('is lying flat a moment after it is scrolled back to', async () => {
      const { rtl, pane, pictures, frames, waiting, scrolled } = await visit({ reduced: true })
      rtl.render(pane())
      rtl.fireEvent.keyDown(key(0), { key: 'Enter' })
      frames(0.3)
      scrolled(false)
      frames(4)
      /* the control: it was stopped where it was, and that was not flat */
      expect(bent(pictures[pictures.length - 1])).toBe(true)
      expect(waiting()).toBe(0)
      scrolled(true)
      frames(0.1)
      expect(pictures[pictures.length - 1].bends).toEqual(FLAT)
      expect(waiting()).toBe(0)
    })

    it('or once the tab is looked at again', async () => {
      const { rtl, pane, pictures, frames, waiting } = await visit({ reduced: true })
      rtl.render(pane())
      let away = false
      vi.spyOn(document, 'hidden', 'get').mockImplementation(() => away)
      const looks = (now: boolean) =>
        rtl.act(() => {
          away = !now
          document.dispatchEvent(new Event('visibilitychange'))
        })
      rtl.fireEvent.keyDown(key(0), { key: 'Enter' })
      frames(0.3)
      looks(false)
      frames(4)
      expect(bent(pictures[pictures.length - 1])).toBe(true)
      expect(waiting()).toBe(0)
      looks(true)
      frames(0.1)
      expect(pictures[pictures.length - 1].bends).toEqual(FLAT)
      expect(waiting()).toBe(0)
    })

    it('and one that is ringing as they ask for it rings out, and then nothing moves', async () => {
      const { rtl, pane, pictures, frames, waiting, setMotionReduced } = await visit()
      rtl.render(pane())
      rtl.fireEvent.keyDown(key(0), { key: 'Enter' })
      frames(0.3)
      rtl.act(() => setMotionReduced(true))
      frames(0.1)
      /* the note they played goes on, and the three strings nobody touched have stopped */
      const { bends } = pictures[pictures.length - 1]
      expect(bends.slice(0, 3)).toEqual([0, 0, 0])
      expect(bends[3]).toBeGreaterThan(1)
      frames(4)
      expect(pictures[pictures.length - 1].bends).toEqual(FLAT)
      expect(waiting()).toBe(0)
    })
  })

  it('go over to a new theme while they are moving, there and then', async () => {
    const { rtl, pane, pictures, frames, after } = await visit()
    rtl.render(pane())
    frames(0.5)
    expect(new Set(pictures[pictures.length - 1].inks)).toEqual(new Set([PAGE]))
    await after(() => document.documentElement.setAttribute('data-theme', 'alt'))
    frames(0.05)
    expect(new Set(pictures[pictures.length - 1].inks)).toEqual(new Set([ALT]))
  })

  it('ask what their colour is when it changes, and never once a picture', async () => {
    /* asking what a style works out to makes the browser work all of it out */
    const { rtl, pane, pictures, frames, after, looks } = await visit()
    rtl.render(pane())
    frames(3)
    expect(pictures.length).toBeGreaterThan(100)
    expect(looks()).toBe(1)
    await after(() => document.documentElement.setAttribute('data-theme', 'alt'))
    frames(3)
    expect(looks()).toBe(2)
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

  it('or as a note is dying away, with no second left to notice it in', async () => {
    /* ⚠️ THEY READ IT ONCE A SECOND, and a note lasts two and a half: a theme chosen in the last of
       that was read by no picture, and the strings lay there in the old one (25 Dec 2026) */
    const { rtl, pane, pictures, frames, waiting, after } = await visit({ reduced: true })
    rtl.render(pane())
    rtl.fireEvent.keyDown(key(0), { key: 'Enter' })
    frames(2.3)
    expect(waiting()).toBe(1)
    await after(() => document.documentElement.setAttribute('data-theme', 'alt'))
    frames(2)
    expect(waiting()).toBe(0)
    expect(pictures[pictures.length - 1]).toEqual({ inks: [ALT, ALT, ALT, ALT], bends: FLAT })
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
