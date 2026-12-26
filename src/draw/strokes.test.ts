import { describe, expect, it } from 'vitest'
import {
  frameCount,
  isFreehand,
  layerCount,
  loopFrames,
  plainFrames,
  MAX_LAYERS,
  NONE,
  packDrawing,
  packForAccount,
  packKept,
  poseFrame,
  RAINBOW,
  readDrawing,
  readStroke,
  RETIRED_TOOLS,
  simplifyDrawing,
  strokeBox,
  TOOLS,
  type Drawing,
  type Stroke,
  type Tool,
} from './strokes'
import { readAsBefore } from './__fixtures__/olderReader'
import { SHARED, WALK } from './__fixtures__/walk'

/**
 * The format every picture anybody has ever made is saved in.
 *
 * ⚠️ THE ONE THAT MATTERS MOST IS THE TOOL ORDER. A packed stroke stores its tool as an INDEX
 * into TOOLS, so moving or removing an entry silently repaints every drawing anyone has saved —
 * a brush stroke becomes an eraser and the picture is gone with no error to explain it. That is
 * why RETIRED_TOOLS exists rather than deletion, and it is the reason the list below is written
 * out by hand: a test that derived the order from TOOLS would agree with any reordering.
 */

const stroke = (over: Partial<Stroke> = {}): Stroke => ({
  t: 'brush',
  c: '#4a7c3f',
  a: 1,
  w: 0.05,
  p: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
  ...over,
})

const drawing = (over: Partial<Drawing> = {}): Drawing => ({
  v: 1,
  name: 'a picture',
  ratio: 1.5,
  bg: null,
  strokes: [stroke()],
  ...over,
})

const round = (d: Drawing) => readDrawing(packDrawing(d))

describe('the tool list is append only', () => {
  /**
   * ⚠️ WRITTEN OUT BY HAND ON PURPOSE. Deriving this from TOOLS would make it agree with
   * whatever TOOLS happens to say, which is precisely the change it exists to catch. If a new
   * tool is added it goes on the END and this list gets one more line; if this test fails any
   * other way, every saved drawing is about to repaint wrong.
   */
  it('and these are its indices, for as long as anybody has a saved drawing', () => {
    expect(TOOLS.map(([t]) => t)).toEqual([
      'brush',
      'eraser',
      'line',
      'rect',
      'ellipse',
      'fill',
      'spray',
      'ember',
      'vine',
      'comet',
      'marker',
      'nib',
      'pencil',
      'star',
      'arrow',
      'crayon',
      'neon',
      'triangle',
      'text',
      /* ⚠️ one more line each, on the end — see drip.ts and fur.ts */
      'drip',
      'fur',
    ])
  })

  it('and a retired tool is still in it, still drawable, just not offered', () => {
    for (const t of RETIRED_TOOLS) {
      expect(
        TOOLS.some(([id]) => id === t),
        `${t} was deleted rather than retired`,
      ).toBe(true)
      const back = round(drawing({ strokes: [stroke({ t })] }))
      expect(back!.strokes[0].t).toBe(t)
    }
  })

  it('and every tool survives being saved and opened', () => {
    for (const [t] of TOOLS) {
      const one = stroke({ t, x: t === 'text' ? 'hello' : undefined })
      const back = round(drawing({ strokes: [one] }))
      expect(back!.strokes[0].t, `${t} came back as something else`).toBe(t)
    }
  })

  it('and freehand is a question about a tool, not a list that drifted', () => {
    expect(isFreehand('brush')).toBe(true)
    expect(isFreehand('eraser')).toBe(true)
    expect(isFreehand('rect')).toBe(false)
    expect(isFreehand('text')).toBe(false)
  })
})

