import { describe, expect, it } from 'vitest'
import { packDrawing, readDrawing, type Drawing, type Stroke } from '../draw/strokes'
import { CONFIG_LIMIT, configSize } from '../profile/blockSize'
import { blankZone, packZone } from './zone'
import { packMapDoc } from './maps'
import { MAX_PIECES, readMapDoc, type MapDoc, type Piece } from './mapDoc'
import { hasPicture, mapForPage, readMapPicture } from './mapPicture'

/**
 * A park map as somebody's page keeps it: is it still the same picture, does it fit, and does it
 * carry anything that cannot be seen in it.
 */

const line = (c: string, over: Partial<Stroke> = {}): Stroke => ({
  t: 'brush',
  c,
  a: 1,
  w: 0.05,
  p: [0.1, 0.2, 0.9, 0.8],
  ...over,
})
const drawing = (name: string, ratio: number, strokes: Stroke[]): Drawing => ({
  v: 1,
  name,
  ratio,
  bg: null,
  strokes,
})
const stamp = (art: number, x: number, y: number, over: Partial<Piece> = {}): Piece => ({
  art,
  at: { x, y },
  wide: 0.1,
  kind: 'flat',
  top: 0,
  ...over,
})

const GREEN = '#22aa44'
const RED = '#cc2211'
const BLUE = '#2244cc'
const SAND = '#ddbb77'

/** every field something other than its default, so a field that is lost has something to lose */
const full = (): MapDoc => ({
  v: 1,
  name: 'Hidden Garden',
  palette: [
    drawing('secret tree', 0.5, [line(GREEN)]),
    /* never stamped: nobody can see it on the map, so it has no business going anywhere */
    drawing('unused sketch', 1.5, [line('#010203')]),
    /* starts on an empty frame, and has a second one that is not the picture to show */
    drawing('camp fire', 1, [line(RED, { f: 1 }), line('#040506', { f: 2 })]),
    drawing('long pond', 2, [line(BLUE)]),
  ],
  pieces: [
    stamp(0, 0.25, 0.25, { wide: 0.2, kind: 'wall', top: 1.5 }),
    stamp(3, 0.5, 0.75, { wide: 0.3, kind: 'pond' }),
    stamp(2, 0.75, 0.5, { life: 'boss' }),
    stamp(0, 0.125, 0.875),
  ],
  ground: drawing('ground', 1.6, [line(SAND, { w: 0.2 })]),
  spawn: { x: 0.4, y: 0.6 },
  block: packZone(blankZone().fill(1)),
  doors: [
    { at: { x: 0.9, y: 0.9 }, wide: 0.05, to: 'My Private Cave' },
    { at: { x: 0.1, y: 0.1 }, wide: 0.05, to: 'Attic' },
  ],
})

/** what a visitor's browser reads, by way of the database: JSON and back */
const onPage = (doc: MapDoc) => {
  const sent = mapForPage(doc, () => true)
  expect(sent).not.toBeNull()
  const got = readMapPicture(JSON.parse(JSON.stringify(sent)))
  expect(got).not.toBeNull()
  return { sent: sent!, got: got! }
}

describe('a park map put on a page', () => {
  it('has every stamp where it was, the size it was, and still the same drawing', () => {
    const { got } = onPage(full())
    /* ⚠️ BY COLOUR, not by number: the numbers are what moves when a drawing is left out */
    expect(
      got.pieces.map((p) => [got.palette[p.art].strokes[0].c, p.at.x, p.at.y, p.wide]),
    ).toEqual([
      [GREEN, 0.25, 0.25, 0.2],
      [BLUE, 0.5, 0.75, 0.3],
      [RED, 0.75, 0.5, 0.1],
      [GREEN, 0.125, 0.875, 0.1],
    ])
    /* and each keeps its own shape, whichever place in the list it ended up in */
    expect(got.pieces.map((p) => got.palette[p.art].ratio)).toEqual([0.5, 2, 1, 0.5])
    expect(got.ground?.strokes[0].c).toBe(SAND)
    expect(got.name).toBe('Hidden Garden')
    /* and what only the park needs stays behind: how high, what of, and which are alive */
    expect(got.pieces.map((p) => [p.kind, p.top, p.life])).toEqual(
      Array.from({ length: 4 }, () => ['flat', 0, undefined]),
    )
  })

  it('shows one frame of an animated stamp: the first with something on it', () => {
    const { got } = onPage(full())
    const fire = got.palette[got.pieces[2].art]
    expect(fire.strokes.map((s) => s.c)).toEqual([RED])
  })

  /* a drawing with nothing on it is dropped when the map is read back, and everything after it
     moves up one — so a map that sent it would come back with the wrong pictures in place */
  it('leaves out a stamp with nothing on it, and the others keep their own pictures', () => {
    const doc = full()
    doc.palette[0] = drawing('blank', 1, [])
    const { got } = onPage(doc)
    expect(got.pieces.map((p) => [got.palette[p.art].strokes[0].c, p.at.x])).toEqual([
      [BLUE, 0.5],
      [RED, 0.75],
    ])
  })

  it('carries nothing that is not in the picture', () => {
    const { sent, got } = onPage(full())
    const said = JSON.stringify(sent)
    for (const secret of ['Cave', 'Attic', 'tree', 'sketch', 'fire', 'pond', '010203', '040506'])
      expect(said, secret).not.toContain(secret)
    expect([got.doors, got.spawn, got.block]).toEqual([[], null, null])
  })

  /* an older copy of the site reads the block with readDrawing alone, and skips what it cannot read */
  it('is not mistaken for a drawing', () => {
    expect(readDrawing(onPage(full()).sent)).toBeNull()
    expect(readMapPicture(packDrawing(drawing('a tree', 1, [line(GREEN)])))).toBeNull()
  })

  it('a map that is only somewhere you cannot walk has no picture', () => {
    const doc = readMapDoc({ ...full(), palette: [], pieces: [], ground: null })
    expect(doc).not.toBeNull()
    expect(hasPicture(doc!)).toBe(false)
    expect(readMapPicture(doc)).toBeNull()
  })

  /* a frame kept for a pose is not one a stamp is shown by, in the map maker or here */
  it('nor has a map of stamps with nothing on the frame that shows', () => {
    const ghost = drawing('ghost', 1, [line(RED, { f: 1 })])
    const doc = {
      ...full(),
      palette: [{ ...ghost, poses: { 1: 'down' } }, drawing('tree', 1, [line(GREEN)])],
      pieces: [stamp(0, 0.5, 0.5)],
      ground: null,
    }
    expect(hasPicture(doc)).toBe(false)
    expect(readMapPicture(doc)).toBeNull()
    /* the tree is in the map's drawings and on it nowhere; one stamp of it, or some ground, will do */
    expect(hasPicture({ ...doc, pieces: [...doc.pieces, stamp(1, 0.2, 0.2)] })).toBe(true)
    expect(hasPicture({ ...doc, ground: full().ground })).toBe(true)
  })
})

