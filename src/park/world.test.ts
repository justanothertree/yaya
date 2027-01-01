import { afterEach, describe, expect, it } from 'vitest'
import type { Drawing } from '../draw/strokes'
import { groundAt, planeAt } from './ground'
import { placesOf, type MapDoc, type Piece } from './mapDoc'
import type { Place } from './mapOf'
import { canSee, clearOf, inWall, slideAround } from './solid'
import type { Spot } from './walk'
import {
  markAt,
  setWorld,
  worldIsDrawn,
  worldMarks,
  worldRoom,
  worldSolids,
  worldWalls,
} from './world'

/**
 * Which park you are standing in, and whether anybody else can be standing in it with you.
 *
 * ⚠️ THIS IS A LOCK, NOT A PREFERENCE. `joinPark` refuses the socket while the world is drawn
 * and has no room behind it, and that one line is the whole of what stops two people standing in
 * parks that disagree. So the thing under test is not "does the flag flip" — it is "can the flag
 * ever say shared when it is not", which is a question about what gets CLEARED.
 */

const place = (name: string): Place => ({
  name,
  at: { x: 0.5, y: 0.5 },
  size: 0.1,
  kind: 'flat',
  top: 0,
  box: { x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.6 },
})

describe('which park, and whose', () => {
  it('is not drawn and has no room when it is the park everybody shares', () => {
    setWorld(null)
    expect(worldIsDrawn()).toBe(false)
    expect(worldRoom()).toBeNull()
    /* the built-in landmarks come back, which is the other half of going home */
    expect(worldMarks().length).toBeGreaterThan(0)
  })

  it('is drawn and roomless for a map of your own — which is what keeps you alone in it', () => {
    setWorld({ places: [place('my rock')] })
    expect(worldIsDrawn()).toBe(true)
    expect(worldRoom()).toBeNull()
  })

  it('carries the room when the map came from one', () => {
    setWorld({ places: [place('their rock')], room: 'room-123' })
    expect(worldIsDrawn()).toBe(true)
    expect(worldRoom()).toBe('room-123')
  })

  it('FORGETS the room when you go back to the shared park', () => {
    setWorld({ places: [place('their rock')], room: 'room-123' })
    setWorld(null)
    expect(worldRoom()).toBeNull()
  })

  it('FORGETS the room when you open a map of your own next', () => {
    /**
     * ⚠️ THE ONE THAT MATTERS. A stale room id is a claim that this map is shared when it is the
     * NEXT one you opened — and the claim is read by joinPark, so the cost of getting it wrong is
     * a socket opened for a map nobody else has. Visiting a friend and then opening your own
     * sketch is the ordinary way to arrive here.
     */
    setWorld({ places: [place('their rock')], room: 'room-123' })
    setWorld({ places: [place('my rock')] })
    expect(worldIsDrawn()).toBe(true)
    expect(worldRoom()).toBeNull()
  })

  it('forgets it for a drawn world with nothing in it at all', () => {
    /* a map can be nothing but painted ground — still drawn, still roomless */
    setWorld({ places: [place('their rock')], room: 'room-123' })
    setWorld({ places: null })
    expect(worldIsDrawn()).toBe(true)
    expect(worldRoom()).toBeNull()
  })

  it('takes a new room when you walk from one friend’s park into another’s', () => {
    setWorld({ places: [place('a')], room: 'room-a' })
    setWorld({ places: [place('b')], room: 'room-b' })
    expect(worldRoom()).toBe('room-b')
  })
})

/**
 * A stamp is the shape of its picture, to everything that asks.
 *
 * ⚠️ IN PIXELS, AND THROUGH THE REAL DOOR. The field is 1600 by 1000 and the world is three of
 * those each way, 4800 by 3000, so a stamp 528 wide is 1320, 528, 330 or 176 tall at the four
 * shapes below, and those are typed in rather than worked out. The stamps go through placesOf and
 * setWorld, because setWorld copies a place field by field: one it forgot would leave every stamp
 * square again with nothing else looking wrong.
 */
