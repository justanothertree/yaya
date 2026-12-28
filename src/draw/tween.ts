/**
 * The in-between pictures of a morph: one drawing's strokes turning into another's.
 *
 * ⚠️ STROKES, NOT PIXELS, and that is the whole reason this is worth having in Paint. A picture is
 * already stored as lines with points on them (see strokes.ts), so the picture halfway between two
 * frames can be MADE rather than faded — each line slides towards the line it becomes, and the
 * in-between is a real drawing the renderer paints like any other. A cross-fade of two images is
 * the fallback for the strokes that cannot be matched, never the method.
 *
 * ⚠️ PURE, so it can be asked a question without a browser. Nothing here touches a canvas; the
 * room paints what this returns with paintDrawing, the same painter every other picture uses.
 *
 * ⚠️ AND IT NEVER CHANGES THE DRAWING. A morph reads the frames you drew and makes new strokes for
 * the pictures between them; the frames themselves are handed back untouched at t = 0 and t = 1.
 * Writing the in-betweens INTO the drawing is one press, Bake to frames, and one file: morphBake.ts.
 */
import { isFreehand, type Drawing, type Stroke, type Tool } from './strokes'

/** How the keys follow each other: back to the first, there and back, or once through. */
export type MorphMode = 'loop' | 'pingpong' | 'once'

/** One picture of a morph: between key `from` and key `to`, `t` of the way. */
export type MorphStep = { from: number; to: number; t: number }

/** Fewest and most pictures made between two keys. */
export const BETWEEN_MIN = 1
export const BETWEEN_MAX = 24
/** Frames a second a morph may play at. */
export const MORPH_FPS_MIN = 2
export const MORPH_FPS_MAX = 30

/**
 * The most pictures one morph may have.
 *
 * ⚠️ A BOUND ON THE COUNT, AND IT KEEPS THE GIF'S LONGEST HOLD SAFE: a hold folded from identical
 * pictures can be at most 120 × 50 hundredths (two frames a second), 6,000, far inside the 16-bit
 * delay a GIF can carry. Without a cap, ten keys in a ping-pong with twenty-four in-betweens each
 * is 450 pictures. ⚠️ IT IS NOT THE MEMORY BOUND — that depends on the paper's height, and
 * MORPH_GIF_BYTES in export.ts is the one that asks. (This said "about 50MB at worst", which held
 * only for paper twice as wide as it is tall; a review measured 175MB on Phone 9:16.)
 */
export const MORPH_MOST = 120

/** How many pictures a morph of `keys` keys with `between` in-betweens each would have. */
export function pictureCount(keys: number, between: number, mode: MorphMode): number {
  const k = Math.floor(keys)
  if (!(k >= 1)) return 0
  if (k === 1) return 1
  const per = Math.max(0, Math.floor(between)) + 1
  if (mode === 'loop') return k * per
  if (mode === 'pingpong') return 2 * (k - 1) * per
  return (k - 1) * per + 1
}

/**
 * The most in-betweens each pair of keys can have while the whole morph stays within MORPH_MOST.
 *
 * ⚠️ THE SLIDER'S TOP, NOT A REFUSAL AT THE END. Letting somebody choose twenty-four and then
 * telling them at export time that it is too many is a control that lies about its own range.
 * Never below BETWEEN_MIN, so many keys still get one picture between each pair — which can go
 * over the cap, and morphSteps is still answered honestly; the export says how many it will make.
 */
export function betweenCap(keys: number, mode: MorphMode): number {
  let b = BETWEEN_MAX
  while (b > BETWEEN_MIN && pictureCount(keys, b, mode) > MORPH_MOST) b--
  return b
}

/**
 * Every picture of a morph, in the order it plays.
 *
 * ⚠️ NO PICTURE IS SHOWN TWICE IN A ROW, and that is the arithmetic each mode is shaped around.
 * A loop's last in-between leads back into key 0 rather than ending on it, because the loop starts
 * again ON key 0 — ending there as well would hold the first key for two frames every lap, which
 * reads as a stutter. A ping-pong turns round on the last key and stops one short of the first for
 * the same reason. "Once" ends on its last key, because there is no next lap to lead into.
 *
 * So with K keys and B in-betweens each:
 *   once      (K − 1)(B + 1) + 1
 *   loop      K(B + 1)
 *   pingpong  2(K − 1)(B + 1)
 */
