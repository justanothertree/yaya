import { describe, expect, it } from 'vitest'
import type { Page } from './guides'
import { importLayer, type Into } from './importLayer'
import type { Drawing, Stroke } from './strokes'
import { WALK } from './__fixtures__/walk'

/**
 * A picture from the gallery arriving on a page that already has something on it.
 */
const mintFrom = () => {
  let n = 0
  return () => `me:new${n++}`
}
const line = (over: Partial<Stroke>): Stroke => ({
  t: 'nib',
  c: '#334455',
  a: 0.6,
  w: 0.03,
  k: 2,
  e: 1,
  p: [0.1, 0.2, 0.3, 0.4],
  ...over,
})
const page = (over: Partial<Page> = {}): Page => ({
  strokes: [line({ id: 'me:1', l: 0 }), line({ id: 'friend:2', l: 2, f: 1 })],
  names: ['ground', 'sketch'],
  guides: [1],
  ...over,
})
const into = (over: Partial<Into> = {}): Into => ({ page: page(), ratio: 2, frame: null, ...over })
const art = (strokes: Stroke[], over: Partial<Drawing> = {}): Drawing => ({
  v: 1,
  name: 'sun',
  ratio: 2,
  bg: '#ffcc00',
  strokes,
  ...over,
})
const brought = (to: Into, d: Drawing) => {
  const got = importLayer(to, d, mintFrom())
  if ('why' in got) throw new Error(got.why)
  return got
}
const refused = (to: Into, d: Drawing) => {
  const got = importLayer(to, d, mintFrom())
  return 'why' in got ? got.why : null
}

describe('a picture brought in as a layer', () => {
  /** ⚠️ ON THE PAGE'S OWN PIXELS, which is where somebody would see an egg. */
  it('keeps its proportions: a circle from a square picture is a circle on a wide page', () => {
    const circle = line({ t: 'ellipse', p: [0.2, 0.2, 0.8, 0.8] })
    const got = brought(into({ ratio: 2 }), art([circle], { ratio: 1 }))
    const p = got.page.strokes[2].p
    const [w, h] = [1000, 500]
    expect((p[2] - p[0]) * w).toBeCloseTo((p[3] - p[1]) * h, 6)
    /* and it fits, rather than running off the top and bottom */
    expect((p[3] - p[1]) * h).toBeCloseTo(300, 6)
    expect(p.every((v) => v >= 0 && v <= 1)).toBe(true)
  })

  it('is one new layer on top, named after it, and what was there is untouched', () => {
    const to = into()
    const was = JSON.stringify(to.page)
    const got = brought(to, art([line({ l: 0 }), line({ l: 3, c: '#ff0000' })]))
    expect(got.page.strokes.slice(0, 2)).toEqual(to.page.strokes)
    expect(got.page.names).toEqual(['ground', 'sketch', '', 'sun'])
    expect(got.page.guides).toEqual([1])
    expect(got.layer).toBe(3)
    expect(got.strokes).toBe(2)
    expect(got.page.strokes.slice(2).map((s) => s.l)).toEqual([3, 3])
    expect(JSON.stringify(to.page)).toBe(was)
  })

  it('and stacks as it did: the lower layer’s lines first, whenever they were drawn', () => {
    const got = brought(
      into(),
      art([
        line({ l: 2, c: '#aa0000' }),
        line({ l: 0, c: '#00bb00' }),
        line({ l: 1, c: '#0000cc' }),
      ]),
    )
    expect(got.page.strokes.slice(2).map((s) => s.c)).toEqual(['#00bb00', '#0000cc', '#aa0000'])
  })

  /**
   * ⚠️ AN ERASER RUBS OUT ITS OWN LAYER AND NOTHING ELSE. Poured into one layer, the one that took
   * a bite out of the moon takes it out of the sky behind the moon as well.
   */
  it('keeps its layers apart when it rubs something out', () => {
    const got = brought(
      into(),
      art([line({ l: 0 }), line({ l: 4 }), line({ l: 4, t: 'eraser' })], { name: 'moon' }),
    )
    expect(got.page.names).toEqual(['ground', 'sketch', '', 'moon', 'moon 2'])
    expect(got.page.strokes.slice(2).map((s) => [s.t, s.l])).toEqual([
      ['nib', 3],
      ['nib', 4],
      ['eraser', 4],
    ])
    /* the top one, so the next thing you draw goes over all of it */
    expect(got.layer).toBe(4)
    /* one layer that rubs itself out needs nothing keeping apart */
    const alone = brought(into(), art([line({ l: 4 }), line({ l: 4, t: 'eraser' })]))
    expect(alone.page.names).toEqual(['ground', 'sketch', '', 'sun'])
  })

  it('leaves its guide layers behind, and its paper, poses and timing', () => {
    const got = brought(into(), WALK)
    const all = JSON.stringify(got)
    for (const s of ['secret plan', '#00ffcc', 'horizon']) expect(all, s).not.toContain(s)
    expect(Object.keys(got.page).sort()).toEqual(['guides', 'names', 'strokes'])
  })

  /** ⚠️ or drawing on the page, or Undo, would be drawing on the picture in your gallery */
  it('and the gallery’s own copy is not the one on the page', () => {
    const theirs = art([line({ id: 'me:old', p: [0.1, 0.1, 0.9, 0.9] })])
    const was = JSON.stringify(theirs)
    const got = brought(into(), theirs)
    const mine = got.page.strokes[2]
    expect(mine.id).toBe('me:new0')
    expect(mine.p).toEqual(theirs.strokes[0].p)
    expect(mine.p).not.toBe(theirs.strokes[0].p)
    mine.p[0] = 0.7
    expect(JSON.stringify(theirs)).toBe(was)
  })
})

