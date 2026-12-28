import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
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
  inkField,
  padPixel,
  padPoint,
  pairsOf,
  type Brush,
  type Drawing,
  type Easing,
  type Look,
  type Pair,
  type Pt,
  type Stroke,
  type Style,
} from './morph'
import {
  FPS,
  FRAMES,
  MAX_KEYS,
  advance,
  frameLabel,
  placeAt,
  refit,
  scrubFrame,
  scrubValue,
  seek,
  settle,
  startClock,
  stepBy,
  stepLabel,
  tAt,
  totalFrames,
  type Clock,
  type Playback,
} from './morphClock'
import { createMorph, type MorphEngine } from './morphEngine'
import {
  addKey,
  applyRun,
  keyName,
  keyOf,
  moveKey,
  putBack,
  reverseRemoved,
  removeKey,
  reverseKeys,
  tintAt,
  type Key,
  type Removed,
} from './morphKeys'
import { LOOKS } from './morphLook'
import { GHOST, ghostDash, ghostsOf } from './morphOnion'
import {
  addStrokes,
  canUndo,
  clearPad,
  mirrorPoint,
  padLabel,
  penDown,
  penInk,
  penLift,
  penMove,
  roomIn,
  undo,
  type Pad,
  type Pens,
} from './morphPad'
import {
  GIF_FPS_MOST,
  GIF_HOLD_MOST,
  GIF_MOST,
  GIF_OFF_MOST,
  GIF_SIZE,
  fileName,
  gifImages,
  gifOff,
  gifPlan,
  makeGif,
  makeSheet,
  save,
  sheetLayout,
  sizeLabel,
  type Morph,
} from './morphExport'
import { meltSource, paintFrame, stepFields, type Fields } from './morphPaint'
import { PALETTE, swatch, tintCss } from './morphTint'

type Props = {
  running: boolean
  setRunning: (r: boolean | ((r: boolean) => boolean)) => void
  onAdapter: (adapter: GPUAdapter, format: GPUTextureFormat) => void
}

const START: Playback = { keys: 2, frames: FRAMES.start, fps: FPS.start, mode: 'loop' }
const OPENING = PRESET_RUNS[0]

/**
 * The opening drawings, both in Sky. ⚠️ B IN THE SAME SWATCH AS A, NOT THE NEXT ONE: the toy has
 * always opened on one light-blue ink, and a second colour there would make every first visit a
 * lesson in tints before it is a morph. A keyframe ADDED takes the next swatch (addKey), because
 * by then somebody is building a sequence and a new colour shows them where the new drawing is.
 */
const openingKeys = (): readonly Key[] => OPENING.shapes.map((s, i) => keyOf(i, PRESETS[s], 0))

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

/** "A, B and C" */
const inWords = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** where frame k is in words: just the frame for two drawings, as the toy always said it, and
 *  the drawing it is on, or the two it is between, once there are more */
function placeWords(k: number, p: Playback): string {
  const frame = frameLabel(k, totalFrames(p))
  if (p.keys <= 2) return frame
  const { step, x } = placeAt(k, p)
  if (x === 0) return `${frame}, ${keyName(step)}`
  if (x === 1) return `${frame}, ${keyName(step + 1)}`
  return `${frame}, ${keyName(step)} becoming ${keyName(step + 1)}`
}

/** every step's two ends the same Pair objects as before: nothing for the engine to upload */
const samePairs = (a: readonly Pair[], b: readonly Pair[]) =>
  a.length === b.length && a.every((p, i) => p === b[i])

/** where focus goes once a change has been drawn: a button on keyframe `id` (or the room's), the
 *  first of `tools` that is there and enabled */
type Aim = { id?: number; tools: readonly string[] }

