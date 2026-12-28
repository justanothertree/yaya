import { describe, expect, it } from 'vitest'
import { MORPH_PRESETS } from './morphPresets'
import { readDrawing, type Drawing, type Stroke } from './strokes'
import {
  BETWEEN_MAX,
  BETWEEN_MIN,
  MORPH_FPS_MAX,
  MORPH_MOST,
  betweenCap,
  ease,
  gifDelays,
  keysOf,
  mixColour,
  morphPicture,
  morphSteps,
  pairStrokes,
  pictureCount,
  resample,
  tweenStrokes,
  type MorphMode,
} from './tween'

const brush = (p: number[], over: Partial<Stroke> = {}): Stroke => ({
  t: 'brush',
  c: '#204060',
  a: 0.8,
  w: 0.04,
  p,
  ...over,
})

/** points of a stroke as [x, y] pairs */
const pts = (s: Stroke) => {
  const out: Array<[number, number]> = []
  for (let i = 0; i + 1 < s.p.length; i += 2) out.push([s.p[i], s.p[i + 1]])
  return out
}

const MODES: MorphMode[] = ['loop', 'pingpong', 'once']
const same = (a: { from: number; to: number; t: number }, b: typeof a) =>
  a.from === b.from && a.to === b.to && a.t === b.t
/** the key a picture IS, or null for an in-between — what a person sees, whatever the pair says */
const keyOf = (s: { from: number; to: number; t: number }) => (s.t === 0 ? s.from : null)

describe('morphSteps', () => {
  it('has the number of pictures pictureCount says, for every mode and shape', () => {
    for (const mode of MODES)
      for (let k = 1; k <= 6; k++)
        for (let b = 0; b <= 5; b++)
          expect(morphSteps(k, b, mode).length, `${mode} ${k} keys ${b} between`).toBe(
            pictureCount(k, b, mode),
          )
  })

  it('counts the pictures from the shape of the thing, not from the code', () => {
    /* two keys, four between: A i i i i B — and the way the mode closes it */
    expect(pictureCount(2, 4, 'once')).toBe(6)
    expect(pictureCount(2, 4, 'loop')).toBe(10) // A····B···· and round again to A
    expect(pictureCount(2, 4, 'pingpong')).toBe(10) // A····B···· back down, A is the next lap
    expect(pictureCount(3, 1, 'once')).toBe(5) // A i B i C
    expect(pictureCount(3, 1, 'pingpong')).toBe(8) // A i B i C i B i
  })

  it('never shows the same picture twice in a row, including across the end of a lap', () => {
    for (const mode of ['loop', 'pingpong'] as const)
      for (let k = 2; k <= 5; k++)
        for (let b = 0; b <= 4; b++) {
          const s = morphSteps(k, b, mode)
          const look = s.map((x) => (x.t === 0 ? `k${x.from}` : `${x.from}>${x.to}@${x.t}`))
          for (let i = 0; i < look.length; i++)
            expect(look[i], `${mode} ${k}/${b} at ${i}`).not.toBe(look[(i + 1) % look.length])
        }
  })

  it('passes through every key, in order, and starts on the first', () => {
    for (const mode of MODES) {
      const s = morphSteps(4, 3, mode)
      expect(keyOf(s[0])).toBe(0)
      const keys = s.map(keyOf).filter((k): k is number => k !== null)
      expect(keys.slice(0, 4)).toEqual([0, 1, 2, 3])
    }
  })

  it('ends a "once" on its last key, and a loop on the way back to the first', () => {
    const once = morphSteps(3, 2, 'once')
    expect(keyOf(once[once.length - 1])).toBe(2)
    const lap = morphSteps(3, 2, 'loop')
    const last = lap[lap.length - 1]
    expect(last.from).toBe(2)
    expect(last.to).toBe(0)
    expect(last.t).toBeGreaterThan(0)
  })

  it('plays a ping-pong back down through exactly the pictures it went up through', () => {
    const s = morphSteps(3, 2, 'pingpong')
    const half = s.length / 2
    expect(keyOf(s[half])).toBe(2) // turns round on the last key
    for (let i = 1; i < half; i++) expect(same(s[half + i], s[half - i])).toBe(true)
  })

  it('answers one key with one picture and nothing with nothing', () => {
    expect(morphSteps(1, 6, 'loop')).toEqual([{ from: 0, to: 0, t: 0 }])
    expect(morphSteps(0, 6, 'loop')).toEqual([])
    expect(morphSteps(Number.NaN, 6, 'loop')).toEqual([])
  })
})

