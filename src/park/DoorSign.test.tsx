// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DoorSign } from './DoorSign'

/**
 * The signpost on a door in the park, on its own: what it says, and that what it measures of
 * itself is what decides where it goes.
 *
 * ⚠️ happy-dom DOES NO LAYOUT, so every element is 0 by 0 and a sign that measured itself would
 * always find room. The size is stood in for here — 96 by 20, "🚪 Meadow" at twelve pixels — as
 * the two answers a browser gives about the one element this draws (see measuredAs), so the
 * question is the real one: a sign with a width, on a field with edges. WHERE it goes for every door is signpost.test.ts's; this is that the sign asks, and
 * hands the answer to the stylesheet as the class and the two variables `.park-door b` reads.
 */
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const FIELD = { w: 312, h: 195 }
/** a ring 20px across on that field */
const ACROSS = 20 / FIELD.w

/**
 * The sign's own size, as a browser that did layout would report it: `w` by `h` AS DRAWN, in the
 * pixels the field is measured in, inside a window drawn at `zoom`.
 *
 * ⚠️ BOTH WAYS A BROWSER ANSWERS, because under a zoom they differ: getBoundingClientRect is the
 * box as drawn, and offsetWidth the box before the zoom — a sign drawn 96 wide in a window at 0.6
 * is 160 of its own CSS pixels. At 1 they are the same number, which is every test but the zoomed
 * ones below.
 */
function measuredAs(w: number, h: number, zoom = 1) {
  vi.restoreAllMocks()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    width: w,
    height: h,
  } as DOMRect)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(w / zoom)
}

type Over = { to?: string; gone?: boolean }
const the = (px: { x: number; y: number }, over: Over = {}) => (
  <DoorSign
    to={over.to ?? 'Meadow'}
    gone={over.gone ?? false}
    at={{ x: px.x / FIELD.w, y: px.y / FIELD.h }}
    across={ACROSS}
    field={FIELD}
  />
)
const read = (container: HTMLElement) => {
  const b = container.querySelector('b')
  return {
    drawn: !!b,
    says: b?.textContent ?? null,
    below: b?.classList.contains('is-below') ?? null,
    nudge: b ? parseFloat(b.style.getPropertyValue('--sign-nudge')) : null,
    gap: b ? parseFloat(b.style.getPropertyValue('--sign-gap')) : null,
  }
}
const sign = (px: { x: number; y: number }, over: Over = {}) =>
  read(render(the(px, over)).container)

/**
 * Where the sign's two ends are ON THE FIELD, for a door at `x` and a sign drawn `w` wide in a
 * window at `zoom` — the picture, put back together from what the stylesheet is handed: centred
 * on the door, then moved by the nudge, which is a CSS length and so is drawn `zoom` times as long.
 */
const ends = (x: number, w: number, nudge: number, zoom = 1) => ({
  left: x - w / 2 + nudge * zoom,
  right: x + w / 2 + nudge * zoom,
})

describe('what a door’s signpost says', () => {
  it('is the door and the name of where it leads', () => {
    expect(sign({ x: 156, y: 100 }).says).toBe('🚪 Meadow')
    cleanup()
    expect(sign({ x: 156, y: 100 }, { to: 'Salt & Pepper' }).says).toBe('🚪 Salt & Pepper')
  })

  it('says a place is gone in words, after the name', () => {
    expect(sign({ x: 156, y: 100 }, { gone: true }).says).toBe('🚪 Meadow — gone')
  })

  /* ⚠️ the name is what an over-long sign shortens, so the words after it are outside that part:
     "— gone" must never be the bit an ellipsis takes */
  it('keeps "— gone" outside the part of the sign that a long name shortens', () => {
    const { container } = render(
      <DoorSign to="Meadow" gone at={{ x: 0.5, y: 0.5 }} across={ACROSS} field={FIELD} />,
    )
    expect(container.querySelector('b span')?.textContent).toBe('🚪 Meadow')
  })
})

describe('where a door’s signpost goes, once it has measured itself', () => {
  it('sits above its door, unmoved, with room all round', () => {
    measuredAs(96, 20)
    expect(sign({ x: 156, y: 100 })).toMatchObject({ drawn: true, below: false, nudge: 0 })
  })

  it('goes below a door at the top of the field', () => {
    measuredAs(96, 20)
    expect(sign({ x: 156, y: 10 }).below).toBe(true)
  })

  it('moves in from the edge it would hang over, by its own measured width', () => {
    measuredAs(96, 20)
    const left = sign({ x: 6, y: 100 }).nudge!
    cleanup()
    const right = sign({ x: FIELD.w - 6, y: 100 }).nudge!
    expect(left).toBeGreaterThan(0)
    expect(right).toBeLessThan(0)
    cleanup()
    /* ⚠️ and a longer name moves further: the width it measured is the width it was placed by */
    measuredAs(190, 20)
    expect(sign({ x: 6, y: 100 }).nudge!).toBeGreaterThan(left)
  })

  it('is not drawn for a door that has left the field', () => {
    measuredAs(96, 20)
    expect(sign({ x: -40, y: 100 }).drawn).toBe(false)
    cleanup()
    expect(sign({ x: 156, y: FIELD.h + 40 }).drawn).toBe(false)
  })
})