/** Two drawings or more, and every frame of each becoming the next — on the GPU, a frame at a time. */
export function MorphDemo({ running, setRunning, onAdapter }: Props) {
  const [keys, setKeys] = useState<readonly Key[]>(openingKeys)
  /* every keyframe taken out and not put back, the newest last: each can come back */
  const [removed, setRemoved] = useState<readonly Removed[]>([])
  const ids = useRef(OPENING.shapes.length)
  const [brush, setBrush] = useState<Brush>('Medium')
  const [style, setStyle] = useState<Style>('glide')
  /* how the stage draws: Soft, the stage as it always was, until another is chosen (80h) */
  const [look, setLook] = useState<Look>('soft')
  const [easing, setEasing] = useState<Easing>('smooth')
  const [playback, setPlayback] = useState<Playback>(START)
  /* the playhead is changed in place by the loop (morphClock's Clock); `at` is its frame, for
     everything React draws */
  const [clock] = useState(() => openingClock(running))
  const [at, setAt] = useState(clock.frame)
  const [strip, setStrip] = useState(false)
  /* the pads' two drawing aids, both off: the room opens as it always has (80a, 80b) */
  const [onion, setOnion] = useState(false)
  const [mirror, setMirror] = useState(false)
  const [phase, setPhase] = useState<Phase>({ kind: 'starting' })
  /* said aloud after a step by hand or a change to the keyframes; the slider says its own frame */
  const [said, setSaid] = useState('')
  /**
   * ⚠️ SAID AGAIN WHEN IT IS THE SAME. A live region speaks when its text changes, so the same
   * sentence twice in a row — a second refused press on a pad — changed nothing and was heard
   * once. A repeat carries a zero-width space, which changes the text and nothing anyone hears.
   */
  const say = useCallback(
    (words: string) => setSaid((was) => (was === words ? `${words}\u200b` : words)),
    [],
  )
  const [note, setNote] = useState<string | null>(null)

  /* ⚠️ ONCE PER EDIT, AND ONLY THE STEPS AN EDIT TOUCHED: pairsOf keeps a step's Pair while both
     its drawings are the same objects, so a stroke on pad C works out B → C and C → D again and
     nothing else. A frame is only a mix of what this makes. */
  const drawings = useMemo(() => keys.map((k) => k.pad.strokes), [keys])
  const pairs = useMemo(() => pairsOf(drawings), [drawings])
  const { step, t } = tAt(at, playback, easing)
  const colour = useMemo(() => tintAt(keys, pairs, step, t), [keys, pairs, step, t])

  const engine = useRef<MorphEngine | null>(null)
  /** the steps the engine was last handed, so a new frame — or a new tint — uploads nothing */
  const sent = useRef<readonly Pair[] | null>(null)
  const now = useRef({ pairs, drawings, step, t, style, colour, look })
  now.current = { pairs, drawings, step, t, style, colour, look }
  const playbackRef = useRef(playback)
  playbackRef.current = playback
  const keysRef = useRef(keys)
  keysRef.current = keys
  const rootRef = useRef<HTMLDivElement | null>(null)
  const aim = useRef<Aim | null>(null)

  const live = phase.kind === 'running'
  /**
   * ⚠️ AND NOT WHEN LabStage ASKS, once the stage has failed or been lost. Its ResizeObserver used
   * to ask for a frame without asking whether the veil was up, so a window resized behind
   * "Something went wrong" submitted one more frame to the broken device (measured in the review,
   * headless Chromium, 22 Dec 2026). It refuses that itself since the Lab's audit (OPEN-DECISIONS
   * 81), and this is a second lock. Set as the phase arrives, not on the render after it.
   * ⚠️ NOT "ONLY WHILE RUNNING": LabStage draws the first frame before it says 'running', and that
   * frame is the one a paused stage shows.
   */
  const broken = useRef(false)
  const onPhase = useCallback((p: Phase) => {
    broken.current = p.kind === 'lost' || p.kind === 'failed'
    setPhase(p)
  }, [])

  /**
   * The stage follows the drawings, the frame, the style, the tint and the look; the engine draws
   * only if one moved.
   *
   * ⚠️ ONLY WHILE THE STAGE IS RUNNING. This draws from React, and LabStage keeps its "stop
   * feeding a broken device" promise only for the frames it asks for itself — so when the
   * device reported an error, the veil went up and this went on submitting a frame every time the
   * playhead moved, twelve a second. When the error was the morph's own frame, each of those
   * raised it again: 36 submits and 72 errors in the three seconds after the veil (headless
   * Chromium, 22 Dec 2026). Nothing is lost by skipping: Try again builds a new engine from `now`.
   */
  useEffect(() => {
    const e = engine.current
    if (!e || !live) return
    if (!sent.current || !samePairs(sent.current, pairs)) {
      e.setPairs(pairs, drawings)
      sent.current = pairs
    }
    e.show(step, t, style, colour, look)
    e.frame()
  }, [pairs, drawings, step, t, style, colour, look, live])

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

  /* focus where a change to the keyframes said it should go, once that change is on screen: a
     button that has just been taken away, or just turned disabled, would leave it on the page */
  useLayoutEffect(() => {
    const want = aim.current
    aim.current = null
    const root = rootRef.current
    if (!want || !root) return
    for (const tool of want.tools) {
      const on = want.id === undefined ? '' : `[data-key="${want.id}"]`
      const b = root.querySelector<HTMLButtonElement>(`[data-tool="${tool}"]${on}`)
      if (b && !b.disabled) {
        b.focus()
        return
      }
    }
  }, [keys, removed])

  const total = totalFrames(playback)
  const label = frameLabel(at, total)
  const words = placeWords(at, playback)

  /** a frame by hand: it pauses, because a person choosing a frame wants to look at it */
  const goTo = (k: number, announce: boolean) => {
    setRunning(false)
    seek(clock, playback, k)
    setAt(clock.frame)
    if (announce) say(placeWords(clock.frame, playback))
  }
  const stepFrame = (delta: number) => {
    setRunning(false)
    stepBy(clock, playback, delta)
    setAt(clock.frame)
    say(placeWords(clock.frame, playback))
  }
  /* stable, so the filmstrip's thumbnails are not handed a new function every frame */
  const pick = useCallback(
    (k: number) => {
      setRunning(false)
      seek(clock, playbackRef.current, k)
      setAt(clock.frame)
      say(placeWords(clock.frame, playbackRef.current))
    },
    [clock, setRunning, say],
  )
  /** frames, speed or mode: the playhead keeps its place in the morph, not its number */
  const retime = (change: Partial<Playback>) => {
    const to = settle({ ...playback, ...change })
    refit(clock, playback, to)
    setPlayback(to)
    setAt(clock.frame)
  }
  const flipMode = () => retime({ mode: playback.mode === 'loop' ? 'pingpong' : 'loop' })

  /**
   * A change to how many keyframes there are, or to their order: the playhead keeps its place
   * (refit, in steps), it is said aloud, and focus goes where `focus` says. `waiting` is every
   * keyframe that can still be put back.
   * ⚠️ NO CHANGE ENDS THAT OFFER. It used to end at the next add, move, remove or preset, which
   * made a removed drawing unrecoverable the moment anything else happened, with nothing said:
   * measured in the review, a pad of two strokes removed and then + Add keyframe left a new
   * empty Shape C and no way back to the old one. A place that has changed since is clamped by
   * putBack, and Reverse turns the places round (reverseRemoved); a drawing in the wrong place
   * is one arrow away, where a drawing lost is gone.
   */
  const restructure = (
    next: readonly Key[],
    waiting: readonly Removed[],
    words: string,
    focus: Aim | null,
  ) => {
    const to = settle({ ...playback, keys: next.length })
    refit(clock, playback, to)
    setPlayback(to)
    setAt(clock.frame)
    setKeys(next)
    setRemoved(waiting)
    say(words)
    setNote(null)
    aim.current = focus
  }

  const addOne = () => {
    const next = addKey(keys, ids.current++)
    if (next === keys) return
    const i = next.length - 1
    restructure(
      next,
      removed,
      `${keyName(i)} added at the end: an empty pad, drawing in ${PALETTE[next[i].tint].name}.`,
      /* the Add button stays, and focus with it — unless that was the last there is room for and
         it has just turned disabled */
      next.length >= MAX_KEYS ? { id: next[i].id, tools: ['remove'] } : null,
    )
  }
  const moveOne = (id: number, by: -1 | 1) => {
    const i = keys.findIndex((k) => k.id === id)
    const next = moveKey(keys, i, by)
    if (next === keys) return
    const way = by < 0 ? 'earlier' : 'later'
    restructure(next, removed, `${keyName(i)} moved ${way}: it is ${keyName(i + by)} now.`, {
      id,
      /* the same arrow again, to go on moving it — or, at the end it has reached, the other */
      tools: [way, by < 0 ? 'later' : 'earlier'],
    })
  }
  const removeOne = (id: number) => {
    const i = keys.findIndex((k) => k.id === id)
    const out = removeKey(keys, i)
    if (!out) return
    /* ⚠️ A PAD NOBODY DREW IN IS NOT KEPT: it has nothing to lose, and kept, it would stand on
       top of the drawings waiting under it. A full morph makes room by removing an empty pad, and
       Put it back then brought back the empty pad, never the drawing behind it */
    const keep = out.removed.key.pad.strokes.length > 0 || canUndo(out.removed.key.pad)
    /* ⚠️ FOCUS TO "PUT IT BACK", NOT TO THE NEXT PAD'S REMOVE: a second press of a Remove under
       the finger would take a second keyframe without the person meaning to */
    restructure(
      out.keys,
      keep ? [...removed, out.removed] : removed,
      keep
        ? `${keyName(i)} removed. Put it back is after the pads.`
        : `${keyName(i)} removed: nothing was drawn in it, so there is nothing to put back.`,
      { tools: ['put-back', 'add'] },
    )
  }
  /** the newest keyframe taken out, back in its place (clamped to the end) */
  const putBackOne = () => {
    const last = removed.at(-1)
    if (!last) return
    const next = putBack(keys, last)
    if (next === keys) return
    const at = next.indexOf(last.key)
    restructure(
      next,
      removed.slice(0, -1),
      `${keyName(at)} put back, with its drawing and its Undo.`,
      { id: last.key.id, tools: ['remove', 'earlier', 'later'] },
    )
  }
  /* the pads' structural buttons reach the latest of these through a stable function */
  const latest = useRef({ moveOne, removeOne })
  latest.current = { moveOne, removeOne }

  const chooseRun = (run: (typeof PRESET_RUNS)[number]) => {
    const next = applyRun(
      keys,
      run.shapes.map((s) => PRESETS[s]),
      () => ids.current++,
    )
    const added = next.length - keys.length
    if (added > 0) {
      const names = Array.from({ length: added }, (_, j) => keyName(keys.length + j))
      restructure(next, removed, `${run.name}: ${inWords(names)} added for it.`, null)
    } else setKeys(next)
    setNote(null)
    seek(clock, { ...playback, keys: next.length }, 0)
    setAt(clock.frame)
    setRunning(true)
  }
  /** ⇄ Swap for two, and the same thing for more: the order turned round, each pad able to undo
   *  its own part, and each drawing keeping its tint */
  const reverse = () => {
    setKeys(reverseKeys(keys))
    /* and anything waiting to be put back comes back into the turned order, not the old one */
    setRemoved(reverseRemoved(removed, keys.length))
    setNote(null)
    say(
      keys.length === 2
        ? 'Shape A and Shape B swapped.'
        : `Order reversed: ${keyName(0)} is what ${keyName(keys.length - 1)} was.`,
    )
  }

  /* the pads' own changes, stable so a playing morph does not re-render them every frame */
  const edit = useMemo(() => {
    const nameOf = (id: number) => keyName(keysRef.current.findIndex((k) => k.id === id))
    const change = (id: number, f: (pad: Pad) => Pad) =>
      setKeys((ks) => ks.map((k) => (k.id === id ? { ...k, pad: f(k.pad) } : k)))
    /**
     * Why a pad will not take what is being drawn: it is full, or — Mirror on — it has room for
     * one stroke and a mirrored stroke is two. ⚠️ EVERY REFUSAL IS SAID ALOUD, EACH TIME (80c).
     * The second refuses a pad that is not full, which nothing on the pad explains; and a pad
     * found full — by a press, or at a second finger's lift after the first filled it — said so
     * only in its label, which nobody is told has changed.
     */
    const full = (id: number, need = 1) => {
      const k = keysRef.current.find((x) => x.id === id)
      const left = k ? roomIn(k.pad) : 0
      const why =
        left === 0 || need <= left
          ? `${nameOf(id)} is full — ${MAX_STROKES} strokes is as many as a morph can follow. Undo or Clear to draw more.`
          : `${nameOf(id)} has room for one more stroke, and a mirrored stroke is two — turn Mirror off to draw it there, or Undo or Clear to make room.`
      setNote(why)
      say(why)
    }
    return {
      full,
      /** whether the strokes were taken, as one change — a stroke, or a mirrored stroke's two
       *  halves: a pad that filled while they were being drawn refuses them, all of them */
      stroke: (id: number, strokes: Drawing) => {
        const k = keysRef.current.find((x) => x.id === id)
        if (!k || roomIn(k.pad) < strokes.length) {
          full(id, strokes.length)
          return false
        }
        setNote(null)
        change(id, (p) => addStrokes(p, strokes))
        return true
      },
      undo: (id: number) => {
        setNote(null)
        change(id, undo)
      },
      clear: (id: number) => {
        setNote(null)
        change(id, clearPad)
      },
      /* a tint is not a drawing: no Undo, and no change to the morph's shape */
      tint: (id: number, tint: number) =>
        setKeys((ks) => ks.map((k) => (k.id === id && k.tint !== tint ? { ...k, tint } : k))),
      move: (id: number, by: -1 | 1) => latest.current.moveOne(id, by),
      remove: (id: number) => latest.current.removeOne(id),
    }
  }, [say])

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target !== e.currentTarget) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (k === ' ') setRunning((r) => !r)
    else if (k === 'ArrowLeft') stepFrame(-1)
    else if (k === 'ArrowRight') stepFrame(1)
    else if (k === 'l') flipMode()
    else if (k === 'f') setStrip((v) => !v)
    else if (k === 'g') setStyle('glide')
    else if (k === 'm') setStyle('melt')
    else return
    e.preventDefault()
  }

  const count = keys.length
  const full = count >= MAX_KEYS
  const waitingTop = removed.at(-1)
  const noGpu = phase.kind !== 'starting' && phase.kind !== 'running'
  const hint = hintFor(keys, pairs)
  const stageLabel = `The morph: ${keyName(0)} becoming ${Array.from({ length: count - 1 }, (_, i) => keyName(i + 1)).join(', then ')}, frame by frame`

  return (
    <div className="lab-keys morph" ref={rootRef} tabIndex={0} onKeyDown={onKey} aria-label="Morph">
      <LabStage
        label={stageLabel}
        running={running}
        onAdapter={onAdapter}
        onPhase={onPhase}
        showFps={false}
        make={async ({ device, context, format, canvas }) => {
          const e = await createMorph(device, context, format, canvas)
          const n = now.current
          e.setPairs(n.pairs, n.drawings)
          sent.current = n.pairs
          e.show(n.step, n.t, n.style, n.colour, n.look)
          engine.current = e
          return {
            /* the clock moves on its own loop; the stage's only asks for a drawing, if one is due
               — and never of a device that has said it is broken */
            frame: () => {
              if (!broken.current) e.frame()
            },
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
          The pads, the presets, the playback, the filmstrip and the export all work without it —
          open the Filmstrip to see every frame of the morph.
        </p>
      )}

      <div className="lab-controls">
        <button className="btn" onClick={() => setRunning((r) => !r)}>
          {running ? '⏸ Pause' : '▶ Play'}
        </button>
        <button className="btn btn-ghost" aria-label="Back a frame" onClick={() => stepFrame(-1)}>
          ← Back
        </button>
        <button className="btn btn-ghost" aria-label="Next frame" onClick={() => stepFrame(1)}>
          Next →
        </button>
        <label className="morph-scrub">
          <span className="morph-scrub-at">
            {label}
            {/* the drawing it is on, or the two it is between — in words on the slider itself */}
            {count > 2 && (
              <span className="morph-scrub-step" aria-hidden>
                {stepLabel(at, playback)}
              </span>
            )}
          </span>
          <input
            type="range"
            aria-label="Scrub through the morph"
            aria-valuetext={words}
            min={0}
            max={1}
            step={1 / (total - 1)}
            value={scrubValue(at, total)}
            onChange={(e) => goTo(scrubFrame(Number(e.target.value), total), false)}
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
        {/* ⚠️ OFF WITHOUT A STAGE, AND SAYS WHY: a look is only how the stage draws, and the
            filmstrip and the export draw plain ink whichever it is (80i) */}
        <div className="lab-group morph-looks" role="group" aria-labelledby="morph-look-word">
          <span className="muted" id="morph-look-word">
            Look
          </span>
          {LOOKS.map((l) => (
            <button
              key={l.id}
              className="btn btn-ghost"
              aria-pressed={look === l.id}
              disabled={noGpu}
              aria-describedby={noGpu ? 'morph-look-why' : undefined}
              onClick={() => setLook(l.id)}
            >
              {l.name}
            </button>
          ))}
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
        {/* at the row's end, so its controls stay together on a wide screen. ⚠️ WORDED BY WHY
            THERE IS NO STAGE: a browser without WebGPU will never show one, and "waits for the
            stage" promised one beside a notice saying to open the page somewhere else; every other
            veil has a Try again, and the stage can come back: failed, lost, or no GPU handed over.
            Each sentence names the looks first, since at 375 it wraps to under Filmstrip (80i) */}
        {noGpu && (
          <span className="muted morph-why" id="morph-look-why">
            {phase.kind === 'no-webgpu'
              ? 'The looks are for the stage, which this browser cannot show; the filmstrip and the export draw plain ink.'
              : 'A look is how the stage draws, so it waits for the stage; the filmstrip and the export draw plain ink.'}
          </span>
        )}
      </div>

      <div className="lab-controls">
        {/* ⚠️ PER STEP: each drawing to the next takes this many frames, the frame where one step
            ends and the next begins counted once — so the whole morph is (K − 1)(F − 1) + 1 */}
        <label className="appearance-slider lab-flow">
          <span className="muted">Frames per step</span>
          <input
            type="range"
            min={FRAMES.min}
            max={FRAMES.max}
            step={1}
            value={playback.frames}
            aria-valuetext={
              count > 2
                ? `${playback.frames} frames a step, ${total} in all`
                : `${playback.frames} frames`
            }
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
          pairs={pairs}
          keys={keys}
          playback={playback}
          easing={easing}
          style={style}
          at={at}
          onPick={pick}
        />
      )}

      <div className="lab-controls">
        {PRESET_RUNS.map((p) => (
          <button key={p.id} className="btn btn-ghost" onClick={() => chooseRun(p)}>
            {p.name}
          </button>
        ))}
        <button className="btn btn-ghost" onClick={reverse}>
          {count === 2 ? '⇄ Swap' : '⇄ Reverse'}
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

      <div className="lab-controls morph-aids">
        <button className="btn btn-ghost" aria-pressed={onion} onClick={() => setOnion((v) => !v)}>
          Onion skin
        </button>
        <button
          className="btn btn-ghost"
          aria-pressed={mirror}
          onClick={() => {
            setMirror((v) => !v)
            /* ⚠️ A NOTE ANSWERS THE PRESS BEFORE IT, and this switch changes what a press does:
               "turn Mirror off to draw it there" stayed up, on screen and in the live region,
               once Mirror was off (80c) */
            if (note) {
              setNote(null)
              setSaid('')
            }
          }}
        >
          Mirror
        </button>
      </div>
      {/* ⚠️ SAID IN WORDS WHILE ON: a ghost's dash is a shape and its tint a colour, and neither is
          a word — nor is the line down a mirrored pad */}
      {(onion || mirror) && (
        <p className="muted morph-aids-say">
          {onion && (
            <span>
              Ghosts under each pad: <span className="morph-ghost-key" aria-hidden /> solid is the
              drawing before it, <span className="morph-ghost-key is-after" aria-hidden /> dashed
              the drawing after.
            </span>
          )}
          {onion && mirror && ' '}
          {mirror && (
            <span>
              Mirror draws every stroke again, reflected across the line down the middle of the pad,
              and one Undo takes back both (a stroke on the line itself is kept once).
            </span>
          )}
        </p>
      )}

      <div className="morph-pads">
        {keys.map((k, i) => {
          /* ⚠️ NEIGHBOURS ONLY WHILE ON, AND AS THE DRAWINGS THEMSELVES: a pad is handed the very
             strokes and tint of each keyframe it ghosts, which stay the same objects until that
             drawing changes — so a stroke on C repaints B's ghosts and D's and nobody else's */
          const g = onion ? ghostsOf(i, count) : null
          const before = g?.before == null ? null : keys[g.before]
          const after = g?.after == null ? null : keys[g.after]
          return (
            <PadView
              key={k.id}
              id={k.id}
              index={i}
              count={count}
              pad={k.pad}
              tint={k.tint}
              radius={BRUSHES[brush]}
              mirror={mirror}
              onion={onion}
              before={before?.pad.strokes ?? null}
              beforeTint={before?.tint ?? 0}
              after={after?.pad.strokes ?? null}
              afterTint={after?.tint ?? 0}
              onStroke={edit.stroke}
              onFull={edit.full}
              onUndo={edit.undo}
              onClear={edit.clear}
              onTint={edit.tint}
              onMove={edit.move}
              onRemove={edit.remove}
            />
          )
        })}
      </div>

      <div className="lab-controls morph-keys">
        <button
          className="btn btn-ghost"
          data-tool="add"
          disabled={full}
          aria-describedby={full ? 'morph-keys-full' : undefined}
          onClick={addOne}
        >
          + Add keyframe
        </button>
        {full && (
          <span className="muted morph-why" id="morph-keys-full">
            Eight drawings is as many as one morph holds — remove one to add another.
          </span>
        )}
        {/* hidden while the morph is full, where there is no room to put one back */}
        {waitingTop && !full && (
          <span className="morph-removed">
            {keyName(Math.min(keys.length, waitingTop.at))} removed
            {removed.length > 1 && ` (${removed.length} waiting)`} —{' '}
            <button className="btn btn-ghost" data-tool="put-back" onClick={putBackOne}>
              Put it back
            </button>
          </span>
        )}
      </div>

      {note && <p className="lab-warn">{note}</p>}
      <p className="muted lab-hint">
        {hint}
        {!running &&
          ` Paused on ${label} — ▶ Play to watch it move${strip ? '.' : ', or open the Filmstrip to see the whole morph at once.'}`}
        {!touchOnly() &&
          ' Keys, once it has focus: Space plays and pauses, ← and → step a frame, L loops or ping-pongs, F opens the filmstrip, G glides, M melts.'}
      </p>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {said}
      </p>
      {/* after the room's own announcer, which stays the toy's first live region */}
      <ExportPanel keys={keys} pairs={pairs} playback={playback} easing={easing} style={style} />
    </div>
  )
}

