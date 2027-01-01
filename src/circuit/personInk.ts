import { isLight } from '../site/toyInk'
import { contrast, hexToHsl, hslToHex, parseHex } from '../theme/customTheme'

/**
 * A person's colour as ink, on the page it is being read on.
 *
 * ⚠️ THE STORED COLOUR IS A FILL, AND A FILL IS NOT AN INK. `circuit_people.color` was chosen
 * against the dark page. The same eight colours, painted as names on the light theme, measured
 * 1.59–3.99 against white on 1 Jan 2027 — yellow at 1.59 is close to unreadable, and 4.5:1 is the
 * bar for body text. On the dark theme all but the purple pass, which is why this survived (the
 * purple is 4.30 on the dark panel and 3.67 on the Feed's card, and is left as it was).
 *
 * The account keeps the colour it stored. Chips, bars, dots and borders keep the bright fill.
 * Only the letters move: same hue, darkened until they clear 4.5:1 on every light surface the
 * site has, and no further.
 *
 * ⚠️ WHICH PAGE IT IS, IS ASKED OF `--bg`, NOT OF THE THEME'S NAME. A palette somebody made has
 * no name to go by (the line is `src/site/toyInk.ts`'s). A dark page, custom or built-in, gets the
 * stored colour back unchanged.
 *
 * ⚠️ A COMPONENT THAT PAINTS WITH THIS HAS TO BE REDRAWN WHEN THE THEME CHANGES, and nothing does
 * that for it. Each view that does calls `usePersonInk()`; see there for why the room cannot.
 */

const AA = 4.5

/** the surfaces a name can sit on. No name is on `--b2` today: it is there as a margin. */
const SURFACES = ['--bg', '--panel', '--card2', '--b1', '--b2']

/** a stored colour may be written #rgb, #rgba, #rrggbb or #rrggbbaa; letters take no alpha */
function solid(raw: string): string | null {
  const c = raw.trim()
  const cut = /^#[0-9a-f]{4}$/i.test(c)
    ? c.slice(0, 4)
    : /^#[0-9a-f]{8}$/i.test(c)
      ? c.slice(0, 7)
      : c
  return parseHex(cut) ? cut : null
}

/** `fg` at `alpha` (0–1) painted over an opaque `bg`. */
export function over(fg: string, alpha: number, bg: string): string | null {
  const f = parseHex(fg)
  const b = parseHex(bg)
  if (!f || !b) return null
  const at = (x: number, y: number) =>
    Math.round(x * alpha + y * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${at(f.r, b.r)}${at(f.g, b.g)}${at(f.b, b.b)}`
}

const passes = (ink: string, grounds: readonly string[]) =>
  grounds.every((g) => contrast(ink, g) >= AA)

/**
 * Darken `color` in HSL, keeping hue and saturation, until it clears 4.5:1 on every ground.
 * Returns the original when it already does.
 */
export function inkOn(color: string, grounds: readonly string[]): string {
  const from = solid(color)
  if (!from || passes(from, grounds)) return color
  const { h, s, l } = hexToHsl(from)
  let lo = 0
  let hi = l
  let best = '#000000'
  /* 18 steps of a 0–1 lightness is under a thousandth: finer than 8-bit channels can show. */
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2
    const candidate = hslToHex({ h, s, l: mid })
    if (passes(candidate, grounds)) {
      best = candidate
      lo = mid
    } else {
      hi = mid
    }
  }
  return best
}

/**
 * The surfaces of the page that is showing, when it is a light one, and '' when it is not: all
 * that an ink depends on besides the colour, as one string, so that two pages can be compared.
 */
export function lightGrounds(): string {
  if (typeof document === 'undefined') return ''
  const css = getComputedStyle(document.documentElement)
  const token = (name: string) => css.getPropertyValue(name).trim()
  if (!isLight(token('--bg'))) return ''
  return SURFACES.map(token)
    .filter((g) => parseHex(g))
    .join(' ')
}

/* ⚠️ KEPT, BECAUSE THE SEARCH IS THE DEAR PART AND THE FEED'S TABLE ASKS ONCE A CELL. Measured on
   1 Jan 2027 with 720 filled days: opening the filter back to everybody took 99ms against 38 on the
   dark page, which does not search. A page has a few colours and one set of grounds, so this stays
   small; the limit is for somebody dragging the palette picker, where every step is a new ground. */
const kept = new Map<string, string>()

/**
 * The colour to paint a person's name (or any other letters in their colour) on this page.
 *
 * Dark page: the stored colour, unchanged. Light page: darkened, hue kept, until 4.5:1.
 */
export function personInk(color: string): string {
  const grounds = lightGrounds()
  const fill = grounds && solid(color)
  if (!fill) return color
  const key = `${fill} ${grounds}`
  let ink = kept.get(key)
  if (!ink) {
    const plain = grounds.split(' ')
    /* the Feed's table writes a day's points on a 13% wash of the same colour (`p.color + '22'`),
       so that wash, over each surface, is a ground too */
    ink = inkOn(fill, [...plain, ...plain.map((g) => over(fill, 0x22 / 255, g)!)])
    if (kept.size >= 200) kept.clear()
    kept.set(key, ink)
  }
  return ink
}
