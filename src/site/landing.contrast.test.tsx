// @vitest-environment happy-dom
/**
 * Whether the front door's words can be read, in each of the site's three themes.
 *
 * ⚠️ WHY THIS EXISTS. The page was built and looked at in the dark theme, and a first visit from
 * a browser set to light gets the light one. Measured there on 22 Dec 2026, every accent-coloured
 * word — the eyebrow over each feature, every door, the link in the hero's caption — was 2.63:1,
 * and 2.29:1 in alt, where small text needs 4.5. Nothing failed, because a colour that is hard to
 * read does not throw. A switch's words (4.25:1) and the scratch pad's hint (2.4:1) were found by
 * the same measurement.
 *
 * ⚠️ WHAT IS ASKED OF WHAT. happy-dom resolves the real stylesheets' custom properties theme by
 * theme, so which `--lp-ink` wins where is the cascade's answer and not a regular expression's.
 * But it drops any `color` written with color-mix(), so a colour cannot be read off an element
 * here. So:
 *   - the INK is read as the custom property the page resolves it to;
 *   - WHO WEARS IT is asked by swapping the ink for a colour no theme has, and seeing who changes;
 *   - a PANEL is built bottom up from the theme's own colours and the washes painted over them,
 *     the way a browser composites. Checked against the browser once: that sum gives the panels
 *     the pane measured, to the unit — 214,234,231 and 224,230,251 in light, 43,36,75 and
 *     44,46,79 in alt.
 * The arithmetic is WCAG's and CSS's published definitions, and none of it is this project's.
 *
 * Not here, because no stylesheet can be asked it: what a real browser paints. All 123 pieces of
 * text on the page were measured in the pane in all three themes, and
 * docs/2026-12-22-landing-front-door.md has the run.
 */
import { cleanup, render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EvanCook } from '../sections/EvanCook'
import siteCss from '../index.css?raw'
import { picturesFetched } from './__fixtures__/pictures'
import landingCss from './landing.css?raw'
import { TileArt } from './TileArt'
import { isLight, onLightPage, padInk, SNAKE_ON_DARK, SNAKE_ON_LIGHT, snakePaint } from './toyInk'

type Rgb = [number, number, number]
type Rgba = [number, number, number, number]

/** WCAG 1.4.3: text smaller than 24px, or than 18.66px bold */
const SMALL_TEXT = 4.5
/** the colour the ink is swapped for to see who wears it: no theme has it */
const MARK = 'rgb(1, 2, 3)'
const THEMES = ['dark', 'light', 'alt'] as const

/* ── colour, by the published definitions ───────────────────────────────────────────────── */

/** split on the commas that are not inside brackets */
function atCommas(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of text) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

/**
 * A CSS colour as numbers: red, green and blue 0 to 255, and how solid 0 to 1.
 * ⚠️ THROWS ON A SHAPE IT WAS NOT TAUGHT. A colour this cannot read must stop the test, never
 * pass it: `oklch(…)` arriving in a theme one day is a reason to teach this, not to skip a check.
 */
function colour(text: string): Rgba {
  const s = text.trim()
  if (s === 'transparent') return [0, 0, 0, 0]
  const hex = /^#([0-9a-f]{6})$/i.exec(s)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [n >> 16, (n >> 8) & 255, n & 255, 1]
  }
  const rgb = /^rgba?\((.+)\)$/i.exec(s)
  if (rgb) {
    const v = rgb[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number)
    if (v.length >= 3 && v.every(Number.isFinite)) return [v[0], v[1], v[2], v[3] ?? 1]
  }
  const hsl = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/i.exec(s)
  if (hsl) {
    /* CSS Color 4, §7.1, as published: hue in degrees, the other two as shares */
    const [h, sat, l] = [Number(hsl[1]) % 360, Number(hsl[2]) / 100, Number(hsl[3]) / 100]
    const part = (n: number) => {
      const k = (n + h / 30) % 12
      return l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    }
    return [part(0) * 255, part(8) * 255, part(4) * 255, 1]
  }
  const mix = /^color-mix\(in srgb,(.+)\)$/i.exec(s)
  if (mix) {
    const sides = atCommas(mix[1]).map((side) => {
      const share = /^(.*\S)\s+([\d.]+)%$/.exec(side)
      return share
        ? { c: colour(share[1]), p: Number(share[2]) / 100 }
        : { c: colour(side), p: null }
    })
    if (sides.length === 2 && (sides[0].p === null) !== (sides[1].p === null)) {
      const [a, b] = sides
      const pa = a.p ?? 1 - b.p!
      const pb = 1 - pa
      /* CSS Color 5: mixed with each side weighted by how solid it is, so mixing with
         `transparent` thins a colour without greying it */
      const solid = a.c[3] * pa + b.c[3] * pb
      if (solid === 0) return [0, 0, 0, 0]
      const ch = (i: 0 | 1 | 2) => (a.c[i] * a.c[3] * pa + b.c[i] * b.c[3] * pb) / solid
      return [ch(0), ch(1), ch(2), solid]
    }
  }
  throw new Error(`colour() was not taught this: ${text}`)
}

/** one colour painted over a solid one */
const over = (top: Rgba, under: Rgb): Rgb =>
  [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])) as Rgb

/** a solid colour, or a refusal: a see-through one has no contrast with anything until painted */
function solid(c: Rgba): Rgb {
  if (c[3] !== 1) throw new Error(`not a solid colour: ${c.join(', ')}`)
  return [c[0], c[1], c[2]]
}

/** WCAG's relative luminance */
function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** WCAG's contrast ratio: 1 for a colour on itself, 21 for black on white */
function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/* ── the two stylesheets, as text and as a cascade ───────────────────────────────────────── */

/** happy-dom drops a declaration that breaks across lines (landing.320.test.tsx found it) */
const oneLine = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ')
const SITE = oneLine(siteCss)
const LANDING = oneLine(landingCss)

/** every declaration landing.css makes under exactly this selector */
function declared(selector: string): string {
  const found = [...LANDING.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => atCommas(m[1]).includes(selector))
    .map((m) => m[2])
  if (!found.length) throw new Error(`landing.css has no rule for ${selector}`)
  return found.join(';')
}

/** the last value a run of declarations gives a property */
function valueOf(declarations: string, property: string): string {
  const all = [...declarations.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)].filter(
    (m) => m[1] === property,
  )
  if (!all.length) throw new Error(`no ${property} in: ${declarations}`)
  return all[all.length - 1][2].trim()
}

