// @vitest-environment happy-dom
/**
 * The small pictures on the demo tiles, as far as their geometry can be asked without a layout.
 *
 * ⚠️ WHAT THIS IS FOR. A tile's picture is a band: as wide as the tile and a fixed height, so its
 * shape runs from two to one on a phone to five to one on a tablet. Four of the pictures
 * shared one frame, 320 by 104 and cut to fill the band. That is right for a picture with no edge,
 * which is the rings, and wrong for the three that have one. In a band 757 by 168, which is the
 * tile at 820 wide, the wheel on "Decide what to watch" had its top and bottom sliced off flat,
 * 10.6px from each, and the pointer that says where it landed was outside the band altogether
 * (measured 24 Dec 2026). The other two were found a day later: the workout's bars ran off the
 * floor they stand on, and on a phone the one talking was three quarters gone.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so the band's shape is given here and not measured. What is asked
 * is the arithmetic an SVG does with a viewBox, a box and "meet" or "slice", worked from the
 * picture's own numbers as they are on the page: the radius the wedges are drawn at, where the
 * pointer's tip is. The bands were measured in the Browser pane on 24 Dec 2026, and MEASURED below
 * is the record of them.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TileArt, type TileArtKind } from './TileArt'

afterEach(cleanup)

const picture = (kind: TileArtKind) => {
  const svg = render(<TileArt kind={kind} />).container.querySelector('svg')
  if (!svg) throw new Error(`no picture for ${kind}`)
  return svg
}

/** the part of a picture's own coordinates that a band `w` by `h` shows, and at what scale */
function shown(svg: Element, w: number, h: number) {
  const [x, y, vw, vh] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number)
  const how = svg.getAttribute('preserveAspectRatio') ?? ''
  /* "slice" fills the band and cuts what does not fit; "meet" fits it all and leaves room; and
     "none" pulls the frame to the band's own shape, so all of it shows and nothing in it is round */
  let across = w / vw
  let down = h / vh
  if (how === 'xMidYMid slice') across = down = Math.max(across, down)
  else if (how === 'xMidYMid meet') across = down = Math.min(across, down)
  else if (how !== 'none') throw new Error(`not read: "${how}"`)
  const cx = x + vw / 2
  const cy = y + vh / 2
  return {
    /** pixels for one of the picture's own units, along and down: the same, or it is stretched */
    across,
    down,
    left: cx - w / across / 2,
    right: cx + w / across / 2,
    top: cy - h / down / 2,
    bottom: cy + h / down / 2,
    /** does the picture's whole frame cover the band, with nothing left bare? */
    fills: w / across <= vw + 1e-9 && h / down <= vh + 1e-9,
  }
}

/** one of an element's own numbers, or a refusal: a picture drawn another way is not measured */
const own = (el: Element, name: string) => {
  const value = Number(el.getAttribute(name) ?? NaN)
  if (!Number.isFinite(value)) throw new Error(`no ${name} on ${el.outerHTML.slice(0, 60)}`)
  return value
}
type Box = { left: number; right: number; top: number; bottom: number }
const boxOf = (rect: Element): Box => ({
  left: own(rect, 'x'),
  right: own(rect, 'x') + own(rect, 'width'),
  top: own(rect, 'y'),
  bottom: own(rect, 'y') + own(rect, 'height'),
})
/** is all of it inside what the band shows? */
const whole = (box: Box, band: Box) =>
  box.left >= band.left - 1e-9 &&
  box.right <= band.right + 1e-9 &&
  box.top >= band.top - 1e-9 &&
  box.bottom <= band.bottom + 1e-9

const numbers = (text: string) => (text.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)

/** where the wheel is in its own picture: its middle, its radius and the tip of its pointer */
function wheelIn(svg: Element) {
  const placed = svg.querySelector('g[transform]')
  const disc = svg.querySelector('.hag-art-wheel')
  if (!placed || !disc) throw new Error('no wheel in this picture')
  const [cx, cy] = numbers(placed.getAttribute('transform') ?? '')
  /* every wedge is an arc: `A r r 0 0 1 x y` */
  const radius = Math.max(
    ...[...disc.querySelectorAll('path')].map((p) => {
      const arc = /A\s*([\d.]+)/.exec(p.getAttribute('d') ?? '')
      if (!arc) throw new Error('a wedge with no arc')
      return Number(arc[1])
    }),
  )
  /* the pointer is the one path beside the disc, not in it: a triangle, as x and y in turn */
  const pointer = [...placed.children].filter((el) => el.tagName.toLowerCase() === 'path')
  if (pointer.length !== 1) throw new Error(`${pointer.length} pointers`)
  const ys = numbers(pointer[0].getAttribute('d') ?? '').filter((_, i) => i % 2 === 1)
  return { cx, cy, radius, tip: cy + Math.min(...ys) }
}

/** the bands the tile was measured at in the pane, 24 Dec 2026: phone, tablets, desktop */
const MEASURED: Array<[number, number]> = [
  [339, 168],
  [579, 168],
  [705, 168],
  [757, 168],
  [856, 168],
  [545, 236],
  [707, 236],
]
/** and every shape between and beyond them: from about square to nine times as wide as it is tall */
const SWEPT: Array<[number, number]> = []
for (const h of [108, 132, 168, 236]) for (let w = 200; w <= 1000; w += 20) SWEPT.push([w, h])

