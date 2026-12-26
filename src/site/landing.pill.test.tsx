// @vitest-environment happy-dom
/**
 * The app's sound pill and the hero's eight keys, on the phones people hold.
 *
 * ⚠️ THE PILL CAME UP OVER THE KEYS IT WAS ANSWERING. Half a second after a first note the app puts up
 * a pill that says you're playing (src/audio/AudioDock.tsx). There was no room for it in the bar at
 * the top of a phone, so it went above the bottom bar, and on a tall phone that is where the keys
 * are: a visitor got a few notes, and then silence from most of them (25 Dec 2026). landing.css has
 * the rules that keep it off them, and why.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so what a browser would measure is written down here, and it was
 * measured in Chrome: the bar, the keys and the pill on nine phones, each in a window about as tall
 * as its browser leaves with its own bars showing. If the hero moves, measure the keys again: this
 * file does not see them move. What is not written down is what it is about. The pill is the app's
 * own and measures the bar for itself; whether its words count towards its width, and where it goes,
 * are read off the two real stylesheets.
 *
 * ⚠️ AND THE CONTROL IS THE SAME PILL ON ANOTHER PAGE, where nothing moves it out of the way. There it
 * has to land on as many keys as it did in Chrome before the rules were written. If it does not, the
 * numbers written down here are wrong, and a pass from the rest of the file says nothing.
 */
import { act, cleanup, render } from '@testing-library/react'
import ts from 'typescript'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import appSource from '../App.tsx?raw'
import { AudioDock } from '../audio/AudioDock'
import siteCss from '../index.css?raw'
import { EvanCook } from '../sections/EvanCook'
import { picturesFetched } from './__fixtures__/pictures'
import landingCss from './landing.css?raw'

/** what the pill asks the app: how many notes are sounding, and which track is on */
const sound = vi.hoisted(() => ({ notes: 0, track: '' }))
vi.mock('../audio/synth', async (original) => ({
  ...(await original<typeof import('../audio/synth')>()),
  liveVoices: () => sound.notes,
}))
vi.mock('../audio/musicSource', async (original) => ({
  ...(await original<typeof import('../audio/musicSource')>()),
  musicName: () => sound.track,
}))
const TRACK = 'Summer evening on the porch'

/**
 * A phone: its width, the height its browser leaves for the page, the top of its tallest key, and
 * how many of the eight the pill landed on in Chrome before there was a rule about it. The keys are
 * where the page opens, but for the first iPhone SE: there they open under the bottom bar, and it is
 * scrolled until all eight show, as somebody playing them would.
 */
type Phone = [name: string, width: number, height: number, keys: number, landedOn: number]
const PHONES: Phone[] = [
  ['the first iPhone SE', 320, 454, 317, 5],
  ['a folded Galaxy Z Fold', 344, 748, 463, 0],
  ['a small Android', 360, 668, 463, 6],
  ['an iPhone SE', 375, 553, 414, 5],
  ['an iPhone 14', 390, 664, 463, 6],
  ['an iPhone 15', 393, 659, 463, 6],
  ['a Pixel 7', 412, 785, 462, 0],
  ['an iPhone 15 Pro Max', 430, 739, 464, 0],
  ['an iPhone 16 Pro Max', 440, 763, 465, 0],
]
const SMALL_ANDROID = PHONES[2]
/** two more windows, for what is not about the keys: they are off the bottom of both of these */
const ON_ITS_SIDE: Phone = ['the first iPhone SE on its side', 568, 320, 500, 0]
const TABLET: Phone = ['a tablet on its side', 1180, 820, 900, 0]
/** the widest phone whose pill leaves out its words. A wider one has room in the bar for those too */
const NO_WORDS_TO = 432

/** the bar at the top: where it ends, where the name ends in it, and how much of its far end the
    cog has. A member on a phone has a bell there and no cog, which is a little less */
const BAR = { foot: 48, name: 118, cog: 65, bell: 56 }
/** and with nothing free in it, on the small Android */
const NO_ROOM = { far: SMALL_ANDROID[1] - BAR.name }
/** the keys: the first is this tall, each one after it this much shorter, this far in from each side */
const KEYS = { tall: 62, step: 2.2, side: 27 }
/** the pill: its height, and from 481 wide, where it has its volume slider as well; its width, how much
    of that is its words, and its width with a track on */
