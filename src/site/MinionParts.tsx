import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { poseRoom } from '../pets/paint'
import { PART_DOES, partOf } from '../pets/rig'
import { HomeMinion } from './HomeMinion'
import { inTurn } from './inTurn'
import { hideLayers, minionSize, SAMPLE_LAYERS, SAMPLE_MINION } from './sampleMinion'
import { useOnScreen } from './useOnScreen'

/**
 * The sample minion, with its layers as switches: press `wing` and the wing is rubbed out, press
 * it again and it is drawn back, flapping.
 *
 * ⚠️ THIS IS THE REAL MECHANIC AT THE SIZE OF A THUMBNAIL. In the paint room a creature moves
 * because of what its layers are CALLED: the rig reads each name and gives that layer a motion
 * (src/pets/rig.ts). So the names below are this drawing's own layer names, the verb beside each
 * is `PART_DOES` for the part the rig reads it as, and pressing one changes the drawing — not a
 * class on a picture of it. Nothing here could show a part the rig would not move.
 *
 * ⚠️ PLAIN BUTTONS, WHICH IS ALL THE KEYBOARD SUPPORT IT NEEDS. Each is a `<button>` that says
 * whether its layer is drawn (`aria-pressed`), so Tab reaches it and Enter or Space works it with
 * no handler of this file's. The picture's own label says what is missing, so a change made by
 * ear can be checked by ear.
 *
 * ⚠️ THE CREATURE IS SIZED FROM THE PAPER, NOT IN PIXELS. At 124px it left the switches 62px of a
 * sheet 236px wide — which is what a 600px window gives it, and an 880px one — so every name
 * wrapped onto a second line and the four of them were taller than the sheet: measured in the
 * pane, 8px of `tail` cut off the top and 8px of `eye` off the bottom. The page had been checked
 * at 320, 375, 820 and 1440, and the sheet is at its SMALLEST in between. `minionSize` gives the
 * creature a share of whatever the sheet is, and landing.css lets the sheet grow rather than cut
 * if the words still do not fit.
 *
 * ⚠️ AND THE NEXT PICTURE IS MEASURED BEFORE IT IS ASKED FOR. Every combination of parts is a
 * drawing the painter has not seen, and measuring one is the 15 to 23ms described in inTurn.ts —
 * paid, without this, between a press and anything on screen changing. So the four pictures one
 * press away from the one showing take their turns in the background while it is being looked at.
 */

/** the layers worth a switch: the four whose motion can be seen at this size */
const SWITCHES = SAMPLE_LAYERS.filter((name) =>
  (['wing', 'tail', 'ear', 'eye'] as string[]).includes(partOf(name)),
).map((name) => ({ name, does: PART_DOES[partOf(name)] }))

/** "wing", "wing and tail", "wing, tail and ear" */
const listed = (names: readonly string[]) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/** what is rubbed out after `name` is pressed, in the drawing's own order */
const pressed = (was: readonly string[], name: string): string[] =>
  SWITCHES.map((s) => s.name).filter((n) => (n === name ? !was.includes(n) : was.includes(n)))

export function MinionParts() {
  /** the layers rubbed out, in the drawing's own order whatever order they were pressed in */
  const [off, setOff] = useState<readonly string[]>([])
  const toggle = (name: string) => setOff((was) => pressed(was, name))

  /* how wide the paper is, before anything is painted on it: a creature drawn at the wrong size
     for one frame is a creature that visibly jumps */
  const sheet = useRef<HTMLDivElement>(null)
  const [paper, setPaper] = useState(0)
  useLayoutEffect(() => {
    const el = sheet.current
    if (!el) return
    const measure = () => {
      const wide = Math.round(el.getBoundingClientRect().width)
      if (wide > 0) setPaper(wide)
    }
    measure()
    /* and again whenever the paper changes size. An observer reports along with a frame, so a
       view that is being given no frames is told nothing until it is given one — which is right:
       nobody is looking. (The window's `resize` event is the same; it was tried as a second
       source and fired no more often.) */
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [])

  /* only while somebody could be about to press one: a toy nobody scrolls to costs nothing */
  const seen = useOnScreen(sheet)
  useEffect(() => {
    if (!seen) return
    const undo = SWITCHES.map((s) =>
      inTurn(() => void poseRoom(hideLayers(SAMPLE_MINION, pressed(off, s.name)))),
    )
    return () => undo.forEach((take) => take())
  }, [off, seen])

  return (
    <div className="lp-sheet" ref={sheet}>
      <HomeMinion
        art={hideLayers(SAMPLE_MINION, off)}
        size={minionSize(paper)}
        label={
          off.length
            ? `A sample minion with no ${listed(off)}`
            : 'A sample minion: a small green creature with a pink wing'
        }
      />
      <div
        className="lp-parts"
        role="group"
        aria-label="Its layers. Press one to rub it out, and again to draw it back."
      >
        {SWITCHES.map((s) => {
          const drawn = !off.includes(s.name)
          return (
            <button
              key={s.name}
              type="button"
              className={'lp-part' + (drawn ? '' : ' is-off')}
              aria-pressed={drawn}
              onClick={() => toggle(s.name)}
            >
              <code>{s.name}</code> {s.does}
            </button>
          )
        })}
      </div>
    </div>
  )
}
