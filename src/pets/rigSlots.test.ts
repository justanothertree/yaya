import { describe, expect, it } from 'vitest'
import { applyLayerOp } from '../draw/layerOps'
import { layerCount, MAX_LAYERS, type Drawing, type Stroke } from '../draw/strokes'
import { partOf, rigOf } from './rig'
import { rigSlots, SLOTS, slotMark, slotSays, slotTarget, type SlotKind } from './rigSlots'

/**
 * The four slots at the top of the minion guide: what each one says is drawn, and which layer a
 * press lands on.
 *
 * ⚠️ EVERY EXPECTATION HERE IS WRITTEN OUT FROM THE PICTURE BELOW, BY HAND. The module reads a
 * layer through the rig's kindOf, so a test that also called kindOf to decide what to expect
 * would be the same sum twice and would agree with any mistake in it. The fixture is a creature
 * described in a comment; the numbers are that description.
 *
 * ⚠️ AND NOTHING IN IT SITS ON A DEFAULT. Mixed-case and two-word names, a layer whose kind comes
 * from an override rather than its name, a stroke with no layer number at all, empty layers
 * between drawn ones, and two layers that are not a slot of any kind — so dropping any one of
 * those readings turns something red.
 */

const ink = (l: number | undefined, x: number): Stroke => ({
  t: 'marker',
  c: '#8a3fbf',
  a: 0.8,
  w: 0.04,
  p: [x, 0.3, x + 0.1, 0.6, x + 0.05, 0.7],
  ...(l === undefined ? {} : { l }),
})

/**
 *   0  (no name)   drawn — by a stroke that carries NO layer number   a body
 *   1  left leg    drawn                                              a leg
 *   2  Head        empty                                              a head
 *   3  wing        drawn                                              not a slot
 *   4  right leg   empty                                              a leg
 *   5  hit         drawn                                              not a slot
 *   6  sword       drawn, and told to act like an arm                 an arm
 *   7  arm         empty                                              an arm
 */
const creature: Drawing = {
  v: 1,
  name: 'Gristle',
  ratio: 1.25,
  bg: '#102030',
  layers: ['', 'left leg', 'Head', 'wing', 'right leg', 'hit', 'sword', 'arm'],
  acts: { 6: 'arm' },
  strokes: [ink(undefined, 0.4), ink(1, 0.3), ink(3, 0.1), ink(5, 0.7), ink(6, 0.6)],
}
/** the layers of `creature` with a stroke on them, read off the table above */
const DRAWN = [0, 1, 3, 5, 6]
/** and what each of its eight layers is, likewise */
const IS: (SlotKind | null)[] = ['body', 'leg', 'head', null, 'leg', null, 'arm', 'arm']

const slot = (d: Drawing, layer: number, kind: SlotKind) =>
  rigSlots(d, layer).find((s) => s.kind === kind)!

