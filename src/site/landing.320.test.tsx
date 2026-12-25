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
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EvanCook } from '../sections/EvanCook'
import siteCss from '../index.css?raw'
import { picturesFetched } from './__fixtures__/pictures'
import landingCss from './landing.css?raw'

type HappyWindow = { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }
const at = (width: number) =>
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height: 812 })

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
  sheet.textContent = landingCss.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ')
  document.documentElement.style.fontSize = `${REM}px`
})
afterEach(() => {
  cleanup()
  sheet.remove()
  document.documentElement.removeAttribute('style')
  at(1024)
})

/** the page at a width, and a way to ask one of its elements for a computed value */
function page(width: number) {
  at(width)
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
  it.each([320, 375, 600])('at %ipx what is on screen and what Tab visits agree', (width) => {
    const { container, ask } = page(width)
    const hero = container.querySelector('.home-hero')!
    const kids = [...hero.children]
    const seen = kids
      .map((el, i) => ({ el, i, order: Number(getComputedStyle(el).order) || 0 }))
      .sort((a, b) => a.order - b.order || a.i - b.i)
    const onScreen = seen.filter((k) => takesFocus(k.el)).map((k) => k.el.className)
    const inDocument = kids.filter(takesFocus).map((el) => el.className)
    expect(inDocument.length).toBe(3)
    expect(onScreen).toEqual(inDocument)
    /* and the reorder is really happening, or the line above proves nothing: the paragraph,
       which nothing can tab to, is moved below the toys */
    expect(Number(ask('.home-lede').order)).toBeGreaterThan(Number(ask('.hero-play').order))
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
  const PRESSED = 'button, a[href], input, select, textarea, [role=button]'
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
    expect(names).toEqual(expect.arrayContaining(['.about-q', '.home-end-go', '.lp-part']))
    for (const r of rules) expect(r.media, r.selector).toMatch(/\(pointer:\s*coarse\)/)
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
