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
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sectionOf } from '../nav/places'
import { EvanCook, homePanes } from '../sections/EvanCook'
import { projects, skills, SKILL_NOTES } from '../sections/work'
import { setMotionReduced } from '../ui/motion'
import { picturesFetched } from './__fixtures__/pictures'
import { HomeMinion } from './HomeMinion'
import { HOME } from './homeContent'
import { LAB, LOOP } from './showcase'
import { TRY_THESE } from './tryThese'

/** happy-dom's own, which scrolls nothing: one test below stands in for it and it is put back */
const realScrollIntoView = Element.prototype.scrollIntoView

/** a browser with nothing else to do: whatever waits for a quiet moment is done at once */
function alwaysIdle() {
  vi.stubGlobal('requestIdleCallback', (run: () => void) => {
    run()
    return 0
  })
}
/* the page as a visitor has it a second after it is up: its pictures fetched (the second before
   is landing.pictures.test.tsx's) */
beforeAll(picturesFetched)
beforeEach(alwaysIdle)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  /* the site's own motion switch, which one test below turns on */
  document.documentElement.removeAttribute('data-motion')
  Element.prototype.scrollIntoView = realScrollIntoView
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

  it('has every demo in the list of headings, each under the run it is in', () => {
    /* ⚠️ THAT LIST IS HOW A SCREEN READER SKIMS A PAGE. It said "On your own" and "With other
       people" and nothing of what was under either: the demos' names were bold text, and so was
       the name of the one write-up that stands alone (found in review, 25 Dec 2026). */
    const { container } = render(<EvanCook />)
    /* as each is read out: the picture in front of a tile's name is not part of it */
    const all = [...container.querySelectorAll('h1, h2, h3, h4, h5, h6')].map(
      (h) => `${h.tagName} ${nameOf(h)}`,
    )
    const from = all.indexOf('H3 On your own')
    expect(from).toBeGreaterThan(0)
    const alone = projects.find((p) => p.id === 'finance')!
    expect(all.slice(from, all.indexOf('H2 About me'))).toEqual([
      'H3 On your own',
      'H4 Draw something',
      'H4 Play Snake',
      'H3 With other people',
      'H4 See a profile page',
      'H4 Log a workout',
      'H4 Decide what to watch',
      'H3 Also here',
      /* its name and no more: with the rest of the line in it this was read out as "Dollar-a-Day
         Building", which is the name of a building */
      `H4 ${alone.title}`,
    ])
    /* and the rest of the line is still there to be read, beside it */
    const solo = [...container.querySelectorAll('.demo-solo')]
    expect(solo.length).toBe(1)
    expect(solo[0].firstElementChild!.textContent).toBe(`${alone.title} Building · ${alone.period}`)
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

describe('Home as a set of windows, which is what canvas mode makes of it', () => {
  /* ⚠️ THE SAME COMPONENTS, WITH NO PAGE ROUND THEM. Canvas mode is a switch in the menu on every
     page, and what it shows of Home is `homePanes()`: the hero, About, Skills and a window for
     each project. None of the showcase is on a window, and two things followed from that which
     nobody had looked at (both seen in the pane, 24 Dec 2026): the four project windows were
     each an empty box holding one folded line, and the hero's first button scrolled to a part
     of the page that was not there. */
  const windows = () => {
    const panes = homePanes()
    const { container } = render(
      <>
        {panes.map((p) => (
          <div key={p.id} data-pane={p.id}>
            {p.node}
          </div>
        ))}
      </>,
    )
    const pane = (id: string) => container.querySelector(`[data-pane="${id}"]`) as HTMLElement
    return { panes, pane, container }
  }

  it('opens each project’s window on its write-up, not on one folded line', () => {
    const { panes, pane } = windows()
    const written = panes.filter((p) => p.id.startsWith('home:proj:'))
    expect(written.length).toBe(projects.length)
    expect(written.length).toBeGreaterThan(2)
    for (const p of written) {
      const project = projects.find((x) => `home:proj:${x.id}` === p.id)!
      const el = pane(p.id)
      /* nothing to open first: the words are there to be read */
      expect(el.querySelector('details'), p.title).toBeNull()
      expect(el.textContent, p.title).toContain(project.tagline)
      for (const para of project.blurb) expect(el.textContent, p.title).toContain(para)
    }
  })

  it('heads each window, and goes down no step that is not there', () => {
    /* the projects' names were an H4 here, as they are on the page, with no H3 above them: four
       more parts of Skills, and a level missing (found in review, 25 Dec 2026) */
    const { container } = windows()
    const all = headings(container)
    expect(all[0]).toEqual({ level: 1, text: HOME.hero.heading })
    expect(all.slice(1).map((h) => h.level)).toEqual(all.slice(1).map(() => 2))
    expect(all.slice(1).map((h) => h.text)).toEqual([
      'About me',
      'Skills',
      ...projects.map((p) => p.title),
    ])
  })

  it('has no “See my work” where there is no work below it to see', () => {
    const { container } = windows()
    /* what that button scrolls to is on no window */
    expect(container.querySelector('#projects-showcase')).toBeNull()
    expect(within(container).queryByRole('button', { name: 'See my work' })).toBeNull()
    /* and the hero's other ways on are still in its window */
    const hero = container.querySelector('[data-pane="home:hero"]') as HTMLElement
    expect(within(hero).getByRole('button', { name: 'Résumé (PDF)' })).toBeTruthy()
    expect(within(hero).getByRole('link', { name: 'Get in touch' })).toBeTruthy()
    cleanup()
    /* the control: on the page, where the showcase is, the button is too */
    const page = render(<EvanCook />)
    expect(page.container.querySelector('#projects-showcase')).not.toBeNull()
    expect(within(page.container).getByRole('button', { name: 'See my work' })).toBeTruthy()
  })
})

describe('the landing page, signed out: links and buttons', () => {
  it('gives every link and every button a name', () => {
    const { container } = render(<EvanCook />)
    const controls = [...container.querySelectorAll('a, button')]
    expect(controls.length).toBeGreaterThan(20)
    for (const el of controls) expect(nameOf(el), el.outerHTML.slice(0, 120)).not.toBe('')
  })

  it('never has two things to press with one name, signed in or out', () => {
    /* ⚠️ THE HERO'S KEYS WERE "Play C" THREE TIMES OVER, and "Play D" three (read off the page in
       the pane, 24 Dec 2026: five names shared by twelve keys, and nothing else on the page
       shared one). A list of buttons is how a screen reader offers a page, and a name is how
       somebody steering by voice asks for one; twelve keys with five names is neither. */
    for (const authed of [false, true]) {
      const { container, unmount } = render(<EvanCook authed={authed} />)
      const pressed = [
        ...container.querySelectorAll('a[href], button, summary, [role="button"], [tabindex="0"]'),
      ]
      /* all twelve keys are here: happy-dom is no phone, which gets eight */
      expect(container.querySelectorAll('.hero-key').length).toBe(12)
      expect(pressed.length).toBeGreaterThan(40)
      const names = pressed.map(nameOf)
      /* two links to one place may share a name: they are one door, said twice. Nothing else
         may, so anything that is not a link is a door of its own */
      const doors = pressed.map((el, i) => {
        const href = el.getAttribute('href')
        return href === null
          ? `${names[i]} (${el.tagName.toLowerCase()} ${i})`
          : `${names[i]} → ${href}`
      })
      const twice = doors.filter(
        (door, i) => names.indexOf(names[i]) !== i && doors.indexOf(door) === i,
      )
      expect(twice, authed ? 'signed in' : 'signed out').toEqual([])
      unmount()
    }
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
    expect(hrefs).toEqual([
      '#paint?make=minion',
      '#paint?make=map',
      '#games?play=minions',
      '#lab?demo=bubbles',
    ])
    expect(hrefs.map(sectionOf)).toEqual(['paint', 'paint', 'games', 'lab'])
  })

  it('gives every tile one door, to the part of the room the tile is about', () => {
    /* ⚠️ THE LINE OVER THEM SAYS "every one links to the real thing", and a tile without its door
       passed every test here until 25 Dec 2026. Written out by hand: the ones with something after
       the question mark open on the wrong thing without it (the menu of games, the page that asks
       a stranger to sign in, an empty list of reviews). */
    const { container } = render(<EvanCook />)
    const doors = [...container.querySelectorAll('.demo')].map((tile) =>
      [...tile.querySelectorAll('a.demo-go')].map((a) => a.getAttribute('href')),
    )
    expect(doors).toEqual([
      ['#paint'],
      ['#games?play=snake'],
      ['#profile?demo=1'],
      ['#circuit'],
      ['#ratings?tab=watchlist'],
    ])
  })

  it('goes where each link says when it is pressed, all of it, the part after the "?" included', () => {
    const { container } = render(<EvanCook />)
    const links = [...container.querySelectorAll('a[href^="#"]')]
    expect(links.length).toBeGreaterThan(12)
    expect(links.filter((a) => a.getAttribute('href')!.includes('?')).length).toBe(8)
    try {
      for (const a of links) {
        window.location.hash = ''
        fireEvent.click(a)
        expect(window.location.hash, nameOf(a)).toBe(a.getAttribute('href'))
      }
    } finally {
      window.location.hash = ''
    }
  })

  it('and leaves a press with a key held to the browser: Ctrl and a click is a tab of its own', () => {
    /* ⚠️ EVERY DOOR USED TO TAKE ITS OWN PRESS and set the address by hand, whatever was held: a
       visitor who asked for a new tab got the room over the page they were reading (25 Dec 2026).
       What a browser then does with the press is the browser's; what is held is that nobody on
       this page has told it not to. */
    const { container } = render(<EvanCook />)
    const links = [...container.querySelectorAll('a[href]')]
    expect(links.length).toBeGreaterThan(15)
    const kept: string[] = []
    /* stood in for the browser: the last to hear of it, and nothing on the page opens */
    const last = (e: Event) => {
      if (e.defaultPrevented) kept.push(nameOf(e.target as Element))
      e.preventDefault()
    }
    document.addEventListener('click', last)
    try {
      for (const a of links)
        for (const held of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, {}])
          fireEvent.click(a, held)
    } finally {
      document.removeEventListener('click', last)
    }
    expect(kept).toEqual([])
  })

  it('names the twelve keys by their notes, low to high, with the letter that is on each', () => {
    /* written out: "different from one another" was all that was asked until 25 Dec 2026, and the two
       upper octaves could have been called by each other's names */
    const { container } = render(<EvanCook />)
    const keys = [...container.querySelectorAll('.hero-key')]
    expect(keys.map(nameOf)).toEqual([
      'Play C',
      'Play D',
      'Play E',
      'Play G',
      'Play A',
      'Play high C',
      'Play high D',
      'Play high E',
      'Play high G',
      'Play high A',
      'Play top C',
      'Play top D',
    ])
    for (const k of keys) {
      const letter = (k.textContent ?? '').trim()
      expect(letter).toMatch(/^[A-G]$/)
      expect(nameOf(k).split(' ').pop()).toBe(letter)
    }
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

  it('says one picture once: who stands in the park is in the park’s own label', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(28, 40, 264, 165))
    const { container } = render(<EvanCook />)
    const art = [...container.querySelectorAll('.lp-feature canvas')]
    const told = art.filter((c) => !c.closest('[aria-hidden="true"]'))
    /* what a screen reader is read: a minion, the park, the park with company, and the bubbles */
    expect(told.length).toBe(4)
    const unsaid = art.filter((c) => c.closest('[aria-hidden="true"]'))
    expect(unsaid.length).toBe(3)
    /* the three left out are the three standing in one park, and that park is still described:
       its label is the account of them, so nothing has gone missing — it is said once, not four
       times */
    const parks = new Set(unsaid.map((c) => c.closest('.home-park')))
    expect(parks.size).toBe(1)
    const [park] = [...parks]
    expect(park).not.toBeNull()
    const ground = park!.querySelector('canvas.home-park-ground')!
    expect(told).toContain(ground)
    expect(ground.getAttribute('aria-label')).toMatch(/three minions/)
    expect(ground.getAttribute('aria-label')).toMatch(/boss/)
    /* and nothing that takes the keyboard is in what was hidden */
    for (const c of unsaid)
      expect(c.closest('[aria-hidden="true"]')!.querySelector('a, button, [tabindex]')).toBeNull()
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

describe('“See my work” takes the keyboard where it takes the screen', () => {
  /** press it, and say how the page was asked to scroll and where the keyboard is afterwards */
  function press() {
    const scrolls: { el: Element; how: unknown }[] = []
    /* happy-dom scrolls nothing; this writes down what was asked of whom */
    Element.prototype.scrollIntoView = function (this: Element, how?: unknown) {
      scrolls.push({ el: this, how })
    }
    const focused = vi.spyOn(HTMLElement.prototype, 'focus')
    const { container } = render(<EvanCook />)
    const button = within(container).getByRole('button', { name: 'See my work' })
    button.focus()
    focused.mockClear()
    fireEvent.click(button)
    return { container, scrolls, focused }
  }

  it('moves focus to the heading of what it scrolled to', () => {
    const { container, scrolls, focused } = press()
    expect(scrolls.length).toBe(1)
    expect(scrolls[0].el.id).toBe('projects-showcase')
    const heading = document.activeElement
    expect(heading?.tagName).toBe('H2')
    expect(heading?.textContent).toBe('What I have built')
    expect(scrolls[0].el.contains(heading)).toBe(true)
    expect(container.contains(heading)).toBe(true)
    /* ⚠️ WITHOUT A SCROLL OF ITS OWN. Focus scrolls to what it lands on, at once — which would
       cut the glide that was just asked for and put the heading wherever the browser liked. */
    expect(focused).toHaveBeenCalledTimes(1)
    expect(focused.mock.calls[0][0]).toEqual({ preventScroll: true })
  })

  it('makes that heading something a script can focus and Tab never stops at', () => {
    const { container } = render(<EvanCook />)
    const heading = container.querySelector('#projects-showcase h2')
    expect(heading?.getAttribute('tabindex')).toBe('-1')
    /* the only heading on the page that takes focus at all */
    expect(
      container.querySelectorAll('h1[tabindex], h2[tabindex], h3[tabindex], h4[tabindex]').length,
    ).toBe(1)
  })

  it('glides there, unless the visitor asked for less motion', () => {
    expect(press().scrolls[0].how).toEqual({ behavior: 'smooth', block: 'start' })
    cleanup()
    /* the site's own switch. A behaviour passed by name outranks every stylesheet, so the
       blanket `scroll-behavior: auto` in index.css never reached this one. */
    setMotionReduced(true)
    expect(press().scrolls[0].how).toEqual({ behavior: 'auto', block: 'start' })
  })

  it('and the same under the system’s setting', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: /prefers-reduced-motion:\s*reduce/.test(q),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }))
    expect(press().scrolls[0].how).toEqual({ behavior: 'auto', block: 'start' })
  })
})

describe('pressing a skill says what it was used for, to somebody who cannot see the page', () => {
  const first = skills[0].items[0]
  const second = skills[0].items[1]

  it('has two skills with something to say, or this is about nothing', () => {
    expect(SKILL_NOTES[first]).toBeTruthy()
    expect(SKILL_NOTES[second]).toBeTruthy()
    expect(SKILL_NOTES[first]).not.toBe(SKILL_NOTES[second])
  })

  it('has a note for each that stands alone: they are shown one at a time', () => {
    /* ⚠️ TWO OF THEM POINTED AT THE NOTE BEFORE THEM. "Same — formatting is not a thing…", and
       after that "Runs on every commit too": pressed on its own, neither had anything to be the
       same as. And in canvas mode this card is a window, with no page above it to look back at. */
    const named = skills.flatMap((s) => s.items)
    expect(named.length).toBe(16)
    for (const name of named) {
      expect(SKILL_NOTES[name], name).toBeTruthy()
      expect(SKILL_NOTES[name], name).not.toMatch(/^same\b|\btoo\b|this page|further up|\babove\b/i)
    }
  })

  it('keeps a place for the answer on the page from the start, empty', () => {
    const { container } = render(<EvanCook />)
    const live = container.querySelector('.skills-card [aria-live]')
    /* a region added together with its words is a region no screen reader was listening to */
    expect(live).not.toBeNull()
    expect(live!.getAttribute('aria-live')).toBe('polite')
    expect(live!.textContent).toBe('')
  })

  it('puts the answer in that same place, and changes it there', () => {
    const { container } = render(<EvanCook />)
    const card = container.querySelector('.skills-card') as HTMLElement
    const live = card.querySelector('[aria-live]')!
    fireEvent.click(within(card).getByRole('button', { name: first }))
    expect(live.textContent).toContain(SKILL_NOTES[first])
    expect(card.querySelector('[aria-live]')).toBe(live)
    fireEvent.click(within(card).getByRole('button', { name: second }))
    expect(live.textContent).toContain(SKILL_NOTES[second])
    expect(live.textContent).not.toContain(SKILL_NOTES[first])
    expect(card.querySelector('[aria-live]')).toBe(live)
    /* pressed again it is put away, and the place for it stays */
    fireEvent.click(within(card).getByRole('button', { name: second }))
    expect(live.textContent).toBe('')
    expect(card.querySelector('[aria-live]')).toBe(live)
    /* and the answer is nowhere else on the page as well, to be read twice */
    fireEvent.click(within(card).getByRole('button', { name: first }))
    expect(container.textContent!.split(SKILL_NOTES[first]).length - 1).toBe(1)
  })

  it('answers under the row the chip is in, and puts the last answer away', () => {
    /* ⚠️ THERE WAS ONE PLACE FOR IT, UNDER ALL SIXTEEN, and on a small phone that was off the bottom
       of the screen: the chip turned green and nothing else that could be seen changed (25 Dec
       2026; SkillsCard has the numbers). */
    const { container } = render(<EvanCook />)
    const card = container.querySelector('.skills-card') as HTMLElement
    const places = [...card.querySelectorAll('[aria-live="polite"]')]
    expect(places.length).toBe(skills.length)
    expect(skills.length).toBeGreaterThan(2)
    let asked = 0
    for (const group of skills)
      for (const skill of group.items) {
        const chip = within(card).getByRole('button', { name: skill })
        fireEvent.click(chip)
        asked++
        /* the row it is in is the thing just before the place its answer comes up in */
        const own = chip.parentElement!.nextElementSibling
        expect(own?.getAttribute('aria-live'), skill).toBe('polite')
        expect(own?.textContent, skill).toContain(SKILL_NOTES[skill])
        expect(places.filter((p) => p.textContent !== '').length, skill).toBe(1)
      }
    expect(asked).toBe(16)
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

  it('and tells a member the truth about the rooms that are a sandbox to a visitor', () => {
    /* ⚠️ "NOTHING YOU DO TOUCHES OURS" was said to everybody. To a friend who is signed in it is
       wrong in the direction that matters: what they log on that board is kept, and it counts
       (found in review, 25 Dec 2026). */
    const both = TRY_THESE.filter((t) => t.lineMember)
    expect(both.map((t) => t.id)).toEqual(['circuit', 'ratings'])
    const lines = (page: HTMLElement) =>
      [...page.querySelectorAll('.demo')].map((tile) => tile.textContent ?? '')
    const out = render(<EvanCook />)
    const stranger = lines(out.container).join('\n')
    out.unmount()
    const inside = render(<EvanCook authed />)
    const member = lines(inside.container).join('\n')
    for (const t of both) {
      expect(stranger, t.id).toContain(t.line)
      expect(stranger, t.id).not.toContain(t.lineMember!)
      expect(member, t.id).toContain(t.lineMember!)
      expect(member, t.id).not.toContain(t.line)
      /* and neither of a member's two says that it is only an example, or only on this device */
      expect(t.lineMember, t.id).not.toMatch(/touches ours|no account|your device|example/i)
    }
    /* every other tile says one thing to both */
    for (const t of TRY_THESE.filter((x) => !x.lineMember && !x.members && !x.slot)) {
      expect(stranger, t.id).toContain(t.line)
      expect(member, t.id).toContain(t.line)
    }
  })

  it('and shows the fund’s sample page to a visitor alone: to a member that link is a way Home', () => {
    /* ⚠️ SIGNED IN, THE ROOM BEHIND IT IS THE FAMILY'S OWN, and a member who is not in it is sent
       straight back here by the app: a button that did nothing at all (25 Dec 2026). */
    const sample = (page: HTMLElement) =>
      [...page.querySelectorAll('a[href^="#investments"]')].map(nameOf)
    const out = render(<EvanCook />)
    expect(sample(out.container)).toEqual(['See it with sample numbers →'])
    out.unmount()
    const inside = render(<EvanCook authed />)
    expect(sample(inside.container)).toEqual([])
    /* the write-up itself is still there to read */
    const fund = projects.find((p) => p.id === 'finance')!
    expect(inside.container.textContent).toContain(fund.tagline)
  })

  it('reads one thing from this browser, and it is not somebody’s work', () => {
    /* ⚠️ AN ALLOWLIST, BECAUSE THE LIST OF WHAT A STRANGER MUST NOT BE SHOWN HAS NO END. Saved
       minions, pictures, maps and songs, the companion, park wins, the name typed for Snake:
       this used to name five of them by pattern, and every other key got through, along with
       sessionStorage, IndexedDB and anything read after the first render. What the page MAY
       read is one key — whether this visitor asked for less motion — so that is what is held,
       through the first render and through every toy on it being played with.

       landing.boundary.test.ts asks the same of the source; this asks it of the page running. */
    const MAY_READ = ['reduce_motion_v1']
    const asked = (store: Storage) => ({
      get: vi.spyOn(store, 'getItem'),
      set: vi.spyOn(store, 'setItem'),
      remove: vi.spyOn(store, 'removeItem'),
      /* walking the keys is reading all of them */
      key: vi.spyOn(store, 'key'),
    })
    const local = asked(localStorage)
    const session = asked(sessionStorage)
    const opened = vi.fn()
    vi.stubGlobal('indexedDB', { open: opened })
    const fetched = vi.fn(() => Promise.reject(new Error('the front door asked the network')))
    vi.stubGlobal('fetch', fetched)
    const dialled = vi.fn()
    vi.stubGlobal(
      'WebSocket',
      class {
        constructor(url: string) {
          dialled(url)
        }
      },
    )

    const { container } = render(<EvanCook />)
    const home = container.querySelector('.home-page')!
    /* and play with it: a read on a press is a read. Every switch, both buttons under the sky,
       a skill and a question — not the hero's keys, which fetch the synth (that file's own
       storage is the boundary test's business, and there is no sound to make here) */
    const pressed = [
      ...home.querySelectorAll('.lp-part'),
      ...home.querySelectorAll('.lp-toy-row button'),
      home.querySelector('.skill-chip'),
      home.querySelector('.about-q:not(.is-on)'),
    ]
    expect(pressed.length).toBe(8)
    for (const el of pressed) fireEvent.click(el!)

    const keys = [...new Set(local.get.mock.calls.map((c) => String(c[0])))]
    /* the control: the spy does see this page read, so a short list is a finding and not a spy
       that never fired */
    expect(keys).toContain('reduce_motion_v1')
    expect(keys.filter((k) => !MAY_READ.includes(k))).toEqual([])
    expect(local.key).not.toHaveBeenCalled()
    /* it keeps nothing here either: a stranger's visit leaves this browser as it found it */
    expect(local.set).not.toHaveBeenCalled()
    expect(local.remove).not.toHaveBeenCalled()
    for (const spy of Object.values(session)) expect(spy).not.toHaveBeenCalled()
    expect(opened).not.toHaveBeenCalled()
    expect(fetched).not.toHaveBeenCalled()
    expect(dialled).not.toHaveBeenCalled()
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