describe('a drawing comes back the way it went in', () => {
  it('with its name, its paper and its background', () => {
    const d = drawing({ name: 'Clawbert', ratio: 0.75, bg: '#112233' })
    const back = round(d)!
    expect(back.name).toBe('Clawbert')
    expect(back.ratio).toBeCloseTo(0.75, 3)
    expect(back.bg).toBe('#112233')
  })

  it('and no background stays no background', () => {
    expect(round(drawing({ bg: null }))!.bg).toBeNull()
  })

  it('and its points, to the precision the format keeps', () => {
    const p = [0.1234, 0.5678, 0.9, 0.0123, 0.5, 0.5]
    const back = round(drawing({ strokes: [stroke({ p })] }))!
    back.strokes[0].p.forEach((n, i) => expect(n).toBeCloseTo(p[i], 2))
  })

  it('and colour, alpha and width', () => {
    const one = stroke({ c: '#ff0088', a: 0.42, w: 0.123 })
    const back = round(drawing({ strokes: [one] }))!.strokes[0]
    expect(back.c).toBe('#ff0088')
    expect(back.a).toBeCloseTo(0.42, 2)
    expect(back.w).toBeCloseTo(0.123, 3)
  })

  /* ⚠️ two colours that are not colours, and both have to survive as themselves */
  it('and the two colours that are not hex', () => {
    expect(round(drawing({ strokes: [stroke({ c: NONE })] }))!.strokes[0].c).toBe(NONE)
    expect(round(drawing({ strokes: [stroke({ c: RAINBOW })] }))!.strokes[0].c).toBe(RAINBOW)
  })

  it('and symmetry and echo, which are numbers on a stroke rather than copies of it', () => {
    const one = stroke({ k: 6, e: 3 })
    const back = round(drawing({ strokes: [one] }))!.strokes[0]
    expect(back.k).toBe(6)
    expect(back.e).toBe(3)
  })

  it('and the words on a text stroke', () => {
    const one = stroke({ t: 'text', x: 'happy birthday', p: [0.1, 0.5, 0.9, 0.5] })
    expect(round(drawing({ strokes: [one] }))!.strokes[0].x).toBe('happy birthday')
  })

  /**
   * ⚠️ `id` EXISTS SO DRAWING TOGETHER CAN TAKE A STROKE BACK, AND MUST NOT REACH A FILE.
   * That is by construction rather than by remembering: packDrawing lists the fields it writes
   * and readStroke lists the ones it reads, so a property neither mentions cannot travel.
   */
  it('but the running id it carried does not travel to disk', () => {
    const back = round(drawing({ strokes: [stroke({ id: 'mine-42' })] }))!
    expect(back.strokes[0].id).toBeUndefined()
  })
})

describe('layers and frames', () => {
  /**
   * ⚠️ NAMED LAYERS COUNT EVEN WHEN THERE IS ONLY ONE, and this is the bug the comment on
   * `layered` records: the check asked whether any stroke had a truthy `l`, and layer ZERO is
   * not truthy — so a one-layer drawing called `body` packed to a flat file with its names
   * dropped, which in the minions module is the difference between a creature that breathes
   * and one the rig cannot read.
   */
  it('a single named layer survives the round trip', () => {
    const d = drawing({ layers: ['body'], strokes: [stroke({ l: 0 })] })
    const back = round(d)!
    expect(back.layers).toEqual(['body'])
  })

  it('and three names with everything drawn on the first', () => {
    const d = drawing({ layers: ['body', 'wing', 'tail'], strokes: [stroke({ l: 0 })] })
    expect(round(d)!.layers).toEqual(['body', 'wing', 'tail'])
  })

  it('and which layer each stroke sits on', () => {
    const d = drawing({
      layers: ['a', 'b', 'c'],
      strokes: [stroke({ l: 0 }), stroke({ l: 2 }), stroke({ l: 1 })],
    })
    expect(round(d)!.strokes.map((k) => k.l ?? 0)).toEqual([0, 2, 1])
  })

  /**
   * ⚠️ -1 AND NOT 0 ON THE WIRE, because "on every frame" has to survive and 0 is a real
   * frame. A background drawn once and animated over is exactly a stroke with no frame.
   */
  it('and a stroke that belongs to every frame stays on every frame', () => {
    const d = drawing({ fps: 8, strokes: [stroke({ f: 0 }), stroke({}), stroke({ f: 2 })] })
    const back = round(d)!
    expect(back.strokes[0].f).toBe(0)
    expect(back.strokes[1].f).toBeUndefined()
    expect(back.strokes[2].f).toBe(2)
  })

  it('and how many frames there are is the highest one used', () => {
    expect(frameCount(drawing({ strokes: [stroke({ f: 0 }), stroke({ f: 3 })] }))).toBe(4)
    expect(frameCount(drawing())).toBe(0)
  })

  it('and how many layers is the same question', () => {
    expect(layerCount(drawing({ strokes: [stroke({ l: 0 }), stroke({ l: 4 })] }))).toBe(5)
  })

  it('and a flat drawing still writes the smaller format it always wrote', () => {
    expect(packDrawing(drawing()).v).toBe(4)
    expect(packDrawing(drawing({ layers: ['body'] })).v).toBe(5)
  })
})

