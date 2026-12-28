import { useEffect, useRef, useState, type PointerEventHandler } from 'react'
import { flushSync } from 'react-dom'
import { stepSeconds } from './swarm'

/**
 * The part of every Lab demo that is not the demo: asking for a GPU, saying why there is none,
 * sizing the canvas, running the loop, counting frames, and tearing all of it down together.
 *
 * ⚠️ EVERY WAY THIS CAN FAIL HAS ITS OWN SENTENCE, because they are different problems with
 * different fixes and "WebGPU unavailable" covers all of them badly. No `navigator.gpu` is the
 * browser; no adapter is the browser refusing THIS machine (a blocklisted driver, or a GPU
 * process that crashed earlier); a pipeline error is the demo's code; a lost device is the OS or
 * the driver taking the GPU back. Every one but the first offers Try again: a lost GPU comes back,
 * a GPU process restarts and has an adapter again, and a fault may not happen twice. Only a
 * browser with no WebGPU at all has nothing to try.
 *
 * ⚠️ ONE DEVICE PER DEMO, NOT ONE FOR THE ROOM. Switching demo unmounts this and asks for a new
 * device. Sharing one would save ~100ms on a switch and cost a demo's leaked buffer or error
 * scope landing on the next one — and a lost device would take every demo down at once.
 */

export type Phase =
  | { kind: 'starting' }
  | { kind: 'no-webgpu' }
  | { kind: 'no-adapter' }
  | { kind: 'running' }
  | { kind: 'failed'; why: string }
  | { kind: 'lost'; why: string }

/** What a demo is given to build itself on. */
export type Gpu = {
  adapter: GPUAdapter
  device: GPUDevice
  context: GPUCanvasContext
  format: GPUTextureFormat
  canvas: HTMLCanvasElement
}

/** What a demo hands back: something to draw a frame and something to let go. */
export type Running = {
  /**
   * advance by `dt` seconds and draw; 0 draws where it stands — and is asked again whenever the toy
   * re-renders while paused, so it must be safe to ask any number of times: asked again, it draws
   * the same picture — no queued burst lands, no camera eases (stillFrame.test.tsx asks every toy
   * twice).
   *
   * `false` means nothing reached the GPU this time (a toy whose last frame is still on it skips
   * one), and the fps badge does not count it; any other answer, nothing included, counts — so a
   * toy that says nothing is counted on every frame, as it always was.
   */
  frame(dt: number): boolean | void
  /** the canvas changed size (its width and height are already the new ones) */
  resize?(): void
  destroy(): void
}

type Props = {
  /** builds the demo once per device; the latest one is used, so it need not be stable */
  make: (gpu: Gpu) => Promise<Running>
  /** advancing, or only drawing when something changes */
  running: boolean
  label: string
  onAdapter?: (adapter: GPUAdapter, format: GPUTextureFormat) => void
  /** whether a demo is up and drawing — its controls have nothing to control until it is */
  onLive?: (live: boolean) => void
  /** every change of phase, for a demo with controls that work without a GPU and want to say so
   *  under the stage (the Morph's pads and filmstrip) */
  onPhase?: (phase: Phase) => void
  /** the corner's frame rate, on unless a demo says otherwise. ⚠️ It counts every tick of this loop
   *  that the demo does not answer `false` to (`frame`, above). The Morph draws only when its frame
   *  changes and answers nothing either way, so on its stage it read "60 fps" beside a Speed control
   *  saying "12 fps". */
  showFps?: boolean
  onPointerDown?: PointerEventHandler<HTMLCanvasElement>
  onPointerMove?: PointerEventHandler<HTMLCanvasElement>
  onPointerUp?: PointerEventHandler<HTMLCanvasElement>
  /** how many backing pixels per CSS pixel at most; the default caps a 3× phone at 2× */
  maxDpr?: number
}

/** a gap between frames longer than this is a stall or a hidden tab, not a frame rate */
const STALL_MS = 1000

