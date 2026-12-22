import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import { touchOnly } from '../ui/pointerKind'
import { LabStage, type Phase } from './LabStage'
import {
  BRUSHES,
  EASINGS,
  MAX_STROKES,
  PRESETS,
  PRESET_RUNS,
  SEGMENT_FLOATS,
  frameAt,
  inkField,
  meltFrame,
  padPixel,
  padPoint,
  pairUp,
  type Brush,
  type Drawing,
  type Easing,
  type Pair,
  type Pt,
  type Stroke,
  type Style,
} from './morph'
import {
  FPS,
  FRAMES,
  advance,
  frameLabel,
  refit,
  scrubFrame,
  scrubValue,
  seek,
  settle,
  startClock,
  stepBy,
  tAt,
  type Clock,
  type Playback,
} from './morphClock'
import { createMorph, type MorphEngine } from './morphEngine'
import {
  addStroke,
  canUndo,
  clearPad,
  isFull,
  padLabel,
  padOf,
  penDown,
  penMove,
  penUp,
  setStrokes,
  swapPads,
  undo,
  type Pad,
  type Pens,
} from './morphPad'

type Props = {
  running: boolean
  setRunning: (r: boolean | ((r: boolean) => boolean)) => void
  onAdapter: (adapter: GPUAdapter, format: GPUTextureFormat) => void
}

type Side = 'a' | 'b'
type Pads = Record<Side, Pad>
const NAMES: Record<Side, string> = { a: 'Shape A', b: 'Shape B' }

/** the ink, on the stage and on every canvas here, so what is drawn is what morphs */
const INK = [0.55, 0.85, 1] as const
const INK_CSS = `rgb(${INK.map((v) => Math.round(v * 255)).join(' ')})`
/** the stage's own dark (lab.css), which the pads and the thumbnails share */
const DARK = '#05050d'

const START: Playback = { keys: 2, frames: FRAMES.start, fps: FPS.start, mode: 'loop' }
const OPENING = PRESET_RUNS[0]
/* the runs of two, until the pads can be more than two */
const PAIRS = PRESET_RUNS.filter((r) => r.shapes.length === 2)

/**
 * Where the playhead starts. ⚠️ A STILL MORPH OPENS HALFWAY: paused from the start — reduced
 * motion, or a room somebody paused — the stage shows one frame and nothing else, and frame one is
 * only drawing A. The middle frame is the one that shows what this toy does. Playing, it starts
 * at A, as a film does.
 */
function openingClock(running: boolean): Clock {
  const c = startClock()
  if (!running) seek(c, START, Math.floor((START.frames - 1) / 2))
  return c
}

