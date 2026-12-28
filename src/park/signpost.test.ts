import { describe, expect, it } from 'vitest'
import { SIGN_GAP, signpostAt, type Signpost } from './signpost'

/**
 * Where a door's signpost sits, asked of the field's own shape.
 *
 * ⚠️ NOTHING HERE REPEATS THE SUM. A placement is turned back into the box the sign occupies —
 * which is only what "above", "below" and "nudge" MEAN, the contract DoorSign and the stylesheet
 * draw from — and that box is held against the field's box and the door's ring. "The sign is on
 * the field" is a claim about two rectangles, and it is the claim a person would make looking at
 * it.
 *
 * The field is a phone's: 312 by 195, the 16:10 the park always is (measured at 360 wide,
 * 22 Dec 2026). The sign is 96 by 20 — "🚪 Meadow" at twelve pixels — and the ring is 10 across
 * its half, a door three creatures wide at that size.
 */
const FIELD = { fieldW: 312, fieldH: 195 }
const SIGN = { w: 96, h: 20 }
const R = 10

const at = (x: number, y: number, over: Partial<typeof SIGN & typeof FIELD> = {}) =>
  signpostAt({ x, y, r: R, ...SIGN, ...FIELD, ...over })

/** the sign's box on the field, from what a placement means */
function boxOf(p: Signpost, x: number, y: number, sign = SIGN) {
  const left = x - sign.w / 2 + p.nudge
  const top = p.side === 'above' ? y - R - SIGN_GAP - sign.h : y + R + SIGN_GAP
  return { left, right: left + sign.w, top, bottom: top + sign.h }
}

describe('a door in the open', () => {
  it('has its sign above it, centred on it', () => {
    expect(at(156, 100)).toEqual({ shown: true, side: 'above', nudge: 0 })
  })

  it('is not moved at all while the whole sign fits where it would naturally go', () => {
    for (const x of [60, 100, 156, 212, 250])
      for (const y of [40, 100, 180]) expect([x, y, at(x, y).nudge]).toEqual([x, y, 0])
  })
})

describe('a door near an edge', () => {
  it('has its sign below it when there is no room above', () => {
    /* the ring's top is at the field's top: there is nowhere above it to put anything */
    expect(at(156, R).side).toBe('below')
    /* the control: a door well down the field has room above, and uses it */
    expect(at(156, 60).side).toBe('above')
  })

  it('keeps its sign above when the door is at the bottom, where below is off the field', () => {
    const p = at(156, FIELD.fieldH - R)
    expect(p.side).toBe('above')
  })

  it('pushes the sign right at the left edge and left at the right edge', () => {
    expect(at(6, 100).nudge).toBeGreaterThan(0)
    expect(at(FIELD.fieldW - 6, 100).nudge).toBeLessThan(0)
  })

  it('pushes it by no more than it takes: the sign stops at the edge it was hanging over', () => {
    /* a door 6px in from the left: the sign's left end is at the edge's margin, not further in */
    const left = boxOf(at(6, 100), 6, 100)
    expect(left.left).toBeGreaterThanOrEqual(0)
    expect(left.left).toBeLessThan(R)
    const right = boxOf(at(FIELD.fieldW - 6, 100), FIELD.fieldW - 6, 100)
    expect(right.right).toBeLessThanOrEqual(FIELD.fieldW)
    expect(right.right).toBeGreaterThan(FIELD.fieldW - R)
  })
})

describe('wherever a door is on the field', () => {
  /* every place a ring can be and still show any part of itself, corners included */
  const spots: [number, number][] = []
  for (let x = -R + 1; x < FIELD.fieldW + R; x += 7)
    for (let y = -R + 1; y < FIELD.fieldH + R; y += 7) spots.push([x, y])

  it('the whole sign is on the field, for a short name and a long one', () => {
    expect(spots.length).toBeGreaterThan(1000)
    for (const sign of [SIGN, { w: 190, h: 20 }])
      for (const [x, y] of spots) {
        const p = signpostAt({ x, y, r: R, ...sign, ...FIELD })
        const box = boxOf(p, x, y, sign)
        expect(
          [sign.w, x, y, p.shown, box.left >= 0, box.right <= FIELD.fieldW],
          'left and right',
        ).toEqual([sign.w, x, y, true, true, true])
        expect([sign.w, x, y, box.top >= 0, box.bottom <= FIELD.fieldH], 'top and bottom').toEqual([
          sign.w,
          x,
          y,
          true,
          true,
        ])
      }
  })
})

describe('a door that is not on the field', () => {
  it('has no sign: nothing floats at the edge pointing at a door nobody can see', () => {
    for (const [x, y] of [
      [-R - 1, 100],
      [FIELD.fieldW + R + 1, 100],
      [156, -R - 1],
      [156, FIELD.fieldH + R + 1],
      [-200, -200],
    ])
      expect([x, y, at(x, y).shown]).toEqual([x, y, false])
  })

  it('has one again the moment any part of the ring is back', () => {
    expect(at(-R + 1, 100).shown).toBe(true)
    expect(at(156, FIELD.fieldH + R - 1).shown).toBe(true)
  })
})

describe('before anything has been measured', () => {
  it('a sign with no size yet is still placed, so it can be drawn and measured', () => {
    expect(at(156, 100, { w: 0, h: 0 })).toEqual({ shown: true, side: 'above', nudge: 0 })
  })

  it('a field with no size yet says nothing about its edges: above, centred, and drawn', () => {
    for (const [x, y] of [
      [0, 0],
      [156, 100],
      [-50, 400],
    ])
      expect(at(x, y, { fieldW: 0, fieldH: 0 })).toEqual({ shown: true, side: 'above', nudge: 0 })
  })
})

describe('a sign wider than the field', () => {
  it('is centred in the field, so neither end is lost entirely', () => {
    const wide = { w: 400, h: 20 }
    for (const x of [10, 156, 300]) {
      const box = boxOf(signpostAt({ x, y: 100, r: R, ...wide, ...FIELD }), x, 100, wide)
      expect([x, -box.left]).toEqual([x, box.right - FIELD.fieldW])
    }
  })
})
