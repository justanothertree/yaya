// @vitest-environment happy-dom
/**
 * What the front door does NOT do while it is being drawn, and what it draws first.
 *
 * A minion has to be measured before it can be painted: the painter walks every stance of a
 * creature it has not seen (`poseRoom`, src/pets/paint.ts). That is the most expensive single
 * thing this page asks of a browser, and it used to be asked inside the first render — for
 * creatures a screen below the fold. These tests hold the order the page keeps now: draw the
 * page, then measure one creature in each idle moment.
 *
 * And the page itself is drawn in two goes, what can be seen first (Later.tsx). The last tests
 * here look at it between them.
 *
 * ⚠️ `poseRoom` IS WATCHED, NOT REPLACED. The real function still runs, so everything after it is
 * the real page; the wrapper only writes down which drawing was asked about, and when.
 *
 * ⚠️ AN IDLE MOMENT IS ONE CALL HERE. `requestIdleCallback` is a list this file runs by hand, so
 * "before the browser has had a moment" and "one moment later" are exact, and nothing below
 * waits on a real clock.
 *
 * What this cannot say is how long a measurement takes, or that the box a waiting creature
 * reserves is the box it is drawn in to the pixel: both need a real canvas, and were measured in
 * the Browser pane (docs/2026-12-22-landing-front-door.md).
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import { petBox } from '../pets/rig'
import { EvanCook } from '../sections/EvanCook'
import { picturesFetched } from './__fixtures__/pictures'
import { HOME } from './homeContent'
import { HomeMinion } from './HomeMinion'
import { MinionParts } from './MinionParts'
import { hideLayers, minionSize, SAMPLE_MINION } from './sampleMinion'

/** every drawing the painter was asked to measure, in the order it was asked */
const watch = vi.hoisted(() => ({ asked: [] as unknown[] }))

vi.mock('../pets/paint', async (original) => {
  const real = await original<typeof import('../pets/paint')>()
  return {
    ...real,
    poseRoom: (...args: Parameters<typeof real.poseRoom>) => {
      watch.asked.push(args[0])
      return real.poseRoom(...args)
    },
  }
})

/** pages put up by hand, each taken down after its test */
const up: Array<() => void> = []

/** the drawings asked about so far, once each */
const measured = () => new Set(watch.asked)

let idle: Array<() => void> = []
/** one idle moment passes: the browser does one of the things it was asked to do when free */
const moment = () =>
  act(() => {
    idle.shift()?.()
  })
/** as many moments as it takes for the page to have nothing left waiting */
function settle() {
  for (let n = 0; idle.length && n < 60; n++) moment()
}

const box = (top: number): DOMRect => ({
  x: 20,
  y: top,
  left: 20,
  top,
  right: 320,
  bottom: top + 180,
  width: 300,
  height: 180,
  toJSON: () => ({}),
})

/** a page with a real size: on screen, or (`top` 4000) three screens further down */
function browser(top = 40) {
  idle = []
  vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run))
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box(top))
}

const SWITCHES = ['tail', 'wing', 'ear', 'eye']
/** the four drawings one press away from a sheet with `off` rubbed out */
const oneAway = (off: string[]): Drawing[] =>
  SWITCHES.map((name) =>
    hideLayers(SAMPLE_MINION, off.includes(name) ? off.filter((n) => n !== name) : [...off, name]),
  )

/* the page as a visitor has it a second after it is up: its pictures fetched (the second before
   is landing.pictures.test.tsx's) */
