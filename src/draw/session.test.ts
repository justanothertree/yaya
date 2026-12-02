import { describe, expect, it } from 'vitest'
import { sessionOf } from './session'
import type { Drawing } from './strokes'

/**
 * ✎ Edit the drawing — a kept minion handed to Paint.
 *
 * ⚠️ THE HANDOFF DROPPED FOUR OF THE CREATURE'S FIELDS: what each layer acts like, what kind of
 * hit each part throws, which frame is a pose, and which cast each spell layer is for. Paint
 * restores every one of them from the session and found nothing, so it described a different
 * creature from the one in the park — a layer acted as a hit read as body, and the budget
 * readouts counted the wrong parts — and Save minion replaces by name, so keeping the edit
 * erased all four from the minion, on this device and on the account.
 *
 * ⚠️ EVERY FIELD IS SOMETHING OTHER THAN ITS DEFAULT, and the fixture is `Required<Drawing>`,
 * so a field added to the drawing has to be filled here before this compiles — and then this
 * asks the handoff for it too. A round trip is only worth the fields its fixture fills.
 */

const rex: Required<Drawing> = {
  v: 1,
  name: 'rex sketch',
  ratio: 0.75,
  bg: '#203040',
  layers: ['body', 'wing', 'head', 'leg', 'sword'],
  fps: 12,
  hits: { arm: 'stab' },
  acts: { '4': 'hit' },
  poses: { '2': 'down' },
  spells: { '3': 'bolt' },
  strokes: [{ t: 'brush', c: '#ff0000', a: 1, w: 0.02, l: 4, p: [0.1, 0.2, 0.3, 0.4] }],
}

describe('a minion handed to Paint to be edited', () => {
  const s = sessionOf('Rex', rex)

  it('carries every field of its drawing', () => {
    /* the drawing's version tag is not content, and its name is the PICTURE's — the creature is
       kept again under the minion's name, which is checked below */
    const wanted = Object.fromEntries(
      Object.entries(rex).filter(([field]) => field !== 'v' && field !== 'name'),
    )
    /* read back by the drawing's own field names, `layers` being the one the session spells
       differently — so a miss names every field it lost, not only the first */
    const arrived = Object.fromEntries(
      Object.keys(wanted).map((field) => [
        field,
        s[(field === 'layers' ? 'layerNames' : field) as keyof typeof s],
      ]),
    )
    expect(arrived).toEqual(wanted)
  })

  it('is kept again under the minion’s own name, so it replaces rather than duplicates', () => {
    expect(s.name).toBe('Rex')
  })

  it('opens with nothing hidden — a minion shows every layer', () => {
    expect(s.hidden).toEqual([])
  })
})