const PILL = { tall: 57, taller: 62, wide: 217, words: 88, track: 363 }
/** what the page publishes for the rules to add up: the bars, no keyboard, nobody on a call */
const SIZES = {
  '--nav-h': BAR.foot,
  '--bottom-guard': 66,
  '--kb': 0,
  '--dock-h': 0,
  '--pin-gap': 12,
}

/** the lengths in a value the sheet leaves to be worked out: sums, and the largest or the smallest of
    them. A % is a share of `whole` */
function lengths(value: string, whole = NaN): number[] {
  const unit = { px: 1, '': 1, rem: 16, vw: innerWidth / 100, '%': whole / 100 }
  const sum = (s: string) =>
    s
      .trim()
      .split(/\s+(?=[+-]\s)/)
      .reduce((n, part) => {
        const m = /^([+-]?)\s*([\d.]+)(px|rem|vw|%|)$/.exec(part)
        if (!m) throw new Error(`not a length: ${value}`)
        return n + Number(`${m[1]}1`) * Number(m[2]) * unit[m[3] as keyof typeof unit]
      }, 0)
  let s = value
  while (/\(/.test(s)) {
    const next = s.replace(
      /\b(calc|max|min)\(([^()]*)\)/g,
      (_, how: string, of: string) =>
        `${Math[how === 'min' ? 'min' : 'max'](...of.split(',').map(sum)).toFixed(3)}px`,
    )
    if (next === s) throw new Error(`not a length: ${value}`)
    s = next
  }
  /* outside a calc() there is nothing to add up: a space is between one length and the next */
  return s.split(/\s+/).map(sum)
}
/** the one length in a value, and no other */
function px(value: string, whole?: number): number {
  const [n, ...more] = lengths(value, whole)
  if (Number.isNaN(n) || more.length) throw new Error(`not one length: ${value}`)
  return n
}

type HappyWindow = { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }
const at = (width: number, height: number) =>
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height })

/* the page as it is a second after it is up, as in the other tests of it */
beforeAll(picturesFetched)
let sheet: HTMLStyleElement
beforeEach(() => {
  sheet = document.head.appendChild(document.createElement('style'))
  /* on one line and without its comments: happy-dom drops a declaration that breaks across lines */
  sheet.textContent = (siteCss + landingCss).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ')
  const root = document.documentElement.style
  root.fontSize = '16px'
  for (const [name, value] of Object.entries(SIZES)) root.setProperty(name, `${value}px`)
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  sheet.remove()
  document.documentElement.removeAttribute('style')
  document.documentElement.removeAttribute('data-motion')
  localStorage.clear()
  Object.assign(sound, { notes: 0, track: '' })
  at(1024, 768)
})

/** clipped to a dot: nobody sees it, it takes no room, and it is still there to be read aloud */
function clipped(el: Element): boolean {
  const s = getComputedStyle(el)
  return s.position === 'absolute' && s.width === '1px' && s.clipPath === 'inset(50%)'
}
const wordsOf = (pill: Element) => pill.querySelector('.audio-dock-title')!
/** which layer something is on, the higher the nearer */
const layer = (el: Element) => Number(getComputedStyle(el).zIndex)

/**
 * The front page with a note sounding and the pill up: where a browser draws it, and over which keys.
 * With `then`, the same pill after somebody has gone on to another room with it still up, and with
 * `track`, put one on there.
 */
