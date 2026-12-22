import { useEffect, useMemo, useRef, useState } from 'react'
import type { Drawing } from '../draw/strokes'
import { PetView } from '../pets/PetView'
import { poseRoom } from '../pets/paint'
import { petBox } from '../pets/rig'
import { useMotionReduced } from '../ui/useMotion'
import { inTurn } from './inTurn'
import { SAMPLE_MINION } from './sampleMinion'
import { useOnScreen } from './useOnScreen'

/**
 * How far past its own box the sample creature's poses reach, as a share of that box: the answer
 * `poseRoom` gives for it, to three places. Measured in the pane on 22 Dec 2026 as 0.1069 across
 * and 0.0771 up, the same for every recolour and every rubbed-out part, since they are one shape.
 *
 * ⚠️ IT IS ONLY USED UNTIL THE REAL ANSWER IS IN. A creature waiting for its turn (inTurn.ts)
 * still has to take up exactly the room it will need, or the page moves when it arrives. Once it
 * is drawn, the measured number is what pads it. So if the rig is retuned and this goes stale,
 * the cost is a pixel or two of movement the first time a creature appears — never a wrong
 * picture, and never a creature hanging out of its box.
 */
const ROOM_GUESS = { x: 0.107, y: 0.077 }

/**
 * A minion on the front door, drawn by the same code that draws every other one.
 *
 * ⚠️ `PetView` IS ALREADY ON THE PAGE. The companion in the corner of every room is one, so the
 * rig, the painter and the stroke renderer are in the first bundle whether the landing uses them
 * or not. In BYTES this costs a sample drawing and nothing else.
 *
 * ⚠️ IN TIME IT COST A GREAT DEAL MORE, and that is what `awake` is for. Mounting a `PetView`
 * measures its creature (see inTurn.ts for the numbers), and this component used to ask for the
 * same measurement itself, during render, to pad its box — so the first paint of the whole site
 * waited on a creature a screen further down. Now the first render is an empty canvas of the
 * right size with the right name, and the creature is drawn into it when its turn comes.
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
  /* drawn yet? Not on the first render: see the note above, and inTurn.ts */
  const [awake, setAwake] = useState(false)
  useEffect(() => inTurn(() => setAwake(true)), [])
  const { w, h } = useMemo(() => petBox(art, size), [art, size])
  /* the same sum PetView makes for its own margin: the room a pose needs, on this creature at
     this size. `poseRoom` remembers its answer per drawing, so this is a lookup once PetView has
     asked — and it is not asked at all until then. */
  const room = awake ? poseRoom(art) : ROOM_GUESS
  const name = label ?? `${art.name}, a sample minion`
  return (
    <span
      ref={box}
      className={'home-minion' + (className ? ' ' + className : '')}
      style={{ padding: `${Math.round(h * room.y)}px ${Math.round(w * room.x)}px` }}
    >
      {awake ? (
        <PetView
          art={art}
          size={size}
          facing={facing}
          energy={still || !seen ? 0 : 1}
          watch={watch && !still ? 'hover' : undefined}
          label={name}
        />
      ) : (
        /* the box the creature will fill and the name it will have, with nothing in it yet: a
           screen reader is told the same thing before and after, and nothing moves on arrival */
        <canvas
          className="home-minion-wait"
          role="img"
          aria-label={name}
          width={1}
          height={1}
          style={{ width: w, height: h }}
        />
      )}
    </span>
  )
}