/** Two drawings, and every frame of one becoming the other — on the GPU, one frame at a time. */
export function MorphDemo({ running, setRunning, onAdapter }: Props) {
  const [pads, setPads] = useState<Pads>(() => ({
    a: padOf(PRESETS[OPENING.shapes[0]]),
    b: padOf(PRESETS[OPENING.shapes[1]]),
  }))
  const [brush, setBrush] = useState<Brush>('Medium')
  const [style, setStyle] = useState<Style>('glide')
  const [easing, setEasing] = useState<Easing>('smooth')
  const [playback, setPlayback] = useState<Playback>(START)
  /* the playhead is changed in place by the loop (morphClock's Clock); `at` is its frame, for
     everything React draws */
  const [clock] = useState(() => openingClock(running))
  const [at, setAt] = useState(clock.frame)
  const [strip, setStrip] = useState(false)
  const [phase, setPhase] = useState<Phase>({ kind: 'starting' })
  /* said aloud after a step by hand; the slider says its own frame as it moves */
  const [said, setSaid] = useState('')
  const [note, setNote] = useState<string | null>(null)

  /* ⚠️ ONCE PER EDIT: resampling, pairing and the melt bulge are milliseconds, and a frame is
     only a mix of what this makes */
  const pair = useMemo(
    () => pairUp(pads.a.strokes, pads.b.strokes),
    [pads.a.strokes, pads.b.strokes],
  )
  const t = tAt(at, playback, easing).t

  const engine = useRef<MorphEngine | null>(null)
  /** the pair the engine was last handed, so a new frame does not upload the points again */
  const sent = useRef<Pair | null>(null)
  const now = useRef({ pair, t, style })
  now.current = { pair, t, style }
  const playbackRef = useRef(playback)
  playbackRef.current = playback
  const padsRef = useRef(pads)
  padsRef.current = pads

  const live = phase.kind === 'running'

  /**
   * The stage follows the drawings, the frame and the style; the engine draws only if one moved.
   *
   * ⚠️ ONLY WHILE THE STAGE IS RUNNING. This draws from React, outside LabStage's loop, and
   * LabStage keeps its "stop feeding a broken device" promise only in that loop — so when the
   * device reported an error, the veil went up and this went on submitting a frame every time the
   * playhead moved, twelve a second. When the error was the morph's own frame, each of those
   * raised it again: 36 submits and 72 errors in the three seconds after the veil (headless
   * Chromium, 22 Dec 2026). Nothing is lost by skipping: Try again builds a new engine from `now`.
   */
  useEffect(() => {
    const e = engine.current
    if (!e || !live) return
    if (sent.current !== pair) {
      e.setPairs([pair])
      sent.current = pair
    }
    e.show(0, t, style, INK)
    e.frame()
  }, [pair, t, style, live])

  /**
   * ⚠️ THE PLAYHEAD HAS A LOOP OF ITS OWN, NOT THE STAGE'S. LabStage's loop runs only once a GPU
   * is up, and the filmstrip, the slider and the frame count must play without one. It moves
   * nothing but the clock; a frame that did not change sets nothing and draws nothing.
   */
  useEffect(() => {
    if (!running) return
    let raf = 0
    let prev: number | null = null
    const tick = (ms: number) => {
      const dt = prev === null ? 0 : (ms - prev) / 1000
      prev = ms
      /* advance bounds a huge dt itself: a tab asleep for an hour moves less than one lap */
      if (advance(clock, playbackRef.current, dt)) setAt(clock.frame)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [running, clock])

  const label = frameLabel(at, playback.frames)

  /** a frame by hand: it pauses, because a person choosing a frame wants to look at it */
  const goTo = (k: number, announce: boolean) => {
    setRunning(false)
    seek(clock, playback, k)
    setAt(clock.frame)
    if (announce) setSaid(frameLabel(clock.frame, playback.frames))
  }
  const step = (delta: number) => {
    setRunning(false)
    stepBy(clock, playback, delta)
    setAt(clock.frame)
    setSaid(frameLabel(clock.frame, playback.frames))
  }
  /* stable, so the filmstrip's thumbnails are not handed a new function every frame */
  const pick = useCallback(
    (k: number) => {
      setRunning(false)
      seek(clock, playbackRef.current, k)
      setAt(clock.frame)
      setSaid(frameLabel(clock.frame, playbackRef.current.frames))
    },
    [clock, setRunning],
  )
  /** frames, speed or mode: the playhead keeps its place in the morph, not its number */
  const retime = (change: Partial<Playback>) => {
    const to = settle({ ...playback, ...change })
    refit(clock, playback, to)
    setPlayback(to)
    setAt(clock.frame)
  }
  const flipMode = () => retime({ mode: playback.mode === 'loop' ? 'pingpong' : 'loop' })

  const choosePair = (p: (typeof PRESET_RUNS)[number]) => {
    setPads(({ a, b }) => ({
      a: setStrokes(a, PRESETS[p.shapes[0]]),
      b: setStrokes(b, PRESETS[p.shapes[1]]),
    }))
    setNote(null)
    seek(clock, playback, 0)
    setAt(clock.frame)
    setRunning(true)
  }
  const swap = () => {
    setPads(({ a, b }) => {
      const [na, nb] = swapPads(a, b)
      return { a: na, b: nb }
    })
    setNote(null)
  }

  /* the pads' own changes, stable so a playing morph does not re-render them every frame */
  const edit = useMemo(() => {
    const full = (side: Side) =>
      setNote(
        `${NAMES[side]} is full — ${MAX_STROKES} strokes is as many as a morph can follow. Undo or Clear to draw more.`,
      )
    return {
      full,
      /** whether the stroke was taken: a pad that filled while it was being drawn refuses it */
      stroke: (side: Side, s: Stroke) => {
        if (isFull(padsRef.current[side])) {
          full(side)
          return false
        }
        setNote(null)
        setPads((p) => ({ ...p, [side]: addStroke(p[side], s) }))
        return true
      },
      undo: (side: Side) => {
        setNote(null)
        setPads((p) => ({ ...p, [side]: undo(p[side]) }))
      },
      clear: (side: Side) => {
        setNote(null)
        setPads((p) => ({ ...p, [side]: clearPad(p[side]) }))
      },
    }
  }, [])

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target !== e.currentTarget) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (k === ' ') setRunning((r) => !r)
    else if (k === 'ArrowLeft') step(-1)
    else if (k === 'ArrowRight') step(1)
    else if (k === 'l') flipMode()
    else if (k === 'f') setStrip((v) => !v)
    else if (k === 'g') setStyle('glide')
    else if (k === 'm') setStyle('melt')
    else return
    e.preventDefault()
  }

  const noGpu = phase.kind !== 'starting' && phase.kind !== 'running'
  const hint =
    pair.n === 0
      ? 'Both pads are empty — draw a shape in each, or pick a pair, to watch one become the other.'
      : pair.inkA === 0
        ? 'Shape A is empty, so Shape B fades in as it plays — draw in A to morph from something.'
        : pair.inkB === 0
          ? 'Shape B is empty, so Shape A fades out as it plays — draw in B to morph into something.'
          : 'Draw in either pad: each stroke you finish joins the morph, and a pad’s Undo takes back its own last change — a stroke, a Clear, or its half of a pair or a swap. Glide slides the ink from one drawing to the other; Melt blends one outline into the other.'

  return (
    <div className="lab-keys morph" tabIndex={0} onKeyDown={onKey} aria-label="Morph">
      <LabStage
        label="The morph: Shape A becoming Shape B, frame by frame"
        running={running}
        onAdapter={onAdapter}
        onPhase={setPhase}
        showFps={false}
        make={async ({ device, context, format, canvas }) => {
          const e = await createMorph(device, context, format, canvas)
          const { pair: p, t: tNow, style: s } = now.current
          e.setPairs([p])
          sent.current = p
          e.show(0, tNow, s, INK)
          engine.current = e
          return {
            /* the clock moves on its own loop; the stage's only asks for a drawing, if one is due */
            frame: () => e.frame(),
            resize: () => e.resize(),
            destroy: () => {
              e.destroy()
              if (engine.current === e) engine.current = null
            },
          }
        }}
      />
      {noGpu && (
        <p className="muted morph-fallback">
          The pads, the pairs, the playback and the filmstrip all work without it — open the
          Filmstrip to see every frame of the morph.
        </p>
      )}

      <div className="lab-controls">
        <button className="btn" onClick={() => setRunning((r) => !r)}>
          {running ? '⏸ Pause' : '▶ Play'}
        </button>
        <button className="btn btn-ghost" aria-label="Back a frame" onClick={() => step(-1)}>
          ← Back
        </button>
        <button className="btn btn-ghost" aria-label="Next frame" onClick={() => step(1)}>
          Next →
        </button>
        <label className="morph-scrub">
          <span className="morph-scrub-at">{label}</span>
          <input
            type="range"
            aria-label="Scrub through the morph"
            aria-valuetext={label}
            min={0}
            max={1}
            step={1 / (playback.frames - 1)}
            value={scrubValue(at, playback.frames)}
            onChange={(e) => goTo(scrubFrame(Number(e.target.value), playback.frames), false)}
          />
        </label>
      </div>

      <div className="lab-controls">
        <div className="lab-group" role="group" aria-label="Style">
          <button
            className="btn btn-ghost"
            aria-pressed={style === 'glide'}
            onClick={() => setStyle('glide')}
          >
            Glide
          </button>
          <button
            className="btn btn-ghost"
            aria-pressed={style === 'melt'}
            onClick={() => setStyle('melt')}
          >
            Melt
          </button>
        </div>
        <div className="lab-group" role="group" aria-label="At the end">
          <button
            className="btn btn-ghost"
            aria-pressed={playback.mode === 'loop'}
            onClick={() => retime({ mode: 'loop' })}
          >
            Loop
          </button>
          <button
            className="btn btn-ghost"
            aria-pressed={playback.mode === 'pingpong'}
            onClick={() => retime({ mode: 'pingpong' })}
          >
            Ping-pong
          </button>
        </div>
        <label className="morph-pick">
          <span className="muted">Easing</span>
          <select value={easing} onChange={(e) => setEasing(e.target.value as Easing)}>
            {EASINGS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-ghost" aria-pressed={strip} onClick={() => setStrip((v) => !v)}>
          Filmstrip
        </button>
      </div>

      <div className="lab-controls">
        <label className="appearance-slider lab-flow">
          <span className="muted">Frames</span>
          <input
            type="range"
            min={FRAMES.min}
            max={FRAMES.max}
            step={1}
            value={playback.frames}
            onChange={(e) => retime({ frames: Number(e.target.value) })}
          />
          <span className="appearance-slider-val">{playback.frames}</span>
        </label>
        <label className="appearance-slider lab-flow">
          <span className="muted">Speed</span>
          <input
            type="range"
            min={FPS.min}
            max={FPS.max}
            step={1}
            value={playback.fps}
            aria-valuetext={`${playback.fps} frames a second`}
            onChange={(e) => retime({ fps: Number(e.target.value) })}
          />
          <span className="appearance-slider-val">{playback.fps} fps</span>
        </label>
      </div>

      {strip && (
        <Filmstrip
          pair={pair}
          frames={playback.frames}
          easing={easing}
          style={style}
          at={at}
          onPick={pick}
        />
      )}

      <div className="lab-controls">
        {PAIRS.map((p) => (
          <button key={p.id} className="btn btn-ghost" onClick={() => choosePair(p)}>
            {p.name}
          </button>
        ))}
        <button className="btn btn-ghost" onClick={swap}>
          ⇄ Swap
        </button>
        <div className="lab-group" role="group" aria-label="Brush">
          {(Object.keys(BRUSHES) as Brush[]).map((b) => (
            <button
              key={b}
              className="btn btn-ghost"
              aria-pressed={brush === b}
              onClick={() => setBrush(b)}
            >
              {b}
            </button>
          ))}
        </div>
      </div>

      <div className="morph-pads">
        {(['a', 'b'] as const).map((side) => (
          <PadView
            key={side}
            side={side}
            pad={pads[side]}
            radius={BRUSHES[brush]}
            onStroke={edit.stroke}
            onFull={edit.full}
            onUndo={edit.undo}
            onClear={edit.clear}
          />
        ))}
      </div>

      {note && <p className="lab-warn">{note}</p>}
      <p className="muted lab-hint">
        {hint}
        {!running &&
          ` Paused on ${label} — ▶ Play to watch it move${strip ? '.' : ', or open the Filmstrip to see the whole morph at once.'}`}
        {!touchOnly() &&
          ' Keys, once it has focus: Space plays and pauses, ← and → step a frame, L loops or ping-pongs, F opens the filmstrip, G glides, M melts.'}
      </p>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  )
}

/* ------------------------------------------------------------------------------ the pads -- */

/**
 * How many times the browser has handed this canvas back blank.
 *
 * ⚠️ A 2D CANVAS CAN LOSE ITS PIXELS AND NOTHING ELSE. Chrome keeps 2D canvases on the GPU, and
 * when the GPU process resets — a driver reset or a crash, the same event that puts the stage
 * into "lost" — it drops them (`contextlost`) and gives each back empty (`contextrestored`). The
 * drawings are in React state and survive; only the picture goes, and a canvas that paints "when
 * the drawing changes" would not paint again until it did. So a canvas that paints from an effect
 * counts this among its reasons. Measured 22 Dec 2026 in headless Chromium on SwiftShader, which
 * resets on the stage's first present: both 310 px pads were lost and restored inside two seconds
 * and stayed blank under labels saying "1 stroke". The 112 px thumbnails were not lost in that run
 * (a canvas that small may not be on the GPU at all); theirs is the same guard, for when one is.
 */
function useRestored(ref: RefObject<HTMLCanvasElement | null>): number {
  const [restored, setRestored] = useState(0)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const again = () => setRestored((n) => n + 1)
    c.addEventListener('contextrestored', again)
    return () => c.removeEventListener('contextrestored', again)
  }, [ref])
  return restored
}

