import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  MORPH_GIF_BYTES,
  MOTION_WIDTHS,
  fileNameFor,
  morphGifBytes,
  morphGifOf,
  save,
  sizeLabel,
} from './export'
import { bakeCount, DRAWING_FPS_MOST, type BakeHow } from './morphBake'
import { MORPH_PRESETS } from './morphPresets'
import { loopFrames, MAX_FRAMES, paintDrawing, type Drawing } from './strokes'
import {
  BETWEEN_MIN,
  MORPH_FPS_MAX,
  MORPH_FPS_MIN,
  MORPH_MOST,
  betweenCap,
  keysOf,
  morphPicture,
  morphSteps,
  type MorphKeys,
  type MorphMode,
} from './tween'
import { motionReduced } from '../ui/motion'

/**
 * The morph studio: the frames you drew, with the pictures between them made for you.
 *
 * ⚠️ IT TAKES THE ROOM OVER, LIKE THE MAP MAKER, AND HANDS IT BACK UNCHANGED — until Bake to frames
 * is pressed. Everything else here is a preview of strokes the tween makes; nothing is written into
 * the drawing, so there is nothing to undo and nothing for a friend drawing with you to receive.
 * Closing it puts you back exactly where you were. Bake is the one way out that changes the page,
 * and it is the ROOM that does it (onBake), because the undo step, the strokes' names and the reel
 * are all the room's: see morphBake.ts for what it makes and what it refuses.
 *
 * ⚠️ ITS OWN CANVAS, NOT THE BOARD. The board is the drawing and the room repaints it on its own
 * schedule; a preview painting into it would be a second writer to the one surface the room
 * promises only it touches.
 */

const MODES: Array<[MorphMode, string]> = [
  ['loop', '🔁 Loop'],
  ['pingpong', '↔ Ping-pong'],
  ['once', '→ Once'],
]

/** The keys to morph between: your frames, or one of the presets. */
type Source = 'frames' | string

/** Width over height, kept to a shape a screen can show — as sizeOf in export.ts does. */
const shapeOf = (ratio: number) => (ratio > 0.05 && ratio < 20 ? ratio : 1)

/** with nobody to ask, every key is the studio's — which is how it is as a page of its own */
const EVERY_KEY = () => true

type BakeProps = {
  /** Put the morph into the drawing. A sentence when it will not go, or null when it is done. */
  onBake?: (how: BakeHow) => string | null
  /** Why it cannot be pressed at all just now, when there is a reason. */
  bakeOff?: string
}