export function morphSteps(keys: number, between: number, mode: MorphMode): MorphStep[] {
  const k = Math.floor(keys)
  if (!(k >= 1)) return []
  if (k === 1) return [{ from: 0, to: 0, t: 0 }]
  const b = Math.max(0, Math.floor(between))
  const out: MorphStep[] = []
  const run = (from: number, to: number) => {
    for (let j = 0; j <= b; j++) out.push({ from, to, t: j / (b + 1) })
  }
  for (let i = 0; i + 1 < k; i++) run(i, i + 1)
  if (mode === 'loop') {
    run(k - 1, 0)
    return out
  }
  const last: MorphStep = { from: k - 1, to: k - 1, t: 0 }
  if (mode === 'once') return [...out, last]
  /* ⚠️ the way back is the way there read backwards, not the reverse pairs re-tweened, so the
     same picture is shown at the same place in both directions */
  const there = [...out, last]
  const back = there.slice(1, -1).reverse()
  return [...there, ...back]
}

/**
 * How long each picture is held in a GIF, in hundredths of a second.
 *
 * ⚠️ CARRIED, NOT ROUNDED ONE BY ONE. GIF delays are whole centiseconds and 12 fps is 8⅓ of them:
 * rounding every frame to 8 plays a twelve-frame morph in 0.96s instead of one second, and the
 * drift grows with the length. Rounding the RUNNING total instead keeps every frame within half a
 * centisecond of where it belongs and the whole loop exactly as long as the speed says.
 *
 * ⚠️ AND NEVER UNDER TWO, because browsers treat a delay of 0 or 1 as "unspecified" and play it at
 * ten — a GIF asked for at 60 fps comes out at 10. MORPH_FPS_MAX keeps every delay at least 3.
 */
export function gifDelays(count: number, fps: number): number[] {
  const f = Math.max(MORPH_FPS_MIN, Math.min(MORPH_FPS_MAX, fps))
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    const d = Math.round(((i + 1) * 100) / f) - Math.round((i * 100) / f)
    out.push(Math.max(2, d))
  }
  return out
}

/** Slow at both ends, so a key reads as a pose being reached rather than a corner turned. */
export const ease = (t: number) => t * t * (3 - 2 * t)

/**
 * Tools whose points are a PATH — a line you could walk along — rather than corners, a centre or
 * a baseline. Only paths can be resampled, so only paths can turn into each other point for point.
 *
 * ⚠️ A STRAIGHT LINE IS A PATH TOO. It is two points of a polyline, painted by the same branch as
 * the brush, so a line can bend into a brush stroke as naturally as one brush stroke into another.
 */
const isPath = (t: Tool) =>
  isFreehand(t) || t === 'line' || t === 'comet' || t === 'ember' || t === 'vine'

/**
 * Tools that look the same drawn either way round, so a path may be walked backwards to meet its
 * partner without the last in-between and the key disagreeing.
 *
 * ⚠️ NOT EVERY PATH. A rainbow's hue follows distance travelled, an echo trails behind the
 * gesture's own direction, fur lies the way the hand went and a comet's tail points backwards —
 * all four would flip at the very last frame, when the key is drawn the way it was really drawn.
 */
const turnable = (s: Stroke) =>
  (s.t === 'brush' ||
    s.t === 'eraser' ||
    s.t === 'marker' ||
    s.t === 'pencil' ||
    s.t === 'neon' ||
    s.t === 'line') &&
  !(s.e ?? 0) &&
  s.c !== 'rainbow'

/**
 * Pairs each stroke of one key with the stroke it becomes in the next.
 *
 * ⚠️ BY LAYER, THEN BY THE ORDER THEY WERE DRAWN. That is a rule a person can follow on purpose —
 * "draw the head first both times" — where matching by nearness would guess, and guess differently
 * as soon as two lines cross. A stroke left over on either side has no partner and fades instead.
 */
