import { describe, expect, it } from 'vitest'
import { signSide } from './signSide'

/**
 * Asked of the FIELD, not of the thresholds: a sign is a box hung from a ring, the field is a
 * rectangle, and the claim is that the box stays inside the rectangle. Nothing below compares
 * against SIGN_WEST, SIGN_EAST or SIGN_LOW, because a test that reads the same three numbers as
 * the function agrees with whatever they are set to.
 *
 * The field is the phone's, as measured at 360 wide on 23 Dec 2026: 284 by 178, a door's ring
 * 18 across, a sign 17 tall hung 3 from the ring, and no wider than the stylesheet's 150.
 */
const FIELD = { w: 284, h: 178 }
const RING = 18
const SIGN = { h: 17, gap: 3, widest: 150 }

/** Where the stylesheet puts a sign `wide` across for a ring centred at `at`, given the classes. */
function hung(at: { x: number; y: number }, wide: number) {
  const cls = signSide(at)
  const cx = at.x * FIELD.w
  const cy = at.y * FIELD.h
  const left = cls.includes('is-west')
    ? cx - RING / 2
    : cls.includes('is-east')
      ? cx + RING / 2 - wide
      : cx - wide / 2
  const top = cls.includes('is-low') ? cy - RING / 2 - SIGN.gap - SIGN.h : cy + RING / 2 + SIGN.gap
  return { left, right: left + wide, top, bottom: top + SIGN.h }
}

/** every place a ring can be put and still be whole on the field, on a fine grid */
function* places() {
  const rx = RING / 2 / FIELD.w
  const ry = RING / 2 / FIELD.h
  for (let i = 0; i <= 100; i++)
    for (let j = 0; j <= 100; j++)
      yield { x: rx + ((1 - 2 * rx) * i) / 100, y: ry + ((1 - 2 * ry) * j) / 100 }
}

describe('a sign in the map maker', () => {
  it('is whole on the field wherever its ring is, short name or long', () => {
    for (const wide of [36, 50, 100, SIGN.widest])
      for (const at of places()) {
        const s = hung(at, wide)
        const where = `${wide}px sign at ${at.x.toFixed(3)}, ${at.y.toFixed(3)}`
        expect(s.left, where).toBeGreaterThanOrEqual(0)
        expect(s.right, where).toBeLessThanOrEqual(FIELD.w)
        expect(s.top, where).toBeGreaterThanOrEqual(0)
        expect(s.bottom, where).toBeLessThanOrEqual(FIELD.h)
      }
  })

  it('hangs centred under its ring in the middle of the map, as it always did', () => {
    expect(signSide({ x: 0.5, y: 0.5 })).toBe('')
    expect(signSide({ x: 0.4, y: 0.2 })).toBe('')
  })

  it('leans one way at a time, and up only near the bottom', () => {
    expect(signSide({ x: 0.03, y: 0.5 }).trim()).toBe('is-west')
    expect(signSide({ x: 0.97, y: 0.5 }).trim()).toBe('is-east')
    expect(signSide({ x: 0.5, y: 0.96 }).trim()).toBe('is-low')
    expect(signSide({ x: 0.97, y: 0.96 }).trim().split(' ').sort()).toEqual(['is-east', 'is-low'])
    /* the top edge needs nothing: a sign hangs DOWN, away from it */
    expect(signSide({ x: 0.5, y: 0.02 })).toBe('')
  })
})