describe('the door is shut to junk', () => {
  it('and nothing that is not a drawing gets through', () => {
    expect(readDrawing(null)).toBeNull()
    expect(readDrawing('a drawing')).toBeNull()
    expect(readDrawing(7)).toBeNull()
    expect(readDrawing({ v: 1 })).toBeNull()
    expect(readDrawing({ v: 1, strokes: 'lots' })).toBeNull()
  })

  it('and a stroke with no points is not a stroke', () => {
    expect(readStroke({ t: 'brush', c: '#fff', a: 1, w: 0.1, p: [] })).toBeNull()
    expect(readStroke(null)).toBeNull()
    expect(readStroke({})).toBeNull()
  })

  it('and a tool nobody has heard of does not become one that exists', () => {
    const back = readDrawing({
      v: 1,
      name: 'x',
      ratio: 1,
      bg: null,
      strokes: [{ ...stroke(), t: 'chainsaw' as Tool }],
    })
    /* either refused outright or fallen back — what it must NOT do is keep 'chainsaw' */
    if (back?.strokes.length) expect(TOOLS.some(([t]) => t === back.strokes[0].t)).toBe(true)
  })

  it('and more layers than a drawing may have are cut back', () => {
    const many = Array.from({ length: MAX_LAYERS + 20 }, (_, i) => `layer ${i}`)
    const back = round(drawing({ layers: many, strokes: [stroke({ l: 0 })] }))!
    expect(back.layers!.length).toBeLessThanOrEqual(MAX_LAYERS)
  })

  it('and a wild page shape is pulled back to something drawable', () => {
    for (const ratio of [0, -4, 1e9, Number.NaN]) {
      const back = readDrawing({ ...drawing(), ratio })
      if (back) {
        expect(back.ratio).toBeGreaterThan(0)
        expect(Number.isFinite(back.ratio)).toBe(true)
      }
    }
  })

  it('and a packed drawing reads back the same as the plain one it came from', () => {
    const d = drawing({ layers: ['body'], fps: 6, strokes: [stroke({ l: 0, f: 1 })] })
    const viaPacked = readDrawing(packDrawing(d))!
    const viaPlain = readDrawing(d)!
    expect(viaPacked.strokes[0].t).toBe(viaPlain.strokes[0].t)
    expect(viaPacked.layers).toEqual(viaPlain.layers)
    expect(viaPacked.strokes[0].f).toBe(viaPlain.strokes[0].f)
  })
})

describe('the box a stroke fills', () => {
  /**
   * ⚠️ IT COMES BACK IN FRACTIONS, NOT PIXELS, and `w`/`h` are only there to work out
   * how far the stroke's own thickness pushes the box out — a fat line on a small canvas
   * covers proportionally more of it. Worth writing down because the signature reads like a
   * pixel box and the first version of this test confidently asserted 80.
   */
  it('covers the points it was drawn through, in fractions of the page', () => {
    const b = strokeBox(stroke({ p: [0.2, 0.3, 0.8, 0.7], w: 0 }), 100, 100)
    expect(b.x0).toBeLessThanOrEqual(0.2)
    expect(b.x1).toBeGreaterThanOrEqual(0.8)
    expect(b.y0).toBeLessThanOrEqual(0.3)
    expect(b.y1).toBeGreaterThanOrEqual(0.7)
  })

  it('and a thicker line fills a bigger one', () => {
    const thin = strokeBox(stroke({ p: [0.5, 0.5, 0.5, 0.5], w: 0.01 }), 100, 100)
    const fat = strokeBox(stroke({ p: [0.5, 0.5, 0.5, 0.5], w: 0.4 }), 100, 100)
    expect(fat.x1 - fat.x0).toBeGreaterThan(thin.x1 - thin.x0)
  })

  /* the same stroke on a bigger canvas is padded LESS, because the pad is the line's width */
  it('and the same stroke is padded less on a bigger page', () => {
    const small = strokeBox(stroke({ w: 0.05 }), 100, 100)
    const big = strokeBox(stroke({ w: 0.05 }), 400, 400)
    expect(big.x1 - big.x0).toBeLessThan(small.x1 - small.x0)
  })
})