export function pairStrokes(a: Stroke[], b: Stroke[]): Array<[Stroke | null, Stroke | null]> {
  const byLayer = (list: Stroke[]) => {
    const m = new Map<number, Stroke[]>()
    for (const s of list) {
      const l = s.l ?? 0
      const had = m.get(l)
      if (had) had.push(s)
      else m.set(l, [s])
    }
    return m
  }
  const la = byLayer(a)
  const lb = byLayer(b)
  const layers = [...new Set([...la.keys(), ...lb.keys()])].sort((x, y) => x - y)
  const out: Array<[Stroke | null, Stroke | null]> = []
  for (const l of layers) {
    const xs = la.get(l) ?? []
    const ys = lb.get(l) ?? []
    for (let i = 0; i < Math.max(xs.length, ys.length); i++)
      out.push([xs[i] ?? null, ys[i] ?? null])
  }
  return out
}

/** The points of a path spaced evenly along it, `n` of them. */
export function resample(p: number[], n: number): number[] {
  const count = Math.floor(p.length / 2)
  const want = Math.max(2, Math.floor(n))
  if (count === 0) return []
  if (count === 1) {
    const out: number[] = []
    for (let i = 0; i < want; i++) out.push(p[0], p[1])
    return out
  }
  const lens = [0]
  for (let i = 1; i < count; i++)
    lens.push(lens[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]))
  const total = lens[count - 1]
  const out: number[] = []
  if (total <= 0) {
    for (let i = 0; i < want; i++) out.push(p[0], p[1])
    return out
  }
  let seg = 1
  for (let i = 0; i < want; i++) {
    const at = (i / (want - 1)) * total
    while (seg < count - 1 && lens[seg] < at) seg++
    const span = lens[seg] - lens[seg - 1]
    const u = span > 0 ? (at - lens[seg - 1]) / span : 0
    out.push(
      p[seg * 2 - 2] + (p[seg * 2] - p[seg * 2 - 2]) * u,
      p[seg * 2 - 1] + (p[seg * 2 + 1] - p[seg * 2 - 1]) * u,
    )
  }
  return out
}

/** The first `u` of a path by length — a line half drawn. */
function trim(p: number[], u: number): number[] {
  if (u >= 1 || p.length <= 2) return p
  const n = Math.max(2, Math.ceil((p.length / 2) * Math.max(0, u)))
  return p.slice(0, n * 2)
}

const hex = (c: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c)
  if (!m) return null
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1]
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

/**
 * The colour `t` of the way from one to the other.
 *
 * ⚠️ ONLY BETWEEN TWO PLAIN COLOURS. The rainbow and "none" are not colours that have a midpoint,
 * and asking the canvas to parse every css syntax would make this impure for the sake of a case
 * nobody draws — so anything that is not hex changes over at halfway.
 */
export function mixColour(a: string, b: string, t: number): string {
  if (a === b) return a
  const x = hex(a)
  const y = hex(b)
  if (!x || !y) return t < 0.5 ? a : b
  const ch = (i: number) =>
    Math.round(x[i] + (y[i] - x[i]) * t)
      .toString(16)
      .padStart(2, '0')
  return `#${ch(0)}${ch(1)}${ch(2)}`
}

const lerp = (x: number, y: number, t: number) => x + (y - x) * t

/** Strokes too faint to see are not painted at all. */
const FAINT = 0.004

/** The point list both paths are resampled to: enough to keep a corner, never unbounded. */
const pathPoints = (a: Stroke, b: Stroke) =>
  Math.max(2, Math.min(512, 2 * Math.max(a.p.length / 2, b.p.length / 2)))

/**
 * Whether two strokes can share one shape on the way between them.
 *
 * ⚠️ A PATH ONLY EVER MEETS A PATH. A straight line and a box are both two points, and lining
 * them up by count would turn a line's ends into a box's corners — two numbers that happen to be
 * the same length and mean different things. Every other shape is matched by its point count,
 * which is also what keeps a fill to fills: its points are a seed, or a seed and the box it may
 * cover — one point or three, a count no shape tool has.
 */
function sameShape(a: Stroke, b: Stroke): boolean {
  if (isPath(a.t) && isPath(b.t)) return true
  if (isPath(a.t) || isPath(b.t)) return false
  return a.p.length === b.p.length
}