/**
 * How much a selector weighs — ids, then classes and the like, then tags — by the published
 * rule (Selectors 4, §17). Of two rules that both apply, the heavier is the one obeyed.
 * ⚠️ THROWS ON A SHAPE IT WAS NOT TAUGHT, for the reason `colour()` does: `:where()` weighs
 * nothing and `:is(a, b)` weighs its heaviest part, and a guess at either is a wrong answer.
 */
function weight(selector: string): [number, number, number] {
  const w: [number, number, number] = [0, 0, 0]
  /* `:not(x)` weighs what is inside it and nothing for itself */
  let s = selector.replace(/:not\(([^(),]*)\)/g, (_, inside: string) => {
    weight(inside).forEach((n, i) => (w[i] += n))
    return ' '
  })
  if (/[(),]/.test(s)) throw new Error(`weight() was not taught this: ${selector}`)
  const take = (pattern: RegExp, into: 0 | 1 | 2) => {
    s = s.replace(pattern, () => {
      w[into]++
      return ' '
    })
  }
  take(/\[[^\]]*\]/g, 1)
  take(/#[\w-]+/g, 0)
  take(/\.[\w-]+/g, 1)
  take(/::[\w-]+/g, 2)
  take(/:[\w-]+/g, 1)
  w[2] += s.split(/[\s>+~*]+/).filter(Boolean).length
  return w
}
/** above zero when the first outweighs the second, zero when neither does */
const outweighs = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

/** every color-mix(…) in a value, brackets and all */
function mixesIn(value: string): string[] {
  const out: string[] = []
  for (
    let from = value.indexOf('color-mix(');
    from >= 0;
    from = value.indexOf('color-mix(', from + 1)
  ) {
    let depth = 0
    for (let i = from; i < value.length; i++) {
      if (value[i] === '(') depth++
      if (value[i] === ')' && --depth === 0) {
        out.push(value.slice(from, i + 1))
        break
      }
    }
  }
  return out
}

let sheets: HTMLStyleElement[] = []
const addSheet = (css: string) => {
  const el = document.head.appendChild(document.createElement('style'))
  el.textContent = css
  sheets.push(el)
}
/* the page as a visitor has it a second after it is up: its pictures fetched (the second before
   is landing.pictures.test.tsx's) */
beforeAll(picturesFetched)
beforeEach(() => {
  addSheet(SITE)
  addSheet(LANDING)
})
afterEach(() => {
  cleanup()
  for (const el of sheets) el.remove()
  sheets = []
  document.documentElement.removeAttribute('data-theme')
})

/** the page in a theme, and the theme's own colours */
function door(theme: string) {
  document.documentElement.setAttribute('data-theme', theme)
  const { container } = render(<EvanCook />)
  const token = (name: string) => {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    if (!v) throw new Error(`the ${theme} theme has no ${name}`)
    return v
  }
  /** a value from the sheet's text, with the theme's colours put in */
  const fill = (value: string) => colour(value.replace(/var\((--[\w-]+)\)/g, (_, n) => token(n)))
  const home = container.querySelector('.home-page')
  if (!home) throw new Error('the page did not render')
  return { container, home, token, fill }
}
type Door = ReturnType<typeof door>

