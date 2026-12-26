// @vitest-environment happy-dom
/**
 * The front door on a 320px phone, as far as a stylesheet can be asked about it.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so no box is measured here (src/gpu/fit320.test.tsx says the same
 * and is the pattern this follows). The boxes were measured in the Browser pane at 320, 375, 820
 * and 1440 with scripts/mobile-audit.js — docs/2026-12-22-landing-front-door.md has the runs. What
 * this file holds is what a layout is made FROM, which is the part that regresses quietly:
 *
 *   - which rules a narrow screen is given at all (the columns, the hero's order), asked of the
 *     real stylesheet at a real viewport width, with a wide one as the control;
 *   - and a contract on the text of landing.css itself: outside a `min-width` query nothing may
 *     ask for a second column, a fixed width or a no-wrap line, because a phone cannot give it.
 *
 * ⚠️ AND IT DROPS A DECLARATION THAT BREAKS ACROSS LINES, and keeps an element's computed style
 * once asked, across a change of viewport (fit320 found both). So the sheet goes in on one line,
 * and every width renders the page afresh.
 */
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EvanCook } from '../sections/EvanCook'
import siteCss from '../index.css?raw'
import { picturesFetched } from './__fixtures__/pictures'
import landingCss from './landing.css?raw'

type HappyWindow = { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }
/** a screen: its width, and its height for the one rule on this page that asks how tall it is */
const at = (width: number, height = 812) =>
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height })

/**
 * ⚠️ HAPPY-DOM CANNOT ANSWER `device-height`, and a feature it does not know never matches there.
 * The hero's order on a phone asks it (landing.css has why it is the screen and not the window:
 * a phone's window grows and shrinks as its toolbars slide away). So the sheet that goes in asks
 * `min-height` of the window in its place, and `at()` gives the window the screen's height. The
 * swap is counted: one use, or a second one would go in unswapped and never match.
 */
const SCREEN_TALL = /\(min-device-height:/g
const forHappyDom = (css: string) => css.replace(SCREEN_TALL, '(min-height:')

/** the root size on a phone: index.css's clamp floor is 1rem, 16px from 320 to past 375 */
const REM = 16
/** the narrowest phone this site is held to */
const PHONE = 320
/**
 * The room a feature's contents have at 320, measured in the pane: the page keeps 10px a side,
 * the feature 16px of padding and a 1px border. Nothing fixed may be wider than this.
 */
const ROOM = PHONE - 2 * 10 - 2 * 16 - 2 * 1

/* the page as a visitor has it a second after it is up: its pictures fetched (the second before
   is landing.pictures.test.tsx's) */
beforeAll(picturesFetched)
let sheet: HTMLStyleElement
beforeEach(() => {
  sheet = document.head.appendChild(document.createElement('style'))
  sheet.textContent = forHappyDom(landingCss.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' '))
  document.documentElement.style.fontSize = `${REM}px`
})
afterEach(() => {
  cleanup()
  sheet.remove()
  document.documentElement.removeAttribute('style')
  at(1024)
})

/** the page at a width, and a way to ask one of its elements for a computed value */
function page(width: number, height?: number) {
  at(width, height)
  const { container } = render(<EvanCook />)
  const ask = (selector: string) => {
    const el = container.querySelector(selector)
    if (!el) throw new Error(`not rendered: ${selector}`)
    return getComputedStyle(el)
  }
  return { container, ask }
}

/** how many tracks a `grid-template-columns` value asks for, at the top level of the value */
function tracks(value: string): number {
  const v = value.trim()
  if (!v || v === 'none') return 1
  const repeat = /^repeat\(\s*(\d+)\s*,/.exec(v)
  if (repeat) return Number(repeat[1])
  let depth = 0
  let n = 1
  for (const ch of v) {
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === ' ' && depth === 0) n++
  }
  return n
}

describe('tracks(): the helper the rest of this file leans on', () => {
  it.each([
    ['minmax(0, 1fr)', 1],
    ['minmax(0, 5fr) minmax(0, 6fr)', 2],
    ['repeat(3, minmax(0, 1fr))', 3],
    ['', 1],
  ])('%s is %i', (value, n) => {
    expect(tracks(value)).toBe(n)
  })
})

describe.each([320, 375])('the showcase at %ipx', (width) => {
  it('stacks the three steps in one column', () => {
    expect(tracks(page(width).ask('.lp-steps').gridTemplateColumns)).toBe(1)
  })

  it('stacks the Lab’s picture above its words', () => {
    expect(tracks(page(width).ask('.lp-labf').gridTemplateColumns)).toBe(1)
  })

  it('leaves the hero a single column', () => {
    expect(page(width).ask('.home-hero').display).not.toBe('grid')
  })
})

describe.each([320, 375])('the two toys at %ipx', (width) => {
  it('lets the row under the sky wrap: two buttons and a count are not owed one line', () => {
    const row = page(width).ask('.lp-toy-row')
    expect(row.display).toBe('flex')
    expect(row.flexWrap).toBe('wrap')
  })

  it('stacks a minion’s switches in one column', () => {
    const parts = page(width).ask('.lp-parts')
    expect(parts.display).toBe('grid')
    expect(tracks(parts.gridTemplateColumns)).toBe(1)
  })

  it('leaves up-and-down scrolling over the sky to the page', () => {
    expect(page(width).ask('canvas.home-lab-sky').touchAction).toBe('pan-y')
  })
})

