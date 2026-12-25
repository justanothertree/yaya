import { useRef, useState, type KeyboardEvent } from 'react'
import { noteOff, noteOn } from '../audio/synth'
import { motionReduced } from '../ui/motion'
import { touchOnly } from '../ui/pointerKind'
import {
  INKS,
  RATIOS,
  pendulumsFor,
  semitones,
  swingEnds,
  type Pendulums,
  type RatioId,
} from './harmonograph'
import { createHarmonograph, type HarmonographView } from './harmonographEngine'
import { LabStage } from './LabStage'

type Props = {
  running: boolean
  setRunning: (r: boolean | ((r: boolean) => boolean)) => void
  onAdapter: (adapter: GPUAdapter, format: GPUTextureFormat) => void
}

const RATIO_IDS = Object.keys(RATIOS) as RatioId[]
/** the pen's time between samples, seconds: short enough that a segment is under a pixel or so */
const SEG = 0.0015
/** how much faster than real time the pen moves, so a whole figure draws in about fifteen seconds */
const SPEEDS = { steady: ['Steady', 5], quick: ['Quick', 18] } as const
type Speed = keyof typeof SPEEDS
const SPEED_IDS = Object.keys(SPEEDS) as Speed[]
/** the swing's fade, a second of pen time */
const FADE = 0.035
/** the pen time a figure is finished at */
const END = swingEnds(FADE)

/**
 * A harmonograph: flick the paper to swing the pendulums, and the pen draws their figure as they
 * slow. Choose the ratio they swing in — each one an interval you can hear — and nudge it off true
 * to make the figure turn.
 */