function played(
  [, width, height, keysTop]: Phone,
  {
    page = 'home',
    far = BAR.cog,
    then,
    track = '',
  }: { page?: string; far?: number; then?: string; track?: string } = {},
) {
  at(width, height)
  const tall = width > 480 ? PILL.taller : PILL.tall
  /* what the pill measures: the name, whatever is at the far end of the bar, and itself */
  const inTheNav: Record<string, [left: number, right: number]> = {
    brand: [22, BAR.name],
    'nav-right': [width - far, width - 10],
  }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, right] = inTheNav[this.className] ?? [0, 0]
    return new DOMRect(left, 8, right - left, 31)
  })
  const wide = (pill: Element) =>
    sound.track
      ? Math.min(PILL.track, width - 24)
      : PILL.wide - (clipped(wordsOf(pill)) ? PILL.words : 0)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.matches('.audio-dock') ? wide(this) : 0
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(tall)

  const app = (room: string, front = <EvanCook />) => (
    <div data-page={room}>
      <AudioDock onOpen={() => {}} />
      <nav className="nav">
        <a className="brand" href="#home">
          Evan Cook
        </a>
        <div className="nav-right" />
      </nav>
      {front}
    </div>
  )
  const { container, rerender } = render(app(page))
  sound.notes = 1
  act(() => void vi.advanceTimersByTime(1000))
  const pill = container.querySelector<HTMLElement>('.audio-dock')
  if (!pill) throw new Error('the pill never came up')
  if (then) {
    /* once it has had its second look at the bar, so nothing measures it again on the way */
    act(() => void vi.advanceTimersByTime(1000))
    sound.track = track
    rerender(app(then, <></>))
    if (!pill.isConnected) throw new Error('the pill did not come along')
  }

  /* where its style puts it. Held at the top and at the foot both, a box that has no height of its
     own is drawn as tall as everything between them */
  const s = getComputedStyle(pill)
  const said = (v: string) => v !== '' && v !== 'auto'
  if (said(s.top) && said(s.bottom)) throw new Error('the pill is stretched down the screen')
  if (s.position !== 'fixed') throw new Error('the pill goes up and down with the page')
  for (const side of ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'])
    if (parseFloat(s.getPropertyValue(side))) throw new Error(`nothing here adds up a ${side}`)
  const w = wide(pill)
  /* pulled back by half of itself where it is centred, and by `translate` where it would run off */
  const back = /^translateX\((.+)\)$/.exec(s.transform)?.[1]
  const nudge = s.getPropertyValue('translate')
  const [aside = 0, down = 0] = nudge ? lengths(nudge, w) : []
  const left = px(s.left, width) + (back ? -px(back.replace(/^-/, ''), w) : 0) + aside
  const top = (said(s.top) ? px(s.top) : height - px(s.bottom) - tall) + down

  const keys = [...container.querySelectorAll('.hero-key')]
  const each = (width - 2 * KEYS.side) / keys.length
  const under = keys.filter((_, i) => {
    const across =
      Math.min(left + w, KEYS.side + (i + 1) * each) - Math.max(left, KEYS.side + i * each)
    const down = Math.min(top + tall, keysTop + KEYS.tall) - Math.max(top, keysTop + i * KEYS.step)
    return across > 0 && down > 0
  })
  return {
    container,
    pill,
    keys: keys.length,
    under: under.length,
    inTheBar: pill.classList.contains('is-placed'),
    left,
    right: left + w,
    top,
    foot: top + tall,
  }
}

/** just under the bar at the top, in the middle of the screen, and all of it on the screen */
function waitsUnderTheBar({ left, right, top }: ReturnType<typeof played>, width: number) {
  expect(top).toBeGreaterThanOrEqual(BAR.foot)
  expect(top).toBeLessThan(BAR.foot + 12)
  expect((left + right) / 2).toBeCloseTo(width / 2, 0)
  expect(left).toBeGreaterThanOrEqual(0)
  expect(right).toBeLessThanOrEqual(width)
}

describe('px(): what the pill’s place is worked out with', () => {
  it.each([
    ['48px', 48],
    ['calc(48px + 6.4px)', 54.4],
    ['calc(48px + 0.8rem + 60px)', 120.8],
    ['calc(66px + 0px + 12px + max(49.6px, 0px + 12px))', 127.6],
    ['calc(66px + max(10px, 84px + 12px))', 162],
    ['50%', 100],
    ['min(0px, calc(100vw - 227px - 100% - 4px))', -71],
    ['min(0px, calc(100vw - 12px - 100% - 4px))', 0],
  ])('%s is %d', (value, n) => {
    at(360, 668)
    expect(px(value, 200)).toBeCloseTo(n, 5)
  })

  it('reads both of the lengths in a value that has two', () => {
    expect(lengths('calc(48px + 12px) calc(calc(66px + 0px) + 24px)')).toEqual([60, 90])
  })

  it.each(['auto', '', '50%', '4px 8px', 'var(--nav-h)', 'calc(48px + env(x))'])(
    'will not guess at "%s"',
    (value) => {
      expect(() => px(value)).toThrow()
    },
  )
})