/** every colour a gradient names */
const stopsOf = (gradient: string) =>
  (gradient.match(/rgba?\([^)]*\)|#[0-9a-f]{6}\b/gi) ?? []).map(colour)

/** what the page itself is painted on: index.css runs a gradient between these two */
const grounds = (d: Door): Rgb[] => ['--bg', '--bg-grad1'].map((n) => solid(d.fill(`var(${n})`)))

/**
 * Every panel a door or an eyebrow can sit on: the bare page, a card's wash over it, and the two
 * features' tints over that. The worst of them is the one a word has to read on.
 */
function panels(d: Door): Rgb[] {
  const bare = grounds(d)
  const washes = stopsOf(d.token('--surface'))
  const cards = bare.flatMap((g) => washes.map((w) => over(w, g)))
  const tints = ['.lp-loop', '.lp-labf']
    .flatMap((sel) => mixesIn(valueOf(declared(sel), 'background')))
    .map(d.fill)
  /* one tint each: a feature that lost its tint, or a parser that lost its place, shows here */
  expect(tints.length).toBe(2)
  for (const t of tints) expect(t[3]).toBeGreaterThan(0)
  return [...bare, ...cards, ...cards.flatMap((c) => tints.map((t) => over(t, c)))]
}

const worstOn = (word: Rgb, backs: Rgb[]) => Math.min(...backs.map((b) => contrast(word, b)))

/** whether an element has words of its own, and not only its children's */
const hasWords = (el: Element) =>
  [...el.childNodes].some((n) => n.nodeType === 3 && (n.nodeValue ?? '').trim() !== '')

describe('the sums this file leans on', () => {
  it('puts black on white at 21:1, and the 4.5:1 line where everybody else does', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
    expect(contrast([90, 90, 90], [90, 90, 90])).toBe(1)
    /* #767676 on white is the well-known last grey that passes; one step lighter does not */
    expect(contrast([0x76, 0x76, 0x76], [255, 255, 255])).toBeGreaterThanOrEqual(SMALL_TEXT)
    expect(contrast([0x77, 0x77, 0x77], [255, 255, 255])).toBeLessThan(SMALL_TEXT)
  })

  it('mixes two colours the way a browser does', () => {
    expect(colour('color-mix(in srgb, #000000 25%, #c86428)')).toEqual([150, 75, 30, 1])
    /* the share can be given on either side: this is the same mix said the other way round */
    expect(colour('color-mix(in srgb, #c86428, #000000 25%)')).toEqual([150, 75, 30, 1])
    /* Chrome's own answer for the light theme's ink, read off the page in the pane:
       color(srgb 0.0752941 0.419608 0.24) */
    const ink = colour('color-mix(in srgb, #16a34a 60%, #0f172a)')
    ;[0.0752941, 0.419608, 0.24].forEach((v, i) => expect(ink[i] / 255).toBeCloseTo(v, 6))
    /* and for alt's: color(srgb 0.694118 0.570588 0.964706) */
    const alt = colour('color-mix(in srgb, #7c3aed 50%, #e6e9ff)')
    ;[0.694118, 0.570588, 0.964706].forEach((v, i) => expect(alt[i] / 255).toBeCloseTo(v, 6))
  })

  it('thins a colour mixed with nothing, and does not grey it', () => {
    expect(colour('color-mix(in srgb, #ff8000 11%, transparent)')).toEqual([255, 128, 0, 0.11])
    expect(over([255, 128, 0, 0.5], [0, 0, 0])).toEqual([127.5, 64, 0])
    expect(over([10, 20, 30, 0], [200, 100, 50])).toEqual([200, 100, 50])
  })

  it('reads the colours a theme is written in', () => {
    expect(colour('#0f172a')).toEqual([15, 23, 42, 1])
    expect(colour('rgb(1, 2, 3)')).toEqual([1, 2, 3, 1])
    expect(colour('rgba(15, 23, 42, 0.02)')).toEqual([15, 23, 42, 0.02])
    expect(stopsOf('linear-gradient(180deg, rgba(15, 23, 42, 0.02), rgba(15, 23, 42, 0))')).toEqual(
      [
        [15, 23, 42, 0.02],
        [15, 23, 42, 0],
      ],
    )
  })

  it('turns a hue, a saturation and a lightness into the colour a browser paints', () => {
    const painted = (css: string) => colour(css).slice(0, 3).map(Math.round)
    /* the specification's own corners */
    expect(painted('hsl(120 100% 50%)')).toEqual([0, 255, 0])
    expect(painted('hsl(0 0% 100%)')).toEqual([255, 255, 255])
    expect(painted('hsl(210 50% 40%)')).toEqual([51, 102, 153])
    /* and Chrome's answers for three of the scratch pad's inks, read back off a canvas in the
       pane on 24 Dec 2026: a browser is what turns the pad's words into a colour */
    expect(painted('hsl(60 80% 28%)')).toEqual([129, 129, 14])
    expect(painted('hsl(240 85% 62%)')).toEqual([76, 76, 240])
    expect(painted('hsl(60 85% 62%)')).toEqual([240, 240, 76])
    expect(() => colour('hsl(60, 80%, 28%)')).toThrow(/not taught/)
  })

  it('refuses a colour it was not taught, and a see-through one where a solid one is owed', () => {
    expect(() => colour('oklch(60% 0.2 140)')).toThrow(/not taught/)
    expect(() => colour('color-mix(in srgb, #000000, #ffffff)')).toThrow(/not taught/)
    expect(() => colour('var(--accent)')).toThrow(/not taught/)
    expect(() => solid([1, 2, 3, 0.5])).toThrow(/not a solid/)
  })

  it('finds a rule, its last word on a property, and a mix inside a longer value', () => {
    expect(valueOf('color: red; background: blue; color: green', 'color')).toBe('green')
    /* `color` is not `background-color`, and not `border-color` */
    expect(valueOf('background-color: blue; color: red; border-color: green', 'color')).toBe('red')
    expect(() => valueOf('background: blue', 'color')).toThrow(/no color/)
    expect(
      mixesIn(
        'radial-gradient(1% 2% at 0 0, color-mix(in srgb, rgb(1, 2, 3) 11%, transparent), x)',
      ),
    ).toEqual(['color-mix(in srgb, rgb(1, 2, 3) 11%, transparent)'])
    expect(valueOf(declared('.lp-eyebrow'), 'text-transform')).toBe('uppercase')
    expect(() => declared('.no-such-thing')).toThrow(/no rule/)
  })

  it('weighs a selector the way a browser does', () => {
    /* the worked examples in the Selectors specification itself */
    expect(weight('*')).toEqual([0, 0, 0])
    expect(weight('li')).toEqual([0, 0, 1])
    expect(weight('ul ol+li')).toEqual([0, 0, 3])
    expect(weight('h1 + *[rel=up]')).toEqual([0, 1, 1])
    expect(weight('ul ol li.red')).toEqual([0, 1, 3])
    expect(weight('li.red.level')).toEqual([0, 2, 1])
    expect(weight('#x34y')).toEqual([1, 0, 0])
    expect(weight('#s12:not(foo)')).toEqual([1, 0, 1])
    /* and the shapes these two sheets are written in */
    expect(weight('a:not([class])')).toEqual([0, 1, 1])
    expect(weight('.lp-step-art::before')).toEqual([0, 1, 1])
    expect(weight("[data-theme='light'] .home-page")).toEqual([0, 2, 0])
    expect(weight('#content:focus:not(:focus-visible)')).toEqual([1, 2, 0])
    expect(() => weight(':is(a, b)')).toThrow(/not taught/)
    expect(() => weight(':where(.a) b')).toThrow(/not taught/)
    expect(outweighs([0, 3, 0], [0, 2, 9])).toBeGreaterThan(0)
    expect(outweighs([0, 2, 1], [0, 2, 1])).toBe(0)
    expect(outweighs([0, 9, 9], [1, 0, 0])).toBeLessThan(0)
  })
})

