import { frameCount, paintDrawing, type Drawing } from './strokes'

/**
 * The onion skin: the frames either side of the one you are drawing, showing faintly through it.
 *
 * ⚠️ ONE FLAT COLOUR FOR BEFORE AND ANOTHER FOR AFTER, NOT THE FRAMES' OWN COLOURS FADED. That is
 * what it used to do, with only the frames before — and two faded copies of a red character over a
 * red character are three red characters. Which of them you are drawing, and which way the arm is
 * going, are the two questions an onion skin is for. The words Before and After stand beside the
 * colours in the room, so nobody has to tell the two apart by colour alone.
 *
 * ⚠️ IT IS PAINTED ON A CANVAS OF ITS OWN, UNDER THE PAGE. It used to be painted into the page
 * itself, so the dropper picked colours up off a ghost and the bucket stopped at the edge of one.
 */

/** The most frames shown each way. More than this is a smudge. */
export const GHOST_MOST = 4

export type Ghost = { frame: number; side: 'before' | 'after'; alpha: number }

/** how strong the nearest one is, and what is left of it at each step further out */
const NEAREST = 0.8
const STEP = 0.6

/**
 * Which frames to show through, in the order to paint them.
 *
 * ⚠️ FARTHEST FIRST, so the nearest lands on top: it is the one you are drawing against.
 *
 * ⚠️ AND A FRAME THAT IS NOT THERE IS LEFT OUT, NEVER PULLED BACK TO ONE THAT IS. Two before the
 * first frame, held to the ends of the reel, is the first frame twice — so the frame you were on
 * would show through itself, and a blank page would look drawn on.
 */
export function ghostsOf(now: number, frames: number, before: number, after: number): Ghost[] {
  const out: Ghost[] = []
  for (let far = GHOST_MOST; far >= 1; far--) {
    const alpha = NEAREST * Math.pow(STEP, far - 1)
    if (far <= before && now - far >= 0 && now - far < frames)
      out.push({ frame: now - far, side: 'before', alpha })
    if (far <= after && now + far < frames) out.push({ frame: now + far, side: 'after', alpha })
  }
  return out
}

type Rgb = [number, number, number]

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i
const bytes = (hex: string): Rgb | null => {
  const m = HEX.exec(hex)
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null
}

/** How bright a colour is, 0 to 1, as WCAG counts it. */
const light = ([r, g, b]: Rgb): number => {
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

const contrast = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** ⚠️ Orange and blue, because they stay apart for the common kinds of colour blindness. */
const ON_LIGHT = { before: '#9a3412', after: '#1e40af' }
const ON_DARK = { before: '#fdba74', after: '#93c5fd' }

/**
 * The two colours for a sheet of paper this colour.
 *
 * ⚠️ WHICHEVER PAIR HAS THE STRONGER WEAK ONE, asked at the strength they are drawn at. Choosing by
 * whether the paper is "light" or "dark" gets the middle wrong, and a pair is only as good as the
 * half you cannot see. Middling papers are still the weak case: no two colours that read as orange
 * and blue stand out well against a mid grey.
 */
export function ghostTints(paper: string): { before: string; after: string } {
  const under = bytes(paper) ?? [255, 255, 255]
  const weaker = (pair: { before: string; after: string }) =>
    Math.min(
      ...[pair.before, pair.after].map((c) => {
        const over = bytes(c)!.map((v, i) => v * NEAREST + under[i] * (1 - NEAREST)) as Rgb
        return contrast(over, under)
      }),
    )
  return weaker(ON_LIGHT) >= weaker(ON_DARK) ? ON_LIGHT : ON_DARK
}

/**
 * A colour the browser has worked out, as #rrggbb — or white for one it did not.
 *
 * ⚠️ BECAUSE A PAGE WITH NO PAPER SITS ON THE BOARD, and the board's colour is mixed in CSS from
 * whatever theme somebody is wearing. A mixed colour computes to `color(srgb 0.12 0.13 0.15)`, not
 * to `rgb(…)`, and reading only the second kind sent every dark theme the colours meant for white
 * paper.
 */
export function paperOf(css: string): string {
  const said = /^(rgba?|color)\(\s*(?:srgb\s+)?([^)]+)\)$/.exec(css.trim())
  if (!said) return bytes(css) ? css : '#ffffff'
  const n = said[2]
    .split(/[\s,/]+/)
    .slice(0, 3)
    .map((v) => Number(v) * (said[1] === 'color' ? 255 : 1))
  if (n.length < 3 || n.some((v) => !Number.isFinite(v))) return '#ffffff'
  const hex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0')
  return `#${n.map(hex).join('')}`
}

/** One surface, kept between calls: a ghost each time you change frame is a canvas each time. */
let sheet: HTMLCanvasElement | null = null

/**
 * The frames either side of `now`, onto a context that holds nothing else.
 *
 * ⚠️ EACH GHOST IS DRAWN ON ITS OWN SURFACE, then coloured and faded in as a picture. Drawing
 * straight onto the canvas would be cheaper and wrong: the eraser takes away whatever is already
 * there, so something rubbed out in one ghost would cut a hole through the ghosts under it. A
 * finished image can only ever erase itself, which is what a frame is.
 *
 * ⚠️ THE STROKES ON EVERY FRAME ARE NEVER GHOSTED. They are on the page already, whichever frame
 * is up, and ghosting them would darken the background once for every step of the onion.
 */
export function paintGhosts(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  w: number,
  h: number,
  how: { now: number; before: number; after: number; hidden: number[]; paper: string },
): void {
  ctx.clearRect(0, 0, w, h)
  const ghosts = ghostsOf(how.now, frameCount(d), how.before, how.after)
  if (!ghosts.length) return
  const tint = ghostTints(how.paper)
  if (!sheet) sheet = document.createElement('canvas')
  /* ⚠️ as many pixels as the canvas it is going onto, not as many as the page measures: on a
     sharp screen those differ by two, and a ghost at half the size is a blurred ghost */
  const { width, height } = ctx.canvas
  if (sheet.width !== width || sheet.height !== height) {
    sheet.width = width
    sheet.height = height
  }
  const sc = sheet.getContext('2d')
  if (!sc) return
  for (const g of ghosts) {
    const strokes = d.strokes.filter((s) => s.f === g.frame)
    if (!strokes.length) continue
    sc.setTransform(ctx.getTransform())
    paintDrawing(sc, { ...d, strokes }, w, h, { frame: g.frame, hidden: how.hidden })
    sc.save()
    sc.globalCompositeOperation = 'source-in'
    sc.fillStyle = tint[g.side]
    sc.fillRect(0, 0, w, h)
    sc.restore()
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = g.alpha
    ctx.drawImage(sheet, 0, 0)
    ctx.restore()
  }
}