describe('simplifying a drawing', () => {
  /** a genuine zig-zag: a straight line has nothing to throw away and collapses at any tolerance */
  const wobbly = () =>
    drawing({
      strokes: [
        stroke({
          p: Array.from({ length: 600 }, (_, i) =>
            i % 2 === 0 ? i / 600 : 0.5 + Math.sin(i) * 0.08,
          ),
        }),
      ],
    })

  it('throws points away when it is allowed to', () => {
    const before = wobbly().strokes[0].p.length
    const after = simplifyDrawing(wobbly(), 0.05).strokes[0].p.length
    expect(after).toBeLessThan(before)
    expect(after).toBeGreaterThanOrEqual(4)
  })

  it('but keeps the ends where they were, so the picture does not move', () => {
    const p = wobbly().strokes[0].p
    const after = simplifyDrawing(wobbly(), 0.05).strokes[0].p
    expect(after[0]).toBeCloseTo(p[0], 6)
    expect(after[1]).toBeCloseTo(p[1], 6)
    expect(after[after.length - 2]).toBeCloseTo(p[p.length - 2], 6)
    expect(after[after.length - 1]).toBeCloseTo(p[p.length - 1], 6)
  })

  it('and asked for nothing, throws nothing away', () => {
    const d = wobbly()
    expect(simplifyDrawing(d, 0).strokes[0].p.length).toBe(d.strokes[0].p.length)
  })

  /* a line that is already straight has no detail to lose, whatever it is asked */
  it('and a straight line is two points however gently you ask', () => {
    const line = drawing({
      strokes: [
        stroke({ p: Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? i / 200 : 0.5)) }),
      ],
    })
    expect(simplifyDrawing(line, 0).strokes[0].p.length).toBe(4)
  })
})

/**
 * What a layer acts like, across the wire and back.
 *
 * ⚠️ THIS HAS TO TRAVEL OR THE OVERRIDE IS A LIE. A creature's drawing is what reaches everybody
 * else in the park — the whole bargain cast.ts opens with is that both ends derive the same
 * answers from the same picture. A field that packs and does not read back means your cape flaps
 * on your screen and is a spike on theirs, which is a hitbox disagreement rather than a cosmetic
 * one.
 */
describe('what a layer acts like', () => {
  it('survives the round trip', () => {
    const back = round(drawing({ layers: ['body', 'sword'], acts: { 1: 'wing' } }))!
    expect(back.acts).toEqual({ 1: 'wing' })
    expect(back.layers?.[1]).toBe('sword')
  })

  /**
   * ⚠️ AND NOTHING STORED STAYS NOTHING STORED, which is what keeps every drawing anybody has
   * ever made the same size and the same creature. `hits` has the same rule and the same note:
   * the absence of a choice is not a choice.
   */
  it('and an empty one is not written at all', () => {
    expect(packDrawing(drawing({ layers: ['body'] })).ac).toBeUndefined()
    expect(packDrawing(drawing({ layers: ['body'], acts: {} })).ac).toBeUndefined()
    expect(round(drawing({ layers: ['body'] }))!.acts).toBeUndefined()
  })

  /**
   * ⚠️ AND IT IS BOUNDED, because localStorage is editable by anything on this origin and a
   * drawing ends up rendered in somebody else's browser. readDrawing cannot know what a real
   * kind is — that is the pets module's business — so it checks what it can: short strings, and
   * not very many of them. A kind this build has never heard of is ignored downstream, so a
   * drawing from a newer build loses an override rather than becoming a different creature.
   */
  it('and cannot be made enormous by hand', () => {
    const many: Record<string, string> = {}
    for (let i = 0; i < 400; i++) many[i] = 'wing'
    const back = round(drawing({ layers: ['body'], acts: many }))!
    expect(Object.keys(back.acts ?? {}).length).toBeLessThanOrEqual(MAX_LAYERS)
  })

  it('and drops anything that is not a pair of strings', () => {
    const back = round(
      drawing({
        layers: ['body', 'sword'],
        /* a hand-edited file, which is the only way this shape arrives */
        acts: { 1: 'wing', 2: 42, 3: null } as unknown as Record<string, string>,
      }),
    )!
    expect(back.acts).toEqual({ 1: 'wing' })
  })
})