export function LabStage({
  make,
  running,
  label,
  onAdapter,
  onLive,
  onPhase,
  showFps = true,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  maxDpr = 2,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'starting' })
  const [boot, setBoot] = useState(0)
  const [fps, setFps] = useState<number | null>(null)

  /* the loop reads these every frame; a re-render must not restart it */
  const makeRef = useRef(make)
  makeRef.current = make
  const onAdapterRef = useRef(onAdapter)
  onAdapterRef.current = onAdapter
  const runningRef = useRef(running)
  runningRef.current = running
  const maxDprRef = useRef(maxDpr)
  maxDprRef.current = maxDpr
  const onLiveRef = useRef(onLive)
  onLiveRef.current = onLive
  const live = phase.kind === 'running'
  useEffect(() => onLiveRef.current?.(live), [live])
  const onPhaseRef = useRef(onPhase)
  onPhaseRef.current = onPhase
  useEffect(() => onPhaseRef.current?.(phase), [phase])

  /* ⚠️ A PAUSED TOY STILL CHANGES, AND NOTHING ELSE DRAWS IT. The loop draws only while running,
     and a paused toy's controls still change what its frame shows — a level, a colour, a part
     laid, a whole picture in Vision, which has no motion at all. The canvas went on showing the
     old one until something else forced a frame — in toy after toy, by the Lab audit of Dec 2026,
     and under reduced motion the whole room starts paused. So every render of the toy —
     the pause itself is one — marks its picture unseen, and the next paused frame draws it once.
     ⚠️ THE NEXT FRAME, NOT THIS EFFECT: React runs a child's effects before its parent's, so from
     here the toy's own effects, where several push an edit into their engine, have not run yet. */
  const unseen = useRef(false)
  useEffect(() => {
    unseen.current = true
  })

  /* a cap that changes (Tunnel's follows the pointer kind, which pointerKind.ts keeps live)
     re-fits the canvas it has; it used to tear the device down and ask for another, flashing the
     veil and rebuilding every pipeline for what is a change of backing size */
  const refitRef = useRef(() => {})
  useEffect(() => refitRef.current(), [maxDpr])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    /** set when the veil goes up for a fault: from here the stage asks nothing more of the demo */
    let broken = false
    let device: GPUDevice | null = null
    let context: GPUCanvasContext | null = null
    let demo: Running | null = null
    let raf = 0
    let observer: ResizeObserver | null = null
    let unwatch: (() => void) | null = null

    /** a fault no device reported — a throw from the demo, or from building it — behind the veil */
    const fail = (err: unknown) => {
      if (cancelled || broken) return
      broken = true
      setPhase({ kind: 'failed', why: err instanceof Error ? err.message : String(err) })
    }

    const start = async () => {
      if (!('gpu' in navigator) || !navigator.gpu) {
        setPhase({ kind: 'no-webgpu' })
        return
      }
      const adapter = await navigator.gpu.requestAdapter()
      if (cancelled) return
      if (!adapter) {
        setPhase({ kind: 'no-adapter' })
        return
      }
      const format = navigator.gpu.getPreferredCanvasFormat()
      try {
        onAdapterRef.current?.(adapter, format)
      } catch (err) {
        /* the report beside the toy is about it, not part of it: an adapter that cannot be
           described (one with no `info`, before Chrome 127) must not be the toy failing */
        console.error(err)
      }

      const dev = await adapter.requestDevice()
      if (cancelled) {
        dev.destroy()
        return
      }
      device = dev
      dev.lost.then((info) => {
        // 'destroyed' is this effect's own cleanup, not something to report
        if (cancelled || info.reason === 'destroyed') return
        broken = true
        setPhase({ kind: 'lost', why: info.message || 'the GPU was taken back' })
      })
      dev.addEventListener('uncapturederror', (e) => {
        if (cancelled || broken) return
        broken = true
        setPhase({ kind: 'failed', why: e.error.message })
      })

      context = canvas.getContext('webgpu')
      if (!context) {
        setPhase({ kind: 'failed', why: 'the canvas would not give a WebGPU context' })
        return
      }
      context.configure({ device: dev, format, alphaMode: 'opaque' })

      /* ⚠️ SIZED BEFORE THE DEMO IS BUILT, so a demo that sizes a grid or a texture from the
         canvas reads the real box rather than the 300×150 default every canvas starts at. */
      const fit = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, maxDprRef.current)
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
        const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
        if (canvas.width === w && canvas.height === h) return false
        canvas.width = w
        canvas.height = h
        return true
      }
      fit()

      const made = await makeRef.current({ adapter, device: dev, context, format, canvas })
      if (cancelled) {
        made.destroy()
        return
      }
      demo = made
      /* ⚠️ A FAULT REPORTED WHILE IT WAS BEING BUILT STANDS. Engines make their buffers, then await
         their pipelines, and an uncaptured error or a lost device in that wait has already put the
         veil up — which `running` below used to overwrite: no veil, no Try again, live controls,
         and a loop that returned on its first frame. Kept only for the cleanup to let go of. */
      if (broken) return

      /* the backing store follows the box, and the new size is drawn at once, running or not:
         resizing hands the canvas a cleared buffer, and the observer runs after this frame's
         rAF and before the paint, so the next frame would come one blank paint too late */
      const refit = () => {
        if (cancelled || broken || !fit()) return
        try {
          made.resize?.()
          made.frame(0)
        } catch (err) {
          fail(err)
        }
      }
      observer = new ResizeObserver(refit)
      observer.observe(canvas)
      /* ⚠️ A WINDOW DRAGGED TO A SCREEN OF ANOTHER DENSITY keeps its box in CSS px, so the
         observer never hears of it, and the backing store kept the old density until the box
         happened to move. So the density it is at is asked about by name, and asked again at the
         new one each time it changes. (Headless Chromium cannot show this: a DevTools density
         override moves devicePixelRatio and fires neither this query nor a resize.) */
      let density: MediaQueryList | null = null
      const onDensity = () => {
        watch()
        refit()
      }
      const watch = () => {
        density?.removeEventListener('change', onDensity)
        density = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
        density.addEventListener('change', onDensity)
      }
      watch()
      unwatch = () => density?.removeEventListener('change', onDensity)
      refitRef.current = refit

      let prev: number | null = null
      let frames = 0
      let since = performance.now()
      const tick = (now: number) => {
        if (cancelled || broken) return
        // a throw from the demo is its veil too, rather than a loop that stops in silence
        try {
          if (runningRef.current) {
            /* frames counted before a hidden tab, divided by the whole time it was hidden, read
               as 0 fps on the way back: the count starts again after a gap */
            if (prev !== null && now - prev > STALL_MS) {
              frames = 0
              since = now
            }
            if (made.frame(stepSeconds(prev, now)) !== false) frames++
            prev = now
            if (now - since >= 500) {
              setFps(Math.round((frames * 1000) / (now - since)))
              frames = 0
              since = now
            }
          } else {
            prev = null
            frames = 0
            since = now
            if (unseen.current) {
              /* ⚠️ INSIDE flushSync, because a still frame may set the toy's state (Orbit sets
                 the numbers under its stage from every frame(0)). The render that causes runs
                 inside this call, effects and all, so it is not taken for a new edit — which
                 would draw again, and again, every frame for as long as the toy stayed paused */
              flushSync(() => made.frame(0))
              unseen.current = false
            }
          }
        } catch (err) {
          fail(err)
          return
        }
        raf = requestAnimationFrame(tick)
      }
      made.frame(0)
      setPhase({ kind: 'running' })
      raf = requestAnimationFrame(tick)
    }

    start().catch(fail)

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      observer?.disconnect()
      unwatch?.()
      refitRef.current = () => {}
      demo?.destroy()
      // let go of the canvas's textures before the device that owns them goes
      context?.unconfigure()
      device?.destroy()
      setFps(null)
      setPhase({ kind: 'starting' })
    }
  }, [boot])

  return (
    <div className="lab-stage">
      <canvas
        ref={canvasRef}
        className="lab-canvas"
        role="img"
        aria-label={label}
        onPointerDown={(e) => {
          onPointerDown?.(e)
          // the press is the point and capture is a nicety: it may refuse, and must not stop it
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            /* a pointer the browser no longer tracks */
          }
        }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      {!live && (
        <div className="lab-veil">
          <Explain phase={phase} onRetry={() => setBoot((b) => b + 1)} />
        </div>
      )}
      {showFps && live && running && fps !== null && (
        <span className="lab-fps" aria-hidden>
          {fps} fps
        </span>
      )}
    </div>
  )
}