describe('the wheel on "Decide what to watch"', () => {
  it('is a disc with a pointer above it, or nothing below means anything', () => {
    const { radius, cy, tip } = wheelIn(picture('ratings'))
    expect(radius).toBeGreaterThan(20)
    /* the tip of the pointer is above the top of the disc: it is the highest thing drawn */
    expect(tip).toBeLessThan(cy - radius)
  })

  it.each([...MEASURED, ...SWEPT])(
    'is whole in a band %i by %i: nothing sliced off, and the pointer in the picture',
    (w, h) => {
      const svg = picture('ratings')
      const { cx, cy, radius, tip } = wheelIn(svg)
      const band = shown(svg, w, h)
      expect(tip).toBeGreaterThanOrEqual(band.top)
      expect(cy + radius).toBeLessThanOrEqual(band.bottom)
      expect(cx - radius).toBeGreaterThanOrEqual(band.left)
      expect(cx + radius).toBeLessThanOrEqual(band.right)
    },
  )

  it.each(MEASURED)(
    'and is not made small to fit: in %i by %i it is most of the band’s height',
    (w, h) => {
      const svg = picture('ratings')
      const { radius } = wheelIn(svg)
      const { across, down } = shown(svg, w, h)
      /* and round: a wheel pulled to the band's shape would be whole as well, and an egg */
      expect(across).toBe(down)
      /* fitted by shrinking the shared frame instead, it is 85px across in a phone's 168px band */
      expect(2 * radius * across).toBeGreaterThan(0.7 * Math.min(w, h))
    },
  )
})

describe('the bars on "Log a workout"', () => {
  const bars = (svg: Element) => [...svg.querySelectorAll('rect.hag-art-bar')]

  it('are all there, end to end, standing on their floor, in every shape of band', () => {
    const svg = picture('circuit')
    const boxes = bars(svg).map(boxOf)
    /* a week of them, no two the same height, all on one floor and none touching the next */
    expect(boxes.length).toBe(7)
    expect(new Set(boxes.map((b) => b.top)).size).toBe(7)
    expect(new Set(boxes.map((b) => b.bottom)).size).toBe(1)
    boxes.forEach((b, i) => {
      if (i) expect(b.left).toBeGreaterThan(boxes[i - 1].right)
    })
    for (const [w, h] of [...MEASURED, ...SWEPT]) {
      const band = shown(svg, w, h)
      expect(
        boxes.map((b) => whole(b, band)),
        `${w}x${h}`,
      ).toEqual(boxes.map(() => true))
    }
  })

  it.each(MEASURED)('and fill it: in %i by %i they run most of the way across and up', (w, h) => {
    const svg = picture('circuit')
    const { across, down, fills } = shown(svg, w, h)
    const boxes = bars(svg).map(boxOf)
    expect(fills).toBe(true)
    expect((boxes[6].right - boxes[0].left) * across).toBeGreaterThan(0.8 * w)
    const tallest = Math.min(...boxes.map((b) => b.top))
    expect((boxes[0].bottom - tallest) * down).toBeGreaterThan(0.8 * h)
  })
})

describe('whoever is talking, on "Talk and share a screen"', () => {
  /** the one making the noise, the rings coming off them, and the level of it beside them */
  function talking(svg: Element) {
    const placed = svg.querySelector('g[transform]')
    if (!placed) throw new Error('nobody in this picture')
    const [cx, cy] = numbers(placed.getAttribute('transform') ?? '')
    const round = [...placed.querySelectorAll('circle')].map((c) => {
      /* half of a ring's line is outside its radius */
      const r = own(c, 'r') + Number(c.getAttribute('stroke-width') ?? 0) / 2
      return { left: cx - r, right: cx + r, top: cy - r, bottom: cy + r }
    })
    return { round, levels: [...svg.querySelectorAll('rect.hag-art-level')].map(boxOf) }
  }

  it('is whole, and round, with every level beside them, in every shape of band', () => {
    const svg = picture('calls')
    const { round, levels } = talking(svg)
    expect(round.length).toBe(3)
    expect(levels.length).toBe(14)
    /* beside them, and not across them */
    expect(Math.min(...levels.map((b) => b.left))).toBeGreaterThan(
      Math.max(...round.map((b) => b.right)),
    )
    for (const [w, h] of [...MEASURED, ...SWEPT]) {
      const band = shown(svg, w, h)
      expect(band.across, `${w}x${h}`).toBe(band.down)
      expect(
        [...round, ...levels].every((box) => whole(box, band)),
        `${w}x${h}`,
      ).toBe(true)
    }
  })
})

describe('the picture with no edge', () => {
  /* the control, and the other half of the rule: the rings run off the band on purpose, and fitted
     instead they would sit small in the middle of an empty box */
  it('still fills its band, whatever its shape', () => {
    const svg = picture('viz')
    for (const [w, h] of [...MEASURED, ...SWEPT])
      expect(shown(svg, w, h).fills, `${w}x${h}`).toBe(true)
  })

  it('and the sum can tell: fitted, a frame that wide leaves a tablet’s band bare at the sides', () => {
    const svg = picture('viz')
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    expect(shown(svg, 757, 168).fills).toBe(false)
  })
})