/** Whether two strokes LOOK alike apart from where they are, so one can simply become the other. */
function sameLook(a: Stroke, b: Stroke): boolean {
  return (
    a.t === b.t &&
    (a.k ?? 0) === (b.k ?? 0) &&
    (a.x ?? '') === (b.x ?? '') &&
    (a.c === b.c || (hex(a.c) !== null && hex(b.c) !== null))
  )
}

/** One stroke fading out as `t` goes 0 → 1, a path drawing itself back in as it goes. */
function going(s: Stroke, t: number): Stroke | null {
  const a = s.a * (1 - t)
  if (a < FAINT) return null
  return { ...s, a, p: isPath(s.t) ? trim(s.p, 1 - t) : s.p }
}

/** One stroke arriving as `t` goes 0 → 1. */
function coming(s: Stroke, t: number): Stroke | null {
  const a = s.a * t
  if (a < FAINT) return null
  return { ...s, a, p: isPath(s.t) ? trim(s.p, t) : s.p }
}

/**
 * The strokes of the picture `t` of the way from key `a` to key `b`.
 *
 * ⚠️ t = 0 IS `a` AND t = 1 IS `b`, EXACTLY — the very stroke objects, not rebuilt copies. A key
 * is a frame somebody drew, and a resampled copy of it is a slightly smoother drawing than the one
 * they made; showing that instead would make every key in the morph a little unlike itself.
 */
export function tweenStrokes(a: Stroke[], b: Stroke[], t: number): Stroke[] {
  if (t <= 0) return a
  if (t >= 1) return b
  return tweenRanked(a, b, t).map(([s]) => s)
}

/** An in-between stroke, and the drawn stroke whose place in the drawing it takes. */
export type Ranked = [stroke: Stroke, from: Stroke]

function tweenRanked(a: Stroke[], b: Stroke[], t: number): Ranked[] {
  if (t <= 0) return a.map((s) => [s, s])
  if (t >= 1) return b.map((s) => [s, s])
  const out: Ranked[] = []
  const push = (s: Stroke | null, from: Stroke) => {
    if (s) out.push([s, from])
  }
  for (const [x, y] of pairStrokes(a, b)) {
    if (x && !y) push(going(x, t), x)
    else if (!x && y) push(coming(y, t), y)
    else if (x && y) {
      /* the drawing's own order is a's until halfway and b's after, as the stroke itself is */
      const from = t < 0.5 ? x : y
      if (!sameShape(x, y)) {
        /* nothing in common to move along: the classic dissolve, each where it was drawn */
        push(x.a * (1 - t) >= FAINT ? { ...x, a: x.a * (1 - t) } : null, x)
        push(y.a * t >= FAINT ? { ...y, a: y.a * t } : null, y)
        continue
      }
      let p: number[]
      if (isPath(x.t)) {
        /* ⚠️ POINT FOR POINT WHEN THE COUNTS AGREE — a stroke moved, turned or scaled keeps every
           vertex and every texture seed that hangs off a point's index, and one that did not move
           at all comes out exactly as drawn. Resampled, a carried stroke lost its corners (a V's
           tip sat 12% of the paper low on every in-between) and a spray doubled its dots, so it
           flickered between keys that agreed about it exactly. Only paths of different lengths
           are resampled — a spray to the longer count, never double it, because it paints dots
           per point and twice the points is twice as dark. */
        const nx = x.p.length / 2
        const ny = y.p.length / 2
        const n =
          nx === ny
            ? nx
            : x.t === 'spray' || y.t === 'spray'
              ? Math.max(2, nx, ny)
              : pathPoints(x, y)
        const px = nx === n ? x.p : resample(x.p, n)
        let py = ny === n ? y.p : resample(y.p, n)
        if (turnable(x) && turnable(y)) {
          const end = px.length - 2
          const d = (i: number, q: number[], j: number) =>
            Math.hypot(px[i] - q[j], px[i + 1] - q[j + 1])
          const straight = d(0, py, 0) + d(end, py, end)
          const turned = d(0, py, end) + d(end, py, 0)
          if (turned < straight) {
            const r: number[] = []
            for (let i = py.length - 2; i >= 0; i -= 2) r.push(py[i], py[i + 1])
            py = r
          }
        }
        p = px.map((v, i) => lerp(v, py[i], t))
      } else {
        p = x.p.map((v, i) => lerp(v, y.p[i], t))
      }
      const w = lerp(x.w, y.w, t)
      const e = Math.round(lerp(x.e ?? 0, y.e ?? 0, t))
      if (sameLook(x, y)) {
        const s: Stroke = { ...x, p, w, a: lerp(x.a, y.a, t), c: mixColour(x.c, y.c, t) }
        if (e) s.e = e
        else delete s.e
        out.push([s, from])
        continue
      }
      /* the same shape in two different looks — a box becoming a circle, a brush becoming a
         pencil, words changing — so both ride the shared shape and swap over as it travels */
      push(x.a * (1 - t) >= FAINT ? { ...x, p, w, a: x.a * (1 - t) } : null, x)
      push(y.a * t >= FAINT ? { ...y, p, w, a: y.a * t } : null, y)
    }
  }
  return out
}

