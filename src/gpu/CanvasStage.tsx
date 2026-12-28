import { useEffect, useRef, type PointerEventHandler } from 'react'
import { stepSeconds } from './swarm'

/**
 * LabStage without the GPU: a 2D canvas sized to the same stage, a frame loop, and one teardown —
 * for the Lab's board and card games, which are drawn the way Snake is.
 *
 * ⚠️ A PEG BOARD OR A CARD TABLE GAINS NOTHING FROM WEBGPU AND LOSES EVERY MACHINE WITHOUT IT. A
 * GPU toy says "this browser does not offer WebGPU" and stops; these only need a canvas, so they
 * work in every browser the rest of the site works in.
 *
 * ⚠️ IT ALWAYS RUNS. A GPU toy pauses because it simulates for its own sake; a game is waiting on a
 * person, and a game that started paused under reduced motion would look broken. Each game draws
 * only what changed in a frame, which for a still board is nothing much.
 */
export type Running2d = {
  /** advance by `dt` seconds and draw; the canvas's width and height are its backing pixels */
  frame(dt: number): void
  destroy?(): void
}

type Props = {
  /**
   * builds the game, and builds it AGAIN, after the last one's `destroy`, when the browser hands
   * back a context it took away: keep what matters in refs, let the closure hold only what it
   * drew, and undo in `destroy` anything this starts
   */
  make: (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => Running2d
  label: string
  className?: string
  onPointerDown?: PointerEventHandler<HTMLCanvasElement>
  onPointerMove?: PointerEventHandler<HTMLCanvasElement>
  onPointerUp?: PointerEventHandler<HTMLCanvasElement>
}

export function CanvasStage({
  make,
  label,
  className,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const makeRef = useRef(make)
  makeRef.current = make

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
    }
    fit()
    /* ⚠️ A GAME THAT THROWS TAKES NEITHER ITS LOOP NOR THE LAB PAGE WITH IT. A throw inside the
       frame loop ended it before it asked for the next frame, so the game froze with nothing said;
       one from `make` or the first frame, inside this effect, reached the shell's boundary and
       replaced the whole Lab page with "That page had a problem" until the visitor left it. Here
       there is no veil to show, and a game's throw is usually a state it did not expect, which
       the next move can clear — so the loop goes on, the console hears it once, and a game that
       could not be built leaves an empty stage and the rest of the Lab standing. */
    let said = false
    const report = (err: unknown) => {
      if (said) return
      said = true
      console.error('[lab] a game on a 2D stage threw', err)
    }
    let game: Running2d | null = null
    const build = () => {
      const old = game
      game = null
      try {
        old?.destroy?.()
        game = makeRef.current(ctx, canvas)
      } catch (err) {
        report(err)
      }
    }
    const draw = (dt: number) => {
      try {
        game?.frame(dt)
      } catch (err) {
        report(err)
      }
    }
    build()
    const refit = () => {
      fit()
      draw(0)
    }
    const observer = new ResizeObserver(refit)
    observer.observe(canvas)
    /* ⚠️ A NEW SCREEN DENSITY IS NOT A NEW BOX. A window dragged from a 1× monitor to a 2× laptop,
       or zoomed where the stage's width is capped (Popper's 440px, Artillery's 860px), keeps
       exactly the CSS box it had, so the ResizeObserver says nothing and the backing store keeps
       the old density: soft on the sharper screen, four times the pixels on the duller one. A
       resolution query matches only the density it names, so it changes when the density does,
       and is asked again at the new one. */
    let resolution: MediaQueryList | undefined
    const moved = () => {
      listen()
      refit()
    }
    const listen = () => {
      resolution?.removeEventListener('change', moved)
      resolution = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      resolution?.addEventListener('change', moved)
    }
    listen()
    /* ⚠️ A 2D CANVAS CAN LOSE ITS CONTEXT TOO, AND COMES BACK BLANK. A GPU process that crashes
       takes the 2D bitmap with it (measured in Chromium even where 2D is software); the browser
       hands it back on its own, transparent black, and says `contextrestored`. A game that draws
       only when its key moves has nothing moving on a still board, so it would stay blank until
       somebody touched it — and on a phone there is no hover to do that. The key lives inside the
       closure `make` returned, so the game is built again, and the loop's next frame is a fresh
       closure's first. Every game keeps what matters in its own refs; a closure holds only what
       it last drew. `contextlost` is left alone, and never cancelled: cancelling it is how a page
       asks the browser NOT to restore the context. */
    canvas.addEventListener('contextrestored', build)
    let raf = 0
    let prev: number | null = null
    const tick = (now: number) => {
      draw(stepSeconds(prev, now))
      prev = now
      raf = requestAnimationFrame(tick)
    }
    draw(0)
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      canvas.removeEventListener('contextrestored', build)
      resolution?.removeEventListener('change', moved)
      game?.destroy?.()
    }
  }, [])

  return (
    <div className={`lab-stage${className ? ` ${className}` : ''}`}>
      <canvas
        ref={canvasRef}
        className="lab-canvas"
        role="img"
        aria-label={label}
        onPointerDown={(e) => {
          onPointerDown?.(e)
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
    </div>
  )
}
