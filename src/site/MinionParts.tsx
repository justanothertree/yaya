import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ShellPiece } from '../components/ShellPiece'
import { lazyRetry } from '../lazyRetry'
import { HomeMinion } from './HomeMinion'
import { hideLayers, minionSize, SAMPLE_DOES, SAMPLE_LAYERS, SAMPLE_MINION } from './sampleMinion'
import { useOnScreen } from './useOnScreen'

/**
 * The sample minion, with its layers as switches: press `wing` and the wing is rubbed out, press
 * it again and it is drawn back, flapping.
 *
 * ⚠️ THIS IS THE REAL MECHANIC AT THE SIZE OF A THUMBNAIL. In the paint room a creature moves
 * because of what its layers are CALLED: the rig reads each name and gives that layer a motion
 * (src/pets/rig.ts). So the names below are this drawing's own layer names, the verb beside each
 * is what the rig says that layer does, and pressing one changes the drawing — not a class on a
 * picture of it. Nothing here could show a part the rig would not move.
 *
 * ⚠️ THE VERBS ARE THE RIG'S, WRITTEN DOWN. The rig comes with the painter, and the painter is
 * fetched on its own (HomeMinion.tsx has why), while these four buttons are words and belong in
 * the first download. So what each layer does is `SAMPLE_DOES` in sampleMinion.ts, and
 * showcase.test.ts asks the rig whether every one of them is still what it would say.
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
 * The measuring is the painter's, so it is `MeasureAhead` in drawn.tsx; this file only says which
 * four pictures those are.
 */
const Ahead = lazyRetry(
  () => import('./drawn'),
  (m) => m.MeasureAhead,
)

/** the layers worth a switch: the four whose motion can be seen at this size */
const SWITCHES = SAMPLE_LAYERS.filter(
  (name): name is keyof typeof SAMPLE_DOES => name in SAMPLE_DOES,
).map((name) => ({ name, does: SAMPLE_DOES[name] }))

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
  /** what would be rubbed out after each of the four presses, from the picture showing now */
  const next = useMemo(() => SWITCHES.map((s) => pressed(off, s.name)), [off])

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
      {/* draws nothing, and a page without it is the same page with a slower first press */}
      <ShellPiece>
        <Ahead next={next} seen={seen} />
      </ShellPiece>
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
