import { describe, expect, it } from 'vitest'
import { GIVEN, SHOWN, isShown, scrollToShow, type Span } from './treeReveal'

/**
 * Whether a panel is on the screen, and how far to scroll when it is not. The figures are screens
 * that were measured: a 320 × 700 phone with the nav bar over its first 52 pixels and the bottom
 * bar over its last 60, and a 1280 × 900 laptop with nothing at the bottom.
 */
const PHONE: Span = { top: 52, bottom: 640 }
const LAPTOP: Span = { top: 60, bottom: 900 }
const at = (top: number, height: number): Span => ({ top, bottom: top + height })
const after = (panel: Span, by: number): Span => ({
  top: panel.top - by,
  bottom: panel.bottom - by,
})
/** how much of a panel is on the screen, by laying one over the other */
const seen = (p: Span, v: Span) =>
  Math.max(0, Math.min(p.bottom, v.bottom) - Math.max(p.top, v.top))

describe('is it on the screen', () => {
  it('not under a hundred branches, which is where a tap used to leave it', () => {
    expect(isShown(at(1292, 1104), PHONE)).toBe(false)
    expect(isShown(at(1400, 964), LAPTOP)).toBe(false)
  })
  it('not when only its first line shows above the bottom bar', () => {
    expect(isShown(at(610, 1104), PHONE)).toBe(false)
    expect(isShown(at(860, 964), LAPTOP)).toBe(false)
  })
  it('not when it has been scrolled past its own name, however much of it fills the screen', () => {
    expect(isShown(at(-300, 1104), PHONE)).toBe(false)
    expect(isShown(at(30, 1104), PHONE)).toBe(false)
  })
  it('yes when it starts under the nav bar, and when it is half way down', () => {
    expect(isShown(at(52, 1104), PHONE)).toBe(true)
    expect(isShown(at(51.4, 1104), PHONE)).toBe(true)
    expect(isShown(at(480, 964), LAPTOP)).toBe(true)
  })
  it('a short one only has to be all there, right down at the bottom', () => {
    expect(isShown(at(560, 80), PHONE)).toBe(true)
    expect(isShown(at(580, 80), PHONE)).toBe(false)
  })
})

describe('how far to scroll', () => {
  it('nowhere for a panel that is already there', () => {
    expect(scrollToShow(at(200, 900), LAPTOP)).toBe(0)
    expect(scrollToShow(at(560, 80), PHONE)).toBe(0)
  })
  it('back up to its own name when it has been scrolled past', () => {
    expect(after(at(-300, 1104), scrollToShow(at(-300, 1104), PHONE)).top).toBe(PHONE.top)
  })
  it('from anywhere below, enough of it to read, its name included, and no farther', () => {
    for (const view of [PHONE, LAPTOP])
      for (const height of [90, 400, 1104, 1600])
        for (let top = view.bottom - 40; top < 6000; top += 371) {
          const panel = at(top, height)
          const by = scrollToShow(panel, view)
          const now = after(panel, by)
          expect(now.top).toBeGreaterThanOrEqual(view.top)
          const room = view.bottom - view.top
          expect(seen(now, view)).toBeCloseTo(Math.min(height, room * GIVEN), 5)
          expect(isShown(now, view)).toBe(true)
        }
  })
  it('what it gives survives the page moving a little, so a second press can let the branch go', () => {
    const now = after(at(1400, 964), scrollToShow(at(1400, 964), LAPTOP))
    for (const nudge of [-40, -8, 8, 40]) expect(isShown(after(now, nudge), LAPTOP)).toBe(true)
    expect(GIVEN).toBeGreaterThan(SHOWN)
  })
})
