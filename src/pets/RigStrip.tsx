import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { Drawing } from '../draw/strokes'
import { inView } from '../ui/inView'
import { useMotionReduced } from '../ui/useMotion'
import { PetView } from './PetView'
import { rigSlots, slotMark, slotSays, type SlotKind } from './rigSlots'

/**
 * The top of the minion guide: the creature as it stands, moving, beside the four parts nearly
 * every creature has.
 *
 * ⚠️ THE PREVIEW WAS THE LAST THING IN A BOX THAT SCROLLS INSIDE ITSELF. It has been the real
 * renderer on the real drawing since the guide was written, and it sat under the parts, the fight
 * row and the save button — so while you were drawing, the one thing that answers "what will this
 * move like" was below the fold of its own panel. It could not simply go first: it used to, at
 * 96px with its whole readout attached, and that block was 526px tall in a rail capped at 322,
 * which hid the part buttons (index.css, above .paint-pet-preview, has the complaint in the
 * owner's words). So this is the creature ALONE, small, and everything it had to say stays where
 * it was.
 *
 * ⚠️ SMALL IS A GLANCE, NOT A MEASUREMENT. Sixty-four pixels says how it moves and makes no claim
 * about how big it is. The views that are to scale — the big moves on their field, and Walk it
 * around — are further down and unchanged.
 *
 * ⚠️ ONE LOOP, NOT TWO. The canvas that used to sit in the readout below is gone rather than
 * copied, so the guide still animates this drawing once.
 *
 * Only wiring lives here. Which layer a press lands on is rigSlots.ts, and whether the strip can
 * be seen is ui/inView.ts — both can be asked without a page.
 */
export function RigStrip({
  art,
  layer,
  full,
  clip,
  onSlot,
}: {
  /**
   * The drawing as it stands.
   *
   * ⚠️ THE SAME OBJECT THE REST OF THE GUIDE IS HANDED, never a copy of it. paint.ts caches the
   * room a pose needs per drawing OBJECT, and a fresh spread here would pay that sum a second
   * time on every finished stroke.
   */
  art: Drawing
  /** the layer being drawn on */
  layer: number
  /** the drawing has every layer it can hold, so a press that would add one cannot */
  full: boolean
  /** the box this sits in, which scrolls on its own — see useSeen. ⚠️ Asked for rather than
      optional: left out, a strip scrolled under the guide's edge would go on moving unseen */
  clip: RefObject<HTMLElement | null>
  onSlot: (kind: SlotKind) => void
}) {
  /* ⚠️ the site's own answer, never matchMedia: it is the OS setting OR the switch in the nav,
     and the query cannot see the switch (scripts/motion-sweep.test.mjs holds every file to it) */
  const still = useMotionReduced()
  const view = useRef<HTMLSpanElement>(null)
  const seen = useSeen(view, clip)
  /* ⚠️ memoised, because the room re-renders on every pointermove of a drag and this walks the
     stroke list. `art` only changes when a stroke is finished or a layer is renamed. */
  const slots = useMemo(() => rigSlots(art, layer), [art, layer])

  return (
    <div className="paint-rig" role="group" aria-label="Main parts">
      {/* ⚠️ THE BOX IS THERE BEFORE THE CREATURE IS. Empty it is a dashed outline; added on the
          first stroke instead, it would push the four buttons sideways under a finger. */}
      <span className="paint-rig-view" ref={view}>
        {art.strokes.length > 0 && (
          <PetView
            art={art}
            size={64}
            /* ⚠️ ZERO IS ONE STILL FRAME AND NO LOOP — see PetView. That is what reduced motion
               gets, and what a strip nobody can see gets: the guide used to run this at full
               energy whatever the setting said, because the room never asked. */
            energy={still || !seen ? 0 : 1}
            /* ⚠️ "moving" would be untrue of a creature standing still on purpose */
            label={still ? 'your minion' : 'your minion, moving'}
          />
        )}
      </span>
      <span className="paint-rig-slots">
        {slots.map(({ kind, label, inked, empty, here }) => {
          const drawn = inked.length
          return (
            <button
              key={kind}
              className="btn"
              /* ⚠️ A CHOICE, SO IT SAYS WHICH: the slot you are drawing on is the pressed one and
                 the other three are hollow, which is the site's look for exactly this. The name
                 does not change with it: the mark and the name say what is DRAWN, which is a
                 different fact (scripts/pressed-markup.test.mjs). */
              aria-pressed={here}
              /* ⚠️ A NAME IN WORDS, STARTING WITH THE WORD ON THE BUTTON. The mark is read out as
                 "white circle" or not at all. It is an aria-label and not a hidden span after
                 the word because a span taken out of the line is given a space either side when
                 the name is put together, and this was "Head , not drawn". */
              aria-label={label + slotSays(drawn)}
              /* only the press that would add a layer has anywhere to fail */
              disabled={full && drawn + empty.length === 0}
              onClick={() => onSlot(kind)}
            >
              {label} {slotMark(drawn)}
            </button>
          )
        })}
      </span>
    </div>
  )
}

/**
 * Can `box` be seen right now?
 *
 * ⚠️ A RECT ON A TIMER, NOT AN IntersectionObserver, for the reason HomeSnake.tsx gives: an
 * observer that never reports is a pause with nothing to end it. This asks again every half
 * second whatever happened in between, so a creature that stopped because it was scrolled away
 * is moving again within half a second of coming back. The scroll listener only makes the
 * common case prompt.
 *
 * ⚠️ IT STARTS AS SEEN. A preview that waited to be told it was visible would be a still frame
 * for the first beat of every guide; one that is wrong about being visible costs half a second
 * of a loop nobody is watching.
 *
 * ⚠️ ONE BOX, NOT EVERY ANCESTOR. On a wide screen the tools rail scrolls as well, and a strip
 * scrolled out of the RAIL while still inside the window counts as seen. That errs towards
 * moving, which is what the guide always did; it never errs towards standing still in view.
 */
function useSeen(
  box: RefObject<HTMLElement | null>,
  clip?: RefObject<HTMLElement | null>,
): boolean {
  const [seen, setSeen] = useState(true)
  useEffect(() => {
    const check = () => {
      const el = box.current
      if (!el) return
      setSeen(
        inView(
          el.getBoundingClientRect(),
          window.innerHeight,
          clip?.current?.getBoundingClientRect(),
        ),
      )
    }
    check()
    const poll = window.setInterval(check, 500)
    const scroller = clip?.current
    scroller?.addEventListener('scroll', check, { passive: true })
    return () => {
      window.clearInterval(poll)
      scroller?.removeEventListener('scroll', check)
    }
  }, [box, clip])
  return seen
}