describe.each(PHONES)('the sound pill on %s, %ipx wide', (...phone) => {
  const [, width] = phone

  it('comes up clear of all eight keys', () => {
    const { keys, under, left, right } = played(phone)
    expect(keys).toBe(8)
    expect(under).toBe(0)
    /* and the whole of it is on the screen */
    expect(left).toBeGreaterThanOrEqual(0)
    expect(right).toBeLessThanOrEqual(width)
  })

  it('goes in the bar, between the name and the cog, where there is room', () => {
    const pill = played(phone)
    expect(clipped(wordsOf(pill.pill))).toBe(width <= NO_WORDS_TO)
    /* 320 is the one width here too narrow for it, even without them */
    expect(pill.inTheBar).toBe(width >= 344)
    if (!pill.inTheBar) return waitsUnderTheBar(pill, width)
    expect(pill.left).toBeGreaterThan(BAR.name)
    expect(pill.right).toBeLessThan(width - BAR.cog)
    expect(pill.top).toBeLessThan(BAR.foot)
  })

  it.each([
    ['a member’s bell in the bar', BAR.bell],
    ['no room in the bar at all', width - BAR.name],
  ])('is clear of them with %s', (_, far) => {
    const pill = played(phone, { far })
    expect(pill.under).toBe(0)
    if (!pill.inTheBar) waitsUnderTheBar(pill, width)
  })

  it('is clear of them with a track on, and still says which', () => {
    sound.track = TRACK
    const pill = played(phone)
    expect(pill.under).toBe(0)
    /* a track's is too wide for any of these bars */
    expect(pill.inTheBar).toBe(false)
    waitsUnderTheBar(pill, width)
    expect(wordsOf(pill.pill).textContent).toBe(TRACK)
    expect(clipped(wordsOf(pill.pill))).toBe(false)
  })
})

describe('the control: the same pill on a page that does not move it', () => {
  it.each(PHONES)('on %s, %ipx wide, lands where the app puts it', (...phone) => {
    const [, width, height, , landedOn] = phone
    const { pill, under, inTheBar, top } = played(phone, { page: 'visualizer' })
    expect(under).toBe(landedOn)
    /* the two widest have just the room for it, words and all, and there it has been given a place:
       on the narrower of the two it leaves them out here as well */
    expect(inTheBar).toBe(width >= 430)
    expect(clipped(wordsOf(pill))).toBe(inTheBar && width <= NO_WORDS_TO)
    if (!inTheBar) expect(top).toBeGreaterThan(height / 2)
  })
})

/** a pill that has been dragged as far to the right as the app lets it go, on an earlier visit */
function draggedToTheEdge([, width]: Phone): number {
  const x = width - (PILL.wide - (width <= NO_WORDS_TO ? PILL.words : 0)) - 4
  localStorage.setItem('audio_dock_at', JSON.stringify({ x, y: 204 }))
  return x
}

describe.each(PHONES)('going on to another room with it up, on %s, %ipx wide', (...phone) => {
  const [, width, height] = phone

  it('is still off the name and the cog, or is where the app puts it', () => {
    const { inTheBar, left, right, top } = played(phone, { then: 'games' })
    if (inTheBar) {
      expect(left).toBeGreaterThan(BAR.name)
      expect(right).toBeLessThan(width - BAR.cog)
    } else expect(top).toBeGreaterThan(height / 2)
  })

  it('is still all on the screen, dragged to the edge of it', () => {
    const edge = draggedToTheEdge(phone)
    const { left, right } = played(phone, { then: 'games' })
    expect(left).toBe(edge)
    expect(right).toBeLessThanOrEqual(width)
  })
})

/* only where the pill leaves out its words, which is what lets it be dragged further than it could.
   With them it is as wide as it ever was, and how far that may go is the app's */
describe.each(PHONES.filter(([, width]) => width <= NO_WORDS_TO))(
  'a track put on once it has been dragged to the edge, on %s, %ipx wide',
  (...phone) => {
    const [, width] = phone

    it('is all on the screen, its pause and its stop with it', () => {
      const edge = draggedToTheEdge(phone)
      const { pill, left, right } = played(phone, { then: 'visualizer', track: TRACK })
      expect(wordsOf(pill).textContent).toBe(TRACK)
      expect(clipped(wordsOf(pill))).toBe(false)
      /* the control: from where the pill was put, a track's would run off */
      expect(edge + right - left).toBeGreaterThan(width)
      expect(left).toBeGreaterThanOrEqual(0)
      expect(right).toBeLessThanOrEqual(width)
    })
  },
)

