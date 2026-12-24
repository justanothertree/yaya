/**
 * Animated profile backdrops.
 *
 * One canvas, one requestAnimationFrame loop, no DOM per particle. Everything below is a plain
 * simulation stepped by a delta and drawn with 2D primitives — no library, and nothing retained
 * between frames except the particle arrays themselves.
 *
 * ⚠️ THE BUDGET IS THE FEATURE. A backdrop that makes someone's laptop fan spin is worse than no
 * backdrop, and a phone is not a small desktop. The rules every effect here holds to:
 *
 *   - particle count scales with AREA and is capped hard, lower on coarse pointers
 *   - devicePixelRatio is capped at 2; past that you are painting four times the pixels for a
 *     difference nobody can see on a backdrop that is deliberately soft
 *   - the loop does not run when the tab is hidden or the canvas is scrolled out of view
 *   - pointer interaction is desktop-only, because there is no hovering cursor on a phone —
 *     that is a fact about the device rather than a feature being withheld
 *   - under reduced motion the canvas is never created at all, not merely paused
 *
 * Colours come from the live palette, so a backdrop belongs to whoever's theme it is drawn in
 * rather than being a fixed picture pasted behind them.
 */

import { amount, effectScale } from '../ui/effectAmount'
import { audioBackdrop } from './audioBackdrop'

export type BackdropId =
  | 'none'
  | 'glow'
  | 'waves'
  | 'bubbles'
  | 'flames'
  | 'leaves'
  | 'garden'
  | 'birds'
  | 'galaxy'
  | 'sheep'
  | 'audio'
  | 'stars'
  | 'rain'
  | 'grid'
  | 'mesh'
  | 'ripples'
  | 'aurora'
  | 'snow'
  | 'bokeh'
  | 'rays'
  | 'confetti'
  | 'orbits'
  | 'fog'

export const BACKDROPS: Array<[BackdropId, string, string]> = [
  ['none', '∅', 'None'],
  /**
   * The ambient glow, which predates the rest and used to be its own on/off switch.
   *
   * ⚠️ It belongs in this list, not beside it. It is a background effect — the same slot, the
   * same question — and having one of them be a toggle while the others were a picker meant
   * "background" had two controls that could disagree: glow on AND waves on was reachable, and
   * meant two animated layers nobody asked for. One list, one answer, and None is in it.
   */
  ['glow', '🌫', 'Glow'],
  /* whatever is playing, drawn behind everything — see audioBackdrop.ts. It IS the Visualiser,
     so it wears the Visualiser's 🌈 rather than the level slider Windows 10 draws as a box. */
  ['audio', '🌈', 'Audio'],
  ['stars', '✦', 'Stars'],
  ['rain', '🌧', 'Rain'],
  ['grid', '▦', 'Grid'],
  ['mesh', '⬡', 'Mesh'],
  ['ripples', '◉', 'Ripples'],
  ['aurora', '🌌', 'Aurora'],
  ['snow', '❄', 'Snow'],
  ['bokeh', '⚪', 'Bokeh'],
  ['rays', '☀', 'Rays'],
  ['confetti', '🎉', 'Confetti'],
  ['orbits', '🪐', 'Orbits'],
  ['fog', '☁', 'Fog'],
  ['waves', '🌊', 'Waves'],
  ['bubbles', '🫧', 'Bubbles'],
  ['flames', '🔥', 'Flames'],
  ['leaves', '🍃', 'Leaves'],
  ['garden', '🌼', 'Garden'],
  ['birds', '🐦', 'Birds'],
  ['galaxy', '🌠', 'Galaxy'],
  ['sheep', '🐑', 'Sheep'],
]

export const BACKDROP_IDS = BACKDROPS.map(([id]) => id)

export function isBackdropId(v: unknown): v is BackdropId {
  return typeof v === 'string' && (BACKDROP_IDS as string[]).includes(v)
}

export type Paint = {
  /** their accent, their second accent, and their text colour, as rgb triples */
  accent: [number, number, number]
  accent2: [number, number, number]
  /**
   * The five-stop flair ramp, shared with the click effects and the trails.
   *
   * ⚠️ Empty on a theme that predates it, which is why every read below falls back to the
   * accent pair rather than assuming a length.
   */
  ramp?: Array<[number, number, number]>
  ink: [number, number, number]
}

type Ctx = {
  ctx: CanvasRenderingContext2D
  w: number
  h: number
  /** seconds since the effect started */
  t: number
  /** seconds since the previous frame, clamped so a backgrounded tab cannot teleport anything */
  dt: number
  paint: Paint
  /** pointer in canvas coordinates, or null on a device without one */
  px: number | null
  py: number | null
}

export type Effect = {
  /** (re)build whatever the effect keeps, for a canvas of this size */
  init(w: number, h: number, coarse: boolean): void
  step(c: Ctx): void
}

const rgba = ([r, g, b]: [number, number, number], a: number) => `rgba(${r},${g},${b},${a})`

/**
 * A colour from the flair ramp at 0–1.
 *
 * ⚠️ Falls back to blending the accent pair when a theme has no ramp, which is exactly what
 * these effects did before it existed — so an old theme looks unchanged rather than broken.
 * Same idea as the visualiser's hue(), kept separate because backdrops speak in rgb triples
 * while that one returns css strings.
 */
function ramped(paint: Paint, t: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, t))
  const r = paint.ramp
  if (r && r.length >= 2) {
    const pos = k * (r.length - 1)
    const i = Math.min(r.length - 2, Math.floor(pos))
    const f = pos - i
    return [
      Math.round(r[i][0] + (r[i + 1][0] - r[i][0]) * f),
      Math.round(r[i][1] + (r[i + 1][1] - r[i][1]) * f),
      Math.round(r[i][2] + (r[i + 1][2] - r[i][2]) * f),
    ]
  }
  return [
    Math.round(paint.accent[0] + (paint.accent2[0] - paint.accent[0]) * k),
    Math.round(paint.accent[1] + (paint.accent2[1] - paint.accent[1]) * k),
    Math.round(paint.accent[2] + (paint.accent2[2] - paint.accent[2]) * k),
  ]
}

/**
 * Size and speed, read per frame rather than captured at init.
 *
 * ⚠️ Per frame on purpose. A backdrop runs continuously, so a slider moved while it is on screen
 * has to change what you are already watching — capturing the value in init() would mean the
 * dial only took effect when the canvas happened to be rebuilt, which is a resize or a mode
 * change. Reading two numbers a frame costs nothing next to the drawing.
 */