beforeAll(picturesFetched)
beforeAll(() => {
  /* React's first root pays for a listener of its own; let it, before anything is counted */
  render(<span />)
  cleanup()
})
beforeEach(() => {
  watch.asked.length = 0
})
afterEach(() => {
  while (up.length) up.pop()!()
  cleanup()
  /* ⚠️ THE QUEUE IS ONE LIST FOR THE WHOLE PAGE, so it is left empty and stopped. A callback
     still pending here would be thrown away with this test's list, and the queue — which believes
     it is still going — would never ask the next test's browser for a moment. */
  settle()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('the first render of the front door', () => {
  it('measures no creature: each is a box of its own size with its own name, waiting', () => {
    browser()
    const { container } = render(<EvanCook />)
    expect(watch.asked).toEqual([])
    const waiting = [...container.querySelectorAll('canvas.home-minion-wait')]
    /* the one with switches, and the three who stand in the park */
    expect(waiting.length).toBe(4)
    for (const c of waiting) {
      expect(c.getAttribute('role')).toBe('img')
      expect((c.getAttribute('aria-label') ?? '').length).toBeGreaterThan(8)
    }
    /* and nothing has been drawn in their place yet */
    expect(container.querySelectorAll('.home-minion canvas').length).toBe(4)
  })

  it('then measures them one to an idle moment, never two', () => {
    browser()
    const { container } = render(<EvanCook />)
    let had = measured().size
    let moments = 0
    while (idle.length && moments < 60) {
      moment()
      moments++
      const has = measured().size
      /* a frame that carried two of these is the hitch this exists to prevent */
      expect(has - had, `new drawings in idle moment ${moments}`).toBeLessThanOrEqual(1)
      had = has
    }
    expect(container.querySelectorAll('canvas.home-minion-wait').length).toBe(0)
    expect(container.querySelectorAll('.home-minion canvas').length).toBe(4)
    /* four creatures were woken, so it took at least four moments; and the sample itself was
       among the drawings measured, or the count above was a count of nothing */
    expect(moments).toBeGreaterThanOrEqual(4)
    expect(measured().has(SAMPLE_MINION)).toBe(true)
  })
})

describe('a creature waiting for its turn', () => {
  it('already takes up its own room, so the page does not move when it is drawn', () => {
    browser()
    const { container } = render(<HomeMinion size={132} />)
    const { w, h } = petBox(SAMPLE_MINION, 132)
    const wait = container.querySelector('canvas.home-minion-wait') as HTMLCanvasElement
    expect(wait.style.width).toBe(`${w}px`)
    expect(wait.style.height).toBe(`${h}px`)
    /* and round it, the room a pose reaches into — some, on both sides, and not a great deal */
    const pad = /padding:\s*(\d+)px\s+(\d+)px/.exec(
      container.querySelector('.home-minion')!.getAttribute('style') ?? '',
    )
    if (!pad) throw new Error('the waiting creature reserves no room round its box')
    const [up, across] = [Number(pad[1]), Number(pad[2])]
    expect(up).toBeGreaterThan(0)
    expect(across).toBeGreaterThan(0)
    expect(up).toBeLessThan(h * 0.2)
    expect(across).toBeLessThan(w * 0.2)
  })

  it('is the same picture to a screen reader before it is drawn and after', () => {
    browser()
    const { container } = render(<HomeMinion label="A small green creature" />)
    const said = () =>
      [...container.querySelectorAll('canvas')].map((c) => c.getAttribute('aria-label'))
    expect(said()).toEqual(['A small green creature'])
    expect(container.querySelector('canvas.home-minion-wait')).not.toBeNull()
    settle()
    expect(container.querySelector('canvas.home-minion-wait')).toBeNull()
    expect(said()).toEqual(['A small green creature'])
  })

  it('gives its turn back if it leaves the page before the turn comes', () => {
    browser()
    const { unmount } = render(<HomeMinion />)
    unmount()
    /* the moment already asked for comes, finds nobody waiting, and asks for no other */
    moment()
    expect(idle.length).toBe(0)
    expect(watch.asked).toEqual([])
  })
})

describe('the creature beside its switches', () => {
  /** how tall it is drawn on a sheet that wide, in the first picture the page shows */
  const heightOn = (sheet: number) => {
    browser()
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      ...box(40),
      width: sheet,
      right: 20 + sheet,
    })
    const { container, unmount } = render(<MinionParts />)
    const wait = container.querySelector('canvas.home-minion-wait') as HTMLCanvasElement
    const tall = parseFloat(wait.style.height)
    unmount()
    settle()
    vi.restoreAllMocks()
    return tall
  }

  it('is sized from the sheet it is on, and already is in the first picture', () => {
    /* 240px is the sheet between a phone and three columns, 409px the sheet at 1440: measured
       in the pane. What size each should be is sampleMinion's business and is held there; this
       is that the page measures its sheet and asks — before anything is painted, since a
       creature drawn at one size for a frame and another the next visibly jumps. */
    const narrow = heightOn(240)
    const wide = heightOn(409)
    expect(narrow).toBe(petBox(SAMPLE_MINION, minionSize(240)).h)
    expect(wide).toBe(petBox(SAMPLE_MINION, minionSize(409)).h)
    expect(narrow).toBeLessThan(wide)
  })
})