/** what to draw next: for two drawings, the words the toy has always used, then its row's */
function hintFor(keys: readonly Key[], pairs: readonly Pair[]): string {
  if (keys.length === 2) {
    const pair = pairs[0]
    const hint =
      pair.n === 0
        ? 'Both pads are empty — draw a shape in each, or pick a preset, to watch one become the other.'
        : pair.inkA === 0
          ? 'Shape A is empty, so Shape B fades in as it plays — draw in A to morph from something.'
          : pair.inkB === 0
            ? 'Shape B is empty, so Shape A fades out as it plays — draw in B to morph into something.'
            : 'Draw in either pad: each stroke you finish joins the morph, and a pad’s Undo takes back its own last change — a stroke, a Clear, or its half of a pair or a swap. Glide slides the ink from one drawing to the other; Melt blends one outline into the other.'
    /* the row under each pad is drawn at two as well, and its arrows act there — so it is
       explained there too (79s); its ✕ is off until a third drawing, so it goes unmentioned */
    return (
      hint +
      ' Under each pad, ← and → move that drawing, with its tint and its Undo, to the other place.'
    )
  }
  const empty = keys.flatMap((k, i) => (k.pad.strokes.length ? [] : [keyName(i)]))
  return (
    (empty.length === keys.length
      ? 'Every pad is empty — draw a shape in each, or pick a preset, to watch each become the next.'
      : empty.length
        ? `${inWords(empty)} ${empty.length === 1 ? 'is' : 'are'} empty, so the morph fades there instead of changing shape — draw in ${empty.length === 1 ? 'it' : 'them'} to morph through something.`
        : 'Draw in any pad: each stroke you finish joins the morph, and a pad’s Undo takes back its own last change — a stroke, a Clear, or its part of a preset or a reverse. Glide slides the ink from each drawing to the next; Melt blends each outline into the next.') +
    /* ⚠️ SAID ON SCREEN ONCE, NOT PER BUTTON: the row under each pad is three glyphs in a column
       too narrow for a word on a phone, its names are for a screen reader only, a title is no
       help to a finger — and this very hint uses ← and → for stepping a frame (79s) */
    ' Under each pad, ← and → move that drawing earlier or later, and ✕ takes it out (Put it back brings it back).'
  )
}