describe('a stamp, by the shape of its picture', () => {
  const WIDE = 528
  const SHAPES: Array<[ratio: number, tall: number]> = [
    [0.4, 1320],
    [1, 528],
    [1.6, 330],
    [3, 176],
  ]
  const MID: Spot = { x: 0.5, y: 0.5 }
  const px = (dx: number, dy: number, from: Spot = MID): Spot => ({
    x: from.x + dx / 4800,
    y: from.y + dy / 3000,
  })
  const art = (ratio: number): Drawing => ({
    v: 1,
    name: 'thing',
    ratio,
    bg: null,
    strokes: [{ t: 'rect', c: '#4a7c3f', a: 1, w: 0.05, p: [0, 0, 1, 1] }],
  })
  const stand = (ratio: number, kind: Piece['kind'], top = 0, at: Spot[] = [MID]) => {
    const doc: MapDoc = {
      v: 1,
      name: 'A map',
      palette: [art(ratio)],
      pieces: at.map((a) => ({ art: 0, at: a, wide: WIDE / 4800, kind, top })),
      ground: null,
      spawn: null,
      block: null,
      doors: [],
    }
    setWorld({ places: placesOf(doc) })
  }
  /** the eight ways out from the middle, each as far as the edge of a picture that tall */
  const WAYS = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ]
  afterEach(() => setWorld(null))

  it('a solid one stops you at its own edge: no wall past it and no gap inside it', () => {
    for (const [ratio, tall] of SHAPES) {
      stand(ratio, 'wall')
      const solid = (dx: number, dy: number) => !!inWall(px(dx, dy), worldWalls())
      for (const [side, x, y] of [
        ['left', -1, 0],
        ['right', 1, 0],
        ['top', 0, -1],
        ['foot', 0, 1],
      ] as const) {
        /* along the whole of that side: its middle, and both ends of it */
        for (const along of [-1, 0, 1]) {
          const at = (out: number) =>
            solid(
              x * (WIDE / 2 + out) + Math.abs(y) * along * (WIDE / 2 - 5),
              y * (tall / 2 + out) + Math.abs(x) * along * (tall / 2 - 5),
            )
          expect(at(-2), `${ratio}, ${side} ${along}: two pixels inside`).toBe(true)
          expect(at(2), `${ratio}, ${side} ${along}: two pixels outside`).toBe(false)
        }
      }
    }
  })

  /**
   * ⚠️ A HEDGE DRAGGED DOWN THE MAP. The map maker sets a drag's stamps 0.92 of their width apart to
   * look at, so square ones overlap by 42 pixels and look like one hedge. Their walls were 330 tall
   * and 156 apart: a gap nearly two creatures wide, through a hedge with no gap in it.
   */
  it('a hedge drawn downwards has no way through it, where the pictures touch', () => {
    const DRAG = 486
    /** try to walk right through it, along a line that far below the first one's middle */
    const gotPast = (dy: number) => {
      let s = px(-700, dy)
      for (let i = 0; i < 300; i++) s = slideAround(s, { ...s, x: s.x + 5 / 4800 }, worldWalls())
      return s.x > px(WIDE / 2, 0).x
    }
    for (const ratio of [0.4, 1]) {
      stand(ratio, 'wall', 0, [MID, px(0, DRAG)])
      for (let dy = -260; dy <= DRAG + 260; dy += 4)
        expect(gotPast(dy), `${ratio}: ${dy} down`).toBe(false)
    }
    /* the control: low ones that far apart have grass between them, and you can walk it */
    stand(3, 'wall', 0, [MID, px(0, DRAG)])
    expect(gotPast(DRAG / 2)).toBe(true)
    expect(gotPast(0)).toBe(false)
  })

  it('and hides what is behind it for exactly as much of the map as it covers', () => {
    for (const [ratio, tall] of SHAPES) {
      stand(ratio, 'wall')
      const past = (dy: number) => canSee(px(-600, dy), px(600, dy), worldWalls())
      expect(past(-tall / 2 + 2), `${ratio}: behind its top`).toBe(false)
      expect(past(-tall / 2 - 2), `${ratio}: over its top`).toBe(true)
    }
  })

  it('one you can stand on holds you up inside its picture and never outside it', () => {
    for (const [ratio, tall] of SHAPES) {
      stand(ratio, 'rocks', 0.5)
      const up = (dx: number, dy: number) => groundAt(px(dx, dy))
      expect(up(0, 0), `${ratio}: the middle`).toBe(0.5)
      for (const [x, y] of WAYS) {
        const say = `${ratio}, towards ${x},${y}`
        /* halfway to the edge: on top, and it is that picture you are on */
        const d = x && y ? Math.SQRT1_2 : 1
        const [hx, hy] = [(x * d * WIDE) / 4, (y * d * tall) / 4]
        expect(up(hx, hy), `${say}: half way`).toBe(0.5)
        expect(planeAt(px(hx, hy))?.name, say).toBe('thing 1')
        /* just past the picture, and on out to the far side of the biggest of them */
        for (let out = 2; out < 800; out += 6) {
          const at = [x * (WIDE / 2 + out), y * (tall / 2 + out)] as const
          expect(up(...at), `${say}: ${out} past it`).toBe(0)
          expect(planeAt(px(...at)), say).toBeNull()
        }
      }
    }
  })

  it('and the part that holds you is two thirds of it, up and down as well as across', () => {
    /* 0.66 of half of each: 174 across, and 436, 174, 109 and 58 up and down */
    for (const [ratio, down] of [
      [0.4, 435.6],
      [1, 174.24],
      [1.6, 108.9],
      [3, 58.08],
    ]) {
      stand(ratio, 'rocks', 0.5)
      for (const sign of [-1, 1]) {
        expect(groundAt(px(0, sign * (down - 1))), `${ratio}: inside`).toBe(0.5)
        expect(groundAt(px(0, sign * (down + 1))), `${ratio}: outside`).toBe(0)
        expect(groundAt(px(sign * 173, 0)), `${ratio}: inside, across`).toBe(0.5)
        expect(groundAt(px(sign * 176, 0)), `${ratio}: outside, across`).toBe(0)
      }
    }
  })

  it('"You are at" it at the foot of a tall one, and not in the field above a wide one', () => {
    stand(0.4, 'flat')
    expect(markAt(px(0, 640))?.name).toBe('thing 1')
    expect(markAt(px(0, 680))).toBeNull()
    stand(3, 'flat')
    expect(markAt(px(0, -80))?.name).toBe('thing 1')
    expect(markAt(px(0, -200))).toBeNull()
    /* and across is as it was for both: half its width */
    for (const ratio of [0.4, 3]) {
      stand(ratio, 'flat')
      expect(markAt(px(262, 0))?.name, String(ratio)).toBe('thing 1')
      expect(markAt(px(266, 0)), String(ratio)).toBeNull()
    }
  })

  /**
   * ⚠️ FROM BESIDE A SOLID ONE, BECAUSE NOBODY IS EVER ON IT. Asked as the others are, inside an oval
   * inside the picture, it was named from nowhere at all. Walked into with the real walls, so the spot
   * asked about is one somebody can be standing on.
   */
  it('"You are at" a solid one when you are up against any side of it', () => {
    for (const [ratio, tall] of SHAPES) {
      stand(ratio, 'wall')
      for (const [x, y] of WAYS) {
        const far = [x * (WIDE / 2 + 300), y * (tall / 2 + 300)] as const
        /* along that side and not at its corner, when it is a side */
        let s = px(...far)
        for (let i = 0; i < 200 && !(x && y); i++)
          s = slideAround(s, { x: s.x - (x * 5) / 4800, y: s.y - (y * 5) / 3000 }, worldWalls())
        if (x && y) s = px(x * (WIDE / 2 + 8), y * (tall / 2 + 8))
        expect(inWall(s, worldWalls())).toBeNull()
        expect(markAt(s)?.name, `${ratio}, from ${x},${y}`).toBe('thing 1')
        expect(markAt(px(...far)), `${ratio}, far from ${x},${y}`).toBeNull()
      }
      /* half a creature of grass, 44 pixels, whichever side */
      expect(markAt(px(WIDE / 2 + 43, 0))?.name).toBe('thing 1')
      expect(markAt(px(WIDE / 2 + 45, 0))).toBeNull()
      expect(markAt(px(0, tall / 2 + 43))?.name).toBe('thing 1')
      expect(markAt(px(0, tall / 2 + 45))).toBeNull()
    }
  })

  /**
   * ⚠️ THE ONE THAT STOPPED YOU, AND NOT THE ONE NEXT TO IT. Houses in a row touch, and for the first
   * half creature of the second it was called by the name of the first.
   */
  it('and the solid one whose edge is nearest, when two are side by side', () => {
    const shop = { ...place('Shop'), at: px(-132, 0), size: 0.132, half: 0.132, art: art(1) }
    const solid = { ...shop, kind: 'wall' as const }
    const inn = { ...solid, name: 'Inn', at: px(132, 0) }
    for (const places of [
      [solid, inn],
      [inn, solid],
    ]) {
      setWorld({ places })
      for (const x of [10, 20, 40, 132]) {
        expect(markAt(px(x, 137))?.name, `${x}`).toBe('Inn')
        expect(markAt(px(-x, 137))?.name, `${-x}`).toBe('Shop')
      }
    }
  })

  /* the lawn goes down first, and used to answer for everything on it */
  it('and the solid one, when it stands on something you can walk over', () => {
    const lawn = { ...place('lawn'), at: MID, size: 0.9, half: 0.9, art: art(1) }
    const house = { ...lawn, name: 'house', size: 0.2, half: 0.2, kind: 'wall' as const }
    for (const places of [
      [lawn, house],
      [house, lawn],
    ]) {
      setWorld({ places })
      expect(markAt(px(0, 205))?.name).toBe('house')
      expect(markAt(px(0, 400))?.name).toBe('lawn')
    }
  })

  /* a painted zone is a wall and not a picture, and nor is a named layer: no door is drawn on either */
  it('and only a solid picture is one a door can be drawn on', () => {
    const pond = { x0: 0.1, y0: 0.1, x1: 0.2, y1: 0.2, name: 'painted' }
    setWorld({
      places: [
        { ...place('house'), kind: 'wall', art: art(1) },
        { ...place('hedge'), kind: 'wall' },
        { ...place('lawn'), art: art(1) },
      ],
      blocks: [pond],
    })
    expect(worldWalls().map((w) => w.name)).toEqual(['house', 'hedge', 'painted'])
    expect(worldSolids().map((w) => w.name)).toEqual(['house'])
    expect(worldSolids()[0]).toEqual(worldWalls()[0])
    setWorld({ places: null, blocks: [pond] })
    expect(worldSolids()).toEqual([])
    setWorld(null)
    expect(worldSolids()).toEqual([])
  })

  /**
   * ⚠️ THE CONTROL: WHAT HAS NO PICTURE IS ROUND, AS IT WAS. The park's own five, and a place out of
   * an old map whose layers were named, carry no shape. The rocks are 0.24 of a screen from middle
   * to edge, so 240 pixels, and hold you for 158.4 of them whichever way you walk off.
   */
  it('a place with no picture is as round as it always was', () => {
    const round = (at: Spot, far: number, on: (s: Spot) => boolean, what: string) => {
      for (let i = 0; i < 16; i++) {
        const [x, y] = [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)]
        expect(on(px(x * (far - 1), y * (far - 1), at)), `${what} ${i}: inside`).toBe(true)
        expect(on(px(x * (far + 1), y * (far + 1), at)), `${what} ${i}: outside`).toBe(false)
      }
    }
    setWorld(null)
    const rocks = { x: 0.18, y: 0.78 }
    round(rocks, 158.4, (s) => groundAt(s) === 0.5, 'standing on the rocks')
    round(rocks, 240, (s) => markAt(s)?.name === 'the rocks', 'at the rocks')

    setWorld({ places: [{ ...place('ledge'), top: 0.5 }] })
    round(MID, 66, (s) => groundAt(s) === 0.5, 'standing on a named layer')
    round(MID, 100, (s) => markAt(s)?.name === 'ledge', 'at a named layer')
  })

  /* a start, or a boss, set down by the wall is set down beside the picture and not in it */
  it('and a spot in the part of a wall that is new is moved out to the nearest open grass', () => {
    stand(0.4, 'wall')
    /* 600 above the middle: open until the wall was as tall as its picture, and 60 from its top */
    const out = clearOf(px(0, -600), worldWalls(), 1.6)
    expect(inWall(out, worldWalls())).toBeNull()
    expect((out.x - 0.5) * 4800).toBeCloseTo(0, 6)
    const up = (out.y - 0.5) * 3000
    expect(up).toBeLessThan(-660)
    expect(up).toBeGreaterThan(-670)
  })
})
