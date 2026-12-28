import { describe, expect, it } from 'vitest'
import { bakeCount, bakeMorph, type BakeHow } from './morphBake'
import {
  frameCount,
  loopFrames,
  packForAccount,
  packKept,
  readDrawing,
  type Drawing,
  type Stroke,
} from './strokes'
import { keysOf, morphPicture, morphSteps, type MorphMode } from './tween'
import { ACCOUNT_ITEM_BYTES, bodyBytes } from '../library/kept'

/**
 * Bake to frames: what the studio showed, written into the drawing.
 *
 * ⚠️ THE EXPECTATION IS THE PREVIEW. The studio paints morphPicture for each step, so a baked frame
 * is right when what is on it is what morphPicture gives for that step, and nothing here works out
 * an in-between of its own.
 */
const line = (id: string, over: Partial<Stroke>): Stroke => ({
  t: 'brush',
  c: '#204060',
  a: 0.8,
  w: 0.04,
  k: 4,
  e: 1,
  l: 2,
  id,
  p: [0.1, 0.1, 0.2, 0.3, 0.4, 0.35],
  ...over,
})

/**
 * Three frames that play and one that is a pose, with the pose in the middle so that leaving it out
 * moves every number after it. The background is drawn between the frames and the bush last of all.
 */
const reel = (): Drawing => ({
  v: 1,
  name: 'walk',
  ratio: 1.33,
  bg: '#203040',
  layers: ['ground', '', 'arm'],
  fps: 9,
  hits: { arm: 'slam' },
  acts: { '2': 'wing' },
  poses: { '1': 'down' },
  spells: { '2': 'bolt' },
  holds: { '0': 3, '1': 4, '3': 2 },
  strokes: [
    line('me:1', { f: 0 }),
    line('me:2', { t: 'rect', f: 1, p: [0.3, 0.3, 0.6, 0.9] }),
    line('me:3', { c: '#885500', l: 0, f: undefined, p: [0, 0.9, 1, 0.9] }),
    line('me:4', { f: 2, a: 0.5, p: [0.5, 0.5, 0.6, 0.6, 0.7, 0.9] }),
    line('friend:9', { f: 3, w: 0.09, c: '#aa3300', p: [0.8, 0.2, 0.9, 0.3] }),
    line('me:6', { c: '#00aa00', f: undefined, p: [0.4, 0.4, 0.5, 0.9] }),
  ],
  guide: {
    layers: [1],
    names: ['sketch'],
    strokes: [
      line('me:7', { l: 1, f: undefined }),
      line('me:8', { l: 1, f: 2 }),
      line('me:9', { l: 1, f: 1 }),
      line('me:10', { l: 1, f: 6 }),
    ],
  },
})

const mintFrom = (start = 0) => {
  let n = start
  return () => `me:new${n++}`
}
const HOW: BakeHow = { each: 2, mode: 'loop', eased: true, fps: 15 }
const baked = (d: Drawing, how: BakeHow): Drawing => {
  const got = bakeMorph(d, how, mintFrom())
  if ('why' in got) throw new Error(got.why)
  return got
}
/** what a stroke looks like, without which frame it is on or what it is called */
const look = (s: Stroke) => {
  const c: Partial<Stroke> = { ...s }
  delete c.f
  delete c.id
  return c
}
/** everything on show on a frame, in the order it is painted */
const onIt = (d: Drawing, f: number) => d.strokes.filter((s) => s.f === undefined || s.f === f)

describe('a morph baked into frames', () => {
  const MODES: MorphMode[] = ['loop', 'pingpong', 'once']

  it('is the pictures the studio was showing, in the order it showed them', () => {
    const d = reel()
    for (const mode of MODES)
      for (const eased of [true, false]) {
        const how = { each: 3, mode, eased, fps: 12 }
        const got = baked(d, how)
        const keys = keysOf(d, loopFrames(d))
        const steps = morphSteps(3, 3, mode)
        steps.forEach((step, f) => {
          const shown = morphPicture(d, keys, step, eased)
          expect(onIt(got, f).map(look), `${mode} ${eased} frame ${f}`).toEqual(
            shown.strokes.map(look),
          )
        })
        expect(frameCount(got)).toBe(steps.length + 1)
        expect(bakeCount(d, how)).toBe(steps.length + 1)
      }
  })

  it('keeps the frames you drew exactly, with the ids they had', () => {
    const d = reel()
    /* three keys, two between each: they are the first, fourth and seventh pictures */
    const got = baked(d, HOW)
    for (const [id, f] of [
      ['me:1', 0],
      ['me:4', 3],
      ['friend:9', 6],
    ] as const) {
      const was = d.strokes.find((s) => s.id === id)!
      expect(got.strokes.find((s) => s.id === id)).toEqual({ ...was, f })
    }
  })

  it('and gives every line of its own a name of its own, or one Undo would take them all', () => {
    for (const mode of MODES) {
      const got = baked(reel(), { ...HOW, mode })
      const ids = got.strokes.map((s) => s.id)
      expect(ids.every(Boolean), mode).toBe(true)
      expect(new Set(ids).size, mode).toBe(ids.length)
    }
  })

  it('keeps what is on every frame where it was drawn: the bush still in front', () => {
    const got = baked(reel(), HOW)
    for (let f = 0; f < 9; f++) {
      const ids = onIt(got, f).map((s) => s.id)
      expect(ids[ids.length - 1], `frame ${f}`).toBe('me:6')
    }
    const bush = got.strokes.filter((s) => s.id === 'me:6')
    expect(bush).toHaveLength(1)
    expect(bush[0].f).toBeUndefined()
  })

  it('and the pose is the same picture under the same word, after the walk', () => {
    const d = reel()
    const got = baked(d, HOW)
    /* three frames, two between each, back round to the start: nine, so the pose is the tenth */
    expect(got.poses).toEqual({ '9': 'down' })
    expect(got.strokes.filter((s) => s.f === 9)).toEqual([{ ...d.strokes[1], f: 9 }])
    expect(loopFrames(got)).toHaveLength(9)
  })

  it('plays at the studio’s speed up to the most a drawing can, with nothing held', () => {
    expect(baked(reel(), HOW).fps).toBe(15)
    expect(baked(reel(), HOW).holds).toBeUndefined()
    expect(baked(reel(), { ...HOW, fps: 30 }).fps).toBe(24)
    expect(readDrawing(packKept(baked(reel(), { ...HOW, fps: 30 })))!.fps).toBe(24)
  })

  it('leaves everything else about the picture alone', () => {
    const d = reel()
    const { strokes, fps, poses, holds, guide, ...rest } = baked(d, HOW)
    const was: Partial<Drawing> = { ...d }
    for (const k of ['strokes', 'fps', 'poses', 'holds', 'guide'] as const) delete was[k]
    expect(rest).toEqual(was)
    expect([strokes, fps, poses, guide].every(Boolean)).toBe(true)
    expect(holds).toBeUndefined()
  })

  /* ⚠️ never tweened: it is a sketch to draw over, not something in the picture */
  it('and a guide line goes with the frame it was drawn for', () => {
    const at = Object.fromEntries(baked(reel(), HOW).guide!.strokes.map((s) => [s.id, s.f]))
    expect(at).toEqual({
      /* on every frame, still */
      'me:7': undefined,
      /* the second frame that plays is the fourth picture */
      'me:8': 3,
      /* the pose */
      'me:9': 9,
      /* drawn three past the last of four frames: three past the last of ten */
      'me:10': 12,
    })
  })
})