const sizeScale = () => effectScale('background', 'size')
const speedScale = () => effectScale('background', 'speed')

/**
 * How many particles a canvas of this size gets.
 *
 * Per 100k px² rather than a flat number: the same count that looks sparse on a desktop page is a
 * swarm in a 400px canvas window, and the cost of a particle is the same either way.
 */
function count(w: number, h: number, per100k: number, cap: number, coarse: boolean) {
  // ⚠️ the dial multiplies the DESIRED count, before the floor — applied after, a subtle setting
  // on a phone would land under the floor and quietly become an off switch
  const n = amount('background', ((w * h) / 100000) * per100k)
  /**
   * ⚠️ AND THE CAP MOVES WITH IT, or the dial does nothing where it matters most. On a
   * 1200x800 page the area-based count already sits at the cap, so "Lots" was clamped straight
   * back to "Normal" — measured at 15,480 draws against 16,200, a difference nobody could see.
   * The cap is still a cap: doubled at most, and the coarse-pointer ceiling still applies.
   */
  const dialled = Math.min(cap * 2, amount('background', cap))
  return Math.max(6, Math.min(coarse ? Math.round(dialled * 0.45) : dialled, n))
}

/**
 * Waves — bands of water seen from above, rolling up the canvas.
 *
 * Drawn as a handful of sine curves rather than particles: a wave is a continuous thing, and
 * approximating one with hundreds of dots costs more and looks like sand. Each band is a filled
 * path, so the whole effect is a few dozen lineTo calls per frame regardless of canvas size.
 */
function waves(): Effect {
  let bands: Array<{ y: number; amp: number; len: number; speed: number; alpha: number }> = []
  return {
    init(w, h) {
      const n = amount('background', w < 520 ? 4 : 6)
      bands = Array.from({ length: n }, (_, i) => ({
        y: h * (0.35 + (i / n) * 0.75),
        amp: 6 + i * 3,
        len: 220 + i * 90,
        speed: 14 + i * 7,
        alpha: 0.05 + i * 0.022,
      }))
    },
    step({ ctx, w, h, t, paint, px }) {
      // the pointer leans the whole set, so moving across the page pushes the water
      const lean = px == null ? 0 : (px / w - 0.5) * 26
      for (const [bi, b] of bands.entries()) {
        ctx.beginPath()
        ctx.moveTo(0, h)
        for (let x = 0; x <= w; x += 12) {
          const y =
            b.y -
            t * b.speed * 0.35 * speedScale() +
            Math.sin((x + t * b.speed * 6 * speedScale()) / b.len) * b.amp * sizeScale() +
            lean * 0.4
          ctx.lineTo(x, ((y % (h + 120)) + h + 120) % (h + 120))
        }
        ctx.lineTo(w, h)
        ctx.closePath()
        ctx.fillStyle = rgba(ramped(paint, bi / Math.max(1, bands.length - 1)), b.alpha)
        ctx.fill()
      }
    },
  }
}

/** Bubbles — drifting up, wobbling, popping at the top. The pointer pushes them aside. */
function bubbles(): Effect {
  let ps: Array<{ x: number; y: number; r: number; v: number; phase: number }> = []
  let W = 0
  let H = 0
  return {
    init(w, h, coarse) {
      W = w
      H = h
      ps = Array.from({ length: count(w, h, 9, 90, coarse) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 2 + Math.random() * 7,
        v: 8 + Math.random() * 22,
        phase: Math.random() * Math.PI * 2,
      }))
    },
    step({ ctx, w, h, t, dt, paint, px, py }) {
      for (const p of ps) {
        p.y -= p.v * dt * speedScale()
        const wobble = Math.sin(t * 1.6 + p.phase) * 8
        let x = p.x + wobble
        if (p.y < -p.r) {
          p.y = h + p.r
          p.x = Math.random() * w
        }
        if (px != null && py != null) {
          const dx = x - px
          const dy = p.y - py
          const d2 = dx * dx + dy * dy
          if (d2 < 90 * 90 && d2 > 1) {
            const push = (1 - Math.sqrt(d2) / 90) * 14
            x += (dx / Math.sqrt(d2)) * push
          }
        }
        ctx.beginPath()
        ctx.arc(x, p.y, p.r * sizeScale(), 0, Math.PI * 2)
        ctx.strokeStyle = rgba(paint.accent, 0.28)
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.fillStyle = rgba(paint.accent, 0.07)
        ctx.fill()
      }
      void W
      void H
    },
  }
}

/**
 * Flames — embers rising from the bottom edge, cooling as they climb.
 *
 * The colour shifts from accent to accent-2 over each ember's life rather than being fixed, which
 * is what reads as heat: a flame that is one colour all the way up is a stream of dots.
 */
function flames(): Effect {
  let ps: Array<{ x: number; y: number; v: number; r: number; life: number; max: number }> = []
  const spawn = (p: (typeof ps)[number], w: number, h: number) => {
    p.x = Math.random() * w
    p.y = h + Math.random() * 20
    p.v = 26 + Math.random() * 46
    p.r = 2 + Math.random() * 6
    p.max = 1.6 + Math.random() * 1.8
    p.life = 0
  }
  return {
    init(w, h, coarse) {
      ps = Array.from({ length: count(w, h, 11, 110, coarse) }, () => {
        const p = { x: 0, y: 0, v: 0, r: 0, life: 0, max: 1 }
        spawn(p, w, h)
        p.life = Math.random() * p.max
        return p
      })
    },
    step({ ctx, w, h, t, dt, paint, px }) {
      const draft = px == null ? 0 : (px / w - 0.5) * 30
      for (const p of ps) {
        p.life += dt * speedScale()
        if (p.life > p.max) spawn(p, w, h)
        p.y -= p.v * dt * speedScale()
        const k = p.life / p.max
        const x = p.x + Math.sin(t * 2.2 + p.y * 0.02) * 6 + draft * k
        const col = ramped(paint, k)
        ctx.beginPath()
        ctx.arc(x, p.y, p.r * (1 - k * 0.6) * sizeScale(), 0, Math.PI * 2)
        ctx.fillStyle = rgba(col, 0.32 * (1 - k))
        ctx.fill()
      }
    },
  }
}

