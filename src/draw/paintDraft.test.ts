import { describe, expect, it } from 'vitest'
import { makeDrafts, memoryBackend } from '../drafts/drafts'
import {
  allHere,
  contentSig,
  EMPTY_SIG,
  offerFor,
  packPaintDraft,
  readPaintDraft,
} from './paintDraft'
import { joinGuides, splitGuides } from './guides'
import type { PaintSession } from './session'
import { packForAccount, packKept, readDrawing, type Stroke } from './strokes'
import { WALK } from './__fixtures__/walk'

/**
 * A Paint draft, round-tripped through a reload.
 *
 * ⚠️ EVERY FIELD IS SOMETHING OTHER THAN ITS DEFAULT (CLAUDE.md §2). A round trip is only worth
 * the fields its fixture fills, so this minion has a background, a hidden layer, named layers,
 * frames, a rate, a shape, a name, and one of each kind of move map — and every stroke sets every
 * field a stroke has. Drop any of them from packPaintDraft and the first test goes red.
 */

const stroke = (over: Partial<Stroke> = {}): Stroke => ({
  t: 'brush',
  c: '#ff6600',
  a: 0.7,
  w: 0.02,
  k: 4,
  e: 2,
  l: 1,
  f: 2,
  x: 'roar',
  p: [0.1, 0.2, 0.3, 0.4, 0.5, 0.25],
  ...over,
})

const MINION: PaintSession = {
  strokes: [
    stroke(),
    { t: 'line', c: '#00aa88', a: 0.5, w: 0.05, k: 6, e: 3, l: 0, f: 0, p: [0.6, 0.6, 0.9, 0.1] },
  ],
  bg: '#112233',
  hidden: [1],
  layerNames: ['body', 'wing'],
  ratio: 0.8,
  name: 'Clawbert',
  fps: 12,
  hits: { wing: 'slam' },
  acts: { '1': 'wing' },
  poses: { '2': 'tell' },
  spells: { '1': 'bolt' },
  holds: { '0': 4, '2': 7 },
  guide: {
    layers: [2],
    names: ['sketch'],
    strokes: [stroke({ t: 'nib', c: '#00ffcc', l: 2, f: 1, x: 'follow this' })],
  },
}

describe('a minion drawn, a reload, and the minion back', () => {
  it('comes back field for field, guide and all', async () => {
    const rows = new Map<string, unknown>()
    await makeDrafts(memoryBackend(rows), () => 'ann').write('paint', packPaintDraft(MINION, true))
    /* the reload: nothing in memory, a fresh store on the same rows */
    const back = await makeDrafts(memoryBackend(rows), () => 'ann').read('paint', readPaintDraft)
    expect(back?.body.minion).toBe(true)
    const s = back!.body.session
    expect(s.strokes).toEqual(MINION.strokes)
    expect(s.bg).toBe('#112233')
    expect(s.hidden).toEqual([1])
    expect(s.layerNames).toEqual(['body', 'wing'])
    expect(s.ratio).toBeCloseTo(0.8)
    expect(s.name).toBe('Clawbert')
    expect(s.fps).toBe(12)
    expect(s.hits).toEqual({ wing: 'slam' })
    expect(s.acts).toEqual({ '1': 'wing' })
    expect(s.poses).toEqual({ '2': 'tell' })
    expect(s.spells).toEqual({ '1': 'bolt' })
    expect(s.holds).toEqual({ '0': 4, '2': 7 })
    expect(s.guide).toEqual(MINION.guide)
    expect(contentSig(s)).toBe(contentSig(MINION))
  })

  it('a picture made without the guide comes back as a picture', () => {
    expect(readPaintDraft(packPaintDraft(MINION, false))?.minion).toBe(false)
  })

  it('a page on Free comes back on Free, with no name, not 1.5 and "Untitled"', () => {
    const free: PaintSession = { strokes: [stroke()], bg: null, hidden: [], layerNames: [] }
    const s = readPaintDraft(packPaintDraft(free, false))!.session
    expect(s.ratio).toBeUndefined()
    expect(s.name).toBeUndefined()
  })

  it('an empty page is not offered — there is nothing to lose', () => {
    const bare = { ...MINION, strokes: [], guide: undefined }
    expect(readPaintDraft(packPaintDraft(bare, true))).toBeNull()
    /* nor is a guide layer with nothing drawn on it */
    const none = { ...bare, guide: { ...MINION.guide!, strokes: [] } }
    expect(readPaintDraft(packPaintDraft(none, true))).toBeNull()
  })

  /* ⚠️ the gallery will not keep a page with only this on it, so the draft is the only copy */
  it('but a page with only a sketch on a guide layer is', () => {
    const back = readPaintDraft(packPaintDraft({ ...MINION, strokes: [] }, true))
    expect(back?.session.guide?.strokes.map((k) => k.x)).toEqual(['follow this'])
  })

  it('goes through the gallery’s reader: what a file may not hold, a draft may not either', () => {
    const tampered = packPaintDraft(MINION, true) as {
      drawing: { bg: string; strokes: unknown[] }
      hidden: unknown[]
    }
    tampered.drawing.bg = 'url(javascript:x)'
    tampered.drawing.strokes = [{ t: 'not-a-tool', p: [0, 0, 1, 1] }, ...tampered.drawing.strokes]
    tampered.hidden = [1, -3, 99, 'x', 1.5, 1]
    const s = readPaintDraft(tampered)!.session
    expect(s.bg).toBeNull()
    expect(s.strokes).toHaveLength(2)
    expect(s.hidden).toEqual([1])
  })

  it('junk is null, never a throw', () => {
    for (const junk of [
      null,
      undefined,
      3,
      'x',
      {},
      { drawing: 'x' },
      { drawing: { strokes: 'x' } },
    ])
      expect(readPaintDraft(junk)).toBeNull()
  })
})