describe('the pictures one press away from the one showing', () => {
  it('are measured in the background once the sheet is on screen', () => {
    browser()
    render(<MinionParts />)
    settle()
    for (const d of oneAway([])) expect(measured().has(d)).toBe(true)
  })

  it('so a press asks for no drawing the painter has not already seen', () => {
    browser()
    render(<MinionParts />)
    settle()
    const before = watch.asked.length
    fireEvent.click(screen.getByRole('button', { name: 'wing flaps' }))
    /* the press paints the wingless picture, which means asking about it again… */
    const during = watch.asked.slice(before)
    expect(during).toContain(hideLayers(SAMPLE_MINION, ['wing']))
    /* …and every drawing it asked about had been asked about before the finger came down */
    for (const d of during) expect(watch.asked.indexOf(d)).toBeLessThan(before)
    /* then the four that are one press from HERE take their turns */
    settle()
    for (const d of oneAway(['wing'])) expect(measured().has(d)).toBe(true)
  })

  it('are left alone while the sheet is off the screen', () => {
    browser(4000)
    render(<MinionParts />)
    settle()
    for (const d of oneAway([])) expect(measured().has(d)).toBe(false)
    /* the control: the page did run its queue, and the creature itself was drawn */
    expect(measured().has(SAMPLE_MINION)).toBe(true)
  })

  it('are taken back off the list when the sheet leaves the page', () => {
    browser()
    const { unmount } = render(<MinionParts />)
    /* the creature wakes; the four behind it are still waiting their turn */
    moment()
    expect(measured().has(SAMPLE_MINION)).toBe(true)
    unmount()
    settle()
    for (const d of oneAway([])) expect(measured().has(d)).toBe(false)
  })
})

describe('the two goes the page is drawn in', () => {
  /**
   * The page as its first go leaves it, before the second has had a turn.
   *
   * ⚠️ NOT WITH `render`, WHICH HIDES THE DIFFERENCE. It wraps the page in `act`, and `act` does
   * everything React still means to do before it hands the page back: both goes are over before
   * anybody can look. This is what main.tsx does, a root and a render, with the first go made to
   * happen now and the second left to come whenever React gets to it.
   */
  function firstGo() {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    up.push(() => {
      flushSync(() => root.unmount())
      host.remove()
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    })
    flushSync(() => root.render(<EvanCook />))
    return host
  }
  const pieces = (el: Element | null) => [...(el?.children ?? [])].map((c) => c.className)

  it('first the hero and the heading after it, and nothing else', () => {
    browser()
    const host = firstGo()
    /* the hero is whole: its words, its buttons, its keys and the bars under them */
    expect(host.querySelector('.home-h1')?.textContent).toBe(HOME.hero.heading)
    expect(host.querySelectorAll('.home-cta button, .hero-keys button').length).toBeGreaterThan(6)
    expect(host.querySelector('.hero-seen canvas')).not.toBeNull()
    /* …and this is ALL there is. Anything more is something a slow phone lays out before it has
       shown anybody the heading. */
    expect(pieces(host.querySelector('.home-page'))).toEqual(['home-hero', 'demos'])
    expect(pieces(host.querySelector('.demos'))).toEqual([
      'section-title',
      'muted demos-lede',
      'home-wait',
    ])
  })

  it('then the rest, by itself, and the hero left alone', async () => {
    browser()
    const host = firstGo()
    const hero = host.querySelector('.home-hero')
    /* no scroll, no press, no idle moment: `idle` has not been run once */
    await vi.waitFor(() => expect(host.querySelector('.home-end')).not.toBeNull(), 4000)
    expect(host.querySelector('.home-hero')).toBe(hero)
    expect(host.querySelector('.home-wait')).toBeNull()
    expect(host.querySelectorAll('.demo').length).toBeGreaterThan(4)
    /* the same page, word for word, that every other test here is given in one piece */
    expect(host.textContent).toBe(render(<EvanCook />).container.textContent)
  })

  it('and between the two, “See my work” already has somewhere to go', () => {
    browser()
    const went: string[] = []
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      went.push(this.id)
    })
    const host = firstGo()
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent === 'See my work')
    /* the browser's own click: Testing Library's is wrapped in `act` as well */
    button?.click()
    expect(host.querySelector('.demo')).toBeNull()
    expect(went).toEqual(['projects-showcase'])
    expect(document.activeElement).toBe(host.querySelector('#projects-showcase h2'))
    expect(document.activeElement?.textContent).toBe('What I have built')
  })
})
