/**
 * The colours a morph's drawings come in, and every colour between two of them. Pure, so
 * morphTint.test.ts can ask what the middle of two tints is without a canvas.
 *
 * ⚠️ A TINT IS sRGB, EACH CHANNEL 0 TO 1, exactly as the shader writes it and a canvas reads it:
 * the stage's canvas is not an sRGB format, so the numbers handed to the GPU are the encoded ones,
 * and a pad painting `tintCss(c)` paints the same colour the stage does.
 */

/** sRGB, each channel 0 to 1 */
export type Rgb = readonly [number, number, number]
type Lab = readonly [number, number, number]

/**
 * The swatches a keyframe's tint is chosen from, in whole bytes so a pad's CSS colour and the
 * stage's are the same number. ⚠️ EVERY ONE IS AT LEAST 4.5:1 AGAINST THE STAGE'S #05050d (WCAG's
 * ratio — the lowest, Coral, is 8.3:1), because a drawing has to be seen on that dark, on the pads
 * and the filmstrip alike, and anything dark enough to fail would be a drawing nobody can find.
 * Sky is the toy's ink from before tints: [0.55, 0.85, 1], to the nearest byte.
 */
export const PALETTE: readonly { name: string; rgb: readonly [number, number, number] }[] = [
  { name: 'Sky', rgb: [140, 217, 255] },
  { name: 'Coral', rgb: [255, 128, 112] },
  { name: 'Gold', rgb: [255, 204, 77] },
  { name: 'Mint', rgb: [102, 230, 168] },
  { name: 'Lilac', rgb: [196, 160, 255] },
  { name: 'Rose', rgb: [255, 138, 199] },
  { name: 'Lime', rgb: [184, 232, 92] },
  { name: 'Snow', rgb: [236, 236, 244] },
]

/** swatch i as a tint */
export const swatch = (i: number): Rgb => {
  const [r, g, b] = PALETTE[i].rgb
  return [r / 255, g / 255, b / 255]
}

/** the swatch a new keyframe gets: the one after the keyframe before it, round to the first */
export const nextSwatch = (i: number) => (i + 1) % PALETTE.length

/** a tint as CSS, to the nearest byte — what a 2D canvas paints with */
export const tintCss = (c: Rgb) =>
  `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`

/* --------------------------------------------------------------------------------- OKLab -- */

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toEncoded = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

/** a tint in OKLab (Björn Ottosson, 2020): L its lightness from 0 to 1, a and b its hue and
 *  colourfulness — a space where equal distances look about equally different */
export function oklab(c: Rgb): Lab {
  const [r, g, b] = [toLinear(c[0]), toLinear(c[1]), toLinear(c[2])]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/** and back, to LINEAR light and unclamped — which can fall outside 0..1 (see `mixTint`) */
export function oklabToLinear([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/**
 * The tint `t` of the way from `a` to `b`, on the straight line between them in OKLab — so the
 * middle of black and white is the grey that LOOKS halfway (about 99 of 255), and the middle of
 * two colours does not sag into mud the way an average of their bytes does.
 *
 * ⚠️ THE ENDS ARE RETURNED, NOT WORKED OUT, so a keyframe's frame is its tint to the last bit, and
 * a `t` past either end — Overshoot takes the shape 10% past — holds that end's colour: a colour
 * has no "past Gold" to go to.
 *
 * ⚠️ AND IT IS CLAMPED, BECAUSE A STRAIGHT LINE IN OKLab CAN LEAVE sRGB. OKLab is a curved view of
 * the cube of colours a screen can show, so the line between two corners of it can bulge outside.
 * Not only for extremes: within this palette, Coral → Gold passes about 1.4% beyond full red in
 * linear light near its middle, and Sky → Lilac and Gold → Rose a little (measured 22 Dec 2026).
 * Each channel is clipped to 0..1 in linear light before it is encoded — a shift of hue too small
 * to see at those distances, where letting it through would hand a canvas and the shader numbers
 * past 1 that each would clip its own way.
 */
export function mixTint(a: Rgb, b: Rgb, t: number): Rgb {
  if (!(t > 0)) return a
  if (t >= 1) return b
  /* one colour at both ends is that colour all the way, not one the round trip through OKLab
     leaves 1e-8 away (the matrices are each other's inverse only to about that) */
  if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) return a
  const p = oklab(a)
  const q = oklab(b)
  const lin = oklabToLinear([
    p[0] * (1 - t) + q[0] * t,
    p[1] * (1 - t) + q[1] * t,
    p[2] * (1 - t) + q[2] * t,
  ])
  return [toEncoded(clamp01(lin[0])), toEncoded(clamp01(lin[1])), toEncoded(clamp01(lin[2]))]
}