/**
 * ⚠️ THE SAME SIGN, CHANGED UNDER IT. The park keys its doors by position in the map's list, so
 * walking through a door into another map hands the SAME sign a new name — and every test above
 * mounts a fresh one, which measures itself whatever it is told to watch. A sign that measured
 * once and kept the answer would place "a thirty-character name" by the width of "Hut" (found in
 * review, 23 Dec 2026). Asked by where the sign's ends land on the field, at its right edge.
 */
describe('a signpost that is already up, when what it says changes', () => {
  const EDGE = { x: FIELD.w - 6, y: 100 }

  it('is kept on the field when its door now leads somewhere with a longer name', () => {
    measuredAs(60, 20)
    const { container, rerender } = render(the(EDGE, { to: 'Hut' }))
    expect(ends(EDGE.x, 60, read(container).nudge!).right).toBeLessThanOrEqual(FIELD.w)

    measuredAs(190, 20)
    rerender(the(EDGE, { to: 'The Long Way Round The Mountain' }))
    const after = ends(EDGE.x, 190, read(container).nudge!)
    expect(after.right).toBeLessThanOrEqual(FIELD.w)
    expect(after.left).toBeGreaterThanOrEqual(0)
  })

  it('is kept on the field when its place goes, and "— gone" makes it longer', () => {
    measuredAs(96, 20)
    const { container, rerender } = render(the(EDGE))
    measuredAs(150, 20)
    rerender(the(EDGE, { gone: true }))
    expect(read(container).says).toBe('🚪 Meadow — gone')
    expect(ends(EDGE.x, 150, read(container).nudge!).right).toBeLessThanOrEqual(FIELD.w)
  })

  /* ⚠️ a sign that was not drawn was never measured, and the first frame it IS drawn its door is
     at the very edge — the one place its width decides whether it is cut off */
  it('is whole on the first frame its door comes back onto the field', () => {
    measuredAs(190, 20)
    const { container, rerender } = render(the({ x: FIELD.w + 40, y: 100 }))
    expect(read(container).drawn).toBe(false)
    const back = { x: FIELD.w + 4, y: 100 }
    rerender(the(back))
    expect(read(container).drawn).toBe(true)
    expect(ends(back.x, 190, read(container).nudge!).right).toBeLessThanOrEqual(FIELD.w)
  })
})

/**
 * ⚠️ IN A CANVAS WINDOW DRAWN SMALL. A window narrower than its ideal is drawn with CSS zoom,
 * down to 0.6, and the field and the sign must be measured in the same pixel there or the sign is
 * placed by a width it is not drawn at (found in review, 23 Dec 2026). What a person sees is the
 * same park, smaller — so the sign is where it would be at full size, and never off the field.
 */
describe('a door’s signpost in a window drawn at 0.6', () => {
  it('stays over its door when it has room, exactly as at full size', () => {
    /* 96 wide as drawn, with its door 62px in from the right edge: 14px to spare */
    measuredAs(96, 20, 0.6)
    expect(sign({ x: FIELD.w - 62, y: 100 }).nudge).toBe(0)
  })

  it('ends where it would at full size when it has to move in from the edge', () => {
    const door = { x: FIELD.w - 6, y: 100 }
    measuredAs(96, 20)
    const full = ends(door.x, 96, sign(door).nudge!)
    cleanup()
    measuredAs(96, 20, 0.6)
    const small = ends(door.x, 96, sign(door).nudge!, 0.6)
    expect(small.right).toBeLessThanOrEqual(FIELD.w)
    expect(small.right).toBeCloseTo(full.right, 5)
    expect(small.left).toBeCloseTo(full.left, 5)
  })

  /* ⚠️ THE AIR UNDER IT TOO. signpostAt counts the gap in drawn pixels when it asks whether the
     sign fits over the door; the stylesheet's length is drawn `zoom` times as long. Handed over
     as it was, the sign hung 2.4px off a ring the sum had put it 4px from. */
  it.each([
    ['over its door', { x: 156, y: 100 }],
    ['under a door at the top', { x: 156, y: 10 }],
  ])('keeps the same drawn gap to the ring, %s', (_, door) => {
    measuredAs(96, 20)
    const full = sign(door)
    cleanup()
    measuredAs(96, 20, 0.6)
    const small = sign(door)
    expect(small.below).toBe(full.below)
    expect(full.gap).toBeGreaterThan(0)
    expect(small.gap! * 0.6).toBeCloseTo(full.gap!, 5)
  })
})