describe('the four slots', () => {
  it('are Body, Head, Arms and Legs, in that order', () => {
    expect(rigSlots(creature, 0).map((s) => s.label)).toEqual(['Body', 'Head', 'Arms', 'Legs'])
  })

  /* the whole claim that a slot feeds the rig: the layer it makes is called something the rig's
     own matcher reads as that part */
  it("a slot's word is read as that part", () => {
    for (const { kind, word } of SLOTS) expect(partOf(word), word).toBe(kind)
  })

  it('a tick means the creature has that part', () => {
    expect(slot(creature, 0, 'body')).toMatchObject({ inked: [0], empty: [] })
    expect(slot(creature, 0, 'head')).toMatchObject({ inked: [], empty: [2] })
    /* the sword, by what it was told to act like — its name alone says horn */
    expect(slot(creature, 0, 'arm')).toMatchObject({ inked: [6], empty: [7] })
    expect(slot(creature, 0, 'leg')).toMatchObject({ inked: [1], empty: [4] })

    /* ⚠️ and the renderer agrees, which is the point of a tick. rigOf is what PetView animates
       from and shares no code with the slots: a part of that kind exists exactly where a slot
       says one is drawn */
    const moving = rigOf(creature).map((p) => p.kind)
    for (const s of rigSlots(creature, 0))
      expect(s.inked.length > 0, s.label).toBe(moving.includes(s.kind))
    expect(moving).not.toContain('head')
  })

  it('the filled slot is the layer you are on, and none is on a wing or a hit', () => {
    const filled = (layer: number) =>
      rigSlots(creature, layer)
        .filter((s) => s.here)
        .map((s) => s.label)
    expect(filled(0)).toEqual(['Body'])
    expect(filled(1)).toEqual(['Legs'])
    expect(filled(2)).toEqual(['Head'])
    expect(filled(6)).toEqual(['Arms'])
    expect(filled(3)).toEqual([])
    expect(filled(5)).toEqual([])
    /* one past the top, which is where Undo leaves you when it takes your layer away */
    expect(filled(IS.length)).toEqual([])
  })

  it('says what a slot holds in words as well as in a mark', () => {
    expect(['Head' + slotSays(0), 'Legs' + slotSays(1), 'Legs' + slotSays(2)]).toEqual([
      'Head, not drawn',
      'Legs, drawn',
      'Legs, 2 drawn',
    ])
    expect([slotMark(0), slotMark(1), slotMark(2)]).toEqual(['○', '✓', '✓ 2'])
  })
})