/* ------------------------------------------------------------------------------- export -- */

type ExportKind = 'sheet' | 'gif'
const NOUN: Record<ExportKind, string> = { sheet: 'sheet', gif: 'GIF' }

/** seconds, for people: "3.8 s", "1 min 9.5 s" */
const secondsLabel = (s: number) => {
  const r = Math.round(s * 10) / 10
  return r < 60 ? `${r} s` : `${Math.floor(r / 60)} min ${Math.round((r % 60) * 10) / 10} s`
}

/**
 * The morph as a file: a PNG sheet of every frame, or a GIF of it playing.
 *
 * ⚠️ IT SAYS WHAT EACH FILE WILL BE BEFORE IT IS MADE — its size, its frames, how long it runs,
 * and, when the morph has more frames than a GIF here can hold or plays faster than a GIF can,
 * exactly what gives — so nobody finds out from the file that it is not what they asked for.
 *
 * ⚠️ AND IT NEVER FREEZES THE PAGE OR CATCHES SOMEBODY OUT: making one takes seconds at the most
 * frames, so it hands the page back every few milliseconds (morphExport.ts), says how far it has
 * got in words a screen reader hears, can be cancelled, and turns its buttons off until it is
 * done. It is made from the morph as it stood when the button was pressed; drawing on meanwhile
 * changes the next export, not this one.
 */
