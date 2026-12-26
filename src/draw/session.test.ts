import { describe, expect, it } from 'vitest'
import { sessionOf } from './session'
import { packDrawing, packKept, readDrawing, type Drawing } from './strokes'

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
  holds: { '1': 5 },
  guide: {
    layers: [2],
    names: ['sketch'],
    strokes: [{ t: 'nib', c: '#00ffcc', a: 0.5, w: 0.01, l: 2, f: 1, p: [0.5, 0.6, 0.7, 0.8] }],
  },
  strokes: [
    { t: 'brush', c: '#ff0000', a: 1, w: 0.02, l: 4, p: [0.1, 0.2, 0.3, 0.4] },
    { t: 'line', c: '#ffaa00', a: 0.9, w: 0.03, l: 0, f: 1, p: [0.2, 0.2, 0.6, 0.4] },
  ],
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

/**
 * ⚠️ A MINION HAS NO GUIDE, AND SAVE MINION WRITES THE GALLERY TOO. So the sketch has to come in
 * from the gallery's copy, or: keep a creature with a sketch under it, press ✎ Edit the drawing,
 * press Save minion, and the sketch is gone from the only place it was.
 */
describe('the guide layer of a minion’s drawing', () => {
  /* what a kept creature really holds: the picture through the form other people read */
  const minion = readDrawing(packDrawing(rex))!
  const kept = readDrawing(packKept({ ...rex, name: 'REX' }))!

  it('is not on the minion, and comes from the gallery’s picture of the same drawing', () => {
    expect(minion.guide).toBeUndefined()
    const opened = sessionOf('Rex', minion, kept)
    expect(opened.guide?.names).toEqual(['sketch'])
    expect(opened.guide?.strokes.map((k) => k.c)).toEqual(['#00ffcc'])
  })

  /* the minion was never told about a frame with only a sketch on it, so its hold is only here */
  it('and the hold on a frame that is only sketched comes with it', () => {
    const on = (d: Drawing): Drawing => ({
      ...d,
      holds: { ...d.holds, '9': 5 },
      guide: { ...d.guide!, strokes: [{ ...d.guide!.strokes[0], f: 9 }] },
    })
    const further = on({ ...rex, name: 'REX' })
    const theirs = readDrawing(packDrawing(further))!
    expect(theirs.holds).toEqual(minion.holds)
    const yours = readDrawing(packKept(further))!
    expect(sessionOf('Rex', theirs, yours).holds).toEqual({ ...minion.holds, '9': 5 })
    expect(sessionOf('Rex', theirs).holds).toEqual(minion.holds)
  })

  it('and is left behind when the gallery’s picture has moved on', () => {
    const moved = { ...kept, strokes: kept.strokes.slice(1) }
    expect(sessionOf('Rex', minion, moved).guide).toBeUndefined()
    expect(sessionOf('Rex', minion).guide).toBeUndefined()
  })
})