describe.each(THEMES)('the front door in the %s theme', (theme) => {
  it('is given the theme’s own colours, so what follows is about this theme', () => {
    const mine = door(theme).token('--bg')
    const each = THEMES.map((t) => {
      document.documentElement.setAttribute('data-theme', t)
      return getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
    })
    /* three themes, three grounds: a sheet that did not load would answer the same three times */
    expect(new Set(each).size).toBe(THEMES.length)
    expect(each[THEMES.indexOf(theme)]).toBe(mine)
  })

  it('writes its accent-coloured words in an ink that reads on every panel they sit on', () => {
    const d = door(theme)
    const ink = solid(colour(getComputedStyle(d.home).getPropertyValue('--lp-ink')))
    const backs = panels(d)
    /* two grounds, a card's wash over each, and two tints over those */
    expect(backs.length).toBeGreaterThanOrEqual(8)
    expect(worstOn(ink, backs)).toBeGreaterThanOrEqual(SMALL_TEXT)
  })

  it('gives that ink to the eyebrows, the doors and the link in a sentence', () => {
    addSheet(`[data-theme] .home-page.home-page { --lp-ink: ${MARK}; }`)
    const d = door(theme)
    const worn = (selector: string) =>
      [...d.container.querySelectorAll(selector)].map((el) => getComputedStyle(el).color)
    expect(worn('.lp-eyebrow')).toEqual([MARK, MARK])
    const doors = worn('a.demo-go')
    expect(doors.length).toBeGreaterThanOrEqual(9)
    expect([...new Set(doors)]).toEqual([MARK])
    const inSentence = worn('.home-page a:not([class])')
    expect(inSentence.length).toBeGreaterThan(0)
    expect([...new Set(inSentence)]).toEqual([MARK])
    /* a button is not a word in the accent: it has its own colours and keeps them */
    const buttons = worn('.home-page a.btn')
    expect(buttons.length).toBeGreaterThan(0)
    expect(buttons).not.toContain(MARK)
  })

  it('leaves no words in the bare accent', () => {
    addSheet(`[data-theme] .home-page.home-page { --lp-ink: ${MARK}; }`)
    const d = door(theme)
    const accent = d.token('--accent')
    const all = [...d.home.querySelectorAll('*')].filter(
      (el) => hasWords(el) && !el.closest('[aria-hidden="true"]'),
    )
    /* the page has well over a hundred pieces of text; a sweep of three would prove nothing */
    expect(all.length).toBeGreaterThan(80)
    const bare = all
      .filter((el) => getComputedStyle(el).color === accent)
      .map((el) => `${el.tagName.toLowerCase()}.${el.className} “${el.textContent?.trim()}”`)
    expect(bare).toEqual([])
  })

  it('writes a switch’s words so they read on the squared paper, drawn or rubbed out', () => {
    const d = door(theme)
    const paper = solid(d.fill(valueOf(declared('.lp-step-art'), 'background')))
    /* the worst of the paper: where one of its faint lines runs behind a letter */
    const [line] = mixesIn(valueOf(declared('.lp-sheet'), 'background-image')).map(d.fill)
    const lined = over(line, paper)
    const part = declared('.lp-part')
    const pressable = over(d.fill(valueOf(part, 'background')), lined)
    const words = solid(d.fill(valueOf(part, 'color')))
    expect(contrast(words, pressable)).toBeGreaterThanOrEqual(SMALL_TEXT)
    /* its name, on the chip it sits in */
    const name = declared('.lp-part code')
    const chip = over(d.fill(valueOf(name, 'background')), pressable)
    expect(contrast(solid(d.fill(valueOf(name, 'color'))), chip)).toBeGreaterThanOrEqual(SMALL_TEXT)
    /* rubbed out: no tint and no chip, and the name is quieter — but still read */
    expect(valueOf(declared('.lp-part.is-off'), 'background')).toBe('none')
    const gone = declared('.lp-part.is-off code')
    expect(valueOf(gone, 'background')).toBe('none')
    expect(contrast(solid(d.fill(valueOf(gone, 'color'))), lined)).toBeGreaterThanOrEqual(
      SMALL_TEXT,
    )
    expect(contrast(words, lined)).toBeGreaterThanOrEqual(SMALL_TEXT)
  })

  it('shows the scratch pad’s hint at full strength, in a colour that reads on the pad', () => {
    const d = door(theme)
    const hint = d.container.querySelector('.hag-pad-hint')
    const pad = d.container.querySelector('.hag-pad')
    if (!hint || !pad) throw new Error('the pad did not render with its hint')
    /* faded text is a colour nobody chose: the hint was muted AND at 55%, which was 2.4:1 */
    for (let el: Element | null = hint; el && el !== d.container; el = el.parentElement)
      expect(Number(getComputedStyle(el).opacity || '1'), el.className).toBe(1)
    const words = solid(colour(getComputedStyle(hint).color))
    const wash = colour(getComputedStyle(pad).backgroundColor)
    expect(wash[3]).toBeGreaterThan(0)
    /* the pad is in a band on the bare page, not in a card */
    const backs = grounds(d).map((g) => over(wash, g))
    expect(worstOn(words, backs)).toBeGreaterThanOrEqual(SMALL_TEXT)
  })
})

/* ── what the drawn toys paint with ──────────────────────────────────────────────────────── */

/* ⚠️ A CANVAS'S COLOURS ARE TYPED INTO A COMPONENT, AND NO STYLESHEET CAN BE ASKED ABOUT THEM.
   Everything above reads the two sheets. The scratch pad and the small snake are painted from
   toyInk.ts, so these ask that file, against the grounds the sheets give the pad and the board.
   The grounds are built the way the panels above are, from each theme's own colours; the pane
   read the same two in the light theme on 24 Dec 2026: 236,236,236 under the pad and
   245,245,245 under the board. */

/** WCAG 1.4.11: a drawn mark that has to be seen for the picture to make sense */
const DRAWN_MARK = 3
/**
 * ⚠️ AND WHERE THE DARK PAGES ARE HELD, WHICH IS WHERE THEY ALREADY WERE. Their ink is the ink
 * the pad always had, value for value, and its blues are under that line: 2.70:1 at worst in
 * dark and 2.56:1 in alt, with 18 and 27 of the 360 hues under 3 (worked out here on 24 Dec
 * 2026). A bright blue on a near-black pad is plain to see, and nobody asked for the dark page
 * to change, so it was left and this stops it getting worse. A light page has no such band.
 */
const DARK_PAD_FLOOR = 2.5
const DARK_PAD_FAINT_HUES = 30
const HUES = Array.from({ length: 360 }, (_, hue) => hue)

/** the site's own word for which side a theme is on: the `color-scheme` its block declares */
function schemeOf(theme: string): string {
  const block = new RegExp(`\\[data-theme='${theme}'\\]\\s*\\{([^}]*)\\}`).exec(SITE)
  if (!block) throw new Error(`index.css has no block for the ${theme} theme`)
  return valueOf(block[1], 'color-scheme')
}

/** what the pad and the board are painted on: their washes, over each of the page's grounds */
function toyGrounds(d: Door) {
  const piece = (selector: string) => {
    const el = d.container.querySelector(selector)
    if (!el) throw new Error(`${selector} did not render`)
    return el
  }
  const washOf = (selector: string) => {
    const wash = colour(getComputedStyle(piece(selector)).backgroundColor)
    /* a wash: something is painted, and the page shows through it */
    expect(wash[3], selector).toBeGreaterThan(0)
    expect(wash[3], selector).toBeLessThan(1)
    return wash
  }
  const [wrap, pad, board] = ['.hag-pad-wrap', '.hag-pad', '.hag-board'].map(washOf)
  return {
    piece,
    /* the pad is a canvas inside a wrap and each has the wash: two coats, as the pane found */
    pad: grounds(d).map((g) => over(pad, over(wrap, g))),
    board: grounds(d).map((g) => over(board, g)),
  }
}

describe('the grounds the toys are drawn on', () => {
  it('come out as the browser painted them in the light theme', () => {
    const d = door('light')
    const { pad, board } = toyGrounds(d)
    /* on the page's plain white, which is where the pane read them */
    const white = grounds(d).findIndex((g) => g.every((v) => v === 255))
    expect(white).toBeGreaterThanOrEqual(0)
    /* ⚠️ TO THE UNIT, AND NO CLOSER. A browser rounds each coat to a whole number as it goes
       (244.76 is painted 245, and the second coat over that is 235.56, painted 236); this sum
       keeps the fractions and comes to 235.34. One part in 255 is not a difference in contrast. */
    for (const [mine, panes] of [
      [pad[white], 236],
      [board[white], 245],
    ] as const)
      for (const v of mine) expect(Math.abs(v - panes)).toBeLessThan(1)
    /* the two are different grounds: one coat and two */
    expect(pad[white][0]).toBeLessThan(board[white][0] - 5)
  })
})