const ExportPanel = memo(function ExportPanel(m: Morph) {
  const [busy, setBusy] = useState<ExportKind | null>(null)
  const [status, setStatus] = useState('')
  const stop = useRef<AbortController | null>(null)
  const from = useRef<HTMLButtonElement | null>(null)
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  /* leaving the Lab mid-export stops it: nothing is downloaded from a room nobody is in */
  useEffect(() => () => stop.current?.abort(), [])

  /* focus to Cancel when the button pressed turns itself off, and back to that button once the
     export is over — unless it has been taken somewhere else meanwhile */
  useLayoutEffect(() => {
    const on = document.activeElement
    /* Cancel taken away while it had focus leaves it nowhere — the page, or a node now gone */
    const lost = !on || on === document.body || !on.isConnected
    if (busy && (lost || on === from.current)) cancelRef.current?.focus()
    else if (!busy && lost) from.current?.focus()
  }, [busy])

  const { keys, playback, style } = m
  const total = totalFrames(playback)
  const sheet = sheetLayout(total)
  const plan = gifPlan(playback)

  const run = async (kind: ExportKind, button: HTMLButtonElement) => {
    if (busy) return
    const job = new AbortController()
    stop.current?.abort()
    stop.current = job
    from.current = button
    const noun = NOUN[kind]
    setBusy(kind)
    setStatus(`Making the ${noun}… 0%`)
    /* in tens: a polite region read out at every percent would still be reading when it is done */
    let said = 0
    const onProgress = (done: number, of: number) => {
      const tenth = done >= of ? 100 : Math.floor((done / of) * 10) * 10
      if (tenth === said) return
      said = tenth
      setStatus(tenth === 100 ? `Making the ${noun}… finishing` : `Making the ${noun}… ${tenth}%`)
    }
    const name =
      kind === 'sheet'
        ? fileName('sheet', keys.length, total, style, playback.mode)
        : fileName('gif', keys.length, plan.kept, style, playback.mode)
    try {
      const opts = { signal: job.signal, onProgress }
      const made = kind === 'sheet' ? await makeSheet(m, opts) : await makeGif(m, opts)
      const blob = made instanceof Blob ? made : (made?.blob ?? null)
      if (job.signal.aborted || !blob) {
        setStatus(`Cancelled — no ${noun} was made.`)
        return
      }
      save(blob, name)
      const short = made instanceof Blob ? 0 : (made?.short ?? 0)
      setStatus(
        `Saved ${name}, ${sizeLabel(blob.size)}.` +
          (short > 0
            ? ` A GIF holds one picture for ${secondsLabel(GIF_HOLD_MOST / 100)} at most, so a still stretch longer than that is cut to it, and the file runs ${secondsLabel(short / 100)} shorter a lap than the stage.`
            : ''),
      )
    } catch (e) {
      setStatus(`Could not make the ${noun}: ${e instanceof Error ? e.message : String(e)}.`)
    } finally {
      if (stop.current === job) stop.current = null
      setBusy(null)
    }
  }

  const thinned = plan.kept < plan.total
  /* ⚠️ THE PICTURES, NOT THE FRAMES: a ping-pong goes there and back, so 123 frames is 244
     pictures — and the sentence once said "123 frames is more than a GIF holds (240)" */
  const pictures = gifImages(playback.keys, playback.frames, playback.mode)
  const fast = playback.fps > GIF_FPS_MOST
  /* ⚠️ AND NOT ONLY ABOVE 50 fps: a frame is whole hundredths, so at 40 fps the GIF plays at 33.3
     and a lap is 20% longer than the stage's. Said when that is more than GIF_OFF_MOST */
  const off = gifOff(playback.fps)
  const drift = !fast && Math.abs(off) > GIF_OFF_MOST
  return (
    <div className="morph-export-box">
      <details className="lab-fold morph-export">
        <summary>Export</summary>
        <p className="muted morph-export-about">
          A PNG sheet of every frame, or a GIF of the morph playing. Both are drawn on this device’s
          CPU, exactly as the filmstrip draws its frames — not captured from the stage, so they look
          like the filmstrip, plain ink, whichever look the stage is in.
        </p>
        <ul className="muted morph-export-plan">
          <li>
            Sheet: {total} frames in {sheet.columns} × {sheet.rows}, {sheet.cell} px each —{' '}
            {sheet.width} × {sheet.height} px.
          </li>
          <li>
            GIF: {GIF_SIZE} × {GIF_SIZE} px, {plan.kept} frames
            {playback.mode === 'pingpong' ? ' there and back' : ''}, {secondsLabel(plan.seconds)} a
            lap, looping for ever.
            {thinned &&
              (playback.mode === 'pingpong'
                ? ` ${total} frames there and back is ${pictures} pictures, more than a GIF here holds (${GIF_MOST}), so it keeps ${plan.kept}: every drawing, and frames spread evenly between, each held longer so the lap is no shorter.`
                : ` ${total} frames is more than a GIF here holds (${GIF_MOST} pictures), so it keeps ${plan.kept}: every drawing, and frames spread evenly between, each held longer so the lap is no shorter.`)}
            {fast &&
              ` A GIF plays at ${GIF_FPS_MOST} fps at most, so at ${playback.fps} fps it runs slower than the stage.`}
            {drift &&
              ` A GIF times its frames in whole hundredths of a second, so at ${playback.fps} fps it plays at ${Number((100 / plan.delay).toFixed(1))} fps and runs ${off > 0 ? 'slower' : 'faster'} than the stage.`}
          </li>
        </ul>
        <div className="lab-controls">
          <button
            className="btn btn-ghost"
            disabled={busy !== null}
            onClick={(e) => void run('sheet', e.currentTarget)}
          >
            ⬇ PNG sheet
          </button>
          <button
            className="btn btn-ghost"
            disabled={busy !== null}
            onClick={(e) => void run('gif', e.currentTarget)}
          >
            ⬇ GIF
          </button>
          {busy && (
            <button
              ref={cancelRef}
              className="btn btn-ghost"
              aria-label={`Cancel the ${NOUN[busy]}`}
              onClick={() => stop.current?.abort()}
            >
              Cancel
            </button>
          )}
        </div>
      </details>
      {/* ⚠️ OUTSIDE THE FOLD: closed mid-run, a fold hides what is inside it, and a live region
          that is not rendered is neither shown nor read — measured in the review, a GIF saved
          with its fold closed said "Saved …" to nobody, and a cut still stretch's warning with
          it. Out here it reads under the closed "Export" too */}
      <p className="morph-export-status" aria-live="polite">
        {status}
      </p>
    </div>
  )
})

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
  ink: string,
) {
  const r = (radius * w) / 2
  ctx.fillStyle = ink
  ctx.strokeStyle = ink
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

/**
 * The whole pad: its drawing, and any stroke a finger is still drawing (with its reflection, while
 * it mirrors), in the pad's tint.
 * ⚠️ ON A CLEAR CANVAS, NOT THE STAGE'S DARK: the dark is the sheet's, behind it (lab.css), so the
 * layers under the pad — onion skin's ghosts and Mirror's line — show through wherever there is no
 * ink, and the ink covers them where there is.
 */
function paintPad(c: HTMLCanvasElement, strokes: Drawing, pens: Pens, ink: string) {
  const ctx = c.getContext('2d')
  if (!ctx) return
  const { width: w, height: h } = c
  ctx.clearRect(0, 0, w, h)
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
  for (const s of strokes) paintStroke(ctx, s.points, s.radius, w, h, ink)
  for (const pen of pens.values())
    for (const s of penInk(pen)) paintStroke(ctx, s.points, s.radius, w, h, ink)
}

/**
 * One ghost stroke, faint, in its keyframe's tint: as drawn for the drawing before, dashed for the
 * drawing after — and a tap, which has no line to dash, a dashed ring where the before is a disc.
 */
function paintGhostStroke(
  ctx: CanvasRenderingContext2D,
  s: Stroke,
  w: number,
  h: number,
  ink: string,
  after: boolean,
) {
  if (!after) {
    paintStroke(ctx, s.points, s.radius, w, h, ink)
    return
  }
  const r = (s.radius * w) / 2
  ctx.strokeStyle = ink
  const one = s.points.length === 1
  const width = one ? Math.max(1, r / 2) : 2 * r
  ctx.lineWidth = width
  ctx.lineCap = 'butt'
  ctx.lineJoin = 'round'
  ctx.setLineDash(ghostDash(width))
  ctx.beginPath()
  if (one) {
    const [x, y] = padPixel(s.points[0], w, h)
    ctx.arc(x, y, Math.max(width / 2, r - width / 2), 0, Math.PI * 2)
  } else
    s.points.forEach((p, i) => {
      const [x, y] = padPixel(p, w, h)
      if (i) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    })
  ctx.stroke()
  ctx.setLineDash([])
}

/** a pad's ghost layer: the drawing before it and the drawing after, each in its own tint, faint */
function paintGhosts(
  c: HTMLCanvasElement,
  before: Drawing | null,
  beforeTint: number,
  after: Drawing | null,
  afterTint: number,
) {
  const ctx = c.getContext('2d')
  if (!ctx) return
  const { width: w, height: h } = c
  ctx.clearRect(0, 0, w, h)
  for (const [drawing, tint, late] of [
    [before, beforeTint, false],
    [after, afterTint, true],
  ] as const) {
    if (!drawing) continue
    const ink = tintCss(swatch(tint))
    ctx.globalAlpha = late ? GHOST.after.alpha : GHOST.before.alpha
    for (const s of drawing) paintGhostStroke(ctx, s, w, h, ink, late)
  }
  ctx.globalAlpha = 1
}

type GhostProps = {
  /** the pad's own backing pixels a side, which this layer matches exactly */
  px: number
  before: Drawing | null
  beforeTint: number
  after: Drawing | null
  afterTint: number
}

/**
 * Onion skin's layer under a pad's canvas: aria-hidden, untouchable (lab.css), and never part of
 * the drawing — the pad's strokes, its count, its Undo, the morph and the files know nothing of it.
 * ⚠️ REPAINTED WHEN A GHOST CHANGES — either neighbour's drawing or tint, or which keyframes they
 * are — or the pad's pixels do, NEVER PER FRAME, and after the browser hands it back blank, as the
 * pad itself is (useRestored).
 */
const GhostLayer = memo(function GhostLayer({
  px,
  before,
  beforeTint,
  after,
  afterTint,
}: GhostProps) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const restored = useRestored(ref)
  useEffect(() => {
    const c = ref.current
    if (!c || px < 1) return
    if (c.width !== px || c.height !== px) {
      c.width = px
      c.height = px
    }
    paintGhosts(c, before, beforeTint, after, afterTint)
  }, [px, before, beforeTint, after, afterTint, restored])
  return <canvas ref={ref} className="morph-pad-ghosts" aria-hidden />
})