describe('a morph that will not go', () => {
  const still = (d: Drawing) => JSON.stringify(d)
  const why = (d: Drawing, how: BakeHow) => {
    const was = still(d)
    const got = bakeMorph(d, how, mintFrom())
    expect(still(d), 'the drawing it was asked about is untouched').toBe(was)
    return 'why' in got ? got.why : null
  }
  const two = (n: number, over: Partial<Stroke> = {}): Drawing => ({
    ...reel(),
    poses: undefined,
    guide: undefined,
    strokes: [0, 1].flatMap((f) =>
      Array.from({ length: n }, (_, i) =>
        line(`me:${f}-${i}`, { f, t: 'line', p: [0, 0, f, 1], ...over }),
      ),
    ),
  })

  it('sixty frames is a drawing, sixty-one is not', () => {
    /* two frames there and back once: 2 × (between + 1) with nothing else on the reel */
    expect(why(two(1), { ...HOW, each: 29, mode: 'loop' })).toBeNull()
    /* and one frame named as a pose makes the sixty-first */
    const posed = two(1)
    posed.strokes.push(line('me:p', { f: 2 }))
    posed.poses = { '2': 'down' }
    expect(why(posed, { ...HOW, each: 29, mode: 'loop' })).toBe(
      'That is 61 frames. A drawing holds 60. Use fewer in-betweens.',
    )
  })

  it('four thousand lines is a drawing, and more is not, the guide’s counted with them', () => {
    /* a hundred on each of two frames, forty pictures: exactly four thousand */
    const how: BakeHow = { ...HOW, each: 19, mode: 'loop' }
    expect(why(two(100), how)).toBeNull()
    const over = {
      ...two(100),
      guide: { layers: [1], names: ['sketch'], strokes: [line('me:g', { l: 1 })] },
    }
    expect(why(over, how)).toBe('That is 4001 lines. A drawing holds 4000. Use fewer in-betweens.')
  })

  it('and one the account would not take is refused, not kept for this browser alone', () => {
    const long = (seed: number) =>
      Array.from({ length: 1200 }, (_, i) => 0.5 + 0.45 * Math.sin(i * (seed + 1.7) + (i % 7)))
    const d = two(1)
    d.strokes = [0, 1].flatMap((f) =>
      Array.from({ length: 20 }, (_, i) => line(`me:${f}-${i}`, { f, p: long(f * 20 + i) })),
    )
    expect(why(d, { ...HOW, each: 20, mode: 'loop' })).toBe(
      'That would be too big to keep. Use fewer in-betweens.',
    )
  })

  it('but the lines it made are thinned first, and yours are not', () => {
    const smooth = (seed: number) => {
      const p: number[] = []
      for (let i = 0; i < 400; i++)
        p.push(i / 400, 0.5 + 0.2 * Math.sin(i / 30 + seed) + 0.0004 * ((i * 7) % 5))
      return p
    }
    const d = two(1)
    d.strokes = [0, 1].flatMap((f) =>
      Array.from({ length: 10 }, (_, i) => line(`me:${f}-${i}`, { f, p: smooth(f * 3 + i) })),
    )
    const got = baked(d, { ...HOW, each: 12, mode: 'loop' })
    expect(bodyBytes(packForAccount(got))).toBeLessThanOrEqual(ACCOUNT_ITEM_BYTES)
    for (const s of got.strokes) {
      const mine = d.strokes.find((x) => x.id === s.id)
      if (mine) expect(s.p).toEqual(mine.p)
      else expect(s.p.length).toBeLessThan(400)
    }
  })

  it('and one frame is not a morph', () => {
    const d = { ...reel(), strokes: [line('me:1', { f: 0 })], poses: undefined }
    expect(why(d, HOW)).toBe('Draw two frames or more first.')
  })
})