/** one stroke on a pad's canvas: a dot for a tap, a round-ended line for anything longer */
function paintStroke(
  ctx: CanvasRenderingContext2D,
  points: readonly Pt[],
  radius: number,
  w: number,
  h: number,
) {
  const r = (radius * w) / 2
  ctx.fillStyle = INK_CSS
  ctx.strokeStyle = INK_CSS
  if (points.length === 1) {
    const [x, y] = padPixel(points[0], w, h)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    return
  }
  ctx.lineWidth = 2 * r
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  points.forEach((p, i) => {
    const [x, y] = padPixel(p, w, h)
    if (i) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  })
  ctx.stroke()
}

/** the whole pad: its drawing, and any stroke a finger is still drawing */
function paintPad(c: HTMLCanvasElement, strokes: Drawing, pens: Pens) {
  const ctx = c.getContext('2d')
  if (!ctx) return
  const { width: w, height: h } = c
  ctx.fillStyle = DARK
  ctx.fillRect(0, 0, w, h)
  /* a faint cross through the middle, so a shape can be centred by eye — the stage centres the
     square, not the drawing */
  ctx.strokeStyle = 'rgba(160, 160, 192, 0.16)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(w / 2, 0)
  ctx.lineTo(w / 2, h)
  ctx.moveTo(0, h / 2)
  ctx.lineTo(w, h / 2)
  ctx.stroke()
  for (const s of strokes) paintStroke(ctx, s.points, s.radius, w, h)
  for (const pen of pens.values()) paintStroke(ctx, pen.points, pen.radius, w, h)
}