type PadProps = {
  id: number
  /** where it stands, which is its name: "Shape C" is the third, whoever drew it */
  index: number
  count: number
  pad: Pad
  tint: number
  radius: number
  /** Mirror on: each stroke begun here is drawn twice, as drawn and reflected */
  mirror: boolean
  /** Onion skin on: the ghost layer is drawn, of `before` and `after` (null past an end) */
  onion: boolean
  before: Drawing | null
  beforeTint: number
  after: Drawing | null
  afterTint: number
  onStroke: (id: number, strokes: Drawing) => boolean
  onFull: (id: number, need: number) => void
  onUndo: (id: number) => void
  onClear: (id: number) => void
  onTint: (id: number, tint: number) => void
  onMove: (id: number, by: -1 | 1) => void
  onRemove: (id: number) => void
}

const PadView = memo(function PadView({
  id,
  index,
  count,
  pad,
  tint,
  radius,
  mirror,
  onion,
  before,
  beforeTint,
  after,
  afterTint,
  onStroke,
  onFull,
  onUndo,
  onClear,
  onTint,
  onMove,
  onRemove,
}: PadProps) {
  const name = keyName(index)
  const ink = tintCss(swatch(tint))
  const ref = useRef<HTMLCanvasElement | null>(null)
  /** ⚠️ ONE PEN PER POINTER (morphPad.ts): two fingers draw two strokes, not one line between */
  const pens = useRef<Pens>(new Map())
  const strokes = useRef(pad.strokes)
  strokes.current = pad.strokes
  const inkNow = useRef(ink)
  inkNow.current = ink
  const restored = useRestored(ref)
  /* the backing pixels a side, for the ghost layer to match exactly */
  const [px, setPx] = useState(0)

  /**
   * The backing store follows the box, at the screen's own pixels (a 3× phone capped at 2×).
   * ⚠️ AND THE SCREEN'S PIXELS CAN CHANGE WITH THE BOX STAYING PUT — a window dragged to a denser
   * monitor — which an observer of the box never hears: measured in the review, a pad kept a
   * 188 px backing store for a 188 css px box after the ratio went from 1 to 2, drawing at half
   * the screen's resolution until something changed the box. A resolution query for the ratio
   * now stops matching when it changes, and is asked again for the new one each time.
   */
  useEffect(() => {
    const c = ref.current
    if (!c || typeof ResizeObserver === 'undefined') return
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const px = Math.max(1, Math.round(c.clientWidth * dpr))
      /* the ghost layer follows from here, on every path that sizes the pad: the box, the ratio */
      setPx(px)
      if (c.width === px && c.height === px) return
      c.width = px
      c.height = px
      paintPad(c, strokes.current, pens.current, inkNow.current)
    }
    const watch = new ResizeObserver(fit)
    watch.observe(c)
    let ratio: MediaQueryList | null = null
    const onRatio = () => {
      listen()
      fit()
    }
    const listen = () => {
      ratio?.removeEventListener('change', onRatio)
      ratio =
        typeof window.matchMedia === 'function'
          ? window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
          : null
      ratio?.addEventListener('change', onRatio)
    }
    listen()
    fit()
    return () => {
      watch.disconnect()
      ratio?.removeEventListener('change', onRatio)
    }
  }, [])

  /* ⚠️ REDRAWN WHEN THE DRAWING OR ITS TINT CHANGES, NEVER PER FRAME: a pad does not move while
     the morph plays, and the pen in progress is painted a segment at a time as it goes */
  useEffect(() => {
    if (ref.current) paintPad(ref.current, pad.strokes, pens.current, ink)
  }, [pad.strokes, ink, restored])

  const at = (e: PointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect()
    return padPoint(e.clientX - r.left, e.clientY - r.top, r.width, r.height)
  }
  const n = pad.strokes.length

  /* ⚠️ ONE TAB STOP FOR EIGHT SWATCHES, the chosen one: eight pads of eight would be sixty-four
     presses between the presets and Add. ← and → choose the next (taken, or App.tsx walks the
     visitor out of the Lab), Home and End the first and last; a row of eight has ends. */
  const onSwatchKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = PALETTE.length - 1
    const to =
      e.key === 'ArrowLeft'
        ? tint - 1
        : e.key === 'ArrowRight'
          ? tint + 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null
    if (to === null || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    const k = Math.max(0, Math.min(last, to))
    onTint(id, k)
    ;(e.currentTarget.children[k] as HTMLElement | undefined)?.focus()
  }

  /**
   * A pen lifted: its stroke joins the drawing, or — refused, because another finger filled the
   * pad first — its ink goes with it.
   * ⚠️ AND THE BROWSER LETTING GO OF THE POINTER IS A LIFT TOO. A pad moved with ← or → while a
   * stroke is on it is a DOM node moved, which releases its capture, and the pointerup then goes
   * to whichever pad now sits under the finger, with no pen for it. Measured in the review
   * (Chromium, mouse and touch): the stroke never joined the drawing, and since every repaint
   * paints the pens still down, its half-drawn ink stayed on the pad under a label that did not
   * count it. So what was drawn up to that moment is kept; after an ordinary pointerup the pen is
   * gone already, and the capture's release finds nothing to do.
   */
  const lift = (pointer: number) => {
    const s = penLift(pens.current, pointer)
    if (s && !onStroke(id, s) && ref.current)
      paintPad(ref.current, strokes.current, pens.current, inkNow.current)
  }

  return (
    <figure className="morph-pad">
      <figcaption>
        <span className="morph-pad-dot" style={{ background: ink }} aria-hidden />
        {name}
      </figcaption>
      <div className="morph-pad-sheet">
        {onion && (
          <GhostLayer
            px={px}
            before={before}
            beforeTint={beforeTint}
            after={after}
            afterTint={afterTint}
          />
        )}
        {mirror && <span className="morph-pad-axis" aria-hidden />}
        <canvas
          ref={ref}
          role="img"
          aria-label={padLabel(name, n)}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return
            /* ⚠️ A FULL PAD SAYS SO AT THE TOUCH. Refused only at the lift, a stroke was painted
               segment by segment, refused, and left on the pad as ink the morph did not have — and
               a mirrored stroke is two strokes, so it needs room for two (80c) */
            const need = mirror ? 2 : 1
            if (roomIn(pad) < need) {
              onFull(id, need)
              return
            }
            const c = e.currentTarget
            const p = at(e)
            penDown(pens.current, e.pointerId, p, radius, mirror)
            const ctx = c.getContext('2d')
            if (ctx)
              for (const s of penInk(pens.current.get(e.pointerId)!))
                paintStroke(ctx, s.points, radius, c.width, c.height, ink)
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
            if (!ctx) return
            paintStroke(ctx, [from, p], pen.radius, c.width, c.height, ink)
            if (pen.mirror)
              paintStroke(
                ctx,
                [mirrorPoint(from), mirrorPoint(p)],
                pen.radius,
                c.width,
                c.height,
                ink,
              )
          }}
          onPointerUp={(e) => lift(e.pointerId)}
          onLostPointerCapture={(e) => lift(e.pointerId)}
          onPointerCancel={(e) => {
            /* the browser took the pointer away mid-stroke: that stroke was never finished, so it
               goes, and the pad is redrawn without it — its reflection with it */
            if (!pens.current.delete(e.pointerId)) return
            if (ref.current) paintPad(ref.current, strokes.current, pens.current, inkNow.current)
          }}
        />
      </div>
      <div className="morph-pad-tools">
        <button
          className="btn btn-ghost"
          aria-label={`Undo in ${name}`}
          disabled={!canUndo(pad)}
          onClick={() => onUndo(id)}
        >
          Undo
        </button>
        <button
          className="btn btn-ghost"
          aria-label={`Clear ${name}`}
          disabled={n === 0}
          onClick={() => onClear(id)}
        >
          Clear
        </button>
      </div>
      <div className="morph-pad-order">
        <button
          className="btn btn-ghost"
          aria-label={`Move ${name} earlier`}
          data-key={id}
          data-tool="earlier"
          disabled={index === 0}
          onClick={() => onMove(id, -1)}
        >
          ←
        </button>
        <button
          className="btn btn-ghost"
          aria-label={`Move ${name} later`}
          data-key={id}
          data-tool="later"
          disabled={index === count - 1}
          onClick={() => onMove(id, 1)}
        >
          →
        </button>
        <button
          className="btn btn-ghost"
          aria-label={`Remove ${name}`}
          data-key={id}
          data-tool="remove"
          disabled={count <= 2}
          onClick={() => onRemove(id)}
        >
          ✕
        </button>
      </div>
      <div
        className="morph-swatches"
        role="group"
        aria-label={`${name} tint`}
        onKeyDown={onSwatchKey}
      >
        {PALETTE.map((p, i) => (
          <button
            key={p.name}
            type="button"
            className="btn btn-ghost morph-swatch"
            aria-label={`${name} tint: ${p.name}`}
            aria-pressed={tint === i}
            tabIndex={tint === i ? 0 : -1}
            style={{ background: tintCss(swatch(i)) }}
            onClick={() => onTint(id, i)}
          />
        ))}
      </div>
    </figure>
  )
})