describe('what a phone’s pill is left with', () => {
  it('has lost its words to the eye, and not to a screen reader', () => {
    const { pill } = played(SMALL_ANDROID)
    const words = wordsOf(pill)
    expect(pill.getAttribute('role')).toBe('status')
    expect(words.textContent).toBe("You're playing")
    expect(clipped(words)).toBe(true)
    for (let el: Element = words; el !== pill.parentElement; el = el.parentElement!) {
      expect(getComputedStyle(el).display).not.toBe('none')
      expect(getComputedStyle(el).visibility).not.toBe('hidden')
      expect(el.getAttribute('aria-hidden')).toBeNull()
    }
  })

  it.each([
    ['in the bar', {}, true],
    ['waiting under it', NO_ROOM, false],
  ])('has its handle and its stop button, to be seen and to be pressed, %s', (_, bar, there) => {
    const { pill, inTheBar } = played(SMALL_ANDROID, bar)
    expect(inTheBar).toBe(there)
    for (const part of ['.audio-dock-move', '.audio-dock-btn']) {
      const el = pill.querySelector(part)
      expect(el, part).not.toBeNull()
      /* 24px is the least a finger is owed. The app's own rules give both of them more */
      expect(parseFloat(getComputedStyle(el!).minWidth), part).toBeGreaterThanOrEqual(24)
      expect(parseFloat(getComputedStyle(el!).minHeight), part).toBeGreaterThanOrEqual(24)
      for (let e = el!; e !== pill.parentElement; e = e.parentElement!) {
        const s = getComputedStyle(e)
        expect(clipped(e), part).toBe(false)
        expect(s.display, part).not.toBe('none')
        expect(s.visibility, part).not.toBe('hidden')
        expect(s.pointerEvents, part).not.toBe('none')
        expect(Number(s.opacity || 1), part).toBeGreaterThan(0.5)
      }
    }
  })

  it('stays where somebody dragged it, over the keys or not: that was their choice', () => {
    localStorage.setItem('audio_dock_at', JSON.stringify({ x: 60, y: 470 }))
    const { left, top, under } = played(SMALL_ANDROID)
    expect([left, top]).toEqual([60, 470])
    expect(under).toBeGreaterThan(0)
  })
})

describe('while it waits under the bar', () => {
  /** which layer the site puts something on, by the name of its class */
  const its = (name: string) => {
    const el = document.body.appendChild(document.createElement('div'))
    el.className = name
    const z = layer(el)
    el.remove()
    if (!z) throw new Error(`nothing in the sheets says how near .${name} is`)
    return z
  }

  it('is behind what is opened over the page, which has its Close up there', () => {
    /* a press on it stopped the music and left Appearance open (26 Dec 2026) */
    const pill = layer(played(SMALL_ANDROID, NO_ROOM).pill)
    for (const name of ['mlaunch', 'pal-scrim', 'nav', 'nav-sheet-back', 'nav-sheet'])
      expect(pill, name).toBeLessThan(its(name))
    /* and still in front of what is on the page: the arrow back to its top, and the bottom bar */
    for (const name of ['back-to-top', 'mnav']) expect(pill, name).toBeGreaterThan(its(name))
  })

  it('and in the bar it is in front of the bar', () => {
    const { pill, inTheBar } = played(SMALL_ANDROID)
    expect(inTheBar).toBe(true)
    expect(layer(pill)).toBeGreaterThan(its('nav'))
  })

  /* the app looks for room in the bar once the pill has been drawn, so it was seen over the heading
     and then in the bar */
  it.each([...PHONES, ON_ITS_SIDE])(
    'is not drawn there at first, for it may be on its way into the bar: %s',
    (...screen) => {
      /* by a delay, which the site's switch for less motion leaves alone: it cuts every length to 1ms */
      for (const motion of ['full', 'reduce']) {
        document.documentElement.dataset.motion = motion
        const { pill, inTheBar } = played(screen, { far: screen[1] - BAR.name })
        expect(inTheBar).toBe(false)
        const s = getComputedStyle(pill)
        const [name, length, delay, fill, ...more] = s.getPropertyValue('animation').split(' ')
        expect([length, fill, more]).toEqual(['1ms', 'backwards', []])
        expect(parseFloat(delay)).toBeGreaterThanOrEqual(0.2)
        expect(parseFloat(delay)).toBeLessThanOrEqual(0.5)
        /* and nothing said about it anywhere else, which would win */
        for (const part of ['animation-name', 'animation-delay', 'animation-fill-mode', 'opacity'])
          expect(s.getPropertyValue(part), part).toBe('')
        const said = sheet.textContent.split(`@keyframes ${name} `).slice(1)
        expect(said).toEqual([expect.stringMatching(/^\{ from \{ opacity: 0; \} \}/)])
        cleanup()
      }
      /* and it is there at once in the bar, which has room for it on all of these but the narrowest */
      const { pill, inTheBar } = played(screen)
      expect(inTheBar).toBe(screen[1] > 320)
      expect(getComputedStyle(pill).getPropertyValue('animation') === '').toBe(inTheBar)
    },
  )

  it.each([
    [640, 800],
    [568, 320],
    [320, 900],
  ])('does so in any window up to 640 wide, upright or on its side: %i by %i', (width, height) => {
    const pill = played(['', width, height, 500, 0], { far: width - BAR.name })
    expect(pill.inTheBar).toBe(false)
    waitsUnderTheBar(pill, width)
  })
})

