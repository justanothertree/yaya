import { describe, expect, it } from 'vitest'
import {
  PART_BASE,
  SLOT_AT,
  asleepLine,
  budgetFrom,
  budgetLine,
  budgetOf,
  fightRow,
  partsAllowed,
  wordOf,
} from './budget'
import { movesOf } from './attack'
import { rigOf } from './rig'
import type { Drawing, Stroke } from '../draw/strokes'

/**
 * How many parts a creature may use, and what the rooms say about it.
 *
 * ⚠️ THE PAINT ROOM USED TO PROMISE WHAT THE PARK WOULD NOT GIVE. A new minion keeps four named
 * parts (budget.ts), and inPlay puts the rest to sleep in layer order — but Paint asked movesOf
 * with no allowance, which means "no budget", so a creature drawn as wing, head, leg, tail, tell,
 * hit showed `✓ tell` and `✓ hit` and a reach for the hit, and walked into the park without
 * either. Nothing was ever refused or thrown away, which is the owner's rule and stays: the
 * trouble was only that the one room you can still change the picture in did not say so.
 *
 * ⚠️ AND THE SENTENCES ARE ASSERTED AS SENTENCES, written from the table the budget is
 * documented by — "they come at 3, 8, 15, 24, 35", "nine parts against a newcomer's four" —
 * rather than from the sums the module does. A test that asked partsAllowed what to expect
 * would agree with it about anything.
 */

const stroke = (l: number): Stroke => ({
  t: 'brush',
  c: '#4a7c3f',
  a: 1,
  w: 0.03,
  l,
  p: [0.25 + l * 0.02, 0.2 + l * 0.03, 0.6 + l * 0.02, 0.6 + l * 0.02],
})

/** one stroke per layer, named as given — layer 0 first, which is the order inPlay counts in */
const creature = (layers: string[]): Drawing => ({
  v: 1,
  name: layers.join('-'),
  ratio: 1,
  bg: null,
  layers,
  strokes: layers.map((_, i) => stroke(i)),
})

/** the creature from the report: four body parts, then a wind-up and a swing */
const REPORTED = creature(['body', 'wing', 'head', 'leg', 'tail', 'tell', 'hit'])

/** eleven named parts, so that something is asleep at every number of wins there is */
const CROWDED = creature([
  'body',
  'wing',
  'head',
  'leg',
  'tail',
  'ear',
  'eye',
  'arm',
  'antenna',
  'mouth',
  'horn',
  'flame',
])
const CROWDED_NAMES = CROWDED.layers!.slice(1)

describe('the fixtures are read the way they are written', () => {
  /* ⚠️ a word the rig did not recognise is a body, which costs nothing and would quietly make
     every count below about a different creature */
  it('names every layer as the part it says', () => {
    for (const art of [REPORTED, CROWDED]) {
      expect(rigOf(art).map((p) => p.kind)).toEqual(art.layers)
    }
  })
})

describe('a new minion with six named parts', () => {
  it('keeps the first four and sleeps the last two, in layer order', () => {
    const b = budgetOf(REPORTED, 0)
    expect(b.asleep.map(wordOf)).toEqual(['tell', 'hit'])
    expect(budgetLine(b)).toBe('4 of 4 parts. 2 asleep. 3 more wins wakes one.')
  })

  it('is said in the paint room, naming the parts that sleep', () => {
    expect(asleepLine(budgetOf(REPORTED, 0))).toBe(
      'The park uses the first 4 parts — tell and hit sleep. 3 more wins wakes one.',
    )
  })

  /* ⚠️ THE DISAGREEMENT ITSELF, pinned: the call the park makes and the call Paint made */
  it('has no hit move in the park, though the unbudgeted table has one', () => {
    expect(movesOf(REPORTED, PART_BASE).some((m) => m.from === 'hit')).toBe(false)
    expect(movesOf(REPORTED).some((m) => m.from === 'hit')).toBe(true)
  })

  it('shows its tell and hit as asleep in the fight row — never ✓, never missing', () => {
    const row = fightRow(rigOf(REPORTED), PART_BASE)
    expect(row).toEqual([
      { word: 'tell', state: 'asleep' },
      { word: 'hit', state: 'asleep' },
      { word: 'after', state: 'none' },
      { word: 'spell', state: 'none' },
    ])
  })

  /**
   * ⚠️ AND THE ROW AGREES WITH THE MOVES THE PARK BUILDS, across the band. The hit is the sixth
   * named part, so it wakes with the second slot — at eight wins, from the table — and the row
   * and the park's move table have to change their minds on the same win.
   */
  it('wakes its hit at eight wins, and the row and the park agree on every win before and after', () => {
    for (let wins = 0; wins <= 40; wins++) {
      const allowed = partsAllowed(wins)
      const parkHasIt = movesOf(REPORTED, allowed).some((m) => m.from === 'hit')
      const row = fightRow(rigOf(REPORTED), allowed).find((f) => f.word === 'hit')!
      expect(parkHasIt).toBe(wins >= 8)
      expect(row.state).toBe(wins >= 8 ? 'awake' : 'asleep')
    }
  })
})