describe('contentSig: what counts as unsaved', () => {
  const base = { strokes: [stroke()], bg: null, layerNames: ['body'] }

  it('an edit is a change: a stroke, the paper, a layer’s name, the rate, a move', () => {
    const s = contentSig(base)
    expect(contentSig({ ...base, strokes: [stroke(), stroke()] })).not.toBe(s)
    expect(contentSig({ ...base, bg: '#000000' })).not.toBe(s)
    expect(contentSig({ ...base, layerNames: ['wing'] })).not.toBe(s)
    expect(contentSig({ ...base, fps: 12 })).not.toBe(s)
    expect(contentSig({ ...base, hits: { body: 'slam' } })).not.toBe(s)
    expect(contentSig({ ...base, acts: { '0': 'wing' } })).not.toBe(s)
    expect(contentSig({ ...base, poses: { '0': 'tell' } })).not.toBe(s)
    expect(contentSig({ ...base, spells: { '0': 'bolt' } })).not.toBe(s)
  })

  it('so is how long a frame stays up, and anything done to a guide layer', () => {
    /* base has one stroke, on the third frame */
    const s = contentSig(base)
    expect(contentSig({ ...base, holds: { '2': 3 } })).not.toBe(s)
    const guide = { layers: [2], names: ['sketch'], strokes: [stroke({ l: 2 })] }
    const with1 = contentSig({ ...base, guide })
    expect(with1).not.toBe(s)
    expect(contentSig({ ...base, guide: { ...guide, names: ['plan'] } })).not.toBe(with1)
    expect(contentSig({ ...base, guide: { ...guide, layers: [3] } })).not.toBe(with1)
    expect(
      contentSig({ ...base, guide: { ...guide, strokes: [stroke({ l: 2, a: 0.1 })] } }),
    ).not.toBe(with1)
  })

  /**
   * ⚠️ ONLY WHAT A SAVE WOULD WRITE. A frame with nothing drawn on it does not exist in the file,
   * so its hold cannot be saved — counted here, the room would say "not saved" for ever and Keep
   * would never make it stop.
   */
  it('but a hold on a frame with nothing on it is not, nor no holds spelled two ways', () => {
    expect(contentSig({ ...base, holds: { '7': 3 } })).toBe(contentSig(base))
    expect(contentSig({ ...base, holds: {}, guide: undefined })).toBe(contentSig(base))
  })

  it('and one on a frame with only a sketch on it is, because a save does write that', () => {
    const guide = { layers: [1], names: [''], strokes: [stroke({ l: 1, f: 7 })] }
    expect(contentSig({ ...base, guide, holds: { '7': 3 } })).not.toBe(
      contentSig({ ...base, guide }),
    )
  })

  it('and a kept picture with a guide reads as saved when it is opened again', () => {
    const page = { strokes: WALK.strokes, bg: WALK.bg, layerNames: WALK.layers, fps: WALK.fps }
    const maps = { hits: WALK.hits, acts: WALK.acts, poses: WALK.poses, spells: WALK.spells }
    const saved = contentSig({ ...page, ...maps, holds: WALK.holds, guide: WALK.guide })
    for (const form of [packKept(WALK), packForAccount(WALK)]) {
      /* read from the store, opened into the room's one list, and split again as it is kept */
      const read = readDrawing(JSON.parse(JSON.stringify(form)))!
      const split = splitGuides(joinGuides(read))
      expect(
        contentSig({ ...read, ...split, layerNames: split.layers ?? [], guide: split.guide }),
      ).toBe(saved)
    }
  })

  it('every field of a stroke is part of the picture', () => {
    const s = contentSig(base)
    const changes: Partial<Stroke>[] = [
      { t: 'line' },
      { c: '#000000' },
      { a: 0.3 },
      { w: 0.09 },
      { k: 6 },
      { e: 1 },
      { l: 2 },
      { f: 0 },
      { x: 'hiss' },
      { p: [0.1, 0.2, 0.3, 0.41] },
    ]
    for (const c of changes)
      expect(contentSig({ ...base, strokes: [stroke(c)] }), JSON.stringify(c)).not.toBe(s)
  })

  it('a stroke read back by the gallery’s reader is the same picture as the one drawn', () => {
    const drawn: Stroke = { t: 'brush', c: '#ff6600', a: 1, w: 0.01, p: [0, 0, 1, 1] }
    const back = readPaintDraft(
      packPaintDraft({ strokes: [drawn], bg: null, hidden: [], layerNames: [] }, false),
    )!
    expect(contentSig(back.session)).toBe(
      contentSig({ strokes: [drawn], bg: null, layerNames: [] }),
    )
  })

  it('the two spellings of nothing are the same picture', () => {
    const s = contentSig(base)
    const bare: Stroke = { t: 'brush', c: '#ff6600', a: 1, w: 0.01, p: [0, 0, 1, 1] }
    const one = (k: Stroke) => contentSig({ ...base, strokes: [k] })
    /* no layer IS layer 0 and no symmetry or echo is 0 — but no frame means every frame */
    expect(one({ ...bare, l: 0, k: 0, e: 0 })).toBe(one(bare))
    expect(one({ ...bare, f: 0 })).not.toBe(one(bare))
    expect(contentSig({ ...base, fps: 8 })).toBe(s)
    expect(contentSig({ ...base, hits: {}, acts: {}, poses: {}, spells: {} })).toBe(s)
    expect(contentSig({ ...base, layerNames: ['body', '', ''] })).toBe(s)
    expect(contentSig({ ...base, hits: { b: 'x', a: 'y' } })).toBe(
      contentSig({ ...base, hits: { a: 'y', b: 'x' } }),
    )
  })

  it('a stroke’s call id is not part of the picture', () => {
    expect(contentSig({ ...base, strokes: [stroke({ id: 'peer-7' })] })).toBe(contentSig(base))
  })

  it('the empty page is the baseline', () => {
    expect(contentSig({ strokes: [], bg: null, layerNames: [] })).toBe(EMPTY_SIG)
    expect(contentSig(base)).not.toBe(EMPTY_SIG)
  })
})