export function MorphStudio({
  art,
  ownsKey = EVERY_KEY,
  onClose,
  onBake,
  bakeOff,
}: {
  art: Drawing
  /**
   * Is this key the room's to act on? The room the studio is drawn in answers, because in a
   * canvas window it is one room of several and only it knows where the hands are — see ownsKey
   * in PaintRoom.
   */
  ownsKey?: (e: KeyboardEvent) => boolean
  onClose: () => void
} & BakeProps) {
  const frames = useMemo(() => loopFrames(art), [art])
  const own = frames.length >= 2
  const [source, setSource] = useState<Source>(own ? 'frames' : MORPH_PRESETS[0].id)
  const [mode, setMode] = useState<MorphMode>('loop')
  const [between, setBetween] = useState(6)
  const [fps, setFps] = useState(12)
  const [eased, setEased] = useState(true)
  const [at, setAt] = useState(0)
  /* ⚠️ IT PLAYS ON ITS OWN, unless somebody has asked the page to keep still — then it waits on
     the first key for a press, which is a choice they make rather than one made for them */
  /* motionReduced, never the media query: the site has its own switch, which the query cannot
     see (scripts/motion-sweep.test.mjs holds every file to this) */
  const [playing, setPlaying] = useState(() => !motionReduced())
  const [width, setWidth] = useState(MOTION_WIDTHS[1][1])
  const [busy, setBusy] = useState<string | null>(null)
  const [made, setMade] = useState<{ url: string; bytes: number } | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)

  const preset = MORPH_PRESETS.find((p) => p.id === source)
  /* ⚠️ "frames" chosen with fewer than two to morph falls back to the first preset rather than
     showing an empty stage — it can only happen if the drawing changed under an open studio */
  const usePreset = preset ?? (own ? null : MORPH_PRESETS[0])
  const base = useMemo<Pick<Drawing, 'ratio' | 'bg' | 'name'>>(
    () =>
      usePreset
        ? { ratio: usePreset.ratio, bg: usePreset.bg, name: usePreset.label }
        : { ratio: art.ratio, bg: art.bg, name: art.name },
    [usePreset, art],
  )
  const keys = useMemo<MorphKeys>(
    () => (usePreset ? { still: usePreset.still, keys: usePreset.keys } : keysOf(art, frames)),
    [usePreset, art, frames],
  )
  const cap = betweenCap(keys.keys.length, mode)
  const each = Math.max(BETWEEN_MIN, Math.min(cap, between))
  const steps = useMemo(() => morphSteps(keys.keys.length, each, mode), [keys, each, mode])
  const count = steps.length
  const now = Math.min(at, count - 1)
  const step = steps[now]

  /* the playhead stays inside the pictures there are when there are suddenly fewer of them */
  useEffect(() => {
    if (at > count - 1) setAt(Math.max(0, count - 1))
  }, [at, count])

  /**
   * ⚠️ A TIMER, NOT requestAnimationFrame, for the same reason the room's frame player is one: the
   * speed is a number of pictures a second that somebody chose, and a picture is held until the
   * next is due — there is nothing between two pictures to animate.
   */
  useEffect(() => {
    if (!playing || count < 2) return
    const id = window.setInterval(
      () => setAt((a) => (a + 1 < count ? a + 1 : mode === 'once' ? a : 0)),
      Math.round(1000 / fps),
    )
    return () => window.clearInterval(id)
  }, [playing, count, fps, mode])
  /* once through and it stops on the last key, so ▶ means "again" rather than nothing */
  useEffect(() => {
    if (playing && mode === 'once' && at >= count - 1) setPlaying(false)
  }, [playing, mode, at, count])

  const stage = useRef<HTMLCanvasElement>(null)
  const [stageWidth, setStageWidth] = useState(0)
  useEffect(() => {
    const c = stage.current
    if (!c || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setStageWidth(c.clientWidth))
    ro.observe(c)
    setStageWidth(c.clientWidth)
    return () => ro.disconnect()
  }, [])

  const picture = useMemo(
    () => (step ? morphPicture(base, keys, step, eased) : null),
    [base, keys, step, eased],
  )
  useEffect(() => {
    const c = stage.current
    if (!c || !picture) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.max(1, stageWidth || c.clientWidth || 320)
    const h = Math.max(1, Math.round(w / shapeOf(base.ratio)))
    if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr)
    if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr)
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    paintDrawing(ctx, picture, w, h)
  }, [picture, stageWidth, base.ratio])

  /* what the bake said when it would not go, about the settings it was asked with */
  const [bakeSaid, setBakeSaid] = useState<string | null>(null)

  /* a made file belongs to the settings it was made with; change one and it is not that file —
     so "Saved, 412 KB." goes too, and the line that says how long a lap is comes back */
  useEffect(() => {
    setTrouble(null)
    setMade(null)
    setBakeSaid(null)
  }, [source, mode, each, fps, eased, width])
  useEffect(() => () => void (made && URL.revokeObjectURL(made.url)), [made])

  /**
   * ⚠️ A REF FOR onClose, AND FOCUS ONCE. The room passes an inline arrow, so onClose is a new
   * function on every render of the room — and an effect that depended on it moved focus back to
   * ← Back every time a replay ticked or a friend's stroke arrived. dialogContract.ts records the
   * same bug and the same fix.
   */
  const close = useRef(onClose)
  close.current = onClose
  const back = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    back.current?.focus()
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t && t.tagName === 'SELECT') return
      /* ⚠️ ONLY AN ESCAPE MEANT FOR THE STUDIO. The help overlay and the settings menu listen on
         the window too; an Escape that closes one of them must not take the studio with it */
      if (t && t !== document.body && !root.current?.contains(t)) return
      /* ⚠️ AND IN A CANVAS WINDOW, ONLY WHILE THE HANDS ARE IN THIS ROOM. An Escape from nowhere
         after a press in the window beside this one is that window's to answer, and closing the
         studio for it throws away every setting made here */
      if (!ownsKey(e)) return
      close.current()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [busy, ownsKey])

  /* ⚠️ LEAVING THE ROOM MID-EXPORT STOPS IT. Otherwise the file still downloaded in whatever room
     was open by then, and its preview URL was made after the last cleanup and never released. */
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )

  const tooMany = count > MORPH_MOST
  const tooBig = !tooMany && morphGifBytes(base.ratio, width, count) > MORPH_GIF_BYTES
  const run = async () => {
    setPlaying(false)
    setMade(null)
    setTrouble(null)
    setBusy('Starting…')
    try {
      const blob = await morphGifOf(
        base,
        keys,
        steps,
        { eased, width, fps, once: mode === 'once' },
        (a, b) => {
          if (!alive.current) throw new Error('left')
          setBusy(`Picture ${a} of ${b}…`)
        },
      )
      if (!alive.current) return
      if (!blob) {
        setTrouble('This browser could not make the GIF.')
        return
      }
      save(blob, fileNameFor({ ...art, name: `${base.name || 'drawing'} morph` }, 'gif'))
      setMade({ url: URL.createObjectURL(blob), bytes: blob.size })
    } catch {
      /* out of memory on a big one, most likely — say so rather than going quiet */
      if (alive.current) setTrouble('The GIF could not be made. Try a smaller size.')
    } finally {
      if (alive.current) setBusy(null)
    }
  }

  /**
   * What Bake would do, or why it will not, said beside the button before it is pressed.
   *
   * ⚠️ THE COUNT IS THE DRAWING'S AND NOT THE PREVIEW'S. A frame named "hurt" is never in the
   * morph, and it is still a frame, so it follows the reel and takes one of the sixty.
   */
  const how: BakeHow = { each, mode, eased, fps }
  const bakes = usePreset ? 0 : bakeCount(art, how)
  const bakeStop =
    bakeOff ??
    (usePreset
      ? 'Examples cannot be baked. Pick your own frames.'
      : bakes > MAX_FRAMES
        ? `That is ${bakes} frames. A drawing holds ${MAX_FRAMES}. Use fewer in-betweens.`
        : null)

  const key = step && step.t === 0 ? step.from + 1 : null
  const shape = shapeOf(base.ratio)
  const seconds = Math.round((count / fps) * 10) / 10

  return (
    <section ref={root} className="paint-morph" aria-label="Morph">
      <div className="paint-morph-head">
        <button ref={back} className="btn is-on" onClick={onClose} disabled={!!busy}>
          ← Back to drawing
        </button>
        <label className="paint-morph-source">
          <span className="muted">Morph</span>
          <select
            className="viz-select"
            value={usePreset ? usePreset.id : 'frames'}
            onChange={(e) => {
              setSource(e.target.value)
              setAt(0)
            }}
          >
            <option value="frames" disabled={!own}>
              {own ? `Your ${frames.length} frames` : 'Your frames (draw two or more)'}
            </option>
            {MORPH_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                Example: {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!own && (
        <p className="muted paint-morph-hint">
          To morph your own drawing, turn on 🎬 Frames and draw each pose on its own frame. Lines
          pair up in the order you drew them.
        </p>
      )}

      <canvas
        ref={stage}
        className="paint-morph-stage"
        style={
          {
            background: base.bg ?? '#ffffff',
            aspectRatio: String(shape),
            '--morph-ar': String(shape),
          } as CSSProperties
        }
        role="img"
        aria-label={`Picture ${now + 1} of ${count}`}
      />

      <div className="paint-morph-play">
        <button
          className="btn"
          onClick={() => {
            if (!playing && mode === 'once' && now >= count - 1) setAt(0)
            setPlaying((v) => !v)
          }}
          disabled={count < 2}
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? '⏸' : '▶️'}
        </button>
        <input
          type="range"
          className="paint-morph-scrub"
          min={0}
          max={Math.max(0, count - 1)}
          step={1}
          value={now}
          aria-label="Picture"
          aria-valuetext={`Picture ${now + 1} of ${count}${key ? `, key ${key}` : ''}`}
          onChange={(e) => {
            setPlaying(false)
            setAt(Number(e.target.value))
          }}
        />
        <span className="muted paint-morph-at">
          {now + 1} / {count}
          {key ? ` · key ${key}` : ''}
        </span>
      </div>

      <div className="paint-morph-modes" role="group" aria-label="How it plays">
        {MODES.map(([m, label]) => (
          <button
            key={m}
            className={'btn' + (mode === m ? ' is-on' : '')}
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="paint-morph-dials">
        <label className="paint-morph-dial">
          <span className="muted">Between keys: {each}</span>
          <input
            type="range"
            min={BETWEEN_MIN}
            max={Math.max(BETWEEN_MIN, cap)}
            step={1}
            value={each}
            onChange={(e) => setBetween(Number(e.target.value))}
          />
        </label>
        <label className="paint-morph-dial">
          <span className="muted">Speed: {fps} fps</span>
          <input
            type="range"
            min={MORPH_FPS_MIN}
            max={MORPH_FPS_MAX}
            step={1}
            value={fps}
            onChange={(e) => setFps(Number(e.target.value))}
          />
        </label>
        <label className="paint-morph-ease">
          <input type="checkbox" checked={eased} onChange={(e) => setEased(e.target.checked)} />
          <span>Ease in and out</span>
        </label>
      </div>

      <div className="paint-morph-save">
        <span className="paint-save-kinds" role="group" aria-label="GIF size">
          {MOTION_WIDTHS.map(([label, px]) => (
            <button
              key={px}
              className={'btn' + (width === px ? ' is-on' : '')}
              aria-pressed={width === px}
              onClick={() => setWidth(px)}
            >
              {label}
            </button>
          ))}
        </span>
        <button className="btn" onClick={run} disabled={!!busy || tooMany || tooBig || count < 2}>
          ⤓ Save GIF
        </button>
        <span className="muted paint-morph-says" role="status">
          {busy ??
            trouble ??
            (tooMany
              ? `${count} pictures is more than one GIF can hold here (${MORPH_MOST}). Use fewer frames.`
              : tooBig
                ? `${count} pictures this size is more than one GIF can hold here. Pick a smaller size or fewer in-betweens.`
                : made
                  ? `Saved, ${sizeLabel(made.bytes)}.`
                  : `${count} pictures, ${seconds} seconds a lap.`)}
        </span>
      </div>
      {/* ⚠️ UNDER THE GIF AND NOT BESIDE IT. One makes a file and leaves the drawing alone; this
          replaces the drawing's frames, so the sentence that says so sits on the same line. */}
      {onBake && (
        <div className="paint-morph-bake">
          <button
            className="btn"
            onClick={() => {
              setPlaying(false)
              setBakeSaid(onBake(how))
            }}
            disabled={!!busy || !!bakeStop}
          >
            Bake to frames
          </button>
          <span className="muted paint-morph-says" role="status">
            {bakeStop ??
              bakeSaid ??
              `Makes ${bakes} frames. A drawing holds ${MAX_FRAMES}. Undo takes it back.` +
                (fps > DRAWING_FPS_MOST
                  ? ` Plays at ${DRAWING_FPS_MOST} fps, the most a drawing can.`
                  : '')}
          </span>
        </div>
      )}
      {made && (
        <div className="paint-save-made">
          {/* the file itself, played by the browser's own decoder — see SaveArt */}
          <img src={made.url} alt="The morph as it was saved" />
        </div>
      )}
    </section>
  )
}