/**
 * Frames you have given a name to, which is where a creature's STATES live.
 *
 * ⚠️ THE TESTS THAT MATTER HERE ARE THE ONES ABOUT DRAWINGS THAT HAVE NEVER HEARD OF THIS. A
 * frame became two things the day it could be named — a moment of an animation, or the pose a
 * creature holds while it is beaten — and every drawing anybody has ever saved is made entirely
 * of the first kind. The loop they play must not gain, lose or reorder a single frame.
 */
describe('a frame can be given to a state', () => {
  const walk = drawing({
    strokes: [stroke({ f: 0 }), stroke({ f: 1 }), stroke({ f: 2 }), stroke({ f: 3 })],
  })

  it('leaves an animation nobody has named exactly as it was', () => {
    expect(frameCount(walk)).toBe(4)
    expect(loopFrames(walk), 'every frame still plays, in order').toEqual([0, 1, 2, 3])
    expect(poseFrame(walk, 'down'), 'and no frame claims to be a pose').toBe(-1)
  })

  it('and takes a named frame out of the loop and nothing else', () => {
    const withDown = { ...walk, poses: { '3': 'down' } }
    expect(loopFrames(withDown), 'the walk is one frame shorter').toEqual([0, 1, 2])
    expect(poseFrame(withDown, 'down'), 'and the pose is where it was put').toBe(3)
    expect(frameCount(withDown), 'the drawing still has four frames').toBe(4)
  })

  /**
   * ⚠️ AND OUT OF THE ORDINARY PICTURE TOO, which is the half that was missing and shipped
   * broken. `loopFrames` is only ever consulted when there are two or more frames left to play,
   * so a creature with exactly ONE unnamed frame has no animation, falls through to the rig —
   * and the rig drew every stroke in the drawing. A two-frame creature whose second frame was
   * named `down` therefore wore its death pose while it walked about, with the posed frame
   * painted last and so winning outright. Measured through paintPet with no pose asked for:
   * 8297 pixels of the posed frame's colour and zero of the ordinary one's.
   *
   * ⚠️ AND THAT IS THE SIMPLEST POSSIBLE USE OF THE FEATURE — draw a creature, add one frame,
   * name it — so nothing anybody does with states is reachable without going through it.
   */
  it('and out of the ordinary picture, even when it is the only frame left', () => {
    const two = drawing({ strokes: [stroke({ f: 0 }), stroke({ f: 1 })], poses: { '1': 'down' } })
    expect(loopFrames(two), 'nothing left to animate').toEqual([0])
    const plain = plainFrames(two)
    expect(plain, 'so the picture is restricted').not.toBeNull()
    expect(plain?.has(0), 'to the frame nobody named').toBe(true)
    expect(plain?.has(1), 'and never the pose').toBe(false)
  })

  /** ⚠️ every drawing made before any of this: all frames allowed, which is no restriction */
  it('and restricts nothing in a drawing nobody has named a frame of', () => {
    const plain = plainFrames(walk)
    for (const f of [0, 1, 2, 3]) expect(plain?.has(f), `frame ${f}`).toBe(true)
    /* and a one-frame creature has no frames to tell apart */
    expect(plainFrames(drawing({ strokes: [stroke({})] }))).toBeNull()
  })

  /**
   * ⚠️ AND A CREATURE WHOSE EVERY FRAME IS A POSE SHOWS ITS INK, which is the decision the rig
   * path already documented: there is no ordinary picture to fall back to, and rendering nothing
   * reads as a bug where rendering the drawing reads as a drawing.
   */
  it('and shows everything when every frame is a pose', () => {
    const allPosed = drawing({
      strokes: [stroke({ f: 0 }), stroke({ f: 1 })],
      poses: { '0': 'down', '1': 'hurt' },
    })
    expect(loopFrames(allPosed)).toEqual([])
    expect(plainFrames(allPosed), 'no restriction rather than nothing to draw').toBeNull()
  })

  /** ⚠️ nobody types `down` — see poseFrame, and partOf for the rule it follows */
  it('and finds the pose by the word people actually write', () => {
    for (const said of ['down', 'Down', 'down pose', 'knocked down'])
      expect(poseFrame({ ...walk, poses: { '2': said } }, 'down'), said).toBe(2)
  })

  it('and survives a trip through the file format', () => {
    const d = { ...walk, poses: { '1': 'hurt', '3': 'down' } }
    const back = readDrawing(JSON.parse(JSON.stringify(packDrawing(d))))!
    expect(back.poses, 'packed and read back').toEqual({ '1': 'hurt', '3': 'down' })
    expect(loopFrames(back)).toEqual([0, 2])
  })

  /**
   * ⚠️ AND AN OLDER FILE IS UNTOUCHED BY ALL OF IT, which is the claim the whole encoding rests
   * on: `poses` is a named key, so a drawing saved before today has none and reads as the
   * animation it always was.
   */
  it('and a drawing saved before any of this has no poses at all', () => {
    const back = readDrawing(JSON.parse(JSON.stringify(packDrawing(walk))))!
    expect(back.poses).toBeUndefined()
    expect(loopFrames(back)).toEqual([0, 1, 2, 3])
  })

  /** ⚠️ a creature whose every frame is a pose has no loop — the caller falls back to the rig */
  it('and a drawing that is all poses has no animation left', () => {
    const allPosed = { ...walk, poses: { '0': 'a', '1': 'b', '2': 'c', '3': 'd' } }
    expect(loopFrames(allPosed)).toEqual([])
  })

  /** ⚠️ and junk in the map is dropped at the door, like every other map here — see smallMap */
  it('and junk does not get in', () => {
    const back = readDrawing({ ...walk, poses: { '0': 123, bad: null, '1': 'hurt' } })!
    expect(back.poses).toEqual({ '1': 'hurt' })
  })
})