/** The keys of a drawing: each animation frame's own strokes, in the order the frames play. */
export type MorphKeys = {
  /** strokes on every frame — the background a morph happens in front of */
  still: Stroke[]
  /** one list per key, in order */
  keys: Stroke[][]
  /**
   * Where each stroke sits in the drawing, so a picture stacks them as the room does. Absent for
   * the examples, which are written still-first and so need nothing else.
   */
  order?: ReadonlyMap<Stroke, number>
}

/**
 * A drawing's frames as morph keys.
 *
 * ⚠️ THE FRAMES THE ANIMATION PLAYS, NOT EVERY FRAME. A frame named as a pose (Drawing.poses) is
 * taken out of the loop for a creature to wear when it is hurt; it is not a step in the walk, and
 * tweening into it would put a death pose in the middle of the morph. `frames` is that list.
 */
export function keysOf(d: Drawing, frames: number[]): MorphKeys {
  const still = d.strokes.filter((s) => s.f === undefined)
  const keys = frames.map((f) => d.strokes.filter((s) => s.f === f))
  return { still, keys, order: new Map(d.strokes.map((s, i) => [s, i])) }
}

/**
 * What moves in one picture: its strokes, each with the drawn stroke whose place it takes.
 *
 * ⚠️ THE PREVIEW AND THE BAKE BOTH ASK THIS, so a baked frame is the picture you were watching.
 * Two copies of "ease it, unless both ends are the same frame" is one of them forgetting the ease.
 */
export function stepPicture(a: Stroke[], b: Stroke[], step: MorphStep, eased: boolean): Ranked[] {
  if (step.from === step.to) return a.map((s) => [s, s])
  return tweenRanked(a, b, eased ? ease(step.t) : step.t)
}

/**
 * The drawing to paint for one picture of a morph.
 *
 * ⚠️ A FLAT DRAWING, with no frame on any stroke, so paintDrawing paints all of it.
 *
 * ⚠️ AND STACKED IN THE DRAWING'S OWN ORDER, which is what the room paints on any frame: every
 * stroke for that frame, frameless or not, in the order it was drawn. This used to put the still
 * strokes first, which is only the same when the background was drawn first — a bush drawn after
 * the frames, over a character, went behind it, and a frameless eraser drawn after the frames
 * stopped rubbing anything out, so the morph's keys disagreed with the frames they were.
 */
export function morphPicture(
  base: Pick<Drawing, 'ratio' | 'bg' | 'name'>,
  m: MorphKeys,
  step: MorphStep,
  eased: boolean,
): Drawing {
  const a = m.keys[step.from] ?? []
  const b = m.keys[step.to] ?? []
  const moving = stepPicture(a, b, step, eased)
  const flat = (s: Stroke): Stroke => {
    if (s.f === undefined) return s
    const c = { ...s }
    delete c.f
    return c
  }
  /* without an order (the examples) the still strokes rank first and everything keeps its place */
  const all = [
    ...m.still.map((s, i) => ({ s, r: m.order?.get(s) ?? -1, i })),
    ...moving.map(([s, from], i) => ({
      s: flat(s),
      r: m.order?.get(from) ?? 0,
      i: m.still.length + i,
    })),
  ]
  all.sort((p, q) => p.r - q.r || p.i - q.i)
  return {
    v: 1,
    name: base.name,
    ratio: base.ratio,
    bg: base.bg,
    strokes: all.map((x) => x.s),
  }
}
