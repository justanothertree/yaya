import { useMemo, useRef } from 'react'
import type { Drawing } from '../draw/strokes'
import { PetView } from '../pets/PetView'
import { poseRoom } from '../pets/paint'
import { petBox } from '../pets/rig'
import { useMotionReduced } from '../ui/useMotion'
import { SAMPLE_MINION } from './sampleMinion'
import { useOnScreen } from './useOnScreen'

/**
 * A minion on the front door, drawn by the same code that draws every other one.
 *
 * ⚠️ `PetView` IS ALREADY ON THE PAGE. The companion in the corner of every room is one, so the
 * rig, the painter and the stroke renderer are in the first bundle whether the landing uses them
 * or not — this costs a sample drawing and nothing else.
 *
 * ⚠️ STILL WHEN IT SHOULD BE. `PetView` paints one frame and lets go of its loop at zero energy,
 * so that is what reduced motion gets, and what a creature three sections off the screen gets:
 * a front page with four of these breathing out of sight is a battery cost for nothing.
 *
 * ⚠️ AND ITS BOX IS AS BIG AS ITS BITMAP. `PetView` draws on a canvas wider than the creature, so
 * a wing has somewhere to swing, and then pulls that canvas back with negative margins to the
 * size the layout asked for — which is right for a creature walking a park and means that here
 * its ink hangs a few pixels outside its own box. Measured at 320px: 12px past this wrapper, and
 * scripts/mobile-audit.js reported it as a spill. The wrapper is padded by exactly that room, so
 * what is drawn and what is laid out are the same rectangle and nothing beside it can be
 * overlapped by a wingtip.
 */
export function HomeMinion({
  art = SAMPLE_MINION,
  size = 132,
  facing = 1,
  label,
  watch = true,
  className,
}: {
  art?: Drawing
  size?: number
  facing?: number
  label?: string
  /** follow the pointer with its head and eyes while it is hovered */
  watch?: boolean
  className?: string
}) {
  const still = useMotionReduced()
  const box = useRef<HTMLSpanElement>(null)
  const seen = useOnScreen(box)
  /* the same sum PetView makes for its own margin: the room a pose needs, on this creature at
     this size. `poseRoom` remembers its answer per drawing, so this is a lookup after the first. */
  const padding = useMemo(() => {
    const { w, h } = petBox(art, size)
    const room = poseRoom(art)
    return `${Math.round(h * room.y)}px ${Math.round(w * room.x)}px`
  }, [art, size])
  return (
    <span
      ref={box}
      className={'home-minion' + (className ? ' ' + className : '')}
      style={{ padding }}
    >
      <PetView
        art={art}
        size={size}
        facing={facing}
        energy={still || !seen ? 0 : 1}
        watch={watch && !still ? 'hover' : undefined}
        label={label ?? `${art.name}, a sample minion`}
      />
    </span>
  )
}