export function HarmonographDemo({ running, setRunning, onAdapter }: Props) {
  const [live, setLive] = useState(false)
  const [ratio, setRatio] = useState<RatioId>('fifth')
  const [detune, setDetune] = useState(0.006)
  const [speed, setSpeed] = useState<Speed>('steady')
  const [sound, setSound] = useState(true)
  const now = useRef({ ratio, detune, speed, sound })
  now.current = { ratio, detune, speed, sound }
  const runningRef = useRef(running)
  runningRef.current = running

  const engine = useRef<HarmonographView | null>(null)
  /** the drawing in progress: its pendulums, how far along the pen is, and its ink */
  const drawing = useRef<{ p: Pendulums; t: number; ink: number } | null>(null)
  const inks = useRef(0)
  const press = useRef<{ x: number; y: number } | null>(null)
  const notes = useRef(0)
  const wiped = useRef<() => void>(() => {})

  const play = (r: RatioId) => {
    if (!now.current.sound) return
    for (const midi of [57, 57 + semitones(r)]) {
      const id = `harmonograph-${notes.current++}`
      noteOn(id, 'vibes', midi)
      window.setTimeout(() => noteOff(id), 900)
    }
  }

  /**
   * a new drawing over whatever is on the paper, from a flick (fractions of the canvas). One that
   * nobody `asked` for is only set up: it plays no notes and does not start the room.
   */
  const swing = (flick: readonly [number, number], r = now.current.ratio, asked = true) => {
    drawing.current = {
      p: pendulumsFor(r, now.current.detune, FADE, flick),
      t: 0,
      ink: INKS[inks.current++ % INKS.length],
    }
    if (!asked) return
    play(r)
    if (!running) setRunning(true)
  }

  /** a clean sheet, and it is seen at once: a still room draws no next frame to show it */
  const clean = () => {
    engine.current?.clear()
    wiped.current()
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target !== e.currentTarget) return
    const k = e.key.toLowerCase()
    if (k === ' ' || k === 'enter') swing([0.7, 0.4 * (Math.random() - 0.5)])
    else if (k === 'c') clean()
    else if (/^[1-5]$/.test(k)) setRatio(RATIO_IDS[Number(k) - 1])
    else if (k === 's') setSpeed((s) => (s === 'steady' ? 'quick' : 'steady'))
    else return
    e.preventDefault()
  }

  return (
    <div className="lab-keys" tabIndex={0} onKeyDown={onKey} aria-label="Harmonograph">
      <LabStage
        label="A pen on swinging pendulums drawing a looping figure that spirals inwards"
        running={running}
        onAdapter={onAdapter}
        onLive={setLive}
        make={async ({ device, context, format, canvas }) => {
          const v = await createHarmonograph(device, context, format, canvas)
          engine.current = v
          /* it opens swinging — except under reduced motion, where the room is still until
             somebody asks (GpuLab): the figure is there, finished, and its interval is not played.
             There is no Run here; a flick, a key or a ratio swings it, as asking always has.
             With motion allowed, a still room here is a pause carried over from the toy before,
             and the swing lifts it, with its two notes, as it always has */
          if (!drawing.current) swing([0.8, 0.35], now.current.ratio, !motionReduced())
          else drawing.current.t = 0 // a Try again: the paper is new, so the pen starts over
          /** `segments` more of the pen's path; none shows the paper as it is */
          const lay = (segments: number) => {
            const d = drawing.current
            const first = d?.t ?? 0
            if (d) d.t += segments * SEG
            v.frame({
              first,
              dt: SEG,
              segments,
              colour: d?.ink ?? 0,
              pendulums: d?.p ?? pendulumsFor('unison', 0, 1, [0, 0]),
            })
          }
          const draw = (dt: number) => {
            const d = drawing.current
            const swinging = d && dt > 0 && d.t < END
            lay(
              swinging ? Math.ceil((SPEEDS[now.current.speed][1] * Math.min(dt, 1 / 20)) / SEG) : 0,
            )
          }
          /* ⚠️ A STILL ROOM GETS THE WHOLE FIGURE AT ONCE. The pen only moves while the room does,
             so under reduced motion this opened on blank paper, and with no Run button nothing said
             there was more to it; turning the phone blanked a finished figure the same way. The ink
             is added a segment at a time whatever order they come in, so this is the very figure
             the pen would have reached, in one frame */
          const finish = () => {
            const d = drawing.current
            if (d && d.t < END && !runningRef.current) lay(Math.ceil((END - d.t) / SEG))
          }
          if (motionReduced()) finish()
          /* a figure cleaned off a still sheet is over: kept, turning the phone would draw it back */
          wiped.current = () => {
            if (runningRef.current) return
            drawing.current = null
            lay(0)
          }
          return {
            frame: draw,
            resize: () => {
              v.paper([canvas.width, canvas.height])
              if (drawing.current) drawing.current.t = 0
              finish()
            },
            destroy: () => {
              v.destroy()
              engine.current = null
              wiped.current = () => {}
            },
          }
        }}
        onPointerDown={(e) => {
          press.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerUp={(e) => {
          const p = press.current
          press.current = null
          if (!p) return
          const r = e.currentTarget.getBoundingClientRect()
          const s = Math.min(r.width, r.height)
          const flick: [number, number] = [(e.clientX - p.x) / s, (e.clientY - p.y) / s]
          /* a tap with no flick swings it gently, a different way each time */
          swing(
            Math.hypot(...flick) < 0.03
              ? [0.5 * Math.cos(inks.current), 0.5 * Math.sin(inks.current)]
              : flick,
          )
        }}
      />

      {live && (
        <div className="lab-controls">
          <div className="lab-group" role="group" aria-label="The pendulums' ratio">
            {RATIO_IDS.map((id) => (
              <button
                key={id}
                className="btn btn-ghost"
                aria-pressed={ratio === id}
                onClick={() => {
                  setRatio(id)
                  swing([0.8, 0.3], id)
                }}
              >
                {RATIOS[id].name}
              </button>
            ))}
          </div>
          <label className="appearance-slider lab-flow">
            <span className="muted">Detune</span>
            <input
              type="range"
              min={0}
              max={0.03}
              step={0.001}
              value={detune}
              onChange={(e) => setDetune(Number(e.target.value))}
            />
            <span className="appearance-slider-val">{(detune * 100).toFixed(1)}%</span>
          </label>
          <div className="lab-group" role="group" aria-label="How fast it draws">
            {SPEED_IDS.map((s) => (
              <button
                key={s}
                className="btn btn-ghost"
                aria-pressed={speed === s}
                onClick={() => setSpeed(s)}
              >
                {SPEEDS[s][0]}
              </button>
            ))}
          </div>
          <button className="btn btn-ghost" onClick={clean}>
            ✕ Clean paper
          </button>
          <button
            className="btn btn-ghost"
            aria-pressed={sound}
            onClick={() => setSound((s) => !s)}
          >
            <span aria-hidden>{sound ? '🔊' : '🔇'}</span> Sound
          </button>
        </div>
      )}

      {live && (
        <p className="muted lab-hint">
          Flick the paper to swing the pendulums — the harder and which way you flick decide the
          swing — and the pen draws their figure as they slow, each new drawing in a new ink over
          the last. The ratio is how the pendulums' speeds compare, and each one is a musical
          interval you hear as it starts: 2:3 a fifth, 1:2 an octave. Detune puts them a little off
          true, and the figure turns as it fades. Every frame the GPU gives each piece of the pen's
          path its own thread to ink in.
          {!touchOnly() && ' Keys, once it has focus: Space swings, 1–5 ratio, S speed, C clean.'}
        </p>
      )}
    </div>
  )
}