/** Leaves — falling, spinning, drifting sideways. The pointer stirs them as it passes. */
function leaves(): Effect {
  let ps: Array<{ x: number; y: number; v: number; r: number; spin: number; a: number }> = []
  return {
    init(w, h, coarse) {
      ps = Array.from({ length: count(w, h, 7, 70, coarse) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        v: 14 + Math.random() * 26,
        r: 4 + Math.random() * 6,
        spin: (Math.random() - 0.5) * 2.4,
        a: Math.random() * Math.PI * 2,
      }))
    },
    step({ ctx, w, h, t, dt, paint, px, py }) {
      for (const p of ps) {
        p.y += p.v * dt * speedScale()
        p.a += p.spin * dt * speedScale()
        let x = p.x + Math.sin(t * 0.9 + p.y * 0.015) * 18
        if (p.y > h + p.r) {
          p.y = -p.r
          p.x = Math.random() * w
        }
        if (px != null && py != null) {
          const dx = x - px
          const dy = p.y - py
          const d2 = dx * dx + dy * dy
          if (d2 < 100 * 100 && d2 > 1) {
            const d = Math.sqrt(d2)
            x += (dx / d) * (1 - d / 100) * 20
            p.a += (1 - d / 100) * dt * 4
          }
        }
        ctx.save()
        ctx.translate(x, p.y)
        ctx.rotate(p.a)
        ctx.beginPath()
        // a leaf is two arcs meeting at a point — cheaper than a path and reads at 8px
        ctx.ellipse(0, 0, p.r * sizeScale(), p.r * 0.45 * sizeScale(), 0, 0, Math.PI * 2)
        ctx.fillStyle = rgba(ramped(paint, Math.min(1, (p.r - 4) / 8)), 0.3)
        ctx.fill()
        ctx.restore()
      }
    },
  }
}

/**
 * Which backdrop is on screen right now, allowing for a profile temporarily taking it over.
 *
 * Same shape as the click flair's scope override, and for the same reason: viewing someone's
 * page in their look should show THEIR background, and the alternative — running a second canvas
 * scoped to the profile while yours keeps going behind it — is two simulations painting at once
 * for one visible result. The override swaps what the single site-wide layer draws, and clears
 * when you leave.
 */
let override: BackdropId | null = null
const OVERRIDE_EVENT = 'yaya:backdrop'

export function setBackdropOverride(id: BackdropId | null) {
  if (override === id) return
  override = id
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OVERRIDE_EVENT))
}

export function backdropOverride(): BackdropId | null {
  return override
}

export function onBackdropOverrideChange(fn: () => void): () => void {
  window.addEventListener(OVERRIDE_EVENT, fn)
  return () => window.removeEventListener(OVERRIDE_EVENT, fn)
}

/**
 * Stars — a slow field with a slower drift, and a twinkle that is not random.
 *
 * ⚠️ each star's brightness is a SINE of its own phase, not Math.random() per frame. Random
 * flicker reads as noise or a broken screen; a slow cycle reads as air moving in front of
 * something steady. It also costs one sin() rather than a new random number, and this is the
 * cheapest effect here — no wrapping, no collisions, just points.
 */
function stars(): Effect {
  let ps: Array<{ x: number; y: number; r: number; phase: number; rate: number; tone: number }> = []
  return {
    init(w, h, coarse) {
      ps = Array.from({ length: count(w, h, 14, 140, coarse) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.6 + Math.random() * 1.7,
        phase: Math.random() * Math.PI * 2,
        rate: 0.4 + Math.random() * 1.1,
        tone: Math.random(),
      }))
    },
    step({ ctx, w, h, t, paint, px, py }) {
      for (const s of ps) {
        /* a whole-field drift, so it reads as sky rather than as a static image */
        const x = (((s.x + t * 4 * speedScale()) % w) + w) % w
        const y = (((s.y + t * 1.5 * speedScale()) % h) + h) % h
        let a = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(t * s.rate + s.phase))
        /* the pointer brightens what is near it, which is the only interaction a star can have */
        if (px != null && py != null) {
          const d = Math.hypot(x - px, y - py)
          if (d < 90) a = Math.min(1, a + (1 - d / 90) * 0.5)
        }
        ctx.beginPath()
        ctx.arc(x, y, s.r * sizeScale(), 0, Math.PI * 2)
        ctx.fillStyle = rgba(ramped(paint, s.tone), a)
        ctx.fill()
      }
    },
  }
}

/**
 * Rain — streaks falling on a slant, with the pointer bending them as it passes.
 *
 * ⚠️ drawn as LINES, not as long thin rectangles. A rectangle needs a transform per drop to
 * lean it; a line takes the slant for free in its two endpoints, so the whole effect is two
 * numbers per drop and no save/restore anywhere in the loop.
 */
function rain(): Effect {
  let ps: Array<{ x: number; y: number; len: number; v: number; tone: number }> = []
  let W = 0
  let H = 0
  const SLANT = 0.22
  return {
    init(w, h, coarse) {
      W = w
      H = h
      ps = Array.from({ length: count(w, h, 11, 110, coarse) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        len: 8 + Math.random() * 16,
        v: 160 + Math.random() * 220,
        tone: Math.random(),
      }))
    },
    step({ ctx, w, h, dt, paint, px, py }) {
      W = w
      H = h
      ctx.lineCap = 'round'
      for (const d of ps) {
        d.y += d.v * dt * speedScale()
        d.x += d.v * dt * SLANT * speedScale()
        if (d.y - d.len > H) {
          d.y = -d.len
          d.x = Math.random() * W
        }
        if (d.x > W + 20) d.x -= W + 40
        /* a drop passing the pointer is nudged aside, so the cursor parts the rain */
        let bend = 0
        if (px != null && py != null) {
          const dx = d.x - px
          const dy = d.y - py
          const dd = Math.hypot(dx, dy)
          if (dd < 110) bend = (dx / (dd || 1)) * (1 - dd / 110) * 14
        }
        const len = d.len * sizeScale()
        ctx.beginPath()
        ctx.moveTo(d.x + bend, d.y)
        ctx.lineTo(d.x + bend - len * SLANT, d.y - len)
        ctx.strokeStyle = rgba(ramped(paint, d.tone), 0.1 + d.tone * 0.16)
        ctx.lineWidth = 1 + d.tone
        ctx.stroke()
      }
    },
  }
}

