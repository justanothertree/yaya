import { describe, expect, it } from 'vitest'
import { joinGuides, splitGuides, type Page } from './guides'
import type { Stroke } from './strokes'

/**
 * Taking the sketch out of a page and putting it back.
 *
 * ⚠️ THE TWO THINGS THAT GO WRONG ARE OPPOSITES. Miss a stroke and the sketch is published; close
 * the layers up behind it and every layer above changes number, so a wing's part is read off the
 * arm. Both are asked here of a guide in the MIDDLE of a stack, where they show.
 */

const on = (l: number | undefined, c: string, f?: number): Stroke => ({
  t: 'brush',
  c,
  a: 1,
  w: 0.02,
  p: [0.1, 0.1, 0.2, 0.2],
  ...(l === undefined ? {} : { l }),
  ...(f === undefined ? {} : { f }),
})

const page = (over: Partial<Page> = {}): Page => ({
  strokes: [
    on(undefined, '#000000'),
    on(1, '#00ffcc', 2),
    on(2, '#222222'),
    on(1, '#00ffdd'),
    on(3, '#333333'),
  ],
  names: ['body', 'sketch', 'wing', 'sword'],
  guides: [1],
  ...over,
})

describe('a page with a guide layer', () => {
  it('gives a drawing with none of the sketch in it: not its ink, not its name', () => {
    const { strokes, layers } = splitGuides(page())
    expect(strokes.map((s) => s.c)).toEqual(['#000000', '#222222', '#333333'])
    expect(JSON.stringify(layers)).not.toContain('sketch')
  })

  it('leaves every other layer on the number it was on', () => {
    const { strokes, layers } = splitGuides(page())
    expect(layers).toEqual(['body', '', 'wing', 'sword'])
    /* what a layer acts like is kept by number: 2 is the wing before and after */
    expect(strokes.find((s) => s.c === '#222222')!.l).toBe(2)
  })

  it('and the sketch comes back out whole, on its own layer and frame', () => {
    const { guide } = splitGuides(page())
    expect(guide).toEqual({
      layers: [1],
      names: ['sketch'],
      strokes: [on(1, '#00ffcc', 2), on(1, '#00ffdd')],
    })
  })

  it('and joined again it is the same page: the same ink on the same layers in the same order', () => {
    const was = page()
    const now = joinGuides(splitGuides(was))
    expect(now.names).toEqual(was.names)
    expect(now.guides).toEqual(was.guides)
    /* only the order WITHIN a layer is anything the painter can see */
    const byLayer = (p: Page) =>
      [0, 1, 2, 3].map((l) => p.strokes.filter((s) => (s.l ?? 0) === l).map((s) => s.c))
    expect(byLayer(now)).toEqual(byLayer(was))
    expect(now.strokes.slice(-2).map((s) => s.l)).toEqual([1, 1])
  })

  it('and going round again changes nothing, whichever guide was switched on first', () => {
    const two = page({ guides: [3, 1] })
    const once = splitGuides(two)
    expect(splitGuides(joinGuides(once))).toEqual(once)
    expect(splitGuides(page({ guides: [1, 3] }))).toEqual(once)
  })
})

describe('a page with none', () => {
  it('is handed back as the very same lists, so nothing repaints', () => {
    const p = page({ guides: [] })
    const { strokes, layers, guide } = splitGuides(p)
    expect(strokes).toBe(p.strokes)
    expect(layers).toBe(p.names)
    expect(guide).toBeUndefined()
    expect(joinGuides({ strokes, layers }).strokes).toBe(p.strokes)
  })
})

/**
 * ⚠️ AN UNNAMED GUIDE WITH NOTHING ON IT STILL HAS TO TAKE A PLACE. The room counts its layers from
 * the names and the strokes and this one has neither — so if it came back as only a number on a
 * list, the next "+ layer" would land on that number and be a guide nobody asked for.
 */
describe('a guide layer just switched on', () => {
  it('is still a layer when it comes back, so the next new one is not it', () => {
    const p: Page = { strokes: [on(0, '#000000')], names: [], guides: [2] }
    const back = joinGuides(splitGuides(p))
    expect(back.guides).toEqual([2])
    expect(back.names).toHaveLength(3)
  })
})
