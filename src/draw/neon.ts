/**
 * The light round a Neon stroke: how many strokes to lay under its core, how wide and how strong.
 *
 * ⚠️ IT WAS ONE STROKE, AND ONE STROKE HAS AN EDGE. The halo was a single line three brushes wide
 * at 22 per cent, so its strength was the same everywhere and then fell to nothing inside one
 * antialiased pixel. On dark paper that reads as a gray capsule with a line in it, not as light —
 * reported in those words. Light falls off, so this lays several strokes of the same path, widest
 * and faintest first, whose strengths ADD UP to a curve that reaches nothing at the outer edge.
 *
 * ⚠️ STILL STROKES AND NOT A BLUR, for the reasons beside `case 'neon'` in strokes.ts: canvas
 * shadow blur is slow and is baked in at the size it was drawn, and strokes scale with the picture.
 *
 * Pure numbers, no canvas, so "does it have an edge" is a question a test can ask.
 */

/** one stroke of the glow: its width in pixels, and the `globalAlpha` it is laid with */
export type GlowPass = { w: number; a: number }

/** How wide the light is, in brush widths — what the old flat halo was, so nothing that crops or
 *  pads round a neon stroke has to learn a new size. */
export const NEON_REACH = 3
/** how wide the bright core is, in brush widths — the light starts from its edge */
export const NEON_CORE = 0.45
/** how strong the light would be at the very middle, before it falls away */
const STRENGTH = 0.75
/** the least one pass may be worth: under this it rounds away to nothing in an 8-bit canvas */
const LEAST = 1.5 / 255
/** how many of its own pixels the small picture gives the fade, from the core out to nothing */
const FADE = 16
/** the most pixels the small picture may be along either side, however far a mark was stretched */
const LARGEST = 1024

/**
 * The strokes to lay, widest first.
 *
 * @param base the brush width in pixels
 * @param alpha the stroke's own opacity
 */
export function neonGlow(base: number, alpha: number): GlowPass[] {
  const half = (base * NEON_REACH) / 2
  const core = (base * NEON_CORE) / 2
  const span = half - core
  /* a ring about every pixel and a half, which is finer than anybody can see a step in */
  const n = Math.min(32, Math.max(5, Math.ceil(span / 1.5)))
  const out: GlowPass[] = []
  /** how solid the rings laid so far already are, inside the ring being worked out */
  let laid = 0
  for (let i = 0; i < n; i++) {
    const outer = half - (span * i) / n
    /* the strength wanted in this ring, read half way across it: 0 at the outer edge, rising */
    const r = (half - (span * (i + 0.5)) / n) / half
    const want = STRENGTH * (1 - r) ** 2 * alpha
    /**
     * ⚠️ ONLY THE DIFFERENCE IS LAID. Every wider stroke already covers this ring, so laying the
     * full strength here as well would stack them towards solid — a stroke at 35 per cent came out
     * nearly as strong as one at a hundred. What is left to add is what these two make together:
     * 1 - (1 - laid)(1 - a) = want.
     */
    const a = 1 - (1 - want) / (1 - laid)
    /* ⚠️ A PASS TOO FAINT TO STORE IS CARRIED, NOT DROPPED. It rounds to nothing in the canvas, so
       laying it costs a stroke and shows nothing; `laid` stays where it was and the next ring lays
       the two together. The last one always goes down, or the light could stop short of the core. */
    if (a < LEAST && i < n - 1) continue
    out.push({ w: outer * 2, a })
    laid = want
  }
  return out
}

/** the small picture the light is laid in: where it goes on the page, and its size in pixels */
export type GlowPad = { x: number; y: number; q: number; w: number; h: number }

/**
 * Where to lay the light, and how small.
 *
 * ⚠️ THE LIGHT IS LAID ONCE, SMALL, AND STAMPED — because what a stroke costs is the stroke.
 * Measured on a 1548x1274 board: about 2 ms for each wide pass, the same for forty points as for a
 * thousand and for 8px as for 170. The old halo was one pass and this is up to thirty-two, so laid
 * straight onto the board a fat neon line went from 5 ms to 55 on every frame while it was being
 * drawn, and a twelve-fold mandala with five echoes to over a second, being laid seventy-two times.
 * A fade has no detail in it, so nothing is lost by drawing it in fewer pixels and letting the
 * canvas smooth it back up; the sharp white core is not part of this and is drawn at full size.
 *
 * ⚠️ ROUND THE MARK AND NOT ROUND THE PAGE. A mirrored or trailing copy turns and slides the whole
 * picture, so light that was off the edge for the first can be in the middle for the next.
 *
 * @param p the stroke's points, flat, as fractions of the page
 */
export function glowPad(p: number[], base: number, w: number, h: number): GlowPad {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let i = 0; i + 1 < p.length; i += 2) {
    x0 = Math.min(x0, p[i] * w)
    x1 = Math.max(x1, p[i] * w)
    y0 = Math.min(y0, p[i + 1] * h)
    y1 = Math.max(y1, p[i + 1] * h)
  }
  const reach = (base * NEON_REACH) / 2
  const wide = x1 - x0 + reach * 2
  const high = y1 - y0 + reach * 2
  const q = Math.max(1, (reach - (base * NEON_CORE) / 2) / FADE, Math.max(wide, high) / LARGEST)
  /* a clear pixel all round, or the smoothing would stop dead at the edge of the small picture */
  return {
    x: x0 - reach - q,
    y: y0 - reach - q,
    q,
    w: Math.ceil(wide / q) + 2,
    h: Math.ceil(high / q) + 2,
  }
}