type PadProps = {
  side: Side
  pad: Pad
  radius: number
  onStroke: (side: Side, stroke: Stroke) => boolean
  onFull: (side: Side) => void
  onUndo: (side: Side) => void
  onClear: (side: Side) => void
}

const PadView = memo(function PadView({
  side,
  pad,
  radius,
  onStroke,
  onFull,
  onUndo,
  onClear,
}: PadProps) {
  const name = NAMES[side]
  const ref = useRef<HTMLCanvasElement | null>(null)
  /** ⚠️ ONE PEN PER POINTER (morphPad.ts): two fingers draw two strokes, not one line between */
  const pens = useRef<Pens>(new Map())
  const strokes = useRef(pad.strokes)
  strokes.current = pad.strokes
  const restored = useRestored(ref)

  /* the backing store follows the box, at the screen's own pixels (a 3× phone capped at 2×) */
  useEffect(() => {
    const c = ref.current
    if (!c || typeof ResizeObserver === 'undefined') return
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const px = Math.max(1, Math.round(c.clientWidth * dpr))
      if (c.width === px && c.height === px) return
      c.width = px
      c.height = px
      paintPad(c, strokes.current, pens.current)
    }
    const watch = new ResizeObserver(fit)
    watch.observe(c)
    fit()
    return () => watch.disconnect()
  }, [])

  /* ⚠️ REDRAWN WHEN THE DRAWING CHANGES, NEVER PER FRAME: a pad does not move while the morph
     plays, and the pen in progress is painted a segment at a time as it goes */
  useEffect(() => {
    if (ref.current) paintPad(ref.current, pad.strokes, pens.current)
  }, [pad.strokes, restored])

  const at = (e: PointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect()
    return padPoint(e.clientX - r.left, e.clientY - r.top, r.width, r.height)
  }
  const n = pad.strokes.length

  return (
    <figure className="morph-pad">
      <figcaption>{name}</figcaption>
      <canvas
        ref={ref}
        role="img"
        aria-label={padLabel(name, n)}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return
          /* ⚠️ A FULL PAD SAYS SO AT THE TOUCH. Refused only at the lift, a stroke was painted
             segment by segment, refused, and left on the pad as ink the morph did not have */
          if (isFull(pad)) {
            onFull(side)
            return
          }
          const c = e.currentTarget
          const p = at(e)
          penDown(pens.current, e.pointerId, p, radius)
          const ctx = c.getContext('2d')
          if (ctx) paintStroke(ctx, [p], radius, c.width, c.height)
          /* the press is the point and capture is a nicety: it may refuse, and must not stop it */
          try {
            c.setPointerCapture(e.pointerId)
          } catch {
            /* a pointer the browser no longer tracks */
          }
        }}
        onPointerMove={(e) => {
          const pen = pens.current.get(e.pointerId)
          if (!pen) return
          const from = pen.points[pen.points.length - 1]
          const p = at(e)
          if (!penMove(pens.current, e.pointerId, p)) return
          const c = e.currentTarget
          const ctx = c.getContext('2d')
          if (ctx) paintStroke(ctx, [from, p], pen.radius, c.width, c.height)
        }}
        onPointerUp={(e) => {
          const s = penUp(pens.current, e.pointerId)
          /* refused — another finger filled the pad first — so its ink goes with it */
          if (s && !onStroke(side, s) && ref.current)
            paintPad(ref.current, strokes.current, pens.current)
        }}
        onPointerCancel={(e) => {
          /* the browser took the pointer away mid-stroke: that stroke was never finished, so it
             goes, and the pad is redrawn without it */
          if (!pens.current.delete(e.pointerId)) return
          if (ref.current) paintPad(ref.current, strokes.current, pens.current)
        }}
      />
      <div className="morph-pad-tools">
        <button
          className="btn btn-ghost"
          aria-label={`Undo in ${name}`}
          disabled={!canUndo(pad)}
          onClick={() => onUndo(side)}
        >
          Undo
        </button>
        <button
          className="btn btn-ghost"
          aria-label={`Clear ${name}`}
          disabled={n === 0}
          onClick={() => onClear(side)}
        >
          Clear
        </button>
      </div>
    </figure>
  )
})