describe.each(THEMES)('what the two drawn toys paint with, in the %s theme', (theme) => {
  it('is chosen by the side the theme itself says it is on', () => {
    const d = door(theme)
    const scheme = schemeOf(theme)
    expect(['light', 'dark']).toContain(scheme)
    expect(isLight(d.token('--bg'))).toBe(scheme === 'light')
    /* and asked the way the toys ask it: of the canvas, which is handed the colour from above */
    const { piece } = toyGrounds(d)
    for (const selector of ['.hag-pad', '.hag-board'])
      expect(onLightPage(piece(selector)), selector).toBe(scheme === 'light')
  })

  it('inks the scratch pad so that a line of any hue shows on it', () => {
    const d = door(theme)
    const light = isLight(d.token('--bg'))
    const { pad } = toyGrounds(d)
    const shows = HUES.map((hue) => worstOn(solid(colour(padInk(hue, light))), pad))
    const faint = shows.filter((c) => c < DRAWN_MARK).length
    if (light) {
      expect(Math.min(...shows)).toBeGreaterThanOrEqual(DRAWN_MARK)
      expect(faint).toBe(0)
    } else {
      expect(Math.min(...shows)).toBeGreaterThanOrEqual(DARK_PAD_FLOOR)
      expect(faint).toBeLessThanOrEqual(DARK_PAD_FAINT_HUES)
      /* and it is the blues, which are the darkest colours there are at any one lightness */
      expect(shows.indexOf(Math.min(...shows))).toBe(240)
    }
  })

  it('paints the snake to show on its board, the head most of all', () => {
    const d = door(theme)
    const { board } = toyGrounds(d)
    const paint = snakePaint(isLight(d.token('--bg')))
    const on = (css: string) => worstOn(solid(colour(css)), board)
    expect(on(paint.head)).toBeGreaterThanOrEqual(DRAWN_MARK)
    expect(on(paint.body)).toBeGreaterThanOrEqual(DRAWN_MARK)
    expect(on(paint.apple)).toBeGreaterThanOrEqual(DRAWN_MARK)
    /* the head is the one square that says which way it is going */
    expect(on(paint.head)).toBeGreaterThan(on(paint.body))
  })
})

/* ── the little profile page on its tile ─────────────────────────────────────────────────── */

describe.each(THEMES)('the four pages drawn on "See a profile page", in the %s theme', (theme) => {
  /* ⚠️ THE COLOURS ARE READ FROM THE MARKUP REACT WRITES. They are each person's own hue mixed with
     the theme's text colour, set on the element itself, and happy-dom drops a `color` that is a
     mix: asked of the page, all four scores would come back with no colour at all. */
  const markup = renderToStaticMarkup(<TileArt kind="profile" />)
  const inlineOn = (className: string, property: string) =>
    [...markup.matchAll(new RegExp(`class="${className}" style="${property}:([^";]+)"`, 'g'))].map(
      (m) => m[1],
    )
  /** what a block is painted on: the page, the picture's wash over it, and the block's over that */
  function blocks(d: Door) {
    const washOf = (selector: string) =>
      colour(getComputedStyle(d.container.querySelector(selector)!).backgroundColor)
    const [frame, block] = ['.hag-art-profile', '.hag-mini-block'].map(washOf)
    for (const wash of [frame, block]) expect(wash[3]).toBeGreaterThan(0)
    const framed = grounds(d).map((g) => over(frame, g))
    return { framed, blocks: framed.map((f) => over(block, f)) }
  }

  it('writes each score, and each song’s play mark, so that it reads on its block', () => {
    /* ⚠️ BO'S SCORE WAS NOT THERE. The hues were set at one lightness, picked on the dark page, and
       on the light one Bo's came out lime on grey at 1.01:1 (measured in review, 25 Dec 2026). */
    const d = door(theme)
    const scores = inlineOn('hag-mini-row is-num', 'color')
    const marks = inlineOn('hag-mini-play', 'border-left-color')
    expect(scores.length).toBe(4)
    expect(marks.length).toBe(4)
    /* four people, four colours */
    expect(new Set(scores).size).toBe(4)
    const { blocks: backs } = blocks(d)
    for (const ink of [...scores, ...marks])
      expect(worstOn(solid(d.fill(ink)), backs), ink).toBeGreaterThanOrEqual(SMALL_TEXT)
  })

  it('writes the names, and what is under them, to read on the page they are on', () => {
    const d = door(theme)
    const { framed, blocks: backs } = blocks(d)
    const inkOf = (selector: string) =>
      solid(colour(getComputedStyle(d.container.querySelector(selector)!).color))
    expect(worstOn(inkOf('.hag-mini-name'), framed)).toBeGreaterThanOrEqual(SMALL_TEXT)
    expect(worstOn(inkOf('.hag-mini-sub'), framed)).toBeGreaterThanOrEqual(SMALL_TEXT)
    expect(worstOn(inkOf('.hag-mini-tag'), backs)).toBeGreaterThanOrEqual(SMALL_TEXT)
  })
})

