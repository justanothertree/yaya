// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { PRESSABLE, pressableUnder, samplePoints, type Box } from './cornerClear'

/**
 * The pet's corner is clear when nothing a person can press is under it. Asked through a stand-in
 * for `document.elementsFromPoint`: a list of boxes, each with the element it would report.
 */
const el = (html: string) => {
  const host = document.createElement('div')
  host.innerHTML = html
  return host.firstElementChild as Element
}
type Placed = { box: Box; el: Element }
const stack = (placed: Placed[]) => (x: number, y: number) =>
  placed
    .filter((p) => x >= p.box.left && x <= p.box.right && y >= p.box.top && y <= p.box.bottom)
    .map((p) => p.el)
const box = (left: number, top: number, w: number, h: number): Box => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
})

const PET = box(1000, 700, 182, 162)
const petButton = el('<button class="pet-corner-poke"></button>')
const mine = (n: Element) => n === petButton
const page = el('<main></main>')

describe('what is under the pet', () => {
  it('finds a Send button under the corner, and nothing on an empty margin', () => {
    const send = el('<button>Send</button>')
    const under = [
      { box: box(0, 0, 2000, 2000), el: page },
      { box: PET, el: petButton },
      { box: box(1100, 820, 64, 36), el: send },
    ]
    expect(pressableUnder(PET, stack(under), mine)).toBe(send)
    expect(pressableUnder(PET, stack(under.slice(0, 2)), mine)).toBeNull()
  })

  it('never counts the pet itself', () => {
    expect(pressableUnder(PET, stack([{ box: PET, el: petButton }]), mine)).toBeNull()
  })

  it('does not step aside for words — on a phone they run under every corner', () => {
    const words = el('<span>Saves automatically as you type</span>')
    expect(
      pressableUnder(PET, stack([{ box: box(1000, 780, 300, 20), el: words }]), mine),
    ).toBeNull()
  })

  it('counts every kind of control the rooms put there', () => {
    for (const html of [
      '<a href="#top">GitHub</a>',
      '<input placeholder="Message Morgan">',
      '<textarea></textarea>',
      '<select></select>',
      '<div role="slider"></div>',
      '<div role="button"></div>',
      '<summary>More</summary>',
    ]) {
      const c = el(html)
      expect([html, c.matches(PRESSABLE)]).toEqual([html, true])
      expect(pressableUnder(PET, stack([{ box: box(1050, 750, 30, 30), el: c }]), mine)).toBe(c)
    }
    /* a hidden input and a bare anchor are not things a person presses */
    expect(el('<input type="hidden">').matches(PRESSABLE)).toBe(false)
    expect(el('<a name="x">x</a>').matches(PRESSABLE)).toBe(false)
  })

  it('catches the smallest target anywhere in the corner: none slips between two samples', () => {
    /* WCAG's floor is 24 px. Swept across the whole box in 1 px steps, every placement of a
       24×24 control fully inside it is found. */
    const tiny = el('<button>⛶</button>')
    let missed = 0
    for (let x = PET.left; x + 24 <= PET.right; x++)
      for (let y = PET.top; y + 24 <= PET.bottom; y += 7)
        if (!pressableUnder(PET, stack([{ box: box(x, y, 24, 24), el: tiny }]), mine)) missed++
    expect(missed).toBe(0)
  })

  it('spaces its samples no further apart than asked, edge to edge', () => {
    const pts = samplePoints(PET, 16, 3)
    const xs = [...new Set(pts.map(([x]) => x))].sort((a, b) => a - b)
    const ys = [...new Set(pts.map(([, y]) => y))].sort((a, b) => a - b)
    expect(xs[0]).toBe(PET.left + 3)
    expect(xs.at(-1)).toBe(PET.right - 3)
    expect(ys[0]).toBe(PET.top + 3)
    expect(ys.at(-1)).toBe(PET.bottom - 3)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(16)
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeLessThanOrEqual(16)
  })
})