/**
 * Holds and guide layers: two new things in a format people already have pictures in.
 *
 * ⚠️ FOUR QUESTIONS, AND EACH IS SOMEBODY'S PICTURE. Your own copy keeps everything. The copy
 * other people read has no sketch in it. A copy of the site from last week reads the same picture
 * it always would have. And a picture with neither is written down exactly as it was before.
 */
const wire = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown

describe('a picture with holds and guide layers, kept', () => {
  const forms: Array<[string, (d: Drawing) => unknown]> = [
    ['in your gallery', packKept],
    ['on your account', packForAccount],
    ['as an unsaved draft', (d) => d],
  ]

  it('comes back with everything it had', () => {
    for (const [where, pack] of forms) expect(readDrawing(wire(pack(WALK))), where).toEqual(WALK)
  })

  /**
   * ⚠️ THE TEST ABOVE IS ONLY WORTH THE FIELDS ITS FIXTURE FILLS, so this takes each one away and
   * asks for it back. A field nobody would miss is a field nobody is checking.
   */
  it('and every field of it would be missed', () => {
    for (const field of Object.keys(WALK) as Array<keyof Drawing>) {
      if (field === 'v') continue
      const without = { ...WALK, [field]: undefined } as unknown as Drawing
      if (field === 'strokes') without.strokes = WALK.strokes.slice(1)
      if (field === 'name') without.name = 'run'
      if (field === 'ratio') without.ratio = 1.5
      if (field === 'bg') without.bg = null
      for (const [where, pack] of forms)
        expect(readDrawing(wire(pack(without))), `${field} ${where}`).not.toEqual(WALK)
    }
  })

  it('and packs the same way twice, so keeping it again changes nothing', () => {
    const once = JSON.stringify(packKept(WALK))
    expect(JSON.stringify(packKept(readDrawing(JSON.parse(once))!))).toBe(once)
  })
})