describe('a map that is a lot for one block', () => {
  /** a hand-drawn curve: smooth, and many more points than it needs */
  const curve = (seed: number, points: number): number[] =>
    Array.from({ length: points }, (_, i) => {
      const t = i / points
      return [
        0.5 + 0.4 * Math.cos(seed + t * 5) * (0.6 + 0.4 * Math.sin(seed * 3 + t * 3)),
        0.5 + 0.4 * Math.sin(seed * 2 + t * 4),
      ]
    }).flat()
  const creature = (k: number) =>
    drawing(
      `c${k}`,
      1,
      Array.from({ length: 60 }, (_, i) => line(GREEN, { p: curve(k * 7 + i, 60) })),
    )
  const big = (): MapDoc => ({
    ...full(),
    palette: Array.from({ length: 6 }, (_, k) => creature(k)),
    pieces: Array.from({ length: 200 }, (_, i) =>
      stamp(i % 6, (i % 20) / 20 + 0.02, Math.floor(i / 20) / 10 + 0.05, { wide: 0.04 }),
    ),
    ground: drawing(
      'ground',
      1.6,
      Array.from({ length: 80 }, (_, i) => line(SAND, { p: curve(i, 200) })),
    ),
  })
  const inBlock = (p: unknown) => configSize({ art: [p] }) <= CONFIG_LIMIT

  it('is thinned until it goes in, with every stamp still there', () => {
    const doc = readMapDoc(big())!
    /* it is about the biggest map a browser keeps, and several times what a block holds */
    expect(JSON.stringify(packMapDoc(doc)).length).toBeGreaterThan(CONFIG_LIMIT * 3)
    const p = mapForPage(doc, inBlock)
    expect(p).not.toBeNull()
    expect(inBlock(p)).toBe(true)
    expect(readMapPicture(p)?.pieces).toHaveLength(200)
  })

  /* brushed full of grass: the most stamps a map may have, and thinning a drawing does not shorten
     the list of where they all stand */
  it('goes in with as many stamps as a map can hold', () => {
    const doc = {
      ...full(),
      palette: Array.from({ length: 6 }, (_, k) =>
        drawing(`tuft ${k}`, 1, creature(k).strokes.slice(0, 12)),
      ),
      pieces: Array.from({ length: MAX_PIECES }, (_, i) =>
        stamp(i % 6, (i * 0.618) % 1, (i * 0.377) % 1, { wide: 0.0366, kind: 'grove', top: 0.75 }),
      ),
      ground: null,
    }
    const p = mapForPage(doc, inBlock)
    expect(p).not.toBeNull()
    expect(readMapPicture(p)?.pieces).toHaveLength(MAX_PIECES)
  })

  it('is refused when there is no thinning it enough', () => {
    expect(mapForPage(big(), (p) => configSize({ art: [p] }) <= 5000)).toBeNull()
  })

  /* the same creature, on one map as a landmark and on another as a speck: nobody can see the detail
     of the speck, and paying for it is what would keep a map full of them off the page */
  it('spends less on a stamp the smaller it is on the map', () => {
    const cost = (wide: number) => {
      const doc = { ...full(), palette: [creature(1)], pieces: [stamp(0, 0.5, 0.5, { wide })] }
      return JSON.stringify(mapForPage(doc, () => true)!.palette).length
    }
    expect(cost(0.05)).toBeLessThan(cost(0.5) * 0.7)
  })

  it('is thinned no harder than it has to be', () => {
    const size = (p: unknown) => JSON.stringify(p).length
    /* every copy there is to choose from, by turning each one down */
    const all: number[] = []
    mapForPage(big(), (p) => (all.push(size(p)), false))
    expect(new Set(all).size).toBeGreaterThan(2)
    /* whatever the room, the one kept is the fullest of those that go in */
    for (const room of all) {
      const kept = mapForPage(big(), (p) => size(p) <= room)
      expect(kept).not.toBeNull()
      expect(size(kept)).toBe(room)
    }
  })
})