describe('pressing a slot', () => {
  it('never makes a second layer while one of that kind exists, drawn on or not', () => {
    /* from the body: the empty Head is picked back up, the drawn leg is preferred to the empty
       one above it, and Arms finds the sword */
    expect(slotTarget(creature, 'head', 0)).toEqual({ go: 2, inked: false, name: 'Head' })
    expect(slotTarget(creature, 'leg', 0)).toEqual({ go: 1, inked: true, name: 'left leg' })
    expect(slotTarget(creature, 'arm', 0)).toEqual({ go: 6, inked: true, name: 'sword' })
    /* an unnamed layer is offered under the slot's own word */
    expect(slotTarget(creature, 'body', 3)).toEqual({ go: 0, inked: true, name: 'body' })

    /* and from every layer, for every slot: it goes somewhere, that somewhere is the right kind
       of layer, and it knows whether there is ink there */
    for (const { kind } of SLOTS)
      for (let from = 0; from < IS.length; from++) {
        const to = slotTarget(creature, kind, from)
        if ('add' in to) throw new Error(`${kind} from ${from} asked for a new layer`)
        expect(IS[to.go], `${kind} from ${from}`).toBe(kind)
        expect(to.inked, `${kind} from ${from}`).toBe(DRAWN.includes(to.go))
      }
  })

  /* ⚠️ the picture above has every drawn limb BELOW its empty twin, so "the lowest" and "the
     drawn one" are the same layer there and the first test cannot tell them apart. Here the leg
     that was drawn is the upper of the two */
  it('goes to the drawn layer first, even when an empty one of that kind sits below it', () => {
    const upper: Drawing = {
      ...creature,
      strokes: [...creature.strokes.filter((s) => s.l !== 1), ink(4, 0.3)],
    }
    expect(slotTarget(upper, 'leg', 0)).toEqual({ go: 4, inked: true, name: 'right leg' })
    expect(slot(upper, 0, 'leg')).toMatchObject({ inked: [4], empty: [1] })
  })

  /* the page of somebody tracing: the sketch under the creature, and one more over it. splitGuides
     leaves the lower one's place in the names empty and takes the top one's away */
  it('never counts a guide layer as a part, or lands on one', () => {
    const traced: Drawing = {
      ...creature,
      layers: ['', 'body', 'Head'],
      acts: undefined,
      strokes: [ink(1, 0.4)],
      guide: {
        layers: [0, 3],
        names: ['sketch', 'head'],
        strokes: [ink(undefined, 0.2), ink(3, 0.5)],
      },
    }
    expect([slot(traced, 1, 'body').inked, slot(traced, 1, 'body').empty]).toEqual([[1], []])
    expect([slot(traced, 1, 'head').inked, slot(traced, 1, 'head').empty]).toEqual([[], [2]])
    /* pressed again it stays on the only body there is */
    expect(slotTarget(traced, 'body', 1)).toEqual({ go: 1, inked: true, name: 'body' })
    expect(rigSlots(traced, 0).some((x) => x.here)).toBe(false)
    /* and with nothing but the sketch there is a body still to make */
    expect(slotTarget({ ...traced, layers: undefined, strokes: [] }, 'body', 0)).toEqual({
      add: 'body',
    })
  })

  it('makes one when there is none, and then finds the one it made', () => {
    const plain: Drawing = {
      ...creature,
      layers: ['shell'],
      acts: undefined,
      strokes: [ink(0, 0.4)],
    }
    expect(slotTarget(plain, 'head', 0)).toEqual({ add: 'head' })

    /* ⚠️ through the room's own layer code, not through anything in rigSlots: this is the op the
       guide runs when a slot answers `add` */
    const after = applyLayerOp(
      { strokes: plain.strokes, names: plain.layers ?? [], hidden: [], layer: 0 },
      { k: 'add', name: 'head' },
      layerCount(plain),
    )
    const grown: Drawing = { ...plain, layers: after.names, strokes: after.strokes }
    expect(grown.layers).toEqual(['shell', 'head'])
    /* the new layer has nothing on it, and the same press now goes there instead of adding */
    expect(slotTarget(grown, 'head', 0)).toEqual({ go: 1, inked: false, name: 'head' })
    /* standing on it already — "Skip this one", then Head again — is still that layer */
    expect(slotTarget(grown, 'head', 1)).toEqual({ go: 1, inked: false, name: 'head' })
  })

  it('goes round every layer of that kind when pressed again', () => {
    const press = (d: Drawing, kind: SlotKind, from: number) => {
      const to = slotTarget(d, kind, from)
      if ('add' in to) throw new Error('asked for a new layer')
      return to.go
    }
    expect(press(creature, 'leg', 1)).toBe(4)
    expect(press(creature, 'leg', 4)).toBe(1)

    /* a third leg, on top: three presses are three different layers and then the first again */
    const three: Drawing = { ...creature, layers: [...(creature.layers ?? []), 'back leg'] }
    const a = press(three, 'leg', 1)
    const b = press(three, 'leg', a)
    const c = press(three, 'leg', b)
    expect([a, b, c]).toEqual([4, 8, 1])
  })

  it('answers at both ends: a page with nothing on it, and a drawing with every layer used', () => {
    const blank: Drawing = { v: 1, name: 'Untitled', ratio: 1.5, bg: null, strokes: [] }
    expect(rigSlots(blank, 0).map((s) => [s.label, s.inked.length, s.here])).toEqual([
      ['Body', 0, true],
      ['Head', 0, false],
      ['Arms', 0, false],
      ['Legs', 0, false],
    ])
    /* the one layer a blank page has is a body nobody has drawn yet */
    expect(slotTarget(blank, 'body', 0)).toEqual({ go: 0, inked: false, name: 'body' })
    expect(slotTarget(blank, 'leg', 0)).toEqual({ add: 'leg' })

    /* twenty-four layers, the head last: found at the top of the stack, and the missing leg is
       still asked for — whether there is room for it is the room's question, not this one's */
    const full: Drawing = {
      ...blank,
      layers: [...Array.from({ length: MAX_LAYERS - 1 }, (_, i) => `wing ${i}`), 'head'],
      strokes: [ink(MAX_LAYERS - 1, 0.5)],
    }
    expect(slotTarget(full, 'head', 0)).toEqual({ go: MAX_LAYERS - 1, inked: true, name: 'head' })
    expect(slotTarget(full, 'leg', 0)).toEqual({ add: 'leg' })
    expect(slotTarget(full, 'body', 0)).toEqual({ add: 'body' })
  })
})