/* ---------------------------------------------------------------------------- filmstrip -- */

/** backing pixels of a glide thumbnail (56 css px, crisp at 2×), and texels of a melt one's field:
 *  every frame's field is worked out on the CPU, so it is kept small (inkField is ~6 ms at 64²) */
const GLIDE_THUMB = 112
const MELT_THUMB = 64

/** a glide frame on a thumbnail: frameAt, the same mix the vertex shader makes */
function paintGlide(ctx: CanvasRenderingContext2D, pair: Pair, t: number, size: number) {
  const seg = frameAt(pair, t)
  const half = size / 2
  ctx.strokeStyle = INK_CSS
  ctx.lineCap = 'round'
  for (let i = 0; i < pair.n; i++) {
    const o = i * SEGMENT_FLOATS
    const ink = seg[o + 5]
    if (ink <= 0) continue
    ctx.globalAlpha = ink
    ctx.lineWidth = Math.max(1, 2 * seg[o + 4] * half)
    ctx.beginPath()
    ctx.moveTo(half + seg[o] * half, half + seg[o + 1] * half)
    ctx.lineTo(half + seg[o + 2] * half, half + seg[o + 3] * half)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

/** a melt frame on a thumbnail: meltFrame over the two fields, inked below zero with a pixel of
 *  softening — the fragment shader's sum, without its glow */
function paintMelt(
  ctx: CanvasRenderingContext2D,
  fields: readonly [Float32Array, Float32Array],
  pair: Pair,
  t: number,
) {
  const n = MELT_THUMB
  const d = meltFrame(fields[0], fields[1], t, pair.bulge)
  const ink = Math.max(0, Math.min(1, pair.inkA * (1 - t) + pair.inkB * t))
  const texel = 2 / n
  const img = ctx.createImageData(n, n)
  const dark = [5, 5, 13]
  for (let k = 0; k < n * n; k++) {
    const a = Math.max(0, Math.min(1, 0.5 - d[k] / texel)) * ink
    for (let c = 0; c < 3; c++) img.data[k * 4 + c] = dark[c] + (INK[c] * 255 - dark[c]) * a
    img.data[k * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
}

type ThumbProps = {
  k: number
  frames: number
  t: number
  pair: Pair
  style: Style
  fields: readonly [Float32Array, Float32Array] | null
  current: boolean
  /** the strip's one tab stop: the focused thumbnail while focus is in the row, else the current */
  stop: boolean
  onPick: (k: number) => void
}

const Thumb = memo(function Thumb({
  k,
  frames,
  t,
  pair,
  style,
  fields,
  current,
  stop,
  onPick,
}: ThumbProps) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const restored = useRestored(ref)
  /* ⚠️ PAINTED WHEN ITS FRAME CHANGES — the drawings, the count, the easing or the style — and
     never because the playhead moved: that only moves the highlight */
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const melt = style === 'melt' && fields
    const size = melt ? MELT_THUMB : GLIDE_THUMB
    if (c.width !== size) {
      c.width = size
      c.height = size
    }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = DARK
    ctx.fillRect(0, 0, size, size)
    if (pair.n === 0) return
    if (melt) paintMelt(ctx, melt, pair, t)
    else paintGlide(ctx, pair, t, size)
  }, [pair, t, style, fields, restored])

  return (
    <button
      type="button"
      className="morph-thumb"
      aria-label={frameLabel(k, frames)}
      aria-current={current || undefined}
      tabIndex={stop ? 0 : -1}
      onClick={() => onPick(k)}
    >
      <canvas ref={ref} aria-hidden />
      <span aria-hidden>{k + 1}</span>
    </button>
  )
})

type FilmstripProps = {
  pair: Pair
  frames: number
  easing: Easing
  style: Style
  at: number
  onPick: (k: number) => void
}

/** Every frame of the morph at once, drawn on the CPU, so it works with no GPU at all. */
function Filmstrip({ pair, frames, easing, style, at, onPick }: FilmstripProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  /* melt's fields once per pair, not once per thumbnail */
  const fields = useMemo(
    () =>
      style === 'melt' && pair.n > 0
        ? ([inkField(pair.a, MELT_THUMB), inkField(pair.b, MELT_THUMB)] as const)
        : null,
    [pair, style],
  )

  /* ⚠️ THE CURRENT FRAME IS KEPT IN VIEW BY THE STRIP'S OWN SCROLL, NEVER scrollIntoView, which
     also scrolls every ancestor — the page would jump to the strip twelve times a second */
  useEffect(() => {
    const box = ref.current
    const thumb = box?.children[at] as HTMLElement | undefined
    if (!box || !thumb) return
    const left = thumb.offsetLeft
    const right = left + thumb.offsetWidth
    const room = 8
    if (left - room < box.scrollLeft) box.scrollLeft = Math.max(0, left - room)
    else if (right + room > box.scrollLeft + box.clientWidth)
      box.scrollLeft = right + room - box.clientWidth
  }, [at, frames])

  /**
   * ⚠️ ONE TAB STOP, NOT ONE PER FRAME: only one thumbnail takes Tab (the rest are -1), and the
   * arrows, Home and End move inside the row. The stop is the current frame until focus comes in,
   * and then the FOCUSED one until it leaves: kept on the playhead while the morph played, it ran
   * ahead of focus, so each Tab landed on whichever frame the playhead had reached (measured 22 Dec
   * 2026: 39 presses at 120 frames before one left the strip). At 120 frames a thumbnail apiece was 120 presses
   * between Play and the pads. The keys are TAKEN (preventDefault), because App.tsx walks between
   * rooms on any arrow nobody answered: ArrowRight on a thumbnail went from the Lab to #contact.
   * The row has ends — the last frame is a wall, not a way round to the first — and focus moves
   * without scrolling the page; the effect above brings the frame into the strip's own view.
   */
  const [focused, setFocused] = useState<number | null>(null)
  const stop = focused === null ? at : Math.min(focused, frames - 1)
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const k = ref.current ? [...ref.current.children].indexOf(e.target as Element) : -1
    if (k >= 0) setFocused(k)
  }
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!ref.current?.contains(e.relatedTarget as Node | null)) setFocused(null)
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const box = ref.current
    const from = box ? [...box.children].indexOf(e.target as Element) : -1
    if (!box || from < 0) return
    const moves: Record<string, number | undefined> = {
      ArrowLeft: from - 1,
      ArrowRight: from + 1,
      Home: 0,
      End: frames - 1,
    }
    const to = moves[e.key]
    if (to === undefined) return
    e.preventDefault()
    const k = Math.max(0, Math.min(frames - 1, to))
    onPick(k)
    ;(box.children[k] as HTMLElement | undefined)?.focus({ preventScroll: true })
  }

  return (
    <div
      className="morph-strip"
      ref={ref}
      role="toolbar"
      aria-label="Filmstrip: every frame"
      onKeyDown={onKey}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {Array.from({ length: frames }, (_, k) => (
        <Thumb
          key={k}
          k={k}
          frames={frames}
          t={tAt(k, { keys: 2, frames }, easing).t}
          pair={pair}
          style={style}
          fields={fields}
          current={k === at}
          stop={k === stop}
          onPick={onPick}
        />
      ))}
    </div>
  )
}