/**
 * Grid — a floor receding to a horizon, scrolling toward you.
 *
 * ⚠️ the only backdrop here with no particles at all. It is a dozen strokes a frame however
 * big the canvas is, which makes it the one to reach for on a weak machine — and it looks least
 * like the others precisely because it has structure instead of scatter.
 *
 * The rows are spaced by a SQUARE of their depth, which is what puts the horizon where the eye
 * expects it; evenly spaced lines read as a ladder lying flat rather than a floor going away.
 */
function grid(): Effect {
  const ROWS = 16
  const COLS = 14
  return {
    init() {
      /* nothing to keep: every line is derived from t and the canvas size */
    },
    step({ ctx, w, h, t, paint, px }) {
      const horizon = h * 0.42
      /* the pointer slides the vanishing point, so the floor turns as you move across it */
      const vanish = px == null ? w / 2 : w / 2 + (px / w - 0.5) * w * 0.25
      const scroll = (t * 0.25 * speedScale()) % 1

      ctx.lineWidth = 1
      for (let i = 0; i < ROWS; i++) {
        const k = (i + scroll) / ROWS
        const y = horizon + (h - horizon) * k * k
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.strokeStyle = rgba(ramped(paint, k), 0.05 + k * 0.16)
        ctx.stroke()
      }
      for (let i = 0; i <= COLS; i++) {
        const f = i / COLS
        ctx.beginPath()
        ctx.moveTo(vanish, horizon)
        ctx.lineTo(f * w * 2 - w * 0.5, h)
        ctx.strokeStyle = rgba(ramped(paint, f), 0.07)
        ctx.stroke()
      }
    },
  }
}

/**
 * Mesh — points that drift, with a line drawn between any two that come close.
 *
 * ⚠️ the pair loop is O(n²), so the COUNT is what keeps this affordable, not the drawing.
 * It is capped far lower than the particle effects here for that reason alone — at 90 points
 * that is 4000 distance checks a frame, and doubling the points would quadruple them. The check
 * is squared distance, because a square root per pair buys nothing when the question is only
 * "closer than this".
 */
function mesh(): Effect {
  let ps: Array<{ x: number; y: number; vx: number; vy: number; tone: number }> = []
  let W = 0
  let H = 0
  return {
    init(w, h, coarse) {
      W = w
      H = h
      ps = Array.from({ length: count(w, h, 5, 60, coarse) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 16,
        vy: (Math.random() - 0.5) * 16,
        tone: Math.random(),
      }))
    },
    step({ ctx, w, h, dt, paint, px, py }) {
      W = w
      H = h
      for (const p of ps) {
        p.x += p.vx * dt * speedScale()
        p.y += p.vy * dt * speedScale()
        if (p.x < 0) p.x += W
        if (p.x > W) p.x -= W
        if (p.y < 0) p.y += H
        if (p.y > H) p.y -= H
      }
      const near = Math.min(W, H) * 0.16
      const near2 = near * near
      ctx.lineWidth = 1
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          const dx = ps[i].x - ps[j].x
          const dy = ps[i].y - ps[j].y
          const d2 = dx * dx + dy * dy
          if (d2 > near2) continue
          ctx.beginPath()
          ctx.moveTo(ps[i].x, ps[i].y)
          ctx.lineTo(ps[j].x, ps[j].y)
          ctx.strokeStyle = rgba(ramped(paint, ps[i].tone), (1 - d2 / near2) * 0.14)
          ctx.stroke()
        }
      }
      for (const p of ps) {
        /* a point near the pointer swells, so the web has something to answer a hand with */
        let r = 1.4
        if (px != null && py != null) {
          const d = Math.hypot(p.x - px, p.y - py)
          if (d < 120) r += (1 - d / 120) * 2.4
        }
        ctx.beginPath()
        ctx.arc(p.x, p.y, r * sizeScale(), 0, Math.PI * 2)
        ctx.fillStyle = rgba(ramped(paint, p.tone), 0.4)
        ctx.fill()
      }
    },
  }
}

/**
 * Ripples — rings that start somewhere at random and spread until they fade.
 *
 * ⚠️ a FIXED pool, reused, rather than pushing new rings and filtering dead ones. A backdrop
 * runs for as long as the page is open, and an effect that allocates every second is the one that
 * shows up in a memory graph an hour later. A dead ring here is simply one that gets a new centre.
 */
function ripples(): Effect {
  let rs: Array<{ x: number; y: number; age: number; life: number; tone: number }> = []
  let W = 0
  let H = 0
  const reseed = (r: { x: number; y: number; age: number; life: number; tone: number }) => {
    r.x = Math.random() * W
    r.y = Math.random() * H
    r.age = 0
    r.life = 2.4 + Math.random() * 2.6
    r.tone = Math.random()
  }
  return {
    init(w, h, coarse) {
      W = w
      H = h
      rs = Array.from({ length: count(w, h, 2, 14, coarse) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        age: Math.random() * 3,
        life: 2.4 + Math.random() * 2.6,
        tone: Math.random(),
      }))
    },
    step({ ctx, w, h, dt, paint, px, py }) {
      W = w
      H = h
      const max = Math.min(w, h) * 0.5
      for (const r of rs) {
        r.age += dt * speedScale()
        if (r.age > r.life) reseed(r)
        const k = r.age / r.life
        ctx.beginPath()
        ctx.arc(r.x, r.y, Math.max(1, k * max * sizeScale()), 0, Math.PI * 2)
        ctx.strokeStyle = rgba(ramped(paint, r.tone), (1 - k) * 0.16)
        ctx.lineWidth = 1 + (1 - k) * 2
        ctx.stroke()
      }
      /* pressing a pointer into it starts one where the cursor is, rather than at random */
      if (px != null && py != null) {
        const oldest = rs.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b), rs[0])
        if (oldest && oldest.age / oldest.life > 0.94) {
          reseed(oldest)
          oldest.x = px
          oldest.y = py
        }
      }
    },
  }
}

/**
 * Aurora — vertical curtains that lean and breathe.
 *
 * ⚠️ vertical, where Waves is horizontal, and that is the whole distinction. Both are a few
 * sine-driven filled paths; turning them ninety degrees changes what they are, because the eye
 * reads horizontal bands as water and vertical ones as light hanging. Each curtain is one path
 * with a gradient down it, so the count stays in single figures however wide the canvas gets.
 */
