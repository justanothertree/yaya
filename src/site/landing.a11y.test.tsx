// @vitest-environment happy-dom
/**
 * The front door, rendered for somebody who has never signed in, and asked the questions a
 * keyboard and a screen reader ask of it: is there one heading at the top and do the rest step
 * down in order, does every link and button say what it is, can two links be told apart with no
 * page around them, and is anything on it that only a member should see.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT AND PAINTS NOTHING, so this is about the DOCUMENT: names, roles,
 * order, what is and is not rendered. What only a browser can answer — where focus is drawn, how
 * big a target is, whether text overflows at 320 — is measured in the Browser pane with
 * scripts/mobile-audit.js, and docs/2026-12-22-landing-front-door.md has those runs.
 *
 * ⚠️ `getContext` IS NULL HERE, so every canvas toy on the page returns before it draws or starts
 * a loop. That is the right default for this file — it is not about them — and the one test that
 * is about a loop gives the canvas a context of its own.
 *
 * ⚠️ AND THE BROWSER IS ALWAYS IDLE HERE, so a creature is drawn in the render that asks for it.
 * On the page each one waits for an idle moment first (inTurn.ts), and landing.boot.test.tsx
 * holds that order; this file is about the document once everything on it has arrived.
 */
import { cleanup, render, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sectionOf } from '../nav/places'
import { EvanCook, homePanes } from '../sections/EvanCook'
import { HomeMinion } from './HomeMinion'
import { HOME } from './homeContent'
import { LAB, LOOP } from './showcase'
import { TRY_THESE } from './tryThese'

/** a browser with nothing else to do: whatever waits for a quiet moment is done at once */
function alwaysIdle() {
  vi.stubGlobal('requestIdleCallback', (run: () => void) => {
    run()
    return 0
  })
}
beforeEach(alwaysIdle)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** what a screen reader would call it: its label, or failing that the words inside it */
const nameOf = (el: Element): string => {
  const labelled = el.getAttribute('aria-labelledby')
  if (labelled) {
    return labelled
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  }
  const label = el.getAttribute('aria-label')
  if (label) return label.trim()
  /* an aria-hidden glyph is not part of the name: "Open 🎨 Paint →" is read as "Open Paint" */
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll('[aria-hidden], [aria-hidden="true"]').forEach((n) => n.remove())
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** a box for `getBoundingClientRect`, which happy-dom answers with zeros */
const rect = (left: number, top: number, width: number, height: number): DOMRect => ({
  x: left,
  y: top,
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
  toJSON: () => ({}),
})

/** a 2D context that accepts anything: enough for PetView to draw its frame and carry on */
const anything: unknown = new Proxy(function () {}, {
  get: (_t, key) => {
    /* a number where one is wanted: `poseRoom` multiplies a transform's fields */
    if (key === Symbol.toPrimitive) return () => 0
    if (key === 'canvas') return document.createElement('canvas')
    if (key === 'createImageData')
      return (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      })
    return anything
  },
  set: () => true,
  apply: () => anything,
})
/** canvases that can be drawn on, and a clock nothing is allowed to start */
function drawable() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(anything as never)
  const frames = vi.fn((cb: FrameRequestCallback) => {
    void cb
    return 1
  })
  vi.stubGlobal('requestAnimationFrame', frames)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  return frames
}

const headings = (root: ParentNode) =>
  [...root.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => ({
    level: Number(h.tagName[1]),
    text: (h.textContent ?? '').replace(/\s+/g, ' ').trim(),
  }))