describe('what is scrolled to', () => {
  /** how far down the window "See my work" stops, and whatever Tab goes back up to */
  const stops = (container: Element) =>
    [
      ['#projects-showcase', 'scroll-margin-top'],
      ['.demo-go', 'scroll-margin-block'],
    ].map(([name, property]) => {
      const s = getComputedStyle(container.querySelector(name)!)
      return lengths(s.getPropertyValue(property))[0]
    })
  /** at the bar, and at the bar and a bit over */
  const AT_THE_BAR = [BAR.foot, BAR.foot + 12]
  /** clear of the pill, and not far below it. The heading's own line starts up to 4px above its stop */
  const stopsBelow = ({ container, foot }: ReturnType<typeof played>) => {
    /* made for a finger the pill is taller than the bar, so it is in the way in there as well */
    expect(foot).toBeGreaterThan(BAR.foot + 12)
    for (const stop of stops(container)) {
      expect(stop).toBeGreaterThan(foot + 4)
      expect(stop).toBeLessThan(foot + 25)
    }
  }

  it.each([...PHONES, ON_ITS_SIDE, TABLET])(
    'stops below the pill, and not behind it, on %s',
    (...screen) => {
      const pill = played(screen)
      /* it has room in the bar on all of these but the narrowest */
      expect(pill.inTheBar).toBe(screen[1] > 320)
      stopsBelow(pill)
    },
  )

  it.each([...PHONES, ON_ITS_SIDE])(
    'and below one that waits under the bar, on %s',
    (...screen) => {
      const pill = played(screen, { far: screen[1] - BAR.name })
      expect(pill.inTheBar).toBe(false)
      stopsBelow(pill)
    },
  )

  it('stops at the bar once the pill has gone', () => {
    const { container } = played(SMALL_ANDROID)
    sound.notes = 0
    act(() => void vi.advanceTimersByTime(10_000))
    expect(container.querySelector('.audio-dock')).toBeNull()
    expect(stops(container)).toEqual(AT_THE_BAR)
  })

  it('stops at the bar when the pill is at the foot of a wide window', () => {
    const { container, inTheBar } = played(TABLET, { far: TABLET[1] - BAR.name })
    expect(inTheBar).toBe(false)
    expect(stops(container)).toEqual(AT_THE_BAR)
  })
})

describe('above a phone', () => {
  it.each([
    [641, 'none', 641 - BAR.name],
    [820, 'room in the bar', BAR.cog],
    [820, 'none', 820 - BAR.name],
    [1440, 'none', 1440 - BAR.name],
  ])('at %ipx, with %s, this page’s pill is any page’s', (width, _, far) => {
    const wide: Phone = ['', width, 900, 500, 0]
    const place = (page: string) => {
      const { pill, left, top, inTheBar } = played(wide, { page, far })
      const found = { left, top, inTheBar, clipped: clipped(wordsOf(pill)), layer: layer(pill) }
      cleanup()
      return found
    }
    const here = place('home')
    expect(here).toEqual(place('visualizer'))
    expect(here.clipped).toBe(false)
  })
})

describe('in the app', () => {
  it('is put straight inside the element that says which room it is, as it is here', () => {
    /* every rule about this page's pill starts from that element. Read from the source, because
       mounting the whole app is another test's business */
    const app = ts.createSourceFile(
      'App.tsx',
      appSource,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    )
    const places: ts.JsxElement[][] = []
    const walk = (node: ts.Node, inside: ts.JsxElement[]) => {
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText() === 'AudioDock')
        places.push(inside)
      ts.forEachChild(node, (c) => walk(c, ts.isJsxElement(node) ? [node, ...inside] : inside))
    }
    walk(app, [])
    expect(places.length).toBe(1)
    /* a capital letter is a component, and the one there is draws no element of its own */
    const nearest = places[0].find((el) => /^[a-z]/.test(el.openingElement.tagName.getText()))
    expect(nearest?.openingElement.getText()).toContain('data-page={active}')
  })
})