describe('the copy other people read', () => {
  it('has no trace of a guide layer in it: not its words, its ink or its name', () => {
    const sent = JSON.stringify(packDrawing(WALK))
    for (const secret of ['secret plan', '00ffcc', 'sketch', 'horizon'])
      expect(sent, secret).not.toContain(secret)
    /* the control: the same words are in your own copy, so they were there to be left out */
    for (const secret of ['secret plan', '00ffcc', 'sketch', 'horizon'])
      expect(JSON.stringify(packKept(WALK)), secret).toContain(secret)
  })

  it('and still says how long each frame stays up, with every layer on its own number', () => {
    const got = readDrawing(wire(packDrawing(WALK)))!
    expect(got.holds).toEqual({ '0': 3, '2': 2 })
    expect(got).toEqual(SHARED)
    /* and it never says there was a frame 5, which has only the sketch on it */
    expect(packDrawing(WALK).ho).toEqual(got.holds)
    expect((packKept(WALK) as { ho?: unknown }).ho).toEqual(WALK.holds)
  })
})

/**
 * ⚠️ A FROZEN COPY OF THE READER, NOT A CLAIM ABOUT ONE. Somebody always has last week's site open,
 * and what it does with a new picture is not something this repository can fix afterwards.
 */
describe('a copy of the site from before any of this', () => {
  it('opens the same picture, stroke for stroke, without the sketch and one tick a frame', () => {
    const expected = { ...WALK, guide: undefined, holds: undefined }
    for (const [where, body] of [
      ['a gallery', packKept(WALK)],
      ['the account', packForAccount(WALK)],
      ['a profile', packDrawing(WALK)],
      ['a draft', WALK],
    ] as const) {
      const old = readAsBefore(wire(body))
      expect(old, where).toEqual(expected)
      expect(old!.strokes, where).toHaveLength(6)
    }
  })
})

describe('a picture with neither', () => {
  /** What the packers wrote for these three on 25 Dec 2026, before holds or guides existed. */
  const flat: Drawing = {
    v: 1,
    name: 'pond',
    ratio: 1.5,
    bg: null,
    strokes: [
      { t: 'brush', c: '#4a7c3f', a: 0.8, w: 0.05, p: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] },
      { t: 'text', c: '#112233', a: 1, w: 0.02, x: 'hi there', p: [0.1, 0.9, 0.6, 0.9] },
    ],
  }
  const named: Drawing = {
    v: 1,
    name: 'one layer',
    ratio: 0.75,
    bg: '#203040',
    layers: ['body'],
    strokes: [{ t: 'fill', c: 'rainbow', a: 1, w: 0.01, k: 6, e: 2, p: [0.25, 0.5] }],
  }
  const reel: Drawing = {
    v: 1,
    name: 'walk',
    ratio: 1.33,
    bg: '#ffffff',
    layers: ['body', '', 'arm'],
    fps: 12,
    hits: { arm: 'slam' },
    acts: { 2: 'wing' },
    poses: { 2: 'down' },
    spells: { 1: 'bolt' },
    strokes: [
      { t: 'brush', c: '#aa0000', a: 1, w: 0.03, k: 0, e: 0, l: 0, p: [0.5, 0.5, 0.6, 0.6] },
      { t: 'nib', c: 'none', a: 0.5, w: 0.01, k: 0, e: 0, l: 2, f: 0, p: [0.1, 0.1, 0.2, 0.2] },
      { t: 'nib', c: '#00aa00', a: 0.5, w: 0.01, k: 0, e: 0, l: 2, f: 2, p: [0.3, 0.1, 0.4, 0.2] },
    ],
  }
  const recorded: Array<[Drawing, string, string]> = [
    [
      flat,
      '{"v":4,"n":"pond","r":1.5,"b":0,"s":[[0,"4a7c3f",80,50,0,0,100,200,300,400,500,600],[18,"112233",100,20,0,0,100,900,600,900,"hi there"]]}',
      '{"v":6,"n":"pond","r":1.5,"b":0,"c":["4a7c3f","112233"],"x":["hi there"],"z":"AAJQMgAAAAAMyAGQA5ADkAOQA5ADEgNkFAAAAAAJyAGIDugHAA=="}',
    ],
    [
      named,
      '{"v":5,"n":"one layer","r":0.75,"b":"203040","l":["body"],"s":[[5,1,100,10,6,2,0,-1,250,500]]}',
      '{"v":6,"n":"one layer","r":0.75,"b":"203040","l":["body"],"z":"BQFkCgYCAAAE9APoBw=="}',
    ],
    [
      reel,
      '{"v":5,"n":"walk","r":1.33,"b":"ffffff","l":["body","","arm"],"fp":12,"h":{"arm":"slam"},"ac":{"2":"wing"},"po":{"2":"down"},"sp":{"1":"bolt"},"s":[[0,"aa0000",100,30,0,0,0,-1,500,500,600,600],[11,0,50,10,0,0,2,0,100,100,200,200],[11,"00aa00",50,10,0,0,2,2,300,100,400,200]]}',
      '{"v":6,"n":"walk","r":1.33,"b":"ffffff","l":["body","","arm"],"fp":12,"h":{"arm":"slam"},"ac":{"2":"wing"},"po":{"2":"down"},"sp":{"1":"bolt"},"c":["aa0000","00aa00"],"z":"AAJkHgAAAAAI6AfoB8gByAELADIKAAACAQjIAcgByAHIAQsDMgoAAAIDCNgEyAHIAcgB"}',
    ],
  ]

  it('is written down exactly as it was before, byte for byte', () => {
    for (const [d, packed, account] of recorded) {
      expect(JSON.stringify(packDrawing(d)), d.name).toBe(packed)
      expect(JSON.stringify(packKept(d)), d.name).toBe(packed)
      expect(JSON.stringify(packForAccount(d)), d.name).toBe(account)
      /* and nothing held is the same as nothing said */
      expect(JSON.stringify(packKept({ ...d, holds: {} })), d.name).toBe(packed)
      expect(JSON.stringify(packKept({ ...d, holds: { '40': 9 } })), d.name).toBe(packed)
    }
  })

  it('and one already kept reads back as it always did', () => {
    for (const [d, packed, account] of recorded)
      for (const body of [packed, account])
        expect(readDrawing(JSON.parse(body)), d.name).toEqual(readAsBefore(JSON.parse(body)))
  })
})