function aurora(): Effect {
  let curtains: Array<{
    x: number
    w: number
    amp: number
    rate: number
    phase: number
    tone: number
  }> = []
  return {
    init(w) {
      const n = amount('background', w < 520 ? 3 : 5)
      curtains = Array.from({ length: n }, (_, i) => ({
        x: (w * (i + 0.5)) / n,
        w: w / n / (1.4 + Math.random()),
        amp: 24 + Math.random() * 40,
        rate: 0.12 + Math.random() * 0.22,
        phase: Math.random() * Math.PI * 2,
        tone: i / Math.max(1, n - 1),
      }))
    },
    step({ ctx, w, h, t, paint, px }) {
      const lean = px == null ? 0 : (px / w - 0.5) * 60
      for (const c of curtains) {
        const sway = Math.sin(t * c.rate + c.phase) * c.amp * sizeScale() + lean
        const g = ctx.createLinearGradient(0, 0, 0, h)
        g.addColorStop(0, rgba(ramped(paint, c.tone), 0))
        g.addColorStop(0.45, rgba(ramped(paint, c.tone), 0.13))
        g.addColorStop(1, rgba(ramped(paint, (c.tone + 0.3) % 1), 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.moveTo(c.x + sway - c.w / 2, 0)
        for (let y = 0; y <= h; y += 40) {
          const k = y / h
          ctx.lineTo(c.x + sway * (1 - k * 0.6) - c.w / 2 + Math.sin(k * 3 + t * c.rate) * 18, y)
        }
        for (let y = h; y >= 0; y -= 40) {
          const k = y / h
          ctx.lineTo(c.x + sway * (1 - k * 0.6) + c.w / 2 + Math.sin(k * 3 + t * c.rate) * 18, y)
        }
        ctx.closePath()
        ctx.fill()
      }
    },
  }
}

/**
 * Snow — flakes that fall and sway.
 *
 * ⚠️ the sway is a SINE of each flake's own phase, not a random walk. A random horizontal
 * nudge per frame produces jitter, which reads as a bad video rather than as air; a slow
 * oscillation with its own period per flake is what makes a field of them look like weather.
 * Rain falls straight and fast for contrast — same idea, opposite handling.
 */
function snow(): Effect {
  let ps: Array<{
    x: number
    y: number
    r: number
    v: number
    phase: number
    rate: number
    amp: number
    tone: number
  }> = []
  let W = 0
  let H = 0
  return {
    init(w, h, coarse) {
      W = w
      H = h
      ps = Array.from({ length: count(w, h, 10, 110, coarse) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 1 + Math.random() * 2.6,
        v: 14 + Math.random() * 26,
        phase: Math.random() * Math.PI * 2,
        rate: 0.4 + Math.random() * 0.7,
        amp: 6 + Math.random() * 18,
        tone: Math.random(),
      }))
    },
    step({ ctx, w, h, dt, t, paint, px }) {
      W = w
      H = h
      const wind = px == null ? 0 : (px / w - 0.5) * 26
      for (const f of ps) {
        f.y += f.v * dt * speedScale()
        if (f.y - f.r > H) {
          f.y = -f.r
          f.x = Math.random() * W
        }
        const x = f.x + Math.sin(t * f.rate + f.phase) * f.amp + wind
        ctx.beginPath()
        ctx.arc(((x % W) + W) % W, f.y, f.r * sizeScale(), 0, Math.PI * 2)
        ctx.fillStyle = rgba(ramped(paint, f.tone), 0.16 + f.tone * 0.24)
        ctx.fill()
      }
    },
  }
}

/**
 * Bokeh — big, soft, out-of-focus circles drifting past.
 *
 * ⚠️ FEW and LARGE, where Stars is many and tiny — and that is the whole difference, since
 * both are drifting circles. A dozen discs the size of a thumbnail read as depth of field; a
 * hundred small ones read as a starfield however soft you make them. Each is a radial gradient
 * rather than a flat fill, because a hard-edged circle at that size looks like a bug.
 */
function bokeh(): Effect {
  let ps: Array<{
    x: number
    y: number
    r: number
    vx: number
    vy: number
    tone: number
    a: number
  }> = []
  let W = 0
  let H = 0
  return {
    init(w, h, coarse) {
      W = w
      H = h
      const n = Math.max(4, Math.min(coarse ? 8 : 16, Math.round((w * h) / 90000)))
      ps = Array.from({ length: amount('background', n) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.min(w, h) * (0.05 + Math.random() * 0.11),
        vx: (Math.random() - 0.5) * 10,
        vy: (Math.random() - 0.5) * 8,
        tone: Math.random(),
        a: 0.05 + Math.random() * 0.09,
      }))
    },
    step({ ctx, w, h, dt, paint, px, py }) {
      W = w
      H = h
      for (const b of ps) {
        b.x += b.vx * dt * speedScale()
        b.y += b.vy * dt * speedScale()
        if (b.x < -b.r) b.x = W + b.r
        if (b.x > W + b.r) b.x = -b.r
        if (b.y < -b.r) b.y = H + b.r
        if (b.y > H + b.r) b.y = -b.r
        let a = b.a
        /* one near the pointer comes into focus a little, which is the only thing bokeh can do */
        if (px != null && py != null) {
          const d = Math.hypot(b.x - px, b.y - py)
          if (d < b.r * 2) a += (1 - d / (b.r * 2)) * 0.07
        }
        const r = Math.max(1, b.r * sizeScale())
        const g = ctx.createRadialGradient(b.x, b.y, r * 0.2, b.x, b.y, r)
        g.addColorStop(0, rgba(ramped(paint, b.tone), a))
        g.addColorStop(0.72, rgba(ramped(paint, b.tone), a * 0.6))
        g.addColorStop(1, rgba(ramped(paint, b.tone), 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(b.x, b.y, r, 0, Math.PI * 2)
        ctx.fill()
      }
    },
  }
}

/**
 * Rays — light from one corner, sweeping slowly.
 *
 * ⚠️ it ROTATES, which nothing else here does. Waves roll, particles drift, Grid scrolls —
 * all of it is translation. Turning around a point is a motion the eye reads completely
 * differently, and it is why this looks like a source of light rather than a pattern moving past.
 * A handful of long triangles, so the cost does not change with the canvas.
 */
function rays(): Effect {
  let beams: Array<{ a: number; w: number; rate: number; tone: number }> = []
  return {
    init(w, h, coarse) {
      const n = coarse ? 5 : 8
      beams = Array.from({ length: amount('background', n) }, (_, i) => ({
        a: (i / n) * Math.PI * 0.9,
        w: 0.05 + Math.random() * 0.12,
        rate: 0.03 + Math.random() * 0.05,
        tone: i / Math.max(1, n - 1),
      }))
      void w
      void h
    },
    step({ ctx, w, h, t, paint, px, py }) {
      /* the light comes from the pointer when there is one, and from the top-left when there is not */
      const ox = px ?? w * 0.12
      const oy = py ?? h * 0.08
      const far = Math.hypot(w, h) * 1.2
      for (const b of beams) {
        const a = b.a + t * b.rate * speedScale()
        const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(a) * far, oy + Math.sin(a) * far)
        g.addColorStop(0, rgba(ramped(paint, b.tone), 0.1))
        g.addColorStop(1, rgba(ramped(paint, b.tone), 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.moveTo(ox, oy)
        ctx.lineTo(ox + Math.cos(a - b.w) * far, oy + Math.sin(a - b.w) * far)
        ctx.lineTo(ox + Math.cos(a + b.w) * far, oy + Math.sin(a + b.w) * far)
        ctx.closePath()
        ctx.fill()
      }
    },
  }
}

/**
 * Confetti — oblongs that fall and tumble.
 *
 * ⚠️ it TURNS, which is what separates it from Snow and Rain. All three fall; a flake
 * drifts flat and a drop has no orientation at all, but a piece of paper spins about its own
 * middle, and that is the only cue needed to tell the three apart at a glance.
 */
function confetti(): Effect {
  let ps: Array<{
    x: number
    y: number
    w: number
    h: number
    v: number
    spin: number
    a: number
    tone: number
  }> = []
  let W = 0
  let H = 0
  return {
    init(w, h, coarse) {
      W = w
      H = h
      ps = Array.from({ length: count(w, h, 8, 90, coarse) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        w: 3 + Math.random() * 4,
        h: 6 + Math.random() * 6,
        v: 30 + Math.random() * 50,
        spin: (Math.random() - 0.5) * 3,
        a: Math.random() * Math.PI * 2,
        tone: Math.random(),
      }))
    },
    step({ ctx, w, h, dt, paint, px }) {
      W = w
      H = h
      const wind = px == null ? 0 : (px / w - 0.5) * 30
      for (const c of ps) {
        c.y += c.v * dt * speedScale()
        c.a += c.spin * dt * speedScale()
        if (c.y - c.h > H) {
          c.y = -c.h
          c.x = Math.random() * W
        }
        ctx.save()
        ctx.translate((((c.x + wind) % W) + W) % W, c.y)
        ctx.rotate(c.a)
        /* scaleY by cos of its own angle: a flat oblong seen edge-on is a line, and that flicker
           is most of what makes tumbling paper read as paper */
        ctx.scale(1, Math.abs(Math.cos(c.a)) * 0.8 + 0.2)
        ctx.fillStyle = rgba(ramped(paint, c.tone), 0.2 + c.tone * 0.2)
        ctx.fillRect(
          (-c.w / 2) * sizeScale(),
          (-c.h / 2) * sizeScale(),
          c.w * sizeScale(),
          c.h * sizeScale(),
        )
        ctx.restore()
      }
    },
  }
}

/**
 * Garden — flowers that grow, open, and lean away as you walk past.
 *
 * ⚠️ They GROW rather than appear, which is the whole difference between a garden and a pattern
 * of dots. A flower is one scalar 0–1 and everything else is derived from it: petals spread, the
 * stem lengthens, the head brightens. No per-petal state at all.
 *
 * ⚠️ Rooted, and never repositioned — a flower that wanders is not a flower. When one finishes
 * its life it fades and a new bud starts elsewhere, which is two fields reset rather than a new
 * object allocated every few seconds.
 */
function garden(): Effect {
  type F = { x: number; base: number; g: number; rate: number; petals: number; tone: number }
  let fs: F[] = []
  const seed = (w: number, h: number): F => ({
    x: Math.random() * w,
    base: h - Math.random() * h * 0.12,
    g: Math.random() * 0.4,
    rate: 0.05 + Math.random() * 0.09,
    petals: 5 + Math.floor(Math.random() * 3),
    tone: Math.random(),
  })
  return {
    init(w, h, coarse) {
      fs = Array.from({ length: count(w, h, 5, 46, coarse) }, () => seed(w, h))
    },
    step({ ctx, w, h, dt, paint, px, py }) {
      for (const f of fs) {
        f.g += f.rate * dt * speedScale()
        if (f.g > 1.6) Object.assign(f, seed(w, h))
        const open = Math.max(0, Math.min(1, f.g))
        // past full bloom it fades instead of growing further
        const fade = f.g > 1 ? Math.max(0, 1 - (f.g - 1) / 0.6) : 1
        const stem = 18 + open * 46 * sizeScale()
        let x = f.x
        /* ⚠️ the HEAD leans and the base stays put. A rooted thing that slid sideways would read
           as a balloon on a string rather than something growing out of the ground. */
        if (px != null && py != null) {
          const dx = f.x - px
          const dy = f.base - stem - py
          const d2 = dx * dx + dy * dy
          if (d2 < 120 * 120 && d2 > 1) {
            const d = Math.sqrt(d2)
            x += (dx / d) * (1 - d / 120) * 22
          }
        }
        const hy = f.base - stem
        ctx.strokeStyle = rgba(ramped(paint, 0.35), 0.16 * fade)
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.moveTo(f.x, f.base)
        ctx.quadraticCurveTo((f.x + x) / 2, f.base - stem * 0.6, x, hy)
        ctx.stroke()
        const petal = (2.2 + open * 5.5) * sizeScale()
        ctx.fillStyle = rgba(ramped(paint, f.tone), 0.3 * fade * open)
        for (let i = 0; i < f.petals; i++) {
          const a = (i / f.petals) * Math.PI * 2 + f.g
          ctx.beginPath()
          ctx.ellipse(
            x + Math.cos(a) * petal,
            hy + Math.sin(a) * petal,
            petal * 0.7,
            petal * 0.5,
            a,
            0,
            Math.PI * 2,
          )
          ctx.fill()
        }
        ctx.beginPath()
        ctx.arc(x, hy, petal * 0.55, 0, Math.PI * 2)
        ctx.fillStyle = rgba(ramped(paint, 0.9), 0.4 * fade * open)
        ctx.fill()
      }
    },
  }
}

/**
 * Birds — a flock that actually flocks.
 *
 * ⚠️ Three rules and no leader: match your neighbours' heading, keep a little distance, drift
 * back toward the middle. That is the whole of it, and it is why the shape is never the same
 * twice. A scripted path would need a designer; this needs three lines and looks alive.
 *
 * ⚠️ Neighbours are SAMPLED, not searched. Every bird against every bird is O(n²) and this runs
 * behind the entire site — each steers off a fixed handful instead, which at this density is
 * indistinguishable and cheap enough to stop thinking about.
 */
function birds(): Effect {
  type B = { x: number; y: number; vx: number; vy: number; flap: number }
  let bs: B[] = []
  return {
    init(w, h, coarse) {
      bs = Array.from({ length: count(w, h, 4, 34, coarse) }, () => {
        const a = Math.random() * Math.PI * 2
        return {
          x: Math.random() * w,
          y: Math.random() * h * 0.7,
          vx: Math.cos(a) * 40,
          vy: Math.sin(a) * 12,
          flap: Math.random() * Math.PI * 2,
        }
      })
    },
    step({ ctx, w, h, dt, paint, px, py }) {
      const sp = speedScale()
      for (let i = 0; i < bs.length; i++) {
        const b = bs[i]
        let ax = 0
        let ay = 0
        for (let k = 1; k <= 3; k++) {
          const o = bs[(i + k * 3) % bs.length]
          const dx = o.x - b.x
          const dy = o.y - b.y
          const d2 = dx * dx + dy * dy
          if (d2 < 1) continue
          // match their heading, but back off when we are on top of each other
          ax += o.vx * 0.02 + (d2 < 900 ? -dx * 0.05 : dx * 0.002)
          ay += o.vy * 0.02 + (d2 < 900 ? -dy * 0.05 : dy * 0.002)
        }
        ax += (w / 2 - b.x) * 0.02
        ay += (h * 0.35 - b.y) * 0.02
        /* scattered by the pointer — a flock that ignored you would read as wallpaper */
        if (px != null && py != null) {
          const dx = b.x - px
          const dy = b.y - py
          const d2 = dx * dx + dy * dy
          if (d2 < 140 * 140 && d2 > 1) {
            const d = Math.sqrt(d2)
            ax += (dx / d) * (1 - d / 140) * 260
            ay += (dy / d) * (1 - d / 140) * 260
          }
        }
        b.vx += ax * dt
        b.vy += ay * dt
        const v = Math.hypot(b.vx, b.vy)
        if (v > 90) {
          b.vx = (b.vx / v) * 90
          b.vy = (b.vy / v) * 90
        }
        b.x += b.vx * dt * sp
        b.y += b.vy * dt * sp
        b.flap += dt * 9 * sp
        const wing = Math.sin(b.flap) * 0.8
        const r = 4 * sizeScale()
        ctx.save()
        ctx.translate(b.x, b.y)
        ctx.rotate(Math.atan2(b.vy, b.vx))
        ctx.strokeStyle = rgba(ramped(paint, 0.2 + (i % 5) / 8), 0.32)
        ctx.lineWidth = 1.5
        // two strokes from a shared point is the whole bird, and it still reads at four pixels
        ctx.beginPath()
        ctx.moveTo(-r, wing * r)
        ctx.lineTo(0, 0)
        ctx.lineTo(-r, -wing * r)
        ctx.stroke()
        ctx.restore()
      }
    },
  }
}

/**
 * Galaxy — a spiral, turning.
 *
 * ⚠️ Deliberately not `orbits`, which is rings round a common centre. A galaxy is an ARM: radius
 * and angle move together, so a star further out is also further round — and it turns
 * differentially, the inside lapping the outside, which is the reason real ones wind up.
 *
 * ⚠️ Positions computed from the clock rather than stepped, the same trick orbits uses. Nothing
 * to drift, no error to accumulate, and identical on a slow machine.
 */
function galaxy(): Effect {
  let st: Array<{ r: number; a0: number; arm: number; size: number; tone: number }> = []
  const ARMS = 2
  return {
    init(w, h, coarse) {
      const n = count(w, h, 12, coarse ? 90 : 190, coarse)
      st = Array.from({ length: n }, (_, i) => ({
        // ⚠️ pow(random, 0.6) rather than random: uniform in r would crowd the rim, because a
        // ring's area grows with its radius. This puts more of them near the core, as they are.
        r: Math.pow(Math.random(), 0.6),
        a0: Math.random() * 0.5,
        arm: i % ARMS,
        size: 0.6 + Math.random() * 1.7,
        tone: Math.random(),
      }))
    },
    step({ ctx, w, h, t, paint }) {
      const cx = w / 2
      const cy = h / 2
      const reach = Math.min(w, h) * 0.46
      const spin = t * 0.06 * speedScale()
      for (const s of st) {
        const a = s.a0 + (s.arm / ARMS) * Math.PI * 2 + s.r * 4.2 + spin / (0.35 + s.r)
        const x = cx + Math.cos(a) * s.r * reach
        // squashed on y, so it reads as a disc seen at an angle rather than a flat pinwheel
        const y = cy + Math.sin(a) * s.r * reach * 0.62
        ctx.beginPath()
        ctx.arc(x, y, s.size * sizeScale(), 0, Math.PI * 2)
        ctx.fillStyle = rgba(ramped(paint, s.tone), 0.5 * (1 - s.r * 0.75))
        ctx.fill()
      }
    },
  }
}

/**
 * Sheep — a field of them, wandering and stopping to graze.
 *
 * ⚠️ The stopping is the whole joke. Something moving at constant speed reads as a screensaver;
 * something that ambles a few steps, puts its head down, then thinks better of it reads as an
 * animal. One timer per sheep decides which of those it is doing, and that is the entire
 * behaviour.
 */
function sheep(): Effect {
  type S = { x: number; y: number; dir: number; till: number; grazing: boolean; size: number }
  let ss: S[] = []
  return {
    init(w, h, coarse) {
      ss = Array.from({ length: count(w, h, 2.5, 20, coarse) }, () => ({
        x: Math.random() * w,
        y: h * (0.45 + Math.random() * 0.5),
        dir: Math.random() < 0.5 ? -1 : 1,
        till: Math.random() * 4,
        grazing: Math.random() < 0.5,
        size: 7 + Math.random() * 5,
      }))
    },
    step({ ctx, w, dt, paint, px, py }) {
      const sp = speedScale()
      for (const s of ss) {
        s.till -= dt
        if (s.till <= 0) {
          s.grazing = !s.grazing
          s.till = s.grazing ? 2 + Math.random() * 5 : 1.5 + Math.random() * 4
          if (!s.grazing && Math.random() < 0.4) s.dir *= -1
        }
        /* a pointer coming near sends it trotting, and nothing grazes while it is running */
        let bolt = 0
        if (px != null && py != null) {
          const dx = s.x - px
          const dy = s.y - py
          const d2 = dx * dx + dy * dy
          if (d2 < 130 * 130) {
            bolt = 1 - Math.sqrt(d2) / 130
            s.dir = dx >= 0 ? 1 : -1
            s.grazing = false
            s.till = Math.max(s.till, 1.2)
          }
        }
        if (!s.grazing) s.x += s.dir * (13 + bolt * 90) * dt * sp
        if (s.x < -30) s.x = w + 30
        if (s.x > w + 30) s.x = -30
        const r = s.size * sizeScale()
        const head = s.grazing ? r * 0.5 : 0
        ctx.fillStyle = rgba(ramped(paint, 0.85), 0.26)
        // one ellipse plus three humps: the humps are what make the back read as fleece
        ctx.beginPath()
        ctx.ellipse(s.x, s.y, r, r * 0.72, 0, 0, Math.PI * 2)
        ctx.fill()
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath()
          ctx.arc(s.x + i * r * 0.55, s.y - r * 0.5, r * 0.42, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = rgba(ramped(paint, 0.15), 0.34)
        ctx.beginPath()
        ctx.ellipse(
          s.x + s.dir * r * 0.95,
          s.y - r * 0.25 + head,
          r * 0.36,
          r * 0.3,
          0,
          0,
          Math.PI * 2,
        )
        ctx.fill()
        ctx.strokeStyle = rgba(ramped(paint, 0.15), 0.28)
        ctx.lineWidth = 1.3
        for (let i = -1; i <= 1; i += 2) {
          ctx.beginPath()
          ctx.moveTo(s.x + i * r * 0.45, s.y + r * 0.55)
          ctx.lineTo(s.x + i * r * 0.45, s.y + r * 1.05)
          ctx.stroke()
        }
      }
    },
  }
}

/**
 * Orbits — dots going round a common centre at different radii and speeds.
 *
 * ⚠️ nothing here is stored except the ring each dot belongs to; its POSITION is computed
 * from the clock every frame. That makes this the only backdrop with no simulation state at all —
 * it cannot drift, cannot accumulate error, and looks identical on a slow machine and a fast one.
 * Inner rings run faster, which is the one detail that makes it read as orbits rather than as a
 * spinning wheel.
 */
function orbits(): Effect {
  let ds: Array<{ r: number; a0: number; rate: number; size: number; tone: number }> = []
  return {
    init(w, h, coarse) {
      const n = count(w, h, 4, coarse ? 22 : 40, coarse)
      ds = Array.from({ length: n }, (_, i) => {
        const ring = 0.12 + ((i * 7) % 10) / 12
        return {
          r: ring,
          a0: Math.random() * Math.PI * 2,
          rate: (0.5 - ring * 0.32) * (Math.random() < 0.5 ? 1 : -1),
          size: 1.2 + Math.random() * 2.2,
          tone: ring,
        }
      })
    },
    step({ ctx, w, h, t, paint, px, py }) {
      const cx = px ?? w / 2
      const cy = py ?? h / 2
      const R = Math.min(w, h) * 0.5
      for (const d of ds) {
        const a = d.a0 + t * d.rate * speedScale()
        const x = cx + Math.cos(a) * R * d.r
        const y = cy + Math.sin(a) * R * d.r
        ctx.beginPath()
        ctx.arc(x, y, d.size * sizeScale(), 0, Math.PI * 2)
        ctx.fillStyle = rgba(ramped(paint, d.tone), 0.18 + (1 - d.tone) * 0.22)
        ctx.fill()
      }
    },
  }
}

/**
 * Fog — broad soft bands drifting sideways.
 *
 * ⚠️ the quietest thing in this list and the cheapest after Grid: five gradients, no
 * particles, no state. It exists because every other backdrop draws OBJECTS, and sometimes the
 * right background is one with nothing in it to look at — Bokeh is the nearest neighbour and even
 * that has countable discs.
 */
function fog(): Effect {
  let bands: Array<{ y: number; h: number; rate: number; phase: number; tone: number }> = []
  return {
    init(w, h) {
      const n = amount('background', 5)
      bands = Array.from({ length: n }, (_, i) => ({
        y: (h * (i + 0.5)) / n,
        h: (h / n) * (1.6 + Math.random()),
        rate: 6 + Math.random() * 14,
        phase: Math.random() * 1000,
        tone: i / Math.max(1, n - 1),
      }))
      void w
    },
    step({ ctx, w, h, t, paint }) {
      for (const b of bands) {
        const drift = ((t * b.rate * speedScale() + b.phase) % (w * 2)) - w * 0.5
        const g = ctx.createLinearGradient(drift, 0, drift + w, 0)
        g.addColorStop(0, rgba(ramped(paint, b.tone), 0))
        g.addColorStop(0.5, rgba(ramped(paint, b.tone), 0.075))
        g.addColorStop(1, rgba(ramped(paint, b.tone), 0))
        ctx.fillStyle = g
        const bh = b.h * sizeScale()
        ctx.fillRect(0, b.y - bh / 2, w, bh)
        void h
      }
    },
  }
}

export function makeEffect(id: BackdropId): Effect | null {
  switch (id) {
    case 'waves':
      return waves()
    case 'bubbles':
      return bubbles()
    case 'flames':
      return flames()
    case 'leaves':
      return leaves()
    case 'audio':
      return audioBackdrop()
    case 'stars':
      return stars()
    case 'rain':
      return rain()
    case 'grid':
      return grid()
    case 'mesh':
      return mesh()
    case 'ripples':
      return ripples()
    case 'aurora':
      return aurora()
    case 'snow':
      return snow()
    case 'bokeh':
      return bokeh()
    case 'rays':
      return rays()
    case 'confetti':
      return confetti()
    case 'orbits':
      return orbits()
    case 'garden':
      return garden()
    case 'birds':
      return birds()
    case 'galaxy':
      return galaxy()
    case 'sheep':
      return sheep()
    case 'fog':
      return fog()
    default:
      return null
  }
}
