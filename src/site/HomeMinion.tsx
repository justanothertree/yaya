import { Suspense } from 'react'
import { ShellPiece } from '../components/ShellPiece'
import type { Drawing } from '../draw/strokes'
import { lazyRetry } from '../lazyRetry'
import { paddingFor, sampleBox, SAMPLE_MINION, SAMPLE_ROOM } from './sampleMinion'

/**
 * A minion on the front door: its box and its name now, the creature a moment later.
 *
 * ⚠️ THE PAINTER IS NOT IN THE FIRST DOWNLOAD ANY MORE, AND THIS IS WHY THERE ARE TWO FILES. This
 * used to say "`PetView` is already on the page": the corner pet imported it, so the rig, the
 * painter and the stroke renderer were in the first bundle whether the landing used them or not.
 * On 22 Dec 2026 the corner pet moved behind a fetch of its own (docs/OPEN-DECISIONS.md §41), and
 * a front door that still imported `PetView` by name would have put the whole of it straight
 * back — which scripts/boot-graph.test.mjs now refuses. So the creature itself is in drawn.tsx,
 * fetched on its own while the page is already up, and what is here is everything that can be
 * known without it.
 *
 * ⚠️ THE BOX COMES FROM NUMBERS WRITTEN DOWN, NOT FROM THE RIG. Sizing a creature properly means
 * asking the rig (`petBox`), and the rig is part of what is being fetched. The front door only
 * ever shows one shape — the sample, in three coats, with parts rubbed out in invisible ink — so
 * its proportions are a constant in sampleMinion.ts that showcase.test.ts holds to the rig's own
 * answer. A different drawing passed as `art` would wait in the sample's box and be given its
 * own when it is drawn.
 *
 * ⚠️ A PICTURE THAT NEVER ARRIVES COSTS ONLY ITSELF. The fetch is retried the way a room's is
 * (lazyRetry.tsx). If it still fails — a tab left open across a deploy, a connection that
 * dropped — the box stays, with its name, and the page round it is untouched: without a boundary
 * here the failure would land on the one round the whole room and replace the front door with
 * an error card to say a drawing did not load.
 */
const Drawn = lazyRetry(
  () => import('./drawn'),
  (m) => m.DrawnMinion,
)

export type MinionProps = {
  art?: Drawing
  size?: number
  facing?: number
  label?: string
  /** follow the pointer with its head and eyes while it is hovered */
  watch?: boolean
  className?: string
}

/**
 * The box a creature will fill and the name it will have, with nothing in it yet: a screen
 * reader is told the same thing before and after, and nothing moves on arrival.
 */
export function MinionWaiting({ w, h, name }: { w: number; h: number; name: string }) {
  return (
    <canvas
      className="home-minion-wait"
      role="img"
      aria-label={name}
      width={1}
      height={1}
      style={{ width: w, height: h }}
    />
  )
}

export function HomeMinion(props: MinionProps) {
  const { art = SAMPLE_MINION, size = 132, label, className } = props
  const box = sampleBox(size)
  const waiting = (
    <span
      className={'home-minion' + (className ? ' ' + className : '')}
      style={{ padding: paddingFor(box, SAMPLE_ROOM) }}
    >
      <MinionWaiting w={box.w} h={box.h} name={label ?? `${art.name}, a sample minion`} />
    </span>
  )
  return (
    <ShellPiece failed={waiting}>
      <Suspense fallback={waiting}>
        <Drawn {...props} />
      </Suspense>
    </ShellPiece>
  )
}