describe('how a page is laid out in that picture', () => {
  /** what index.css says under exactly this selector */
  const said = (selector: string) => {
    const found = [...SITE.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => atCommas(m[1]).includes(selector))
      .map((m) => m[2])
    if (!found.length) throw new Error(`index.css has no rule for ${selector}`)
    return found.join(';')
  }
  const rem = (value: string) => {
    const m = /^(-?[\d.]+)rem$/.exec(value)
    if (!m) throw new Error(`not in rem: ${value}`)
    return Number(m[1])
  }

  it('keeps the name off the banner, whose colours are not its own', () => {
    /* ⚠️ IT LAY HALF ON IT. The name is in the theme's text colour and the banner is in its owner's,
       so the top half of "Ada" went dark on dark in the light theme and "Bo" white on lime in the
       dark one. The two lines are pinned by the bottom of the banner, so what is asked is whether
       they hang far enough below it to be clear of it, line heights and gap included. */
    const who = said('.hag-mini-who')
    const line = Number(valueOf(who, 'line-height'))
    const tall =
      line * rem(valueOf(said('.hag-mini-name'), 'font-size')) +
      rem(valueOf(who, 'gap')) +
      line * rem(valueOf(said('.hag-mini-sub'), 'font-size'))
    expect(tall).toBeGreaterThan(1)
    const hangs = -rem(valueOf(who, 'bottom'))
    expect(hangs).toBeGreaterThanOrEqual(tall)
    /* and what is under the banner starts below both */
    const [top] = valueOf(said('.hag-mini-blocks'), 'padding').split(' ').map(rem)
    expect(top).toBeGreaterThanOrEqual(hangs)
  })

  it('takes from the banner, and not off the foot of the blocks, when the text is larger', () => {
    /* ⚠️ THE BANNER HAD ITS 46% WHATEVER THE BLOCKS NEEDED. They are made of text and the picture's
       height is not, so at 130% they ran past its foot on every screen under 928 wide, and at 820
       SCORE was cut through (25 Dec 2026). So the row they are in is never shorter than they are,
       and the banner's may be as short as it has to. */
    const rows = valueOf(said('.hag-mini'), 'grid-template-rows')
    const [, banner, least, rest] =
      /^minmax\(0, (\d+)fr\) minmax\(([\w-]+), (\d+)fr\)$/.exec(rows) ?? []
    expect(least, rows).toBe('min-content')
    /* and with the text as it comes, the banner is the 46% of the picture it always was */
    expect(Number(banner) / (Number(banner) + Number(rest))).toBeCloseTo(0.46, 5)
    /* the picture hides what runs out of it, which is why this was a cut and not a spill */
    expect(valueOf(said('.hag-art'), 'overflow')).toBe('hidden')
  })

  it('gives a song the width to have a waveform in', () => {
    /* it was 45% of a row that was as wide as what was in it: 45% of nothing, in every browser */
    const d = door('dark')
    const [row] = d.container.querySelectorAll('.hag-mini-row')
    const wave = row.querySelector('.hag-mini-wave')!
    expect(getComputedStyle(wave).width).toMatch(/^\d+%$/)
    expect(getComputedStyle(row).width).toBe('100%')
  })
})

describe.each(THEMES)('what is painted with a colour of the theme, in the %s theme', (theme) => {
  it('is given a colour, and not a gradient', () => {
    /* ⚠️ `--surface` IS A GRADIENT IN EVERY THEME. A shape filled with one is painted black, whatever
       it was given to fall back on, and a shadow of one is not drawn at all. The middle of the
       wheel was a black dot on the light page, and nobody's face had the ring round it that sets
       it off from the banner (looked at in review, 25 Dec 2026). */
    const d = door(theme)
    const named = (value: string) => [...value.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1])
    const shapes = [...d.home.querySelectorAll('[fill], [stroke]')].flatMap((el) =>
      ['fill', 'stroke'].flatMap((a) => named(el.getAttribute(a) ?? '')),
    )
    const shadows = [...`${SITE} ${LANDING}`.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => atCommas(m[1]).some((s) => /^\.(hag|hero|demo|lp|home)-/.test(s)))
      .flatMap((m) => named(/(?:^|;)\s*box-shadow\s*:\s*([^;]+)/.exec(m[2])?.[1] ?? ''))
    /* the two that were wrong are here to be asked */
    expect(shapes).toContain('--panel')
    expect(shadows).toContain('--panel')
    for (const name of new Set([...shapes, ...shadows]))
      expect(() => colour(d.token(name)), name).not.toThrow()
  })
})

describe('one page’s paints on the other page', () => {
  /* ⚠️ THE FAULT, KEPT AS A CONTROL. Until 24 Dec 2026 there was one set of paints and it was
     the dark page's. These are that set on the light page, which is what a first visit from a
     browser set to light was shown: if the sums above could not see this, they could not see
     anything. The figures are this test's own, from the light theme's colours. */
  it('is what was wrong: a dark page’s paints nearly vanish on a light one', () => {
    const { pad, board } = toyGrounds(door('light'))
    const shows = HUES.map((hue) => worstOn(solid(colour(padInk(hue, false))), pad))
    /* yellow was the pad's own colour, near enough: 1.02:1 */
    expect(shows[60]).toBeLessThan(1.1)
    expect(shows[120]).toBeLessThan(1.3)
    /* and it was not a corner of the wheel: 184 of the 360 hues were under 2:1, 299 under 3 */
    expect(shows.filter((c) => c < 2).length).toBeGreaterThan(180)
    expect(shows.filter((c) => c < DRAWN_MARK).length).toBeGreaterThan(290)
    /* the snake's head was fainter than its body (1.62:1 against 2.61:1), which is backwards */
    const on = (css: string) => worstOn(solid(colour(css)), board)
    expect(on(SNAKE_ON_DARK.head)).toBeLessThan(1.8)
    expect(on(SNAKE_ON_DARK.head)).toBeLessThan(on(SNAKE_ON_DARK.body))
  })

  it('and a light page’s would vanish on a dark one, so one set cannot serve both', () => {
    const { pad, board } = toyGrounds(door('dark'))
    const shows = HUES.map((hue) => worstOn(solid(colour(padInk(hue, true))), pad))
    expect(Math.min(...shows)).toBeLessThan(1.2)
    /* nor the snake: on a dark board the light page's head is the fainter square again */
    const on = (css: string) => worstOn(solid(colour(css)), board)
    expect(on(SNAKE_ON_LIGHT.head)).toBeLessThan(on(SNAKE_ON_LIGHT.body))
  })
})

describe.each(THEMES)('a link in the middle of a sentence, in the %s theme', (theme) => {
  /* WCAG 1.4.1: a link told from the words round it by colour alone has to be 3:1 against THEM,
     as well as readable on the page. The ink is nowhere near that against muted text, so these
     links are underlined, and that is asked of the cascade: index.css takes the underline off
     every link on the site, and the question is who wins. */
  it('is underlined, and a door or a button is not', () => {
    const d = door(theme)
    const line = (selector: string) =>
      [...d.home.querySelectorAll(selector)].map((el) => getComputedStyle(el).textDecoration)
    const inSentence = line('a:not([class])')
    expect(inSentence.length).toBeGreaterThan(0)
    expect([...new Set(inSentence)]).toEqual(['underline'])
    /* the controls: the sheet that removes underlines is loaded and is obeyed where it should be */
    expect([...new Set(line('a.demo-go'))]).toEqual(['none'])
    expect([...new Set(line('a.btn'))]).toEqual(['none'])
  })
})

