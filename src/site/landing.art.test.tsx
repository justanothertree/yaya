// @vitest-environment happy-dom
/**
 * The small pictures on the demo tiles, as far as their geometry can be asked without a layout.
 *
 * ⚠️ WHAT THIS IS FOR. A tile's picture is a band: as wide as the tile and a fixed height, so its
 * shape runs from two to one on a phone to five to one on a tablet. Four of the pictures
 * shared one frame, 320 by 104 and cut to fill the band. That is right for a picture with no edge
 * (rings, bars, a meter) and wrong for the one that has an edge. In a band 757 by 168, which is
 * the tile at 820 wide, the wheel on "Decide what to watch" had its top and bottom sliced off
 * flat, 10.6px from each, and the pointer that says where it landed was outside the band
 * altogether (measured 24 Dec 2026).
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so the band's shape is given here and not measured. What is asked
 * is the arithmetic an SVG does with a viewBox, a box and "meet" or "slice", worked from the
 * picture's own numbers as they are on the page: the radius the wedges are drawn at, where the
 * pointer's tip is. The bands were measured in the Browser pane and
 * docs/2026-12-22-landing-front-door.md has them.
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
  if (!/^xMidYMid (meet|slice)$/.test(how)) throw new Error(`not read: "${how}"`)
  /* "slice" fills the band and cuts what does not fit; "meet" fits it all and leaves room */
  const scale = how.endsWith('slice') ? Math.max(w / vw, h / vh) : Math.min(w / vw, h / vh)
  const cx = x + vw / 2
  const cy = y + vh / 2
  return {
    scale,
    left: cx - w / scale / 2,
    right: cx + w / scale / 2,
    top: cy - h / scale / 2,
    bottom: cy + h / scale / 2,
    /** does the picture's whole frame cover the band, with nothing left bare? */
    fills: w / scale <= vw + 1e-9 && h / scale <= vh + 1e-9,
  }
}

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
      /* fitted by shrinking the shared frame instead, it is 85px across in a phone's 168px band */
      expect(2 * radius * shown(svg, w, h).scale).toBeGreaterThan(0.7 * Math.min(w, h))
    },
  )
})

describe('the pictures with no edge', () => {
  /* the control, and the other half of the rule: rings, bars and a meter run off the band on
     purpose, and one that was fitted instead would sit small in the middle of an empty box */
  it.each(['viz', 'circuit', 'calls'] as const)(
    '%s still fills its band, whatever its shape',
    (kind) => {
      const svg = picture(kind)
      for (const [w, h] of [...MEASURED, ...SWEPT])
        expect(shown(svg, w, h).fills, `${w}x${h}`).toBe(true)
    },
  )

  it('and the sum can tell: fitted, a frame that wide leaves a phone’s band bare at the sides', () => {
    const svg = picture('viz')
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    expect(shown(svg, 757, 168).fills).toBe(false)
  })
})