describe('the band, at its own ends', () => {
  /**
   * Written out from the documented table, not computed from it: four to start, and one more at
   * each of 3, 8, 15, 24 and 35 wins — so the number on either side of every step.
   */
  const ALLOWED: Array<[number, number]> = [
    [0, 4],
    [2, 4],
    [3, 5],
    [7, 5],
    [8, 6],
    [14, 6],
    [15, 7],
    [23, 7],
    [24, 8],
    [34, 8],
    [35, 9],
    [1000, 9],
  ]

  it('allows the parts the table says on either side of every step', () => {
    for (const [wins, allowed] of ALLOWED)
      expect([wins, partsAllowed(wins)]).toEqual([wins, allowed])
  })

  /* ⚠️ the steps are SLOT_AT's and nowhere else, so a slot cannot quietly arrive a win early */
  it('steps up by exactly one at each entry of SLOT_AT and stays flat between them', () => {
    for (let wins = 1; wins <= 40; wins++) {
      const step = partsAllowed(wins) - partsAllowed(wins - 1)
      expect([wins, step]).toEqual([wins, SLOT_AT.includes(wins) ? 1 : 0])
    }
  })

  const SAID: Array<[number, string]> = [
    [2, '4 of 4 parts. 7 asleep. 1 more win wakes one.'],
    [3, '5 of 5 parts — 1 slot earned fighting. 6 asleep. 5 more wins wakes one.'],
    [7, '5 of 5 parts — 1 slot earned fighting. 6 asleep. 1 more win wakes one.'],
    [8, '6 of 6 parts — 2 slots earned fighting. 5 asleep. 7 more wins wakes one.'],
    [14, '6 of 6 parts — 2 slots earned fighting. 5 asleep. 1 more win wakes one.'],
    [15, '7 of 7 parts — 3 slots earned fighting. 4 asleep. 9 more wins wakes one.'],
    [23, '7 of 7 parts — 3 slots earned fighting. 4 asleep. 1 more win wakes one.'],
    [24, '8 of 8 parts — 4 slots earned fighting. 3 asleep. 11 more wins wakes one.'],
    [34, '8 of 8 parts — 4 slots earned fighting. 3 asleep. 1 more win wakes one.'],
    [35, '9 of 9 parts — 5 slots earned fighting. 2 asleep, and nothing left to earn.'],
  ]

  it('says the minions room sentence at both ends of every step', () => {
    for (const [wins, line] of SAID)
      expect([wins, budgetLine(budgetOf(CROWDED, wins))]).toEqual([wins, line])
  })

  /* ⚠️ the LAST named parts sleep, so reordering layers is how somebody chooses */
  it('sleeps the last parts in layer order, however many that is', () => {
    for (const [wins, allowed] of ALLOWED) {
      const asleep = budgetOf(CROWDED, wins).asleep.map(wordOf)
      expect([wins, asleep]).toEqual([wins, CROWDED_NAMES.slice(allowed)])
    }
  })

  it('says the paint room sentence at both ends of every step', () => {
    expect(asleepLine(budgetOf(CROWDED, 34))).toBe(
      'The park uses the first 8 parts — mouth, horn and flame sleep. 1 more win wakes one.',
    )
    expect(asleepLine(budgetOf(CROWDED, 35))).toBe(
      'The park uses the first 9 parts — horn and flame sleep. Nothing left to earn.',
    )
  })
})

describe('a creature inside its budget', () => {
  it('has room, and the paint room says nothing', () => {
    const b = budgetOf(creature(['body', 'wing', 'tail']), 0)
    expect(budgetLine(b)).toBe('2 of 4 parts. Room for 2 more.')
    expect(asleepLine(b)).toBeNull()
  })

  it('is full at exactly its allowance, and says what makes room', () => {
    const b = budgetOf(creature(['body', 'wing', 'head', 'leg', 'tail']), 0)
    expect(budgetLine(b)).toBe('4 of 4 parts. Full. 3 more wins makes room.')
    expect(asleepLine(b)).toBeNull()
  })

  it('is full for good at nine parts and every slot', () => {
    const b = budgetOf(creature(['body', ...CROWDED_NAMES.slice(0, 9)]), 35)
    expect(budgetLine(b)).toBe(
      '9 of 9 parts — 5 slots earned fighting. Full, and nothing left to earn.',
    )
  })

  /* ⚠️ THE BODY IS FREE, and so is a layer nobody named — partOf calls that a body too */
  it('does not charge for the body or for an unnamed layer', () => {
    const b = budgetOf(creature(['body', '', 'body', 'wing']), 0)
    expect(budgetLine(b)).toBe('1 of 4 parts. Room for 3 more.')
  })
})

describe('the paint room sentence', () => {
  it('says "sleeps" of one part and counts a repeated word rather than listing it twice', () => {
    expect(asleepLine(budgetOf(creature(['body', 'wing', 'head', 'leg', 'tail', 'hit']), 0))).toBe(
      'The park uses the first 4 parts — hit sleeps. 3 more wins wakes one.',
    )
    expect(
      asleepLine(budgetOf(creature(['body', 'wing', 'head', 'tail', 'tell', 'leg', 'leg']), 0)),
    ).toBe('The park uses the first 4 parts — leg ×2 sleep. 3 more wins wakes one.')
  })
})

describe('budgetFrom and budgetOf', () => {
  it('give the same answer, so a room that already walked the rig can pass it', () => {
    for (const wins of [0, 3, 35])
      expect(budgetFrom(rigOf(CROWDED), wins)).toEqual(budgetOf(CROWDED, wins))
  })
})
