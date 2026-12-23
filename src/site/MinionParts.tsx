import { useState } from 'react'
import { HomeMinion } from './HomeMinion'
import { hideLayers, SAMPLE_DOES, SAMPLE_LAYERS, SAMPLE_MINION } from './sampleMinion'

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
 */

/** the layers worth a switch: the four whose motion can be seen at this size */
const SWITCHES = SAMPLE_LAYERS.filter(
  (name): name is keyof typeof SAMPLE_DOES => name in SAMPLE_DOES,
).map((name) => ({ name, does: SAMPLE_DOES[name] }))

/** "wing", "wing and tail", "wing, tail and ear" */
const listed = (names: readonly string[]) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

export function MinionParts() {
  /** the layers rubbed out, in the drawing's own order whatever order they were pressed in */
  const [off, setOff] = useState<readonly string[]>([])
  const toggle = (name: string) =>
    setOff((was) =>
      SWITCHES.map((s) => s.name).filter((n) => (n === name ? !was.includes(n) : was.includes(n))),
    )

  return (
    <div className="lp-sheet">
      <HomeMinion
        art={hideLayers(SAMPLE_MINION, off)}
        size={124}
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