describe('a guide somebody else wrote', () => {
  const claim = (guide: unknown) => readDrawing({ ...wire(SHARED)!, guide })!

  /**
   * ⚠️ OR A FILE COULD HIDE YOUR INK. Layer 2 has the arm on it; believing this would fade the arm
   * in the room and drop it from the next picture made, with nothing on screen to say why.
   */
  it('cannot take a layer that has the picture on it', () => {
    const got = claim({
      layers: [2, 1],
      names: ['mine now', 'sketch'],
      strokes: [
        { ...WALK.strokes[1], c: '#123456' },
        { ...WALK.guide.strokes[0], l: 1 },
      ],
    })
    expect(got.strokes).toEqual(WALK.strokes)
    expect(got.guide!.layers).toEqual([1])
    expect(got.guide!.names).toEqual(['sketch'])
    expect(got.guide!.strokes.map((k) => k.c)).toEqual(['#00ffcc'])
  })

  it('and junk in it is dropped', () => {
    for (const junk of [null, 3, 'x', [], {}, { layers: 'x' }, { layers: [] }, { layers: [2] }])
      expect(claim(junk).guide, JSON.stringify(junk)).toBeUndefined()
    const got = claim({
      layers: [1, 1, 24, -1, 1.5, 'x', 5],
      names: [
        7,
        'twice',
        'far',
        'below',
        'half',
        'word',
        'a name much longer than any name may be',
      ],
      strokes: ['x', { t: 'nope', p: [0, 0] }, { ...WALK.guide.strokes[0], l: 9 }],
    })
    expect(got.guide).toEqual({
      layers: [1, 5],
      names: ['', 'a name much longer than '],
      strokes: [],
    })
  })

  it('and shares the drawing’s limit rather than doubling it', () => {
    const line = (l: number) => ({ t: 'line', c: '#000000', a: 1, w: 0.01, l, p: [0, 0, 1, 1] })
    const got = readDrawing({
      name: 'crowd',
      ratio: 1,
      strokes: Array.from({ length: 3998 }, () => line(0)),
      guide: { layers: [1], names: [''], strokes: Array.from({ length: 4000 }, () => line(1)) },
    })!
    expect(got.strokes).toHaveLength(3998)
    expect(got.guide!.strokes).toHaveLength(2)
  })
})