describe('a switch with a mouse', () => {
  it('is over the 24px floor, in real pixels', () => {
    const part = page(1440).ask('.lp-part')
    /* in px: the root size is fluid here, so a rem is not a measurement */
    expect(part.minHeight).toMatch(/^\d+px$/)
    expect(parseFloat(part.minHeight)).toBeGreaterThanOrEqual(24)
  })
})

describe('a skill chip with a mouse', () => {
  /* The chips are index.css's, so that sheet goes in for these two only. Their type is in rem and
     the root size is fluid: at a tablet's width with a mouse a chip was 23px tall, one under. */
  const site = siteCss.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ')

  it('is over the 24px floor, in real pixels', () => {
    const el = document.head.appendChild(document.createElement('style'))
    el.textContent = site
    try {
      const chip = page(1440).ask('.skill-chip')
      expect(chip.minHeight).toMatch(/^\d+px$/)
      expect(parseFloat(chip.minHeight)).toBeGreaterThanOrEqual(24)
    } finally {
      el.remove()
    }
  })

  it('keeps its finger size on touch: that rule is larger, and later in the sheet', () => {
    /* from the text, as for a switch below: happy-dom cannot weigh a media list with a comma */
    const floor = /\.skill-chip ?\{[^}]*?min-height: ?(\d+)px/.exec(site)
    const touch = /@media ([^{]+?) ?\{ ?\.skill-chip ?\{[^}]*?min-height: ?(\d+)px/.exec(site)
    expect(floor, 'the chip’s floor').not.toBeNull()
    expect(touch, 'the touch rule for .skill-chip').not.toBeNull()
    expect(touch![1]).toMatch(/max-width:\s*40rem/)
    expect(touch![1]).toMatch(/pointer:\s*coarse/)
    expect(Number(touch![2])).toBeGreaterThanOrEqual(32)
    expect(Number(touch![2])).toBeGreaterThan(Number(floor![1]))
    /* same selector, same weight: the later one wins, so the floor must come first */
    expect(touch!.index + touch![0].length).toBeGreaterThan(floor!.index + floor![0].length)
    expect(site.indexOf('.skill-chip {')).toBe(floor!.index)
  })
})

describe('every button on the page, dressed by the page and not by the browser', () => {
  /* ⚠️ THE BROWSER'S OWN SHEET GOES IN FIRST, because happy-dom has none for this: here a button
     inherits its typeface like a paragraph, and in every real browser it does not. This is what
     Chrome does to one, and the site's sheets then go on top.

     ⚠️ AND "inherit" IS GIVEN A FACE OF ITS OWN. happy-dom passes over a line that says it, as if
     nobody had written it, so a button told to take the page's typeface was still in Arial here
     whether the rule was there or not (25 Dec 2026). */
  const BROWSER = 'button { font: 13.3333px Arial; border: 2px outset buttonborder; }'
  const THE_PAGES = 'the-pages-own'
  const flat = (css: string) =>
    css
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\bfont(-family)?: inherit\b/g, `font-family: ${THE_PAGES}`)
  /** the page with the browser's sheet, the site's, and this page's if it is asked for */
  function dressed(mine = true) {
    const { container } = page(1280)
    sheet.textContent = [BROWSER, flat(siteCss), mine ? forHappyDom(flat(landingCss)) : ''].join(
      ' ',
    )
    const home = container.querySelector('.home-page')!
    return {
      buttons: [...home.querySelectorAll('button')],
      row: [...home.querySelectorAll('.home-cta .btn')],
      solid: [...home.querySelectorAll('.btn:not(.btn-ghost)')],
      face: (el: Element) => getComputedStyle(el).fontFamily,
      line: (el: Element) => getComputedStyle(el).borderTopWidth,
    }
  }

  it('is in the page’s typeface, all of them', () => {
    /* the control: with this page's sheet left out, most of them are in the browser's */
    const before = dressed(false)
    expect(before.buttons.filter((b) => before.face(b) === 'Arial').length).toBeGreaterThan(30)
    cleanup()
    const { buttons, face } = dressed()
    expect(buttons.length).toBe(before.buttons.length)
    for (const b of buttons) expect(face(b), b.textContent ?? '').toBe(THE_PAGES)
  })

  it('has a line round it if it is solid, as wide as a hollow one’s: one height in a row', () => {
    /* "See my work" was 41px tall beside two of 43: a line is part of a button's height, and a
       solid button had none. It is also all that is left of a button in high contrast. */
    const { row, solid, line } = dressed()
    expect(row.length).toBe(3)
    expect(row.map(line)).toEqual(['1px', '1px', '1px'])
    /* the row's one, the two under the sky, the open question and the last one on the page */
    expect(solid.length).toBe(5)
    for (const b of solid) expect(line(b), b.textContent ?? '').toBe('1px')
  })

  it('and it is a line nobody sees, on every solid one but the question that is open', () => {
    /* ⚠️ THE OPEN QUESTION WEARS THE SITE'S RING, which is drawn as a shadow, and this rule takes
       shadows off. Without the part that steps round it, that question was marked by its colour
       alone, and no test said so (25 Dec 2026). */
    const mine = rulesOf(landingCss).filter(
      (r) => r.selector.startsWith('.home-page .btn') && /box-shadow/.test(r.body),
    )
    expect(mine.map((r) => r.selector)).toEqual(['.home-page .btn:not(.btn-ghost):not(.is-on)'])
    expect(decls(mine[0].body)).toEqual([
      { prop: 'border', value: '1px solid transparent' },
      { prop: 'box-shadow', value: 'none' },
    ])
    /* and asked of the page: it finds the other four, and not that one */
    const { solid } = dressed()
    const open = solid.filter((b) => !b.matches(mine[0].selector))
    expect(open.map((b) => b.className)).toEqual([expect.stringContaining('about-q')])
    expect(open[0].classList.contains('is-on')).toBe(true)
  })
})

describe('a heading that used to be a line of text', () => {
  it('looks as it did: none of what a browser does to a heading is left on it', () => {
    /* a browser makes one bold and larger and gives it margins and a line of its own, and the words
       in these carry their own weight: "Dollar-a-Day" is bold, and "Building · 2026 — ongoing"
       goes on after it in the same line and is not */
    const home = page(1280).container.querySelector('.home-page')!
    const heads = [...home.querySelectorAll('.demo h4, .demo-solo h4')]
    expect(heads.length).toBe(6)
    const all = [...rulesOf(siteCss), ...rulesOf(landingCss)]
    for (const h of heads) {
      const said = Object.fromEntries(
        all
          .filter((r) =>
            r.selector.split(',').some((s) => {
              try {
                return h.matches(s.trim())
              } catch {
                return false /* a selector happy-dom cannot read is not one of this page's */
              }
            }),
          )
          .flatMap((r) => decls(r.body).map((d) => [d.prop, d.value])),
      )
      const name = h.textContent ?? ''
      expect(said['font-weight'], name).toBe('inherit')
      expect(said['font-size'], name).toMatch(/^(inherit|1rem)$/)
      expect(said.margin, name).toBeDefined()
      if (h.closest('.demo-solo')) expect(said.display, name).toBe('inline')
    }
    /* and the line that name is in is the size of a paragraph, as it was while it was one */
    const sizeOf = (selector: string) =>
      all
        .filter((r) => r.selector.split(',').some((s) => s.trim() === selector))
        .flatMap((r) => decls(r.body))
        .filter((d) => d.prop === 'font-size')
        .map((d) => d.value)
    expect(sizeOf('p').length).toBe(1)
    expect(sizeOf('.demo-notes-head')).toEqual(sizeOf('p'))
  })
})

describe('a key that is down', () => {
  it('still reaches as far up as it did before it went down', () => {
    /* ⚠️ IT IS DRAWN LOWER, AND THE FINGER IS WHERE IT WAS. On the top pixel of a key the next
       movement found nothing there and let go, the key came back up, and the one after struck it
       again: twenty notes in a second from a finger doing nothing but rest (25 Dec 2026). */
    const all = rulesOf(siteCss)
    const lit = decls(all.find((r) => r.selector === '.hero-key.is-down')!.body)
    const down = /^translateY\((\d+)px\)$/.exec(lit.find((d) => d.prop === 'transform')!.value)
    expect(down).not.toBeNull()
    const cover = all.find((r) => r.selector === '.hero-key.is-down::before')
    expect(cover, 'something to be under the finger').toBeDefined()
    const has = Object.fromEntries(decls(cover!.body).map((d) => [d.prop, d.value]))
    /* a box with nothing in it, laid from above the key to its foot */
    expect(has.content).toBe("''")
    expect(has.position).toBe('absolute')
    const [top, ...rest] = has.inset.split(' ')
    expect(-parseFloat(top)).toBeGreaterThan(Number(down![1]))
    expect(rest).toEqual(['0', '0'])
    /* and nothing tells a press to pass through it */
    expect(has['pointer-events']).toBeUndefined()
  })
})

describe('with Windows high contrast on, which throws every fill away', () => {
  /* ⚠️ FROM THE SHEETS' TEXT, because nothing here can be told it is in that mode. Whether the lines
     and colours below are really drawn was looked at in Chrome with it on (24 and 25 Dec 2026). */
  const flat = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ')
  const block = /@media \(forced-colors: active\) \{((?:[^{}]*\{[^{}]*\})+) ?\}/.exec(
    flat(landingCss),
  )

  it('shows which question is open and which skill is pressed in the visitor’s own colours', () => {
    expect(block, 'the block for high contrast').not.toBeNull()
    const home = page(1280).container.querySelector('.home-page')!
    /* what is chosen on this page and marked by nothing but its fill: a skill is, once pressed */
    fireEvent.click(home.querySelector('.skill-chip')!)
    const chosen = [...home.querySelectorAll('.is-on')]
    expect(chosen.map((el) => el.className)).toEqual([
      expect.stringContaining('about-q'),
      expect.stringContaining('skill-chip'),
    ])
    const said = rulesOf(block![1])
    for (const el of chosen) {
      const mine = said.filter((r) => r.selector.split(',').some((s) => el.matches(s.trim())))
      const body = Object.fromEntries(
        mine.flatMap((r) => decls(r.body).map((d) => [d.prop, d.value])),
      )
      expect(body, el.className).toEqual({
        'forced-color-adjust': 'none',
        'border-color': 'Highlight',
        background: 'Highlight',
        color: 'HighlightText',
        'box-shadow': 'none',
      })
    }
  })
})

describe('the showcase on a wide screen — the control', () => {
  /* without this, every "one column" above would pass against a sheet that never loaded */
  it('lays the steps three across and the Lab two', () => {
    const { ask } = page(1440)
    expect(tracks(ask('.lp-steps').gridTemplateColumns)).toBe(3)
    expect(tracks(ask('.lp-labf').gridTemplateColumns)).toBe(2)
  })

  it('makes the hero two columns', () => {
    const { ask } = page(1440)
    expect(ask('.home-hero').display).toBe('grid')
    expect(tracks(ask('.home-hero').gridTemplateColumns)).toBe(2)
  })
})

describe('the row of buttons, from where the hero’s two columns start', () => {
  /* ⚠️ THE TWO ICONS DROPPED ONTO A LINE OF THEIR OWN at every width from 992 to 1220, which is
     most tablets on their side: the column of words is five elevenths of the page, and the three
     buttons filled it. That they fit now is a browser's to say (nineteen widths, in three of them,
     25 Dec 2026); what is held is what makes the room. */
  it.each([992, 1024, 1112, 1180, 1220])(
    'at %ipx has half the page to stand in, and no gap pushing the icons off',
    (width) => {
      const { ask } = page(width)
      const cols = ask('.home-hero').gridTemplateColumns
      expect(cols.replace(/\s+/g, '')).toBe('minmax(0,1fr)minmax(0,1fr)')
      expect(ask('.home-socials').marginLeft).toBe('0px')
      expect(ask('.home-cta .btn').paddingInline).toBe('0.6rem')
    },
  )

  it.each([1225, 1440])('and at %ipx, where it fits as it is, is left as it is', (width) => {
    const { ask } = page(width)
    expect(ask('.home-hero').gridTemplateColumns.replace(/\s+/g, '')).toBe(
      'minmax(0,5fr)minmax(0,6fr)',
    )
    expect(ask('.home-socials').marginLeft).not.toBe('0px')
  })
})

describe('between a phone and three columns, a step is a row', () => {
  /* measured at 820 before this rule: one column made each picture 705px wide and 441px tall */
  it.each([600, 820])('at %ipx a step is its picture beside its words', (width) => {
    const { ask } = page(width)
    expect(tracks(ask('.lp-steps').gridTemplateColumns)).toBe(1)
    expect(ask('.lp-step').display).toBe('grid')
    expect(tracks(ask('.lp-step').gridTemplateColumns)).toBe(2)
    expect(tracks(ask('.lp-labf').gridTemplateColumns)).toBe(2)
  })

  it.each([320, 375, 1440])('and at %ipx it is not: the picture sits above the words', (width) => {
    expect(page(width).ask('.lp-step').display).toBe('flex')
  })
})

/** does this element hold anything Tab would stop on? */
describe('a step’s picture is at least its shape, and taller when what is on it needs to be', () => {
  /* ⚠️ WHAT THIS IS FOR. The box was `aspect-ratio: 1.6` with `overflow: hidden`, and step 1's
     sheet was pinned to its four edges. Between a phone and three columns the four switches were
     taller than that shape allowed (163 to 168px in a box of 147 to 152, measured in the pane at
     600, 660 and 880px), so the first and last of them were cut through the middle.
     No box can be measured here. What is held is what makes a box that cannot cut its contents:
     the shape belongs to a strut, the sheet is in the flow beside it, and nothing fixes a height. */
  const rules = rulesOf(landingCss)
  const said = (selector: string) =>
    rules.filter((r) => r.selector === selector).flatMap((r) => decls(r.body))
  const valueFor = (selector: string, prop: string) =>
    said(selector)
      .filter((d) => d.prop === prop)
      .map((d) => d.value)

  it.each([320, 600, 660, 880, 1440])(
    'at %ipx the box is one column, exactly its own width',
    (w) => {
      const art = page(w).ask('.lp-step-art')
      expect(art.display).toBe('grid')
      /* said out loud: left to itself the column took its width from the strut, whose width came
       from the row's height — a sheet 296px wide in a box of 242 */
      expect(art.gridTemplateColumns.replace(/\s+/g, '')).toBe('minmax(0,1fr)')
    },
  )

  it.each([320, 600, 660, 880, 1440])(
    'at %ipx the sheet is in the flow, so it can make the box taller',
    (w) => {
      const sheetStyle = page(w).ask('.lp-sheet')
      expect(sheetStyle.position).not.toBe('absolute')
      expect(sheetStyle.position).not.toBe('fixed')
      expect(sheetStyle.minWidth).toBe('0')
    },
  )

  it('gives the shape to a strut that shares the sheet’s cell', () => {
    expect(valueFor('.lp-step-art::before', 'aspect-ratio')).toEqual(['1.6'])
    expect(valueFor('.lp-step-art::before', 'content').length).toBe(1)
    expect(valueFor('.lp-step-art::before', 'width')).toEqual(['100%'])
    /* not stretched to the row: a strut as tall as its contents would be as wide as that made
       it, and the shape would follow the contents instead of the box */
    expect(valueFor('.lp-step-art::before', 'align-self')).toEqual(['start'])
    const cell = valueFor('.lp-step-art::before', 'grid-area').map((v) => v.replace(/\s+/g, ''))
    expect(cell).toEqual(['1/1'])
    expect(valueFor('.lp-sheet', 'grid-area').map((v) => v.replace(/\s+/g, ''))).toEqual(cell)
  })

  it('fixes no height on the box or on the sheet, at any width', () => {
    for (const selector of ['.lp-step-art', '.lp-sheet']) {
      /* the control: the rule is there to be read */
      expect(said(selector).length, selector).toBeGreaterThan(3)
      for (const d of said(selector))
        expect(d.prop, `${selector} { ${d.prop}: ${d.value} }`).not.toMatch(
          /^(aspect-ratio|height|max-height|block-size|max-block-size|inset|top|bottom)$/,
        )
    }
  })
})

const takesFocus = (el: Element) =>
  el.matches('a[href], button') || el.querySelector('a[href], button') !== null

describe('the hero never moves something focusable past something else focusable', () => {
  /**
   * On a phone the hero is a flex column and its children are placed by `order`. Sorting by
   * `order` (ties keep document order, which is what a browser does) gives what is on screen top
   * to bottom; the children that take focus must come out in the order the document has them, or
   * Tab would jump about the screen.
   */
  const PIECES = [
    'home-eyebrow',
    'home-h1',
    'home-lede',
    'hero-inside',
    'home-cta',
    'hero-play',
    'hero-seen',
  ]
  /** the hero's children as a phone stacks them, top to bottom, and as Tab meets them */
  function stacked(width: number, height: number) {
    const { container } = page(width, height)
    const hero = container.querySelector('.home-hero')!
    const kids = [...hero.children]
    const name = (el: Element) => PIECES.find((c) => el.classList.contains(c)) ?? el.className
    const seen = kids
      .map((el, i) => ({ el, i, order: Number(getComputedStyle(el).order) || 0 }))
      .sort((a, b) => a.order - b.order || a.i - b.i)
    return {
      onScreen: seen.map((k) => name(k.el)),
      tabOnScreen: seen.filter((k) => takesFocus(k.el)).map((k) => name(k.el)),
      tabInDocument: kids.filter(takesFocus).map(name),
      /* the orders somebody wrote down; the name and the heading have none and stay first */
      placed: seen.map((k) => k.order).filter((o) => o > 0),
    }
  }

  it('reads the page it thinks it does: seven pieces, three of them with something to press', () => {
    const { onScreen, tabInDocument } = stacked(360, 800)
    expect([...onScreen].sort()).toEqual([...PIECES].sort())
    expect(tabInDocument).toEqual(['home-cta', 'hero-play', 'hero-seen'])
  })

  /**
   * ⚠️ A SHORT PHONE KEEPS THE TOY BEFORE THE PARAGRAPH, which is the order this page has had
   * since the keys were found 850px down under a twelve-line paragraph. Measured 24 Dec 2026 with
   * the paragraph moved up and the page at its very top: at 320 wide the keys start 501px down,
   * a pixel above where a 568-tall screen's bottom bar begins. On these the sentence would cost the
   * toy its place.
   */
  it.each([
    [320, 568],
    [375, 667],
    [414, 736],
    /* a pixel under the line: 740 is the shortest screen the other order was measured on */
    [360, 739],
  ])('on a short phone, %i by %i, the toys come before the paragraph', (width, height) => {
    const { onScreen, tabOnScreen, tabInDocument, placed } = stacked(width, height)
    expect(onScreen).toEqual([
      'home-eyebrow',
      'home-h1',
      'home-cta',
      'hero-play',
      'hero-seen',
      'home-lede',
      'hero-inside',
    ])
    expect(tabOnScreen).toEqual(tabInDocument)
    expect(new Set(placed).size).toBe(placed.length)
  })

  /**
   * ⚠️ A TALL ONE HAS ROOM FOR THE SENTENCE FIRST, and that is most phones now. At 360 by 800 the
   * paragraph that says what this site is sat 1,062px down, under both toys and off the first
   * screen; moved up it is at 192, and the buttons, the keys and the whole note grid are still
   * above the bottom bar (docs/2026-12-22-landing-front-door.md has the eleven phones measured).
   * "In here" stays where it was, last: with both lines above them the grid no longer fits.
   */
  it.each([
    [320, 740],
    [360, 740],
    [360, 800],
    [375, 812],
    [412, 915],
    [600, 960],
  ])(
    'on a tall phone, %i by %i, the sentence comes before the buttons and the toys',
    (width, height) => {
      const { onScreen, tabOnScreen, tabInDocument, placed } = stacked(width, height)
      expect(onScreen).toEqual([
        'home-eyebrow',
        'home-h1',
        'home-lede',
        'home-cta',
        'hero-play',
        'hero-seen',
        'hero-inside',
      ])
      /* nothing that takes focus has been moved past anything else that does */
      expect(tabOnScreen).toEqual(tabInDocument)
      /* and nothing rests on a tie: two pieces given the same place would fall back to the
       document's order, which is the short phone's and not this one */
      expect(new Set(placed).size).toBe(placed.length)
    },
  )

  it('sits the sentence straight under the heading on a tall phone, with no gap of its own', () => {
    expect(page(360, 800).ask('.home-lede').marginTop).toBe('0px')
  })

  it('asks how tall the SCREEN is, once, and never how tall the window is', () => {
    const css = landingCss.replace(/\/\*[\s\S]*?\*\//g, ' ')
    /* one use: the swap above is counted, and a second would want its own measurements */
    expect(css.match(SCREEN_TALL)?.length).toBe(1)
    /* ⚠️ a window's height changes while a phone is being scrolled, as its toolbars slide away.
       An order hung on it would swap the paragraph and the toys under somebody's thumb. */
    expect(css).not.toMatch(/\((min|max)-height:/)
  })

  it('on a wide screen places them left column, right column, then the band below', () => {
    const { ask } = page(1440)
    /* buttons on the left and level with the keys, which is the point of the two columns */
    expect(ask('.home-cta').gridColumn.trim()).toBe('1')
    expect(ask('.hero-play').gridColumn.trim()).toBe('2')
    /* the visualiser runs under both, on a row after every row the two columns use */
    expect(ask('.hero-seen').gridColumn.replace(/\s+/g, '')).toBe('1/-1')
    expect(Number(ask('.hero-seen').gridRow)).toBeGreaterThan(Number(ask('.home-cta').gridRow))
  })
})

/* ── the contract on the stylesheet's own text ─────────────────────────────────────────────── */

type Rule = { selector: string; body: string; wideOnly: boolean }

/**
 * Every style rule in a sheet, flattened, with whether it sits inside a `min-width` query — the
 * rules a 320px phone is never given.
 */
function rulesOf(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: Rule[] = []
  const walk = (from: number, to: number, wideOnly: boolean) => {
    let i = from
    while (i < to) {
      const open = text.indexOf('{', i)
      if (open < 0 || open >= to) return
      let depth = 1
      let j = open + 1
      while (j < to && depth > 0) {
        if (text[j] === '{') depth++
        else if (text[j] === '}') depth--
        j++
      }
      const head = text.slice(i, open).trim()
      if (head.startsWith('@media')) walk(open + 1, j - 1, wideOnly || /min-width/.test(head))
      else if (!head.startsWith('@'))
        out.push({ selector: head, body: text.slice(open + 1, j - 1), wideOnly })
      i = j
    }
  }
  walk(0, text.length, false)
  return out
}

/** a length in px, if the value is one plain px or rem length */
function plainPx(value: string): number | null {
  const m = /^(-?\d*\.?\d+)(px|rem)$/.exec(value.trim())
  return m ? parseFloat(m[1]) * (m[2] === 'rem' ? REM : 1) : null
}

const decls = (body: string) =>
  body
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const at = d.indexOf(':')
      return { prop: d.slice(0, at).trim(), value: d.slice(at + 1).trim() }
    })

describe('what a finger presses is finger-sized at any width', () => {
  /* ⚠️ A WIDTH QUERY IS NOT A POINTER (CLAUDE.md §6 has the day the whole site learned it). A
     tablet held in the hand is wide and is still a finger, and a touch size offered only below a
     width never reaches it. Two controls on this page were like that: the closing "Say hello" and
     the five questions in About me, both under `(max-width: 40rem)` alone.

     ⚠️ ASKED OF THE SHEETS, NOT OF THOSE TWO. Whatever on the front door a narrow screen is given
     a `min-height` for, a finger is offered as well — including a rule nobody has written yet. */

  /** every style rule inside a media block, with the block's own condition */
  function inMedia(css: string): { media: string; selector: string; body: string }[] {
    const out: { media: string; selector: string; body: string }[] = []
    const walk = (from: number, to: number, media: string | null) => {
      let i = from
      while (i < to) {
        const open = css.indexOf('{', i)
        if (open < 0 || open >= to) return
        let depth = 1
        let j = open + 1
        while (j < to && depth > 0) {
          if (css[j] === '{') depth++
          else if (css[j] === '}') depth--
          j++
        }
        const head = css.slice(i, open).trim()
        if (head.startsWith('@media')) walk(open + 1, j - 1, head.slice('@media'.length).trim())
        else if (media && !head.startsWith('@'))
          for (const selector of head.split(','))
            out.push({ media, selector: selector.trim(), body: css.slice(open + 1, j - 1) })
        i = j
      }
    }
    walk(0, css.length, null)
    return out
  }
  const flat = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ')
  /* ⚠️ `summary` IS PRESSED TOO, and this list did not have it. The two "What went into…" folds
     are a summary each, their 40px sat behind `(max-width: 40rem)` alone, and the sweep that
     exists to catch exactly that looked straight past them: it asked only about buttons, links
     and fields. Measured in the pane at 820 wide: 24.2px tall, on the floor, where a phone's
     is 40. */
  const PRESSED = 'button, a[href], input, select, textarea, summary, [role=button]'
  /** the rules that size something for a narrow screen, on a control this page really has */
  function sized(home: Element) {
    return [flat(siteCss), flat(landingCss)]
      .flatMap(inMedia)
      .filter((r) => /max-width/.test(r.media) && /(^|;)\s*min-height\s*:/.test(r.body))
      .filter((r) => {
        try {
          return [...home.querySelectorAll(r.selector)].some((el) => el.matches(PRESSED))
        } catch {
          return false /* a selector happy-dom cannot read is not one of this page's */
        }
      })
  }

  it('offers every such size to a coarse pointer as well as to a narrow screen', () => {
    const home = page(1440).container.querySelector('.home-page')!
    const rules = sized(home)
    /* the sweep read the sheets and found this page's own: the switches, the two buttons under
       the sky, the chips, the questions and the closing button are all sized this way */
    const names = rules.map((r) => r.selector)
    expect(names).toEqual(
      expect.arrayContaining(['.about-q', '.home-end-go', '.lp-part', '.demo-notes > summary']),
    )
    for (const r of rules) expect(r.media, r.selector).toMatch(/\(pointer:\s*coarse\)/)
  })

  it('and a fold is over the 24px floor with a mouse, in real pixels', () => {
    /* its type is in rem and the root size is fluid: 23.6px in Firefox at 820 (24 Dec 2026) */
    sheet.textContent = flat(siteCss)
    const fold = page(820).ask('.demo-notes > summary')
    expect(fold.minHeight).toMatch(/^\d+px$/)
    expect(parseFloat(fold.minHeight)).toBeGreaterThanOrEqual(24)
    /* and the finger's 40 comes later in the sheet, so the floor does not take it away */
    const sizes = [...flat(siteCss).matchAll(/\.demo-notes > summary \{[^}]*?min-height: (\d+)px/g)]
    expect(sizes.map((m) => Number(m[1]))).toEqual([24, 40])
    /* with its words in the middle: they are pushed there from both sides, since nothing else may
       place them (the next test has why). Without it they sat 3px from the top and 20 from the
       bottom at 360 wide (Chrome, 25 Dec 2026). */
    const finger = inMedia(flat(siteCss)).filter(
      (r) => r.selector === '.demo-notes > summary' && /coarse/.test(r.media),
    )
    expect(finger.map((r) => decls(r.body))).toEqual([
      [
        { prop: 'min-height', value: '40px' },
        { prop: 'padding-block', value: '12px' },
      ],
    ])
  })

  it('leaves a fold its triangle: nothing takes the marker off "What went into…"', () => {
    /* ⚠️ A SUMMARY'S TRIANGLE IS THE MARKER OF `display: list-item`, so any other display takes it
       away. The phone rule centred the words with `display: flex`, and on a phone the fold became
       a muted line of small type with nothing to say it opens (seen in the pane at 360, 24 Dec
       2026). Its height comes from padding now. Asked of both sheets, at any width. */
    const home = page(1440).container.querySelector('.home-page')!
    const folds = [...home.querySelectorAll('.demo-notes > summary')]
    expect(folds.length).toBe(2)
    const onAFold = [...rulesOf(siteCss), ...rulesOf(landingCss)].filter((r) =>
      r.selector.split(',').some((selector) => {
        try {
          return folds.some((el) => el.matches(selector.trim()))
        } catch {
          return false /* a selector happy-dom cannot read */
        }
      }),
    )
    /* the sweep found the fold's own rules, or it is looking at nothing */
    expect(onAFold.length).toBeGreaterThan(1)
    for (const r of onAFold)
      expect(
        decls(r.body).map((d) => d.prop),
        r.selector,
      ).not.toEqual(expect.arrayContaining(['display']))
    for (const r of onAFold) expect(r.body, r.selector).not.toMatch(/list-style/)
  })

  it('and the sweep can tell: a size behind a width alone is named', () => {
    /* the control. The same question, of a sheet written the old way */
    const old = '@media (max-width: 40rem) { .about-q { min-height: 40px; } }'
    const found = inMedia(old)
    expect(found).toEqual([
      { media: '(max-width: 40rem)', selector: '.about-q', body: ' min-height: 40px; ' },
    ])
    expect(found[0].media).not.toMatch(/\(pointer:\s*coarse\)/)
  })
})

describe('landing.css asks a phone for nothing it cannot give', () => {
  const rules = rulesOf(landingCss)
  const phone = rules.filter((r) => !r.wideOnly)

  it('was read: there are rules for a phone and rules only for wide screens', () => {
    expect(phone.length).toBeGreaterThan(25)
    expect(rules.filter((r) => r.wideOnly).length).toBeGreaterThan(8)
    expect(phone.map((r) => r.selector)).toContain('.lp-steps')
  })

  it('gives a phone no second column', () => {
    for (const r of phone)
      for (const d of decls(r.body))
        if (d.prop === 'grid-template-columns')
          expect(tracks(d.value), `${r.selector} { ${d.prop}: ${d.value} }`).toBe(1)
  })

  it('fixes no width, floor or basis wider than a phone has room for', () => {
    for (const r of phone)
      for (const d of decls(r.body)) {
        if (!/^(width|min-width|flex-basis|min-inline-size|inline-size)$/.test(d.prop)) continue
        const px = plainPx(d.value)
        if (px !== null)
          expect(px, `${r.selector} { ${d.prop}: ${d.value} }`).toBeLessThanOrEqual(ROOM)
      }
  })

  it('never forbids a line to wrap', () => {
    for (const r of phone)
      for (const d of decls(r.body))
        if (d.prop === 'white-space')
          expect(d.value, `${r.selector} { white-space }`).not.toMatch(/nowrap|pre\b/)
  })

  it('gives a switch its thumb size on a phone AND on any touch screen, in real pixels', () => {
    /* Read from the sheet, because happy-dom cannot weigh a media query with a comma in it — and
       the comma is the point. A tablet in the hand is wider than 40rem and is still a thumb, so
       the gate must be a width OR a coarse pointer; a width query is not a pointer. */
    const flat = landingCss.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ')
    const m = /@media ([^{]+?) ?\{ ?\.lp-part ?\{ ?min-height: ?(\d+)px;? ?\} ?\}/.exec(flat)
    expect(m, 'the touch rule for .lp-part').not.toBeNull()
    expect(m![1]).toMatch(/max-width:\s*40rem/)
    expect(m![1]).toMatch(/pointer:\s*coarse/)
    expect(Number(m![2])).toBeGreaterThanOrEqual(32)
  })

  it('never takes the page’s scroll away from a finger', () => {
    /* `touch-action: none` on a band the width of a phone is a place the page cannot be scrolled
       from. The sky asks for `pan-y`: up and down is the page's, the rest is the toy's. */
    const asked = rules.flatMap((r) =>
      decls(r.body)
        .filter((d) => d.prop === 'touch-action')
        .map((d) => ({ selector: r.selector, value: d.value })),
    )
    expect(asked.map((a) => a.selector)).toContain('.home-lab-sky')
    for (const a of asked) expect(a.value, a.selector).toBe('pan-y')
  })

  it('and does not answer a finger held on a toy: no menu, and no words picked out', () => {
    /* "Hold to blow a bubble" asks for the very press a phone answers with both. Whether a phone
       then keeps quiet is a phone's to say; what is held is that all four are asked about, and
       that each name is still the name of something on the page. */
    const held = rules.filter((r) => /-webkit-touch-callout/.test(r.body))
    expect(held.length).toBe(1)
    const toys = held[0].selector.split(',').map((s) => s.trim())
    expect(toys).toEqual(['.hero-keys', '.hag-pad', '.hag-board', '.home-lab-sky'])
    const { container } = page(360)
    for (const toy of toys) expect(container.querySelectorAll(toy).length, toy).toBe(1)
    expect(decls(held[0].body)).toEqual([
      { prop: '-webkit-touch-callout', value: 'none' },
      { prop: '-webkit-user-select', value: 'none' },
      { prop: 'user-select', value: 'none' },
    ])
  })

  it('lets every grid and flex child shrink: no bare 1fr, which is min-content wide', () => {
    /* `1fr` is `minmax(auto, 1fr)` — a column that cannot be narrower than its longest word or
       its widest picture. `minmax(0, 1fr)` is the one that actually fits the screen. */
    for (const r of rules)
      for (const d of decls(r.body))
        if (d.prop === 'grid-template-columns')
          expect(d.value.replace(/minmax\(0,\s*[\d.]+fr\)/g, ''), `${r.selector}`).not.toMatch(
            /\dfr/,
          )
  })
})

describe('whatever has the keyboard is not under a bar', () => {
  /* ⚠️ FROM THE SHEET'S TEXT, because where a browser brings a focused thing to is layout. It was
     tabbed through, down and back up, in three browsers at three sizes on 25 Dec 2026: 13 of 56
     stops had been wholly behind the top bar going back up at 1280 by 800, and none were after. */
  const room = rulesOf(landingCss).filter((r) =>
    decls(r.body).some((d) => d.prop.startsWith('scroll-margin')),
  )

  it('gives everything Tab stops at room above and below, for a bar and a bit over', () => {
    expect(room.length).toBe(1)
    const home = page(1280).container.querySelector('.home-page')!
    const stops = [
      ...home.querySelectorAll('a[href], button, summary, input, select, textarea, [tabindex="0"]'),
    ]
    /* the hero's keys, the doors, the switches, the questions, the skills, the two toys… */
    expect(stops.length).toBeGreaterThan(50)
    for (const el of stops)
      expect(el.matches(room[0].selector), el.outerHTML.slice(0, 80)).toBe(true)
    expect(decls(room[0].body)).toEqual([
      {
        prop: 'scroll-margin-block',
        value: 'calc(var(--lp-top) + 12px) calc(var(--bottom-guard) + var(--dock-h) + 24px)',
      },
    ])
    /* how much of the top is covered is the bar, and the sound pill as well while it is in it, and
       while it waits under it on a phone (landing.pill.test.tsx has both) */
    const covered = rulesOf(landingCss).flatMap((r) =>
      decls(r.body)
        .filter((d) => d.prop === '--lp-top')
        .map((d) => ({ selector: r.selector, value: d.value })),
    )
    expect(covered[0]).toEqual({ selector: '.home-page', value: 'var(--nav-h)' })
    expect(covered.length).toBe(3)
    /* and the sizes it is made of are ones the site really has: one it did not would make the whole
       line nothing */
    for (const size of ['--nav-h', '--bottom-guard', '--dock-h'])
      expect(siteCss, size).toMatch(new RegExp(`${size}:\\s*[^;]+;`))
  })

  it('by room round each thing, and not by padding on the page, which would be added to it', () => {
    /* "See my work" lands its heading at the foot of the bar by a margin of the section's own. With
       `scroll-padding` on the page as well it stopped 60 to 71px short of it (tried). */
    for (const css of [siteCss, landingCss])
      for (const r of rulesOf(css).filter((x) => /(^|,|\s)(html|:root)\b/.test(x.selector)))
        expect(r.body, r.selector).not.toMatch(/scroll-padding/)
    const section = page(1280).container.querySelector('#projects-showcase') as HTMLElement
    expect(section.getAttribute('style')).toMatch(/scroll-margin-top:\s*var\(--lp-top\)/)
  })
})

describe('the first moment, before the app has measured its own top bar', () => {
  /** the one value index.css gives this selector for this property */
  const the = (selector: string, prop: string) => {
    const said = rulesOf(siteCss)
      .filter((r) => r.selector === selector)
      .flatMap((r) => decls(r.body))
      .filter((d) => d.prop === prop)
      .map((d) => d.value)
    expect(said, `${selector} { ${prop} }`).toHaveLength(1)
    return said[0]
  }

  it('starts the page under the bar’s real height: its padding, its one row and its hairline', () => {
    /* The page is padded by `--nav-h`. A first guess that is not what the app then measures moves
       everything on the page the moment after it appears. */
    const sum = [
      `2 * ${the('.nav-inner', 'padding-block')}`,
      the('.nav-links', 'min-height'),
      the('.nav', 'border-bottom').split(' ')[0],
    ]
    const guess = rulesOf(landingCss).filter((r) => r.body.includes('--nav-h:'))
    expect(guess.map((r) => [r.selector, decls(r.body)])).toEqual([
      ['html:has(.home-page)', [{ prop: '--nav-h', value: `calc(${sum.join(' + ')})` }]],
    ])
  })

  it.each([
    [320, 568],
    [360, 800],
    [1280, 860],
  ])('and at %i×%i keeps room for all of what is still coming', (width, height) => {
    /* What comes was 6210px tall at its longest, at sixteen widths from 300 to 1920 (25 Dec 2026).
       With less than a screen kept for it the footer comes up under the hero and is then pushed
       away. With less than all of it, Back in Firefox lands somebody short of where they were. */
    at(width, height)
    const home = document.body.appendChild(document.createElement('div'))
    home.className = 'home-page'
    home.innerHTML = '<div class="home-wait"></div>'
    expect(parseFloat(getComputedStyle(home.firstElementChild!).minHeight)).toBeGreaterThan(6210)
    home.remove()
  })
})