describe('betweenCap', () => {
  it('is the most in-betweens that keep the morph inside MORPH_MOST', () => {
    for (const mode of MODES)
      for (let k = 2; k <= 12; k++) {
        const b = betweenCap(k, mode)
        expect(b).toBeGreaterThanOrEqual(BETWEEN_MIN)
        expect(b).toBeLessThanOrEqual(BETWEEN_MAX)
        if (b > BETWEEN_MIN) expect(pictureCount(k, b, mode)).toBeLessThanOrEqual(MORPH_MOST)
        if (b < BETWEEN_MAX) expect(pictureCount(k, b + 1, mode)).toBeGreaterThan(MORPH_MOST)
      }
  })

  it('gives two keys the whole range — the common case is never squeezed', () => {
    for (const mode of MODES) expect(betweenCap(2, mode)).toBe(BETWEEN_MAX)
  })
})

describe('gifDelays', () => {
  it('adds up to the length the speed says, to the hundredth', () => {
    for (const fps of [2, 3, 7, 8, 12, 24, MORPH_FPS_MAX])
      for (const n of [1, 5, 12, 37, MORPH_MOST]) {
        const sum = gifDelays(n, fps).reduce((a, b) => a + b, 0)
        expect(Math.abs(sum - (n * 100) / fps), `${n} at ${fps}fps`).toBeLessThanOrEqual(0.5)
      }
  })

  it('holds every picture within one hundredth of its share, and never under two', () => {
    for (const fps of [5, 12, 18, MORPH_FPS_MAX]) {
      for (const d of gifDelays(60, fps)) {
        expect(Math.abs(d - 100 / fps)).toBeLessThan(1)
        expect(d).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('plays twelve pictures at 12 fps in one second, which rounding each to 8 does not', () => {
    expect(gifDelays(12, 12).reduce((a, b) => a + b, 0)).toBe(100)
    expect(12 * Math.round(100 / 12)).toBe(96) // what rounding each one would have done
  })
})

describe('resample', () => {
  it('keeps both ends and spaces the points evenly by length', () => {
    /* an L: 0.3 across then 0.1 down, so evenly spaced points are NOT evenly spaced indices */
    const p = resample([0.1, 0.1, 0.4, 0.1, 0.4, 0.2], 5)
    expect(p.length).toBe(10)
    expect(p.slice(0, 2)).toEqual([0.1, 0.1])
    expect(p[8]).toBeCloseTo(0.4)
    expect(p[9]).toBeCloseTo(0.2)
    const gaps: number[] = []
    for (let i = 2; i < p.length; i += 2)
      gaps.push(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]))
    /* 0.4 long in four steps — the corner step is cut short only by the corner itself */
    expect(gaps[0]).toBeCloseTo(0.1)
    expect(gaps[1]).toBeCloseTo(0.1)
    expect(gaps[2]).toBeCloseTo(0.1)
  })

  it('turns a dot into a dot', () => {
    expect(resample([0.3, 0.7], 4)).toEqual([0.3, 0.7, 0.3, 0.7, 0.3, 0.7, 0.3, 0.7])
    expect(resample([0.3, 0.7, 0.3, 0.7], 3)).toEqual([0.3, 0.7, 0.3, 0.7, 0.3, 0.7])
  })
})

describe('pairStrokes', () => {
  it('pairs in the order drawn, layer by layer, and leaves the extras alone', () => {
    const a0 = brush([0, 0], { l: 1 })
    const a1 = brush([1, 1])
    const a2 = brush([2, 2])
    const b0 = brush([3, 3])
    const b1 = brush([4, 4], { l: 1 })
    const b2 = brush([5, 5], { l: 1 })
    expect(pairStrokes([a0, a1, a2], [b0, b1, b2])).toEqual([
      [a1, b0],
      [a2, null],
      [a0, b1],
      [null, b2],
    ])
  })

  it('treats no layer and layer 0 as the same layer', () => {
    const a = brush([0, 0])
    const b = brush([1, 1], { l: 0 })
    expect(pairStrokes([a], [b])).toEqual([[a, b]])
  })
})

describe('mixColour', () => {
  it('mixes two hex colours channel by channel', () => {
    expect(mixColour('#000000', '#ff8040', 0.5)).toBe('#804020')
    expect(mixColour('#fff', '#000', 0.25)).toBe('#bfbfbf')
  })

  it('swaps a colour with no midpoint over at halfway', () => {
    expect(mixColour('rainbow', '#ff0000', 0.49)).toBe('rainbow')
    expect(mixColour('rainbow', '#ff0000', 0.51)).toBe('#ff0000')
    expect(mixColour('none', '#123456', 0.6)).toBe('#123456')
  })
})

describe('tweenStrokes', () => {
  /* every field away from its default, so a field dropped on the way through shows */
  const from = brush([0.1, 0.2, 0.3, 0.2, 0.5, 0.2], {
    c: '#000000',
    a: 0.6,
    w: 0.02,
    k: 4,
    e: 2,
    l: 3,
    f: 1,
  })
  const to = brush([0.1, 0.6, 0.3, 0.6, 0.5, 0.6], {
    c: '#ff0000',
    a: 1,
    w: 0.06,
    k: 4,
    e: 2,
    l: 3,
    f: 2,
  })

  it('is the very keys at either end, not copies of them', () => {
    expect(tweenStrokes([from], [to], 0)[0]).toBe(from)
    expect(tweenStrokes([from], [to], 1)[0]).toBe(to)
  })

  it('slides each point to its partner and carries every other field', () => {
    const [mid] = tweenStrokes([from], [to], 0.5)
    for (const [x, y] of pts(mid)) {
      expect(y).toBeCloseTo(0.4)
      expect(x).toBeGreaterThanOrEqual(0.1 - 1e-9)
      expect(x).toBeLessThanOrEqual(0.5 + 1e-9)
    }
    expect(mid.c).toBe('#800000')
    expect(mid.a).toBeCloseTo(0.8)
    expect(mid.w).toBeCloseTo(0.04)
    expect(mid.k).toBe(4)
    expect(mid.e).toBe(2)
    expect(mid.l).toBe(3)
    expect(mid.t).toBe('brush')
  })

  it('walks a partner backwards when it was drawn the other way round', () => {
    const there = brush([0.1, 0.5, 0.9, 0.5])
    const back = brush([0.9, 0.6, 0.1, 0.6])
    const [mid] = tweenStrokes([there], [back], 0.5)
    const p = pts(mid)
    /* drawn the same way round, the line stays a line; crossed, it collapses to its middle */
    expect(p[0][0]).toBeCloseTo(0.1)
    expect(p[p.length - 1][0]).toBeCloseTo(0.9)
  })

  it('does not walk a rainbow backwards, because its colours follow the way it was drawn', () => {
    const there = brush([0.1, 0.5, 0.9, 0.5], { c: 'rainbow' })
    const back = brush([0.9, 0.6, 0.1, 0.6], { c: 'rainbow' })
    const [mid] = tweenStrokes([there], [back], 0.5)
    const p = pts(mid)
    expect(p[0][0]).toBeCloseTo(0.5)
  })

  it('moves a box corner to corner', () => {
    const a: Stroke = { t: 'rect', c: '#111111', a: 1, w: 0.01, p: [0.1, 0.1, 0.3, 0.3] }
    const b: Stroke = { t: 'rect', c: '#111111', a: 1, w: 0.01, p: [0.5, 0.5, 0.9, 0.7] }
    const [mid] = tweenStrokes([a], [b], 0.5)
    expect(mid.t).toBe('rect')
    expect(mid.p.map((v) => Math.round(v * 100) / 100)).toEqual([0.3, 0.3, 0.6, 0.5])
  })

  it('carries a box into a circle on the same corners, swapping looks as it goes', () => {
    const a: Stroke = { t: 'rect', c: '#111111', a: 1, w: 0.01, p: [0.1, 0.1, 0.3, 0.3] }
    const b: Stroke = { t: 'ellipse', c: '#111111', a: 1, w: 0.01, p: [0.5, 0.5, 0.9, 0.7] }
    const out = tweenStrokes([a], [b], 0.25)
    expect(out.map((s) => s.t)).toEqual(['rect', 'ellipse'])
    expect(out[0].p).toEqual(out[1].p) // one shared shape
    expect(out[0].a).toBeCloseTo(0.75)
    expect(out[1].a).toBeCloseTo(0.25)
  })

  it('changes words over without moving them through each other', () => {
    const a: Stroke = { t: 'text', c: '#111111', a: 1, w: 0.05, x: 'hi', p: [0.1, 0.5, 0.4, 0.5] }
    const b: Stroke = { ...a, x: 'bye', p: [0.2, 0.6, 0.6, 0.6] }
    const out = tweenStrokes([a], [b], 0.5)
    expect(out.map((s) => s.x)).toEqual(['hi', 'bye'])
    expect(out[0].p.map((v) => Math.round(v * 100) / 100)).toEqual([0.15, 0.55, 0.5, 0.55])
  })

  it('dissolves a line into a box, each where it was — two points each, meaning different things', () => {
    const a: Stroke = { t: 'line', c: '#00ff00', a: 1, w: 0.01, p: [0.1, 0.1, 0.9, 0.9] }
    const b: Stroke = { t: 'rect', c: '#00ff00', a: 1, w: 0.01, p: [0.4, 0.2, 0.6, 0.3] }
    const out = tweenStrokes([a], [b], 0.5)
    expect(out.map((s) => s.t)).toEqual(['line', 'rect'])
    expect(out[0].p).toBe(a.p)
    expect(out[1].p).toBe(b.p)
  })

  it('dissolves a fill into a box, each where it was — a fill is a seed, not a shape', () => {
    const a: Stroke = { t: 'fill', c: '#00ff00', a: 1, w: 0.01, p: [0.5, 0.5, 0.1, 0.1, 0.9, 0.9] }
    const b: Stroke = { t: 'rect', c: '#00ff00', a: 1, w: 0.01, p: [0.4, 0.2, 0.6, 0.3] }
    const out = tweenStrokes([a], [b], 0.5)
    expect(out.map((s) => s.t)).toEqual(['fill', 'rect'])
    expect(out[0].p).toBe(a.p)
  })

  it('fades out a stroke with no partner and draws one in, never leaving a ghost behind', () => {
    const lone = brush([0.1, 0.1, 0.2, 0.2, 0.3, 0.3, 0.4, 0.4])
    expect(tweenStrokes([lone], [], 0.5)[0].a).toBeCloseTo(0.4)
    expect(tweenStrokes([lone], [], 0.5)[0].p.length).toBeLessThan(lone.p.length)
    expect(tweenStrokes([], [lone], 0.25)[0].a).toBeCloseTo(0.2)
    expect(tweenStrokes([lone], [], 0.999)).toEqual([])
  })
})

describe('strokes that move a little, or not at all', () => {
  it('leaves a stroke that does not move exactly as drawn, corners and all', () => {
    const v = brush([0.2, 0.8, 0.5, 0.2, 0.8, 0.8])
    const spray: Stroke = {
      ...brush(Array.from({ length: 120 }, (_, i) => (i % 2 ? 0.5 : i / 240))),
      t: 'spray',
    }
    for (const t of [0.1, 0.5, 0.9]) {
      const out = tweenStrokes(
        [
          { ...v, f: 0 },
          { ...spray, f: 0 },
        ],
        [
          { ...v, f: 1 },
          { ...spray, f: 1 },
        ],
        t,
      )
      expect(out.map((s) => s.p)).toEqual([v.p, spray.p])
    }
  })

  it('moves a stroke of the same length point for point, so its corners are kept', () => {
    const a = brush([0.2, 0.8, 0.5, 0.2, 0.8, 0.8])
    const b = brush(a.p.map((n) => n + 0.1))
    const [mid] = tweenStrokes([a], [b], 0.5)
    expect(mid.p).toHaveLength(6)
    mid.p.forEach((n, i) => expect(n).toBeCloseTo(a.p[i] + 0.05, 10))
  })

  it('does not darken a spray between keys by giving it more dots than either has', () => {
    const sp = (n: number, y: number): Stroke => ({
      ...brush(Array.from({ length: n * 2 }, (_, i) => (i % 2 ? y : i / (n * 2)))),
      t: 'spray',
    })
    const [mid] = tweenStrokes([sp(60, 0.3)], [sp(40, 0.6)], 0.5)
    expect(mid.p.length / 2).toBe(60)
  })

  it('keeps a tap a tap, so it still paints as a dot between keys', () => {
    const [mid] = tweenStrokes([brush([0.41, 0.38])], [brush([0.43, 0.37])], 0.5)
    expect(mid.p).toHaveLength(2)
    expect(mid.p[0]).toBeCloseTo(0.42, 10)
  })
})

describe('keysOf and morphPicture', () => {
  const d: Drawing = {
    v: 1,
    name: 'walk',
    ratio: 0.75,
    bg: '#fafafa',
    poses: { '2': 'down' },
    strokes: [
      brush([0.5, 0.9, 0.5, 0.95]), // ground, on every frame
      brush([0.1, 0.1, 0.2, 0.2], { f: 0 }),
      brush([0.3, 0.3, 0.4, 0.4], { f: 1 }),
      brush([0.9, 0.9, 0.8, 0.8], { f: 2 }), // the "down" pose — not a step in the walk
    ],
  }

  it('takes the frames it is given as keys and the frameless strokes as the background', () => {
    const k = keysOf(d, [0, 1])
    expect(k.still).toEqual([d.strokes[0]])
    expect(k.keys).toEqual([[d.strokes[1]], [d.strokes[2]]])
  })

  it('paints a picture as a flat drawing a reader accepts, background first', () => {
    const k = keysOf(d, [0, 1])
    const pic = morphPicture(d, k, { from: 0, to: 1, t: 0.5 }, true)
    expect(pic.ratio).toBe(0.75)
    expect(pic.bg).toBe('#fafafa')
    expect(pic.strokes[0]).toBe(d.strokes[0])
    expect(pic.strokes.every((s) => s.f === undefined)).toBe(true)
    expect(readDrawing(pic)?.strokes.length).toBe(pic.strokes.length)
  })

  it('stacks every picture as the room stacks a frame, a still stroke drawn after them included', () => {
    const ground = brush([0, 0.9, 1, 0.9])
    const bush = brush([0.1, 0.5, 0.9, 0.5], { c: '#22aa66' })
    const rub: Stroke = { ...brush([0.2, 0.2, 0.4, 0.4]), t: 'eraser' }
    const art: Drawing = {
      v: 1,
      name: 'x',
      ratio: 1,
      bg: null,
      strokes: [
        ground,
        brush([0.2, 0.2, 0.3, 0.3], { f: 0 }),
        brush([0.25, 0.2, 0.35, 0.3], { f: 1 }),
        /* drawn after the frames, with 🎬 Frames off: over the character on every frame */
        bush,
        rub,
      ],
    }
    const k = keysOf(art, [0, 1])
    const room = (f: number) => art.strokes.filter((s) => s.f === undefined || s.f === f)
    for (const i of [0, 1])
      expect(morphPicture(art, k, { from: i, to: i, t: 0 }, false).strokes.map((s) => s.p)).toEqual(
        room(i).map((s) => s.p),
      )
    for (const t of [0.25, 0.5, 0.75]) {
      const pic = morphPicture(art, k, { from: 0, to: 1, t }, false).strokes
      expect(pic[0]).toBe(ground)
      expect(pic.slice(-2)).toEqual([bush, rub])
    }
  })

  it('shows a key exactly as it was drawn', () => {
    const k = keysOf(d, [0, 1])
    const pic = morphPicture(d, k, { from: 1, to: 1, t: 0 }, true)
    expect(pic.strokes[1].p).toBe(d.strokes[2].p)
  })

  it('eases: a quarter of the way in time is less than a quarter of the way in space', () => {
    expect(ease(0.25)).toBeLessThan(0.25)
    expect(ease(0.5)).toBe(0.5)
    const k = keysOf(d, [0, 1])
    const eased = morphPicture(d, k, { from: 0, to: 1, t: 0.25 }, true).strokes[1].p[0]
    const plain = morphPicture(d, k, { from: 0, to: 1, t: 0.25 }, false).strokes[1].p[0]
    expect(eased).toBeLessThan(plain)
  })
})

describe('the presets', () => {
  it('each has at least two keys and every stroke reads back as a stroke', () => {
    for (const p of MORPH_PRESETS) {
      expect(p.keys.length, p.id).toBeGreaterThanOrEqual(2)
      const d: Drawing = {
        v: 1,
        name: p.label,
        ratio: p.ratio,
        bg: p.bg,
        strokes: [...p.still, ...p.keys.flat()],
      }
      expect(readDrawing(d)?.strokes.length, p.id).toBe(d.strokes.length)
      for (const s of d.strokes)
        for (const v of s.p) {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThanOrEqual(1)
        }
    }
  })

  it('stays inside MORPH_MOST at the top of the slider in every mode', () => {
    for (const p of MORPH_PRESETS)
      for (const mode of MODES)
        expect(
          morphSteps(p.keys.length, betweenCap(p.keys.length, mode), mode).length,
        ).toBeLessThanOrEqual(MORPH_MOST)
  })
})