describe('and its frames', () => {
  const walk = art(
    [
      line({ c: '#000001' }),
      line({ c: '#000002', f: 0 }),
      line({ c: '#000003', f: 1 }),
      line({ c: '#000004', f: 2 }),
      line({ c: '#000005', f: 3 }),
    ],
    { poses: { '1': 'down' } },
  )

  it('land on this reel from the frame you are on, without the frames that are poses', () => {
    const got = brought(into({ frame: 5 }), walk)
    expect(got.page.strokes.slice(2).map((s) => [s.c, s.f])).toEqual([
      ['#000001', undefined],
      ['#000002', 5],
      ['#000004', 6],
      ['#000005', 7],
    ])
  })

  it('with Frames closed, only the first arrives and it shows on every frame', () => {
    const got = brought(into(), walk)
    expect(got.page.strokes.slice(2).map((s) => s.c)).toEqual(['#000001', '#000002'])
    for (const s of got.page.strokes.slice(2)) expect(s).not.toHaveProperty('f')
  })

  it('and a still picture shows on every frame, whichever one you are on', () => {
    const still = art([line({ c: '#000001', f: 0 }), line({ c: '#000002' })])
    const got = brought(into({ frame: 4 }), still)
    expect(got.page.strokes.slice(2).map((s) => [s.c, s.f])).toEqual([
      ['#000001', undefined],
      ['#000002', undefined],
    ])
    /* nor does one whose every frame is a pose arrive as nothing at all */
    const posed = art([line({ c: '#000003', f: 1 })], { poses: { '0': 'tell', '1': 'down' } })
    expect(
      brought(into({ frame: 4 }), posed)
        .page.strokes.slice(2)
        .map((s) => s.c),
    ).toEqual(['#000003'])
  })
})

describe('a picture that will not go', () => {
  it('says which limit, and the last one that fits does', () => {
    const many = (n: number, over: Partial<Stroke> = {}) =>
      art(Array.from({ length: n }, () => line(over)))
    const layers = (n: number): Page => ({
      strokes: [],
      names: Array.from({ length: n }, (_, i) => `l${i}`),
      guides: [],
    })
    expect(refused(into({ page: layers(23) }), many(1))).toBeNull()
    expect(refused(into({ page: layers(24) }), many(1))).toBe(
      'That would make 25 layers. A drawing holds 24.',
    )
    expect(refused(into(), many(3998))).toBeNull()
    expect(refused(into(), many(3999))).toBe('That would make 4001 lines. A drawing holds 4000.')
    const two = art([line({ f: 0 }), line({ f: 1 })])
    expect(refused(into({ frame: 58 }), two)).toBeNull()
    expect(refused(into({ frame: 59 }), two)).toBe('That would make 61 frames. A drawing holds 60.')
    expect(refused(into(), art([]))).toBe('There is nothing in that picture to bring in.')
  })

  it('or that the two together are more than the account keeps', () => {
    const long = (k: number) =>
      Array.from({ length: 40 }, (_, j) =>
        line({
          p: Array.from({ length: 1000 }, (_, i) => 0.5 + 0.4 * Math.sin(i * (j + k + 1.3))),
        }),
      )
    const half = art(long(0))
    expect(refused(into(), half)).toBeNull()
    expect(refused(into({ page: page({ strokes: long(50) }) }), half)).toBe(
      'That would make this picture too big to keep.',
    )
  })
})