describe('the landing page, signed out: headings and landmarks', () => {
  it('has exactly one top heading, and it is the statement', () => {
    const { container } = render(<EvanCook />)
    const h1 = headings(container).filter((h) => h.level === 1)
    expect(h1.map((h) => h.text)).toEqual([HOME.hero.heading])
  })

  it('never skips a level on the way down', () => {
    const { container } = render(<EvanCook />)
    const levels = headings(container).map((h) => h.level)
    expect(levels[0]).toBe(1)
    /* going deeper is one step at a time; coming back up may be any number */
    levels.forEach((l, i) => {
      if (i > 0) expect(l - levels[i - 1], `heading ${i}`).toBeLessThanOrEqual(1)
    })
    /* and the two features sit under the showcase's heading, with the steps under the feature */
    const texts = headings(container)
    const showcase = texts.findIndex((h) => h.text === 'What I have built')
    expect(texts[showcase].level).toBe(2)
    expect(texts[showcase + 1]).toEqual({ level: 3, text: LOOP.title })
    expect(texts.slice(showcase + 2, showcase + 5)).toEqual(
      LOOP.steps.map((s) => ({ level: 4, text: `${LOOP.steps.indexOf(s) + 1}${s.title}` })),
    )
    expect(texts.find((h) => h.text === LAB.title)?.level).toBe(3)
  })

  it('names each region after the heading inside it', () => {
    const { container } = render(<EvanCook />)
    const named = [...container.querySelectorAll('section, article')]
      .filter((el) => el.hasAttribute('aria-labelledby') || el.hasAttribute('aria-label'))
      .map(nameOf)
    expect(named).toEqual([
      HOME.hero.heading,
      'What I have built',
      LOOP.title,
      LAB.title,
      'About me and skills',
      HOME.close.heading,
    ])
  })

  it('has no id on the page twice, even with the hero open in a second pane', () => {
    /* the banner's canvas mode renders these same components beside the page — see homePanes */
    const { container } = render(
      <>
        <EvanCook />
        {homePanes().map((p) => (
          <div key={p.id}>{p.node}</div>
        ))}
      </>,
    )
    const ids = [...container.querySelectorAll('[id]')].map((el) => el.id)
    expect(ids.length).toBeGreaterThan(6)
    expect(new Set(ids).size).toBe(ids.length)
    /* and nothing points at an id that is not there */
    for (const el of container.querySelectorAll('[aria-labelledby], [aria-controls]')) {
      const ref = el.getAttribute('aria-labelledby') ?? el.getAttribute('aria-controls') ?? ''
      for (const id of ref.split(/\s+/)) expect(document.getElementById(id), id).not.toBeNull()
    }
  })
})

describe('the landing page, signed out: links and buttons', () => {
  it('gives every link and every button a name', () => {
    const { container } = render(<EvanCook />)
    const controls = [...container.querySelectorAll('a, button')]
    expect(controls.length).toBeGreaterThan(20)
    for (const el of controls) expect(nameOf(el), el.outerHTML.slice(0, 120)).not.toBe('')
  })

  it('never has two doors with one name', () => {
    const { container } = render(<EvanCook />)
    const doors = [...container.querySelectorAll('a.demo-go')].map(nameOf)
    expect(doors).toContain('Make a minion in Paint')
    expect(doors).toContain('Make a map in Paint')
    expect(doors).toContain('Open Minions in Games')
    expect(doors).toContain('Open Lab')
    expect(new Set(doors).size).toBe(doors.length)
  })

  it('opens the room each door names', () => {
    const { container } = render(<EvanCook />)
    const hrefs = [...container.querySelectorAll('.lp-feature a.demo-go')].map(
      (a) => a.getAttribute('href') ?? '',
    )
    expect(hrefs).toEqual(['#paint?make=minion', '#paint?make=map', '#games?play=minions', '#lab'])
    expect(hrefs.map(sectionOf)).toEqual(['paint', 'paint', 'games', 'lab'])
  })

  it('puts the buttons before the toys in the document, so Tab reads the hero left to right', () => {
    const { container } = render(<EvanCook />)
    const hero = container.querySelector('.home-hero')!
    const order = [...hero.children].map((c) => c.className.split(' ').pop())
    expect(order).toEqual([
      'home-eyebrow',
      'home-h1',
      'muted',
      'hero-inside',
      'home-cta',
      'hero-play',
      'hero-seen',
    ])
  })

  it('says the three steps as a list of three, in order', () => {
    const { container } = render(<EvanCook />)
    const list = container.querySelector('ol.lp-steps')!
    const items = [...list.children]
    expect(items.map((li) => li.tagName)).toEqual(['LI', 'LI', 'LI'])
    items.forEach((li, i) => {
      const step = LOOP.steps[i]
      expect(within(li as HTMLElement).getByRole('heading', { level: 4 }).textContent).toContain(
        step.title,
      )
      expect(li.textContent).toContain(step.line)
      /* the badge is the list's own numbering drawn large; read aloud twice it is noise */
      expect(li.querySelector('.lp-step-n')?.getAttribute('aria-hidden')).toBe('true')
    })
  })

  it('labels every picture it adds', () => {
    /* ⚠️ the park is measured before anybody stands in it (HomeParkArt sizes them from its own
       width), and happy-dom measures everything as nothing — so without a box three of the seven
       pictures are never drawn and this would be a claim about four */
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(28, 40, 264, 165))
    const { container } = render(<EvanCook />)
    const art = [...container.querySelectorAll('.lp-feature canvas')]
    /* a minion, the park twice, three more minions standing in it, and the bubbles */
    expect(art.length).toBe(7)
    for (const c of art) {
      expect(c.getAttribute('role')).toBe('img')
      expect((c.getAttribute('aria-label') ?? '').length).toBeGreaterThan(12)
    }
    /* and no two say the same thing, or a list of pictures reads as one picture repeated */
    const said = art.map((c) => c.getAttribute('aria-label'))
    expect(new Set(said).size).toBe(said.length)
  })

  it('sizes who stands in the park from the park, so a boss fits a phone', () => {
    /** how tall each of the three is drawn, as a share of the park's own height */
    const sharesAt = (parkWidth: number) => {
      /* ⚠️ AGAIN, because the tidying at the end of this function takes every stub away, this
         one included — and a page left waiting on a real timer keeps the NEXT test's creatures
         waiting behind it: the queue is one list for the whole page (inTurn.ts). */
      alwaysIdle()
      /* PetView sizes its canvas only once it has a context to draw with */
      drawable()
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
        rect(28, 40, parkWidth, parkWidth / 1.6),
      )
      const { container, unmount } = render(<EvanCook />)
      const pets = [...container.querySelectorAll('.home-park-pet canvas')] as HTMLCanvasElement[]
      const shares = pets.map((c) => parseFloat(c.style.height) / (parkWidth / 1.6))
      unmount()
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
      return shares
    }
    /* 264px is the park on a 320px phone, measured in the pane; 410px is the park at 1440 */
    const phone = sharesAt(264)
    const desk = sharesAt(410)
    expect(phone.length).toBe(3)
    /* the same picture at any size: nobody is a bigger part of a small park than of a large one
       (a pixel is a third of a percent of the phone's park, hence the tolerance) */
    phone.forEach((share, i) => expect(Math.abs(share - desk[i]), `pet ${i}`).toBeLessThan(0.012))
    /* the biggest of them leaves more than half the park's height over */
    expect(Math.max(...phone)).toBeLessThan(0.5)
    /* and the boss is the big one: about twice either of the others */
    const [a, b, boss] = phone
    expect(boss).toBeGreaterThan(1.9 * Math.max(a, b))
  })
})

