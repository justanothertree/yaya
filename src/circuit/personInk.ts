/**
 * A person's colour as ink, on the page it is being read on.
 *
 * ⚠️ THE STORED COLOUR IS A FILL, AND A FILL IS NOT AN INK. `circuit_people.color` was chosen
 * against the dark page, where every stored value clears 4.5:1 on black. The same eight
 * colours, painted as names on the light theme, measured 1.59–3.99 against white on 1 Jan
 * 2027 — yellow at 1.59 is close to unreadable, and 4.5:1 is the bar for body text. Dark
 * theme still passes, which is why this survived.
 *
 * The account keeps the colour it stored. Chips, bars, dots and borders keep the bright fill.
 * Only the letters move: same hue, darkened until they clear 4.5:1 on every light surface
 * those letters actually sit on, and no further.
 *
 * ⚠️ WHICH PAGE IT IS, IS ASKED OF `--bg`, NOT OF THE THEME'S NAME. A palette somebody made
 * has no name to go by (the same line `src/site/toyInk.ts` draws). A dark page, custom or
 * built-in, gets the stored colour back unchanged.
 */

const AA = 4.5
/** WCAG relative luminance above this is a light page — the cut `toyInk.isLight` uses. */
const LIGHT = 0.45

/** Light-theme surfaces names sit on, used when the document cannot be asked. */
const LIGHT_FALLBACK = ['#ffffff', '#f7fafc', '#f3f6fb', '#eef1f6', '#dce1ea'] as const

type Rgb = { r: number; g: number; b: number }

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

function parseHex(raw: string): Rgb | null {
  const s = raw.trim()
  if (!HEX.test(s)) return null
  const h = s.slice(1)
  const full =
    h.length === 3 || h.length === 4
      ? h
          .slice(0, 3)
          .split('')
          .map((c) => c + c)
          .join('')
      : h.slice(0, 6)
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  }
}

function toHex({ r, g, b }: Rgb): string {
  return (
    '#' +
    [r, g, b]
      .map((v) =>
        Math.max(0, Math.min(255, Math.round(v)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

function channel(v: number): number {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

function luminance({ r, g, b }: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** WCAG contrast ratio, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const ra = parseHex(a)
  const rb = parseHex(b)
  if (!ra || !rb) return 1
  const la = luminance(ra)
  const lb = luminance(rb)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const R = r / 255
  const G = g / 255
  const B = b / 255
  const max = Math.max(R, G, B)
  const min = Math.min(R, G, B)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === R) h = (G - B) / d + (G < B ? 6 : 0)
  else if (max === G) h = (B - R) / d + 2
  else h = (R - G) / d + 4
  return { h: h * 60, s, l }
}

function hue2rgb(p: number, q: number, t: number): number {
  let T = t
  if (T < 0) T += 1
  if (T > 1) T -= 1
  if (T < 1 / 6) return p + (q - p) * 6 * T
  if (T < 1 / 2) return q
  if (T < 2 / 3) return p + (q - p) * (2 / 3 - T) * 6
  return p
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  if (s === 0) {
    const v = Math.round(l * 255)
    return { r: v, g: v, b: v }
  }
  const H = (((h % 360) + 360) % 360) / 360
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return {
    r: Math.round(hue2rgb(p, q, H + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, H) * 255),
    b: Math.round(hue2rgb(p, q, H - 1 / 3) * 255),
  }
}

/** `fg` at `alpha` (0–1) painted over an opaque `bg`. */
export function over(fg: string, alpha: number, bg: string): string | null {
  const f = parseHex(fg)
  const b = parseHex(bg)
  if (!f || !b) return null
  const a = Math.max(0, Math.min(1, alpha))
  return toHex({
    r: f.r * a + b.r * (1 - a),
    g: f.g * a + b.g * (1 - a),
    b: f.b * a + b.b * (1 - a),
  })
}

function hueOf(hex: string): number | null {
  const rgb = parseHex(hex)
  if (!rgb) return null
  return rgbToHsl(rgb).h
}

export { hueOf }

function passes(ink: string, grounds: readonly string[]): boolean {
  return grounds.every((g) => contrastRatio(ink, g) >= AA)
}

/**
 * Darken `color` in HSL, keeping hue and saturation, until it clears 4.5:1 on every ground.
 * Returns the original when it already does.
 */
export function inkOn(color: string, grounds: readonly string[]): string {
  const rgb = parseHex(color)
  if (!rgb) return color
  const hex = toHex(rgb)
  const solid = grounds.filter((g) => parseHex(g))
  if (!solid.length) return hex
  if (passes(hex, solid)) return hex

  const { h, s, l } = rgbToHsl(rgb)
  let lo = 0
  let hi = l
  let best = toHex(hslToRgb(h, s, 0))
  /* 18 steps of a 0–1 lightness is under a thousandth: finer than 8-bit channels can show. */
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2
    const candidate = toHex(hslToRgb(h, s, mid))
    if (passes(candidate, solid)) {
      best = candidate
      lo = mid
    } else {
      hi = mid
    }
  }
  return best
}

function token(name: string): string {
  if (typeof document === 'undefined') return ''
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function asHex(value: string): string | null {
  const rgb = parseHex(value)
  return rgb ? toHex(rgb) : null
}

/** Grounds a name is read on, on the page that is showing now. */
export function pageGrounds(fill?: string): string[] {
  const bg = asHex(token('--bg'))
  const named = ['--bg', '--panel', '--card2', '--b1', '--b2']
    .map((n) => asHex(token(n)))
    .filter((g): g is string => !!g)
  const grounds = named.length ? named : bg ? [bg] : [...LIGHT_FALLBACK]
  if (fill && parseHex(fill)) {
    /* Feed's table paints the day's points in the person's colour on a 13% wash of the same
       colour (`p.color + '22'`). That wash is a ground too. */
    for (const g of [...grounds]) {
      const washed = over(fill, 0x22 / 255, g)
      if (washed) grounds.push(washed)
    }
  }
  return grounds
}

function pageIsLight(): boolean {
  const bg = asHex(token('--bg'))
  if (bg) return luminance(parseHex(bg)!) > LIGHT
  /* No document, or a theme that has not named --bg: the light fallbacks are the case that
     fails, so use those rather than leaving the stored colour as ink. */
  if (typeof document === 'undefined') return false
  return true
}

/**
 * The colour to paint a person's name (or any other letters in their colour) on this page.
 *
 * Dark page: the stored colour, unchanged. Light page: darkened, hue kept, until 4.5:1.
 */
export function personInk(color: string): string {
  if (!parseHex(color)) return color
  if (!pageIsLight()) return parseHex(color) ? toHex(parseHex(color)!) : color
  return inkOn(color, pageGrounds(color))
}