describe('the room across a reload: offer, bring back, save, and nothing left over', () => {
  const ann = () => 'ann'
  const page = (strokes: Stroke[]): PaintSession => ({
    strokes,
    bg: null,
    hidden: [],
    layerNames: ['body'],
  })

  it('a minion drawn and not saved is offered on the empty page after a reload, and only once saved is it gone', async () => {
    const rows = new Map<string, unknown>()
    /* drawing: the room keeps a draft of the unsaved page */
    await makeDrafts(memoryBackend(rows), ann).write('paint', packPaintDraft(MINION, true))

    /* reload: nothing in memory, the page empty — the draft is offered */
    const first = await makeDrafts(memoryBackend(rows), ann).read('paint', readPaintDraft)
    expect(offerFor(first?.body ?? null, EMPTY_SIG)).toBe(true)

    /* brought back: the page IS the draft, so a second look offers nothing */
    const pageSig = contentSig(first!.body.session)
    expect(offerFor(first!.body, pageSig)).toBe(false)

    /* saved: the room drops the draft — and the next reload has nothing to offer */
    await makeDrafts(memoryBackend(rows), ann).drop('paint')
    const after = await makeDrafts(memoryBackend(rows), ann).read('paint', readPaintDraft)
    expect(offerFor(after?.body ?? null, EMPTY_SIG)).toBe(false)
  })

  it('walking to Games and back is not a reload: the page and its draft agree, so nothing is asked', async () => {
    const rows = new Map<string, unknown>()
    await makeDrafts(memoryBackend(rows), ann).write('paint', packPaintDraft(MINION, true))
    const d = await makeDrafts(memoryBackend(rows), ann).read('paint', readPaintDraft)
    expect(offerFor(d!.body, contentSig(MINION))).toBe(false)
  })

  it('a saved creature opened to edit does not hide an unsaved draft underneath it', async () => {
    const rows = new Map<string, unknown>()
    await makeDrafts(memoryBackend(rows), ann).write('paint', packPaintDraft(MINION, true))
    const d = await makeDrafts(memoryBackend(rows), ann).read('paint', readPaintDraft)
    expect(offerFor(d!.body, contentSig(page([stroke({ c: '#123456' })])))).toBe(true)
  })

  it('somebody else signing in on the same browser is offered nothing', async () => {
    const rows = new Map<string, unknown>()
    await makeDrafts(memoryBackend(rows), ann).write('paint', packPaintDraft(MINION, true))
    const theirs = await makeDrafts(memoryBackend(rows), () => 'bo').read('paint', readPaintDraft)
    expect(offerFor(theirs?.body ?? null, EMPTY_SIG)).toBe(false)
  })
})