describe('the landing page keeps what is for members off a stranger’s screen', () => {
  const membersOnly = TRY_THESE.filter((t) => t.members)

  it('has something members-only to hide, or this test is about nothing', () => {
    expect(membersOnly.length).toBeGreaterThan(0)
  })

  it('shows a stranger none of it, and a member all of it', () => {
    const out = render(<EvanCook />)
    for (const t of membersOnly) expect(out.container.textContent).not.toContain(t.title)
    out.unmount()
    /* the control: signed in, the same titles are there to be found */
    const inside = render(<EvanCook authed />)
    for (const t of membersOnly) expect(inside.container.textContent).toContain(t.title)
  })

  it('reads nothing from this browser to draw its pictures', () => {
    /* somebody's saved minions and pictures live in localStorage; a stranger at this machine must
       not be shown them, so the page must not ask */
    const get = vi.spyOn(localStorage, 'getItem')
    render(<EvanCook />)
    const asked = get.mock.calls.map((c) => String(c[0]))
    /* the control: the spy does see this page read — it asks for the motion preference — so an
       empty list of saved-work keys is a finding and not a spy that never fired */
    expect(asked).toContain('reduce_motion_v1')
    for (const key of asked) expect(key).not.toMatch(/pets|minion|gallery|park_maps|paint_/i)
  })
})

describe('a minion on the front door holds still when asked to', () => {
  /* ⚠️ React's first root adds a listener of its own and a first render warms caches: mount and
     unmount once so the first counted test is not paying for it (CLAUDE.md §2, renderHook note) */
  beforeAll(() => {
    render(<span />)
    cleanup()
  })

  function mount(reduced: boolean) {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: reduced && /prefers-reduced-motion:\s*reduce/.test(q),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }))
    const frames = drawable()
    /* on screen: a real box inside the window, which happy-dom would otherwise report as 0×0 */
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(10, 10, 150, 150))
    render(<HomeMinion />)
    return frames
  }

  it('asks for frames when motion is allowed and it is on screen', () => {
    expect(mount(false)).toHaveBeenCalled()
  })

  it('asks for none under reduced motion: one picture, painted once', () => {
    expect(mount(true)).not.toHaveBeenCalled()
  })

  it('asks for none while it is off the screen', () => {
    const frames = mount(false)
    frames.mockClear()
    cleanup()
    /* the same creature, three screens further down */
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(10, 4000, 150, 150))
    render(<HomeMinion />)
    expect(frames).not.toHaveBeenCalled()
  })
})