function Explain({ phase, onRetry }: { phase: Phase; onRetry: () => void }) {
  switch (phase.kind) {
    case 'starting':
      return <p className="muted">Asking for the GPU…</p>
    case 'no-webgpu':
      return (
        <p>
          This browser does not offer WebGPU. Recent Chrome, Edge and Safari do, and Firefox does on
          some systems — open this page in one of those to see it.
        </p>
      )
    case 'no-adapter':
      /* with a Try again, because a lost GPU's own Try again can land here: right after a GPU
         process crash the browser may have no adapter to give until it has started a new one */
      return (
        <>
          <p>
            This browser has WebGPU but would not hand over a GPU on this machine — usually a
            graphics driver it does not trust. Updating the driver, or turning hardware acceleration
            back on in the browser’s settings, is the usual fix.
          </p>
          <button className="btn" onClick={onRetry}>
            Try again
          </button>
        </>
      )
    case 'lost':
      return (
        <>
          <p>The GPU was taken away mid-run ({phase.why}).</p>
          <button className="btn" onClick={onRetry}>
            Try again
          </button>
        </>
      )
    case 'failed':
      return (
        <>
          <p>Something went wrong setting it up: {phase.why}</p>
          <button className="btn btn-ghost" onClick={onRetry}>
            Try again
          </button>
        </>
      )
    case 'running':
      return null
  }
}