/* ---------------------------------------------------------------------------- filmstrip -- */

/** backing pixels of a glide thumbnail (56 css px, crisp at 2×), and texels of a melt one's field:
 *  every frame's field is worked out on the CPU, so it is kept small (inkField is ~6 ms at 64²) */
const GLIDE_THUMB = 112
const MELT_THUMB = 64
/** how long the strip waits to hear from its IntersectionObserver before painting everything */
const SILENT_MS = 1500

/* each drawing's melt field once at the thumbnails' size, however many steps and frames use it */
const fieldOf = new WeakMap<Drawing, Float32Array>()

/** a thumbnail asks to be told when it comes near the strip's view; it gets back a goodbye */
type Watch = (el: Element, near: (yes: boolean) => void) => () => void

type ThumbProps = {
  k: number
  total: number
  t: number
  pair: Pair | undefined
  style: Style
  fields: Fields | null
  /** the ink this frame is drawn in: the step's two tints blended at t, as the stage blends them */
  colour: string
  current: boolean
  /** the strip's one tab stop: the focused thumbnail while focus is in the row, else the current */
  stop: boolean
  /** null: paint now, as there is nothing to say whether this frame is near the view */
  watch: Watch | null
  onPick: (k: number) => void
}

const Thumb = memo(function Thumb({
  k,
  total,
  t,
  pair,
  style,
  fields,
  colour,
  current,
  stop,
  watch,
  onPick,
}: ThumbProps) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const box = useRef<HTMLButtonElement | null>(null)
  const restored = useRestored(ref)
  const [inView, setInView] = useState(false)
  const near = !watch || inView
  useEffect(() => {
    const b = box.current
    if (!watch || !b) return
    return watch(b, setInView)
  }, [watch])

  /* what is on the canvas now, so coming back into view repaints only a frame that changed */
  const painted = useRef<readonly unknown[] | null>(null)
  /* ⚠️ PAINTED WHEN ITS FRAME CHANGES — the drawings, the count, the easing, the style or the
     tint — and never because the playhead moved: that only moves the highlight. And only once it
     is near the strip's view: 834 frames painted on opening was the whole cost of opening it */
  useEffect(() => {
    const c = ref.current
    if (!c || !near) return
    const inputs = [pair, t, style, fields, colour, restored]
    const was = painted.current
    if (was && inputs.every((v, i) => v === was[i])) return
    painted.current = inputs
    const melt = style === 'melt' && fields
    const size = melt ? MELT_THUMB : GLIDE_THUMB
    if (c.width !== size) {
      c.width = size
      c.height = size
    }
    const ctx = c.getContext('2d')
    if (ctx) paintFrame(ctx, size, { pair, t, style, fields, colour })
  }, [near, pair, t, style, fields, colour, restored])

  return (
    <button
      ref={box}
      type="button"
      className="morph-thumb"
      aria-label={frameLabel(k, total)}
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
  pairs: readonly Pair[]
  keys: readonly Key[]
  playback: Playback
  easing: Easing
  style: Style
  at: number
  onPick: (k: number) => void
}

/** Every frame of the morph at once, drawn on the CPU, so it works with no GPU at all. */
function Filmstrip({ pairs, keys, playback, easing, style, at, onPick }: FilmstripProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const { keys: count, frames } = playback
  const total = totalFrames(playback)
  /* each frame's step and t, and its ink, once per change to the frames or the drawings — not
     per frame of playback, which moves only the highlight */
  const places = useMemo(
    () => Array.from({ length: total }, (_, k) => tAt(k, { keys: count, frames }, easing)),
    [total, count, frames, easing],
  )
  const colours = useMemo(
    () => places.map(({ step, t }) => tintCss(tintAt(keys, pairs, step, t))),
    [places, keys, pairs],
  )
  /* melt's fields once per drawing (cached across edits), each step's two by meltLayers — an
     empty pad's end melts from its neighbour's field, as on the stage */
  const fields = useMemo(() => {
    if (style !== 'melt') return null
    const own = keys.map(({ pad }, j) => {
      const src = meltSource(pairs, j)
      if (!src) return null
      let f = fieldOf.get(pad.strokes)
      if (!f) fieldOf.set(pad.strokes, (f = inkField(src, MELT_THUMB)))
      return f
    })
    return stepFields(own, pairs)
  }, [style, keys, pairs])

  /**
   * ⚠️ PAINTED AS THEY COME NEAR THE STRIP'S VIEW, AND ALL AT ONCE IF NOTHING SAYS WHICH ARE.
   * Eight drawings at 120 frames a step is 834 thumbnails, and painting each on opening is the
   * whole cost of opening it. An IntersectionObserver rooted at the strip says which are within
   * a screen of its view. But HomeSnake.tsx measured one reporting NOTHING in an embedded view,
   * and a frame whose only paint signal never speaks is a blank frame for good — so a strip that
   * has heard nothing after SILENT_MS stops waiting and paints every frame, as it does where
   * there is no IntersectionObserver at all.
   */
  const [watching, setWatching] = useState(() => typeof IntersectionObserver === 'function')
  const registry = useRef(new Map<Element, (yes: boolean) => void>())
  const observer = useRef<IntersectionObserver | null>(null)
  useEffect(() => {
    const strip = ref.current
    if (!watching || !strip) return
    const told = registry.current
    let heard = false
    const io = new IntersectionObserver(
      (entries) => {
        heard = true
        for (const e of entries) told.get(e.target)?.(e.isIntersecting)
      },
      { root: strip, rootMargin: '0px 640px' },
    )
    observer.current = io
    for (const el of told.keys()) io.observe(el)
    const quiet = window.setTimeout(() => {
      if (!heard) setWatching(false)
    }, SILENT_MS)
    return () => {
      window.clearTimeout(quiet)
      io.disconnect()
      observer.current = null
    }
  }, [watching])
  const watch = useCallback<Watch>((el, near) => {
    registry.current.set(el, near)
    observer.current?.observe(el)
    return () => {
      registry.current.delete(el)
      observer.current?.unobserve(el)
    }
  }, [])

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
  }, [at, total])

  /**
   * ⚠️ ONE TAB STOP, NOT ONE PER FRAME: only one thumbnail takes Tab (the rest are -1), and the
   * arrows, Home and End move inside the row. The stop is the current frame until focus comes in,
   * and then the FOCUSED one until it leaves: kept on the playhead while the morph played, it ran
   * ahead of focus, so each Tab landed on whichever frame the playhead had reached (measured 22 Dec
   * 2026: 39 presses at 120 frames before one left the strip). At 120 frames a thumbnail apiece was
   * 120 presses between Play and the pads. The keys are TAKEN (preventDefault), because App.tsx
   * walks between rooms on any arrow nobody answered: ArrowRight on a thumbnail went from the Lab
   * to #contact. The row has ends — the last frame is a wall, not a way round to the first — and
   * focus moves without scrolling the page; the effect above brings the frame into the strip's own
   * view.
   */
  const [focused, setFocused] = useState<number | null>(null)
  const stop = focused === null ? at : Math.min(focused, total - 1)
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
      End: total - 1,
    }
    const to = moves[e.key]
    if (to === undefined) return
    e.preventDefault()
    const k = Math.max(0, Math.min(total - 1, to))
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
      {places.map(({ step, t }, k) => (
        <Thumb
          key={k}
          k={k}
          total={total}
          t={t}
          pair={pairs[step]}
          style={style}
          fields={fields?.[step] ?? null}
          colour={colours[k]}
          current={k === at}
          stop={k === stop}
          watch={watching ? watch : null}
          onPick={onPick}
        />
      ))}
    </div>
  )
}
