/**
 * A stand-in for LabStage in a toy's DOM test, for the questions that are about the TOY: what it
 * leaves running when it goes, and what it shows when it is built again.
 *
 *   vi.mock('./LabStage', () => import('./__fixtures__/toyStage'))
 *
 * It keeps LabStage's contract in LabStage's order (see LabStage.tsx's `start`): the canvas is
 * sized before `make` is called, then `frame(0)`, then `onLive(true)`; unmounting destroys what
 * `make` returned, and a `make` that resolves after the unmount is destroyed at once. There is no
 * device and nothing drives frames on its own — a test calls `stage.demo.frame(dt)` (`stage` lives
 * in `toyStageHandle.ts`), which is what LabStage's loop does while running, so every frame
 * counted is one the test asked for.
 *
 * `stage.remake()` is the Try again that follows a lost device: the toy goes not live, its
 * Running is destroyed, and the LATEST `make` is called again on a new device — with the toy, and
 * every piece of its state, still mounted. That last part is the point: it is the one path where
 * what a toy's `make` draws can disagree with what the rest of the room says it is showing.
 */
import { useEffect, useRef, type PointerEvent } from 'react'
import type { Gpu, Running } from '../LabStage'
import { stage } from './toyStageHandle'

type Pointer = (e: PointerEvent<HTMLCanvasElement>) => void
type Props = {
  make: (g: Gpu) => Promise<Running>
  label: string
  onLive?: (live: boolean) => void
  onPointerDown?: Pointer
  onPointerMove?: Pointer
  onPointerUp?: Pointer
}

export function LabStage({
  make,
  label,
  onLive,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const latest = useRef({ make, onLive })
  latest.current = { make, onLive }
  useEffect(() => {
    let gone = false
    let demo: Running | null = null
    const build = async () => {
      /* LabStage awaits an adapter and a device before it calls `make`, and checks after each that
         it has not been cleaned up meanwhile — so a start StrictMode throws away never reaches
         `make` at all. A stand-in that called it anyway would build every toy twice in StrictMode,
         and the stale one's destroy would land on the live one. */
      await Promise.resolve()
      if (gone) return
      const canvas = ref.current!
      canvas.width = 600
      canvas.height = 400
      const gpu = { adapter: {}, device: {}, context: {}, format: 'bgra8unorm', canvas }
      const d = await latest.current.make(gpu as unknown as Gpu)
      if (gone) return d.destroy()
      demo = stage.demo = d
      stage.made++
      d.frame(0)
      latest.current.onLive?.(true)
    }
    stage.remake = async () => {
      latest.current.onLive?.(false)
      demo?.destroy()
      demo = stage.demo = null
      await build()
    }
    void build()
    return () => {
      gone = true
      demo?.destroy()
      demo = stage.demo = null
    }
  }, [])
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    />
  )
}