/** Yours came back with a friend's drawing, so there is nothing in the draft to bring back. */
describe('a draft that is all on the page already', () => {
  const mine = stroke({ a: 0.734, w: 0.0213, p: [0.12345, 0.2, 0.30049, 0.4] })
  const sketch = stroke({ t: 'nib', l: 2 })
  const draft = (over: Partial<PaintSession> = {}, minion = false) =>
    readPaintDraft(
      packPaintDraft(
        {
          strokes: [mine],
          bg: null,
          hidden: [],
          layerNames: ['', 'hat', 'plan'],
          guide: { layers: [2], names: ['plan'], strokes: [sketch] },
          ...over,
        },
        minion,
      ),
    )!
  /** the page, with these lines on it and everything else the draft has */
  const there = (strokes: Stroke[], over: Partial<Parameters<typeof allHere>[1]> = {}) => ({
    strokes,
    bg: null,
    layerNames: ['', 'hat', 'plan'],
    guides: [2],
    ...over,
  })
  /** as a friend's page sends them back: by way of packKept, under somebody's names */
  const sent = (...list: Stroke[]) =>
    readDrawing(packKept({ v: 1, name: 'x', ratio: 1, bg: null, strokes: list }))!.strokes.map(
      (k, i) => ({ ...k, id: `ann:${i}` }),
    )

  it('is one whose lines are all there, its guide sketch too, whatever else is', () => {
    expect(allHere(draft(), there(sent(stroke({ c: '#123456' }), sketch, mine)))).toBe(true)
    expect(allHere(draft(), there(sent(mine)))).toBe(false)
    expect(allHere(draft(), there(sent(sketch)))).toBe(false)
    expect(allHere(draft(), there([]))).toBe(false)
  })

  it.each([
    { t: 'line' },
    { c: '#123456' },
    { a: 0.2 },
    { w: 0.05 },
    { k: 0 },
    { e: 0 },
    { l: 0 },
    { f: undefined },
    { x: 'hiss' },
    { p: [0.12345, 0.2, 0.30049, 0.41] },
  ] as Partial<Stroke>[])('and not one of them with a different %o', (other) => {
    expect(allHere(draft(), there(sent(sketch, { ...mine, ...other })))).toBe(false)
  })

  it('and a minion’s moves are, or are not, like its lines', () => {
    const strokes = sent(sketch, mine)
    /* the guide was open and nothing had been chosen in it */
    expect(allHere(draft({}, true), there(strokes))).toBe(true)
    for (const [over, other] of [
      [{ hits: { hat: 'slam' } }, { hits: { hat: 'lunge' } }],
      [{ acts: { '1': 'wing' } }, { acts: { '2': 'wing' } }],
      [{ poses: { '2': 'tell' } }, { poses: {} }],
      [{ spells: { '1': 'bolt' } }, { acts: { '1': 'bolt' } }],
    ]) {
      const said = JSON.stringify(over)
      expect(allHere(draft(over, true), there(strokes)), said).toBe(false)
      expect(allHere(draft(over), there(strokes, other)), said).toBe(false)
      expect(allHere(draft(over), there(strokes, over)), said).toBe(true)
    }
  })

  /* ⚠️ only the lines and the moves were looked at, so the question went away and said it was all here
     while the names of a minion's parts were not, and the one copy that had them was written over */
  it.each([
    ['a layer’s name', {}, { layerNames: ['', '', 'plan'] }],
    ['the name of a guide', {}, { layerNames: ['', 'hat', ''] }],
    ['a layer with a name and nothing on it', { layerNames: ['', 'hat', 'plan', 'tail'] }, {}],
    ['a guide', {}, { guides: [] }],
    ['the paper', { bg: '#22c55e' }, {}],
    ['another paper', { bg: '#22c55e' }, { bg: '#123456' }],
    ['the speed', { fps: 12 }, { fps: 8 }],
    ['how long a frame is held', { holds: { '2': 7 } }, { holds: { '2': 3 } }],
  ] as [string, Partial<PaintSession>, Partial<Parameters<typeof allHere>[1]>][])(
    'and is not one with %s that the page has not got',
    (_what, over, page) => {
      const strokes = sent(sketch, mine)
      expect(allHere(draft(over), there(strokes, page))).toBe(false)
      const has = { bg: null, layerNames: ['', 'hat', 'plan'], ...over }
      expect(allHere(draft(over), there(strokes, has))).toBe(true)
    },
  )

  /* ⚠️ a friend picked another paper while you were away, and the question stayed: Bring it back then took
     the lines they had drawn since off your page and no other */
  describe('unless it was kept while you were drawing together', () => {
    const shared = (over: Partial<PaintSession> = {}) =>
      readPaintDraft(
        JSON.parse(
          JSON.stringify(
            packPaintDraft(
              {
                strokes: [mine],
                guide: { layers: [2], names: ['', '', 'plan'], strokes: [sketch] },
                hidden: [],
                layerNames: ['', 'hat', ''],
                bg: '#22c55e',
                fps: 12,
                holds: { '2': 7 },
                ...over,
              },
              false,
              true,
            ),
          ),
        ),
      )!
    const strokes = sent(mine, sketch)
    /* something else in every place, which is what a friend has picked since */
    const page = { bg: '#123456', layerNames: ['', 'cap', 'x'], fps: 9, holds: { '2': 3 } }

    it('when another one in its place is your friend’s doing', () => {
      expect(shared().shared).toBe(true)
      expect(draft().shared).toBe(false)
      expect(allHere(shared(), there(strokes, page))).toBe(true)
      expect(allHere(draft({ bg: '#22c55e' }), there(strokes, page))).toBe(false)
    })

    /* ⚠️ on, and nobody there to hear: your friend was in another room, or it came back with Undo after a
       Clear. The question closed, and the names and the paper were on no page */
    it.each([
      ['paper', { bg: null }],
      ['name', { layerNames: ['', '', 'x'] }],
      ['name, with fewer layers', { layerNames: [''] }],
      ['guide', { guides: [] }],
      ['speed', { fps: 8 }],
      ['hold', { holds: {} }],
    ])('but nothing there in the place of a %s is not', (_what, over) => {
      expect(allHere(shared(), there(strokes, { ...page, ...over }))).toBe(false)
    })

    it.each([
      { hits: { hat: 'slam' } },
      { acts: { '1': 'wing' } },
      { poses: { '2': 'tell' } },
      { spells: { '1': 'bolt' } },
    ])('nor is a move, which is never said: %o', (over) => {
      const other = Object.fromEntries(
        Object.entries(over).map(([k, v]) => [k, { ...v, '9': 'x' }]),
      )
      expect(allHere(shared(over), there(strokes, page))).toBe(false)
      expect(allHere(shared(over), there(strokes, { ...page, ...other }))).toBe(true)
    })

    it('nor is a line that is not there', () => {
      expect(allHere(shared(), there(sent(mine), page))).toBe(false)
    })
  })

  it('and what the page has besides does not matter', () => {
    const more = {
      bg: '#123456',
      layerNames: ['body', 'hat', 'plan', 'x'],
      fps: 12,
      guides: [2, 3],
    }
    expect(allHere(draft(), there(sent(sketch, mine), more))).toBe(true)
  })
})