describe('the front door on paper', () => {
  /* ⚠️ WHY PAPER IS A FOURTH THEME. "Résumé (PDF)" prints this page, and the site's print rules
     put dark words on white for `body` alone — so everything that named a theme colour kept it,
     on a sheet where the theme's own background is gone. Measured in the pane on 22 Dec 2026 from
     the dark theme with the print rules applied by hand: 153 of the page's 184 pieces of text
     under 4.5:1 on white, the headings at 1.15:1. Afterwards: four, all of them the score inside
     the drawing of a profile page.

     ⚠️ FROM THE SHEETS' TEXT, because nothing here can be told it is a printer. So this holds
     what the print rules SAY: that paper is given the light theme's colours and no others — which
     the tests above hold to 4.5:1 on panels at least as dark as white — and that what can only
     be pressed is not printed. */

  /** every rule a sheet keeps for the printer, one selector at a time */
  function forPrint(css: string): { selector: string; body: string }[] {
    const out: { selector: string; body: string }[] = []
    for (let at = css.indexOf('@media print'); at >= 0; at = css.indexOf('@media print', at + 1)) {
      const open = css.indexOf('{', at)
      let depth = 1
      let end = open + 1
      for (; depth > 0 && end < css.length; end++) {
        if (css[end] === '{') depth++
        else if (css[end] === '}') depth--
      }
      for (const m of css.slice(open + 1, end - 1).matchAll(/([^{}]+)\{([^{}]*)\}/g))
        for (const selector of atCommas(m[1])) out.push({ selector, body: m[2] })
    }
    return out
  }
  /** the custom properties a run of declarations sets */
  const tokensIn = (body: string) =>
    Object.fromEntries(
      [...body.matchAll(/(?:^|;)\s*(--[\w-]+)\s*:\s*([^;]+)/g)].map((m) => [m[1], m[2].trim()]),
    )
  /** a value that names a colour somewhere in it: a font stack is not this file's business */
  const isColour = (value: string) => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(value)

  const light = tokensIn(
    [...SITE.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
      (m) => m[1].trim() === "[data-theme='light']" && /--bg\s*:/.test(m[2]),
    )?.[2] ?? '',
  )
  const paper = forPrint(LANDING).filter((r) => r.selector === '.home-page.home-page')
  const onPaper = tokensIn(paper.map((r) => r.body).join(';'))
  const WHITE: Rgb = [255, 255, 255]

  it('was read: the light theme sets its colours and the page has a rule for the printer', () => {
    expect(Object.keys(light).length).toBeGreaterThan(20)
    expect(light['--text']).toBe('#0f172a')
    expect(paper.length).toBe(1)
  })

  it('is given the light theme’s colours, value for value, and no colour of its own', () => {
    const lightColours = Object.entries(light).filter(([, v]) => isColour(v))
    expect(lightColours.length).toBeGreaterThan(20)
    /* every colour the light theme sets, paper is given: a token added to the theme and not
       here would be the dark theme's, on white */
    for (const [name, value] of lightColours) expect(onPaper[name], name).toBe(value)
    /* and nothing else, bar the ink — which is the light theme's ink, by the same rule */
    const extra = Object.keys(onPaper).filter((name) => !(name in light))
    expect(extra).toEqual(['--lp-ink'])
    expect(onPaper['--lp-ink']).toBe(
      tokensIn(declared("[data-theme='light'] .home-page"))['--lp-ink'],
    )
  })

  it('writes its words, its quiet words and its links to read on a white sheet', () => {
    const fill = (value: string) =>
      solid(colour(value.replace(/var\((--[\w-]+)\)/g, (_, n: string) => onPaper[n])))
    expect(contrast(fill('var(--text)'), WHITE)).toBeGreaterThanOrEqual(SMALL_TEXT)
    expect(contrast(fill('var(--muted)'), WHITE)).toBeGreaterThanOrEqual(SMALL_TEXT)
    expect(contrast(fill(onPaper['--lp-ink']), WHITE)).toBeGreaterThanOrEqual(SMALL_TEXT)
    /* the page says which colour its own words are, and paints its own ground: a sheet printed
       with backgrounds on is then this page's white, not whatever was behind it */
    const said = paper[0].body
    expect(valueOf(said, 'color')).toBe('var(--text)')
    expect(solid(colour(valueOf(said, 'background')))).toEqual(WHITE)
  })

  it('outweighs the themes’ own rules for the ink, or comes after them', () => {
    /* `[data-theme='alt'] .home-page` sets the ink for a screen. It weighs what the paper rule
       weighs, so the paper rule has to be the later of the two in the file. */
    const mine = weight('.home-page.home-page')
    /** where in the file the last rule for exactly this selector opens */
    const lastRule = (selector: string) => {
      const at = [...LANDING.matchAll(/([^{}]+)\{/g)]
        .filter((m) => atCommas(m[1]).includes(selector))
        .map((m) => m.index)
      if (!at.length) throw new Error(`landing.css has no rule for ${selector}`)
      return Math.max(...at)
    }
    const rivals = [
      "[data-theme='light'] .home-page",
      "[data-theme='alt'] .home-page",
      '.home-page',
    ]
    for (const r of rivals) {
      expect(outweighs(mine, weight(r)), r).toBeGreaterThanOrEqual(0)
      expect(lastRule('.home-page.home-page'), r).toBeGreaterThan(lastRule(r))
    }
  })

  /** what this page's sheet takes off paper: what is its own, and what is the app's round it */
  const APPS = 'html:has(.home-page) '
  const unprinted = forPrint(LANDING)
    .filter((r) => /(^|;)\s*display\s*:\s*none\b/.test(r.body))
    .map((r) => r.selector)

  it('prints nothing that can only be pressed in the two features', () => {
    const gone = unprinted.filter((selector) => !selector.startsWith(APPS))
    const d = door('dark')
    /* the control: each of them is something this page really has */
    expect(gone.length).toBeGreaterThan(0)
    for (const selector of gone) expect(d.home.querySelector(selector), selector).not.toBeNull()
    const pressable = [...d.home.querySelectorAll('.lp-feature button')]
    /* four switches and the two buttons under the sky */
    expect(pressable.length).toBe(6)
    for (const b of pressable)
      expect(b.closest(gone.join(', ')), b.textContent ?? '').not.toBeNull()
    /* and the words that only say how to press them go too */
    for (const hint of d.home.querySelectorAll('.lp-try'))
      expect(hint.closest(gone.join(', '))).not.toBeNull()
    /* but no picture and no door: a link in a saved PDF still opens */
    for (const kept of d.home.querySelectorAll('.lp-feature canvas, .lp-feature a.demo-go'))
      expect(kept.closest(gone.join(', ')), kept.className.toString()).toBeNull()
  })

  it('leaves the app’s two bars and its sound pill off the sheets: they are fixed, so on every one', () => {
    /* ⚠️ THE BOTTOM ONE WAS PRINTED. A fixed thing is printed on every sheet there is, and paper is
       narrower than the 820px that bar stops at: Home, Games, Say hi and Menu across the foot of
       the first sheet, and a blank band through the words on the rest (printed to a PDF in Chrome,
       25 Dec 2026). The top one the site takes off paper for every page. And a résumé printed just
       after the keys were played had the pill over its heading (26 Dec 2026). */
    expect(unprinted.filter((selector) => selector.startsWith(APPS))).toEqual([
      `${APPS}.mnav`,
      `${APPS}.audio-dock`,
    ])
    const site = forPrint(SITE).filter((r) => /display\s*:\s*none\b/.test(r.body))
    expect(site.map((r) => r.selector)).toContain('.nav')
    for (const name of ['.mnav', '.audio-dock']) {
      /* the control: it has a rule that shows it, fixed, in the sheet this one has to outrank */
      const shows = [...SITE.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
        (m) =>
          atCommas(m[1]).includes(name) &&
          /(^|;)\s*display\s*:\s*(flex|grid|block)/.test(m[2]) &&
          /(^|;)\s*position\s*:\s*fixed/.test(m[2]),
      )
      expect(shows.length, name).toBeGreaterThan(0)
      const mine = forPrint(LANDING).find((r) => r.selector === `${APPS}${name}`)!
      expect(valueOf(mine.body, 'display'), name).toBe('none !important')
    }
  })

  /** what this page's sheet says about exactly this, on paper */
  const rule = (selector: string) => {
    const found = forPrint(LANDING).filter((r) => r.selector === selector)
    expect(found.length, selector).toBe(1)
    return found[0].body
  }

  it('lets the three steps run on to the next sheet, and cuts none of them in two', () => {
    /* a grid is one piece to a printer, and a piece that does not fit is carried over whole: the
       second sheet had a heading on it and two thirds of nothing (Letter paper, 25 Dec 2026) */
    expect(valueOf(rule('.home-page .lp-steps'), 'display')).toBe('block')
    expect(valueOf(rule('.home-page .lp-step'), 'break-inside')).toBe('avoid')
    /* two classes, so it is obeyed over the one that makes them a grid, wherever that is */
    expect(outweighs(weight('.home-page .lp-steps'), weight('.lp-steps'))).toBeGreaterThan(0)
    expect(valueOf(declared('.lp-steps'), 'display')).toBe('grid')
  })

  it('keeps the goodbye with the way to answer it', () => {
    /* "Say hello" was alone on the last sheet (Letter paper, 25 Dec 2026) */
    expect(valueOf(rule('.home-page .home-end'), 'break-inside')).toBe('avoid')
    expect(door('dark').home.querySelector('.home-end')!.textContent).toContain('Say hello')
  })

  it('asks for the little profile page to be printed as it is: it is made of backgrounds', () => {
    /* and a printer leaves those out unless it is asked. What was left was a name, a triangle and
       a score. */
    const asks = rule('.home-page .hag-art-profile')
    for (const property of ['print-color-adjust', '-webkit-print-color-adjust'])
      expect(valueOf(asks, property)).toBe('exact')
    expect(door('dark').home.querySelector('.hag-art-profile .hag-mini')).not.toBeNull()
  })

  it('whitens the page behind the body as well, for a sheet printed with backgrounds on', () => {
    const html = forPrint(SITE).filter((r) => r.selector === 'html')
    expect(html.length).toBe(1)
    expect(valueOf(html[0].body, 'background')).toMatch(/^#fff\b/)
  })
})

describe('the ring round whatever has the keyboard', () => {
  /* ⚠️ FROM THE SHEET'S TEXT, because happy-dom computes no outline at all (asked: it answers ''
     for `outline` and `outline-color` on a focused button). So this holds the rule that sets the
     ring, and the ink it names is held to 4.5:1 above — well past the 3:1 a line needs. */
  const RING = '.home-page.home-page :focus-visible'

  it('is drawn in the ink on this page, and not in the bare accent', () => {
    expect(valueOf(declared(RING), 'outline-color')).toBe('var(--lp-ink)')
    expect(valueOf(declared('.lp-part:focus-visible'), 'outline')).toMatch(
      /^2px solid var\(--lp-ink\b/,
    )
  })

  it('outweighs every ring the site gives something that is on this page', () => {
    /* ⚠️ THE RULE ABOVE CAN BE RIGHT AND STILL NOT BE THE ONE OBEYED. index.css gives several
       controls a ring of their own in the bare accent — every door on this page among them —
       and a rule of its that weighed as much as this page's would simply have won: same weight,
       and which sheet a browser reads last is the bundler's business. That is how the first
       version of this rule coloured the ring on a switch and on nothing else that mattered. */
    const d = door('light')
    const mine = weight(RING)
    /** every rule in index.css that draws, colours or removes a ring on something focused */
    const rivals = [...SITE.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /:focus/.test(m[1]) && /(^|;)\s*outline(-color|-style|-width)?\s*:/.test(m[2]))
      .flatMap((m) => atCommas(m[1]).map((selector) => ({ selector, ring: m[2].trim() })))
    /* the sweep read the sheet: there are a couple of dozen of these across the site */
    expect(rivals.length).toBeGreaterThan(15)
    /** what the rule is about, once nothing is said about focus: who it could ever apply to */
    const who = (selector: string) => {
      const base = selector
        .replace(/:not\(:focus-visible\)/g, '')
        .replace(/:focus-visible|:focus-within|:focus/g, '')
      return base === '' || /[\s>+~]$/.test(base) ? `${base}*` : base
    }
    const here = rivals.filter((r) => d.home.querySelector(who(r.selector)))
    /* the control: the two this page is known to carry are found, and so is the site's default */
    expect(here.map((r) => r.selector)).toEqual(
      expect.arrayContaining([
        ':focus-visible',
        '.demo-go:focus-visible',
        '.hag-board:focus-visible',
      ]),
    )
    for (const r of here) {
      expect(outweighs(mine, weight(r.selector)), `${r.selector} { ${r.ring} }`).toBeGreaterThan(0)
      /* and none of them takes the ring away, which no colour could put back */
      expect(r.ring, r.selector).not.toMatch(/outline(-style|-width)?\s*:\s*(none|0)\b/)
    }
  })

  it('is never taken away on this page', () => {
    const rings = [...LANDING.matchAll(/outline(?:-style|-width)?\s*:\s*([^;}]+)/g)].map((m) =>
      m[1].trim(),
    )
    expect(rings.length).toBeGreaterThan(0)
    for (const r of rings) expect(r).not.toMatch(/^(none|0)\b/)
  })
})
