// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { CastKind } from './cast'
import type { MapDoc } from './mapDoc'
import { blankZone, brushZone, packZone, ZONE } from './zone'

/**
 * The park with its frame loop RUNNING: what a key, a start point and a chip do to the creature.
 *
 * ⚠️ ParkRoom.engine.test.tsx SAYS A FRAME IS #dev-park's JOB, AND FOR MOST OF ONE IT STILL IS.
 * Its requestAnimationFrame never calls back, because what it counts is how often the loop is
 * installed. This file's stand-in keeps the callback and `frame()` runs it, on a clock this file
 * owns, so a press and the frames after it happen in an order somebody chose.
 *
 * ⚠️ WHAT IT READS IS THE LITTLE MAP. The dot for you on `.park-map` is placed at your position
 * in the world as a percentage, by one line of JSX that knows nothing about keys or walls. That
 * makes it a way of asking "where is the creature" that shares no arithmetic with what moved it.
 *
 * ⚠️ WHAT IT CANNOT SEE. happy-dom lays nothing out and applies no stylesheet: nothing is
 * painted, no media query matches, and `pointer-events` does not exist. So "a mouse can press a
 * chip" is only half asked here (the handlers) and the other half (that the click lands on the
 * chip at all) is the Browser pane's.
 */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string) => ({ data: null, error: { message: fn }, status: 500 }),
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
}))

let frames: FrameRequestCallback[] = []
let clock = 1000

const art = (name: string): Drawing => ({
  v: 1,
  name,
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
})
const doc = (over: Partial<MapDoc> = {}): MapDoc => ({
  v: 1,
  name: 'Meadow',
  palette: [art('rock')],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
  ...over,
})

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

/** one frame of the park's loop, `ms` after the last */
const frame = (ms = 16) =>
  act(async () => {
    clock += ms
    const run = frames
    frames = []
    for (const cb of run) cb(clock)
  })
const run = async (n: number) => {
  for (let i = 0; i < n; i++) await frame()
}

async function walk(map: Partial<MapDoc> = {}, load?: CastKind[], mine: Drawing = art('Pebble')) {
  const { saveMap } = await import('./maps')
  saveMap(doc(map))
  if (load) (await import('./loadout')).setLoadout(load)
  const { ParkRoom } = await import('./ParkRoom')
  render(
    <ParkRoom
      pets={[
        { name: 'Pebble', art: mine },
        { name: 'Thistle', art: art('Thistle') },
      ]}
      myName="me"
      authed
    />,
  )
  await settle()
  fireEvent.change(screen.getByLabelText('Which park'), { target: { value: 'Meadow' } })
  await settle()
  fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
  await settle()
  /* the first frame is what puts you on the little map at all */
  await frame()
}

/**
 * Where the little map says you are, as a fraction of the world.
 *
 * ⚠️ EVERY TEST IN THIS FILE STANDS ON THIS ONE READING, so it says so when the reading is gone
 * rather than failing as a null somewhere inside a test about keys. If the little map is ever
 * drawn another way (behind a toggle, or the dot placed by a transform), this is the one function
 * to change: the tests ask where the creature is, not how the map is built.
 */
const where = () => {
  const dot = document.querySelector<HTMLElement>('.park-map-dot.is-me')
  const at = dot && { x: parseFloat(dot.style.left) / 100, y: parseFloat(dot.style.top) / 100 }
  if (!at || Number.isNaN(at.x) || Number.isNaN(at.y))
    throw new Error(
      'the little map has no dot for you placed by left and top: see where() in this file',
    )
  return at
}
/** how far off the ground your picture is drawn, in pixels: negative is up */
const lift = () => {
  const me = document.querySelector('.park-one.is-me') as HTMLElement
  const px = [...me.style.transform.matchAll(/(-?[\d.]+)px/g)].map((m) => Number(m[1]))
  return px[px.length - 1]
}
/** a key event from inside the page, the way a real one arrives: never dispatched on window */
const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit) => {
  const e = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init })
  document.querySelector('.park-field')!.dispatchEvent(e)
  return e
}
/** down and up with no frame between them: the press that used to do nothing */
const tap = (init: KeyboardEventInit) => {
  key('keydown', init)
  key('keyup', init)
}
const chip = (n: number) =>
  document.querySelectorAll<HTMLElement>('.park-belt-one')[n - 1] as HTMLElement

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  frames = []
  clock = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

/**
 * One pixel on a phone, as a fraction of the world.
 *
 * ⚠️ "A STEP YOU CAN SEE" NEEDS A SIZE, AND THIS IS THE SMALLEST HONEST ONE. The field shows a
 * third of the world each way, and the narrowest field measured was 312 by 195 (360x800, live
 * playtest on build 177d306, 22 Dec 2026). A move smaller than this draws the creature exactly
 * where it was.
 */
const PIXEL = { x: 1 / (312 * 3), y: 1 / (195 * 3) }

describe('a key pressed for less than a frame', () => {
  it('is a step you can see, in each direction, and then the creature stands still', async () => {
    await walk()
    const ways: Array<[KeyboardEventInit, 'x' | 'y', 1 | -1]> = [
      [{ key: 'd' }, 'x', 1],
      [{ key: 'a' }, 'x', -1],
      [{ key: 's' }, 'y', 1],
      [{ key: 'w' }, 'y', -1],
      [{ key: 'ArrowRight' }, 'x', 1],
      /* a keyboard that types something else on the W A S D keys still walks with them */
      [{ key: 'ц', code: 'KeyW' }, 'y', -1],
    ]
    for (const [init, axis, sign] of ways) {
      const was = where()
      tap(init)
      await run(40)
      const now = where()
      expect((now[axis] - was[axis]) * sign, JSON.stringify(init)).toBeGreaterThan(PIXEL[axis])
      /* a tap is a step, not a walk: it has stopped, and it stays stopped */
      await run(3)
      expect(where(), JSON.stringify(init)).toEqual(now)
    }
  })

  it('jumps, when the key is Space', async () => {
    await walk()
    expect(lift()).toBe(0)
    tap({ key: ' ' })
    const seen: number[] = []
    for (let i = 0; i < 90; i++) {
      await frame()
      seen.push(lift())
    }
    /* it left the ground, and it came back down */
    expect(Math.min(...seen)).toBeLessThan(-1)
    expect(seen[seen.length - 1]).toBe(0)
  })
})

describe('a key somebody holds', () => {
  /**
   * ⚠️ LET GO ON THE KEYUP, NOT A FRAME AFTER IT. At full speed every frame covers the same
   * ground. The frame after the key comes up must already be covering less.
   */
  it('walks while it is down and starts to stop the moment it comes up', async () => {
    await walk()
    const steps: number[] = []
    const step = async () => {
      const was = where().x
      await frame()
      steps.push(where().x - was)
    }
    key('keydown', { key: 'd' })
    for (let i = 0; i < 40; i++) await step()
    const full = steps[39]
    expect(full).toBeGreaterThan(0)
    expect(steps[38]).toBeCloseTo(full, 12)
    key('keyup', { key: 'd' })
    await step()
    expect(steps[40]).toBeLessThan(full)
  })

  /**
   * ⚠️ TAP, THEN HOLD. The tap's release is still waiting for its tenth of a second when the
   * key goes down again and stays down. If that release landed on the second press the creature
   * would stop under a key that is physically held, and a held key never sends another keydown.
   */
  it('is not let go by the release an earlier tap of the same key had coming', async () => {
    await walk()
    tap({ key: 'd' })
    await run(2)
    key('keydown', { key: 'd' })
    await run(30)
    const was = where().x
    await frame()
    const stillWalking = where().x - was
    expect(stillWalking).toBeGreaterThan(0)
    await run(10)
    const later = where().x
    await frame()
    expect(where().x - later).toBeCloseTo(stillWalking, 12)
  })
})

describe('a key tapped on the way out of the park', () => {
  /**
   * ⚠️ LEAVING STOPS THE LOOP, AND THE LOOP IS WHAT LETS A TAPPED KEY GO. Tap, then Leave before
   * a frame has come: that release has nothing left to give it. It must not still be waiting
   * when you walk back in, or the creature takes a step nobody asked for.
   */
  it('is not still down when you walk back in', async () => {
    await walk()
    tap({ key: 'd' })
    fireEvent.click(screen.getByRole('button', { name: /Leave/ }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
    await settle()
    await frame()
    const was = where()
    await run(20)
    expect(where()).toEqual(was)
  })
})

describe('somebody typing in a text box elsewhere on the page', () => {
  const typeIn = (box: Element, type: 'keydown' | 'keyup', k: string) =>
    box.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true }))

  it('does not walk the creature or throw one of its moves', async () => {
    await walk({}, ['mark', 'wave', 'bloom'])
    const box = document.createElement('input')
    document.body.append(box)
    const was = where()
    for (const k of ['d', '2', 'e']) {
      typeIn(box, 'keydown', k)
      await run(6)
      typeIn(box, 'keyup', k)
      await run(6)
    }
    expect(where()).toEqual(was)
    expect(document.querySelectorAll('.park-belt-one.is-out')).toHaveLength(0)
    expect(document.querySelector('.park-one.is-me')!.classList.contains('is-casting')).toBe(false)
  })

  /**
   * ⚠️ AND A LETTER TYPED THERE LETS GO OF NOTHING IT DID NOT PRESS. The phone pad holds the same
   * directions the keys do. Somebody walking right on the pad while a D is typed into a box is
   * still holding the pad, and that D coming up is not theirs to be stopped by.
   */
  it('or let go of a direction something else is holding', async () => {
    await walk()
    const box = document.createElement('input')
    document.body.append(box)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Walk right' }), { pointerId: 1 })
    await run(30)
    typeIn(box, 'keydown', 'd')
    typeIn(box, 'keyup', 'd')
    await run(10)
    const was = where().x
    await frame()
    expect(where().x).toBeGreaterThan(was)
  })

  /**
   * ⚠️ AND "IT WENT DOWN ON THE GRASS" DOES NOT OUTLIVE THE WINDOW GOING AWAY. Hold D and switch
   * to another window: the park lets go of everything, because that keyup is never coming. From
   * then on it is not waiting for a D, so one typed in a box is the box's and stops nobody.
   */
  it('or of one, after a key held on the grass was lost along with the window', async () => {
    await walk()
    const box = document.createElement('input')
    document.body.append(box)
    key('keydown', { key: 'd' })
    await run(10)
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    window.dispatchEvent(new Event('blur'))
    await run(40)
    const stopped = where()
    await run(3)
    expect(where()).toEqual(stopped)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Walk right' }), { pointerId: 1 })
    await run(30)
    typeIn(box, 'keydown', 'd')
    typeIn(box, 'keyup', 'd')
    await run(10)
    const was = where().x
    await frame()
    expect(where().x).toBeGreaterThan(was)
  })

  /**
   * ⚠️ BUT A KEY THAT WENT DOWN ON THE GRASS IS LET GO WHEREVER IT COMES UP. Hold D, click into
   * a box, release: that keyup is the only one D will send. Refusing it because of where it
   * landed is a creature that walks right until D is pressed again.
   */
  it('and a key held on the grass and let go inside the box is still let go', async () => {
    await walk()
    const box = document.createElement('input')
    document.body.append(box)
    const was = where()
    key('keydown', { key: 'd' })
    await run(20)
    typeIn(box, 'keyup', 'd')
    await run(40)
    const stopped = where()
    expect(stopped.x).toBeGreaterThan(was.x)
    await run(3)
    expect(where()).toEqual(stopped)
  })
})

describe('where a map puts you down', () => {
  /** is there paint under this spot? asked of the cells, not of the boxes made from them */
  const inPaint = (cells: Uint8Array, s: { x: number; y: number }) =>
    cells[Math.floor(s.y * ZONE.h) * ZONE.w + Math.floor(s.x * ZONE.w)] === 1

  /**
   * ⚠️ THE START POINT IS IN THE MIDDLE OF A NO-WALK ZONE, which the maker lets you do and hides
   * the zone while you do it. The dab is 0.05 of the world wide, 9.6 cells, so open ground is
   * that far from its middle in every direction and you should begin about that far away.
   */
  it('beside a no-walk zone when the start point is inside one', async () => {
    const cells = blankZone()
    brushZone(cells, 0.5, 0.5, 0.05, true)
    const spawn = { x: 0.5 + 0.25 / ZONE.w, y: 0.5 + 0.25 / ZONE.h }
    expect(inPaint(cells, spawn)).toBe(true)
    await walk({ spawn, block: packZone(cells) })
    const at = where()
    expect(inPaint(cells, at)).toBe(false)
    const cellsAway = Math.hypot((at.x - spawn.x) * ZONE.w, (at.y - spawn.y) * ZONE.h)
    expect(cellsAway).toBeLessThan(0.05 * ZONE.w + 1.5)
    /* and from there the keys work: this is the map the movement keys were "broken" on */
    tap({ key: 'd' })
    await run(40)
    expect(Math.hypot(where().x - at.x, where().y - at.y)).toBeGreaterThan(PIXEL.x)
  })

  it('and exactly where the map said when that is open ground', async () => {
    const cells = blankZone()
    brushZone(cells, 0.5, 0.5, 0.05, true)
    await walk({ spawn: { x: 0.3, y: 0.7 }, block: packZone(cells) })
    expect(where().x).toBeCloseTo(0.3, 10)
    expect(where().y).toBeCloseTo(0.7, 10)
  })

  /** a block of paint, by its cells: columns c0 up to c1, rows r0 up to r1 */
  const slab = (c0: number, c1: number, r0: number, r1: number) => {
    const cells = blankZone()
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) cells[r * ZONE.w + c] = 1
    return cells
  }

  /**
   * ⚠️ NEAREST TO LOOK AT, NOT NEAREST IN THE MAP'S NUMBERS. A cell of paint is square on the
   * screen and is not square in the map's own numbers: the map is 192 cells across and 120 down
   * and both run from 0 to 1. So this start is three and a half cells under the top of the paint
   * and four and a half in from its side, and the top is the nearer way out to anybody looking.
   * In the map's numbers the side is nearer, 0.023 against 0.029, and a start sent that way goes
   * out sideways past a top edge it was almost touching.
   */
  it('out by the way that is nearest on the screen', async () => {
    const cells = slab(80, 120, 40, 80)
    const spawn = { x: (80 + 4.5) / ZONE.w, y: (40 + 3.5) / ZONE.h }
    expect(inPaint(cells, spawn)).toBe(true)
    expect(spawn.x - 80 / ZONE.w).toBeLessThan(spawn.y - 40 / ZONE.h)
    await walk({ spawn, block: packZone(cells) })
    const at = where()
    expect(inPaint(cells, at)).toBe(false)
    /* straight up and out: above the paint, and not a step sideways */
    expect(at.y).toBeLessThan(40 / ZONE.h)
    expect(at.x).toBeCloseTo(spawn.x, 10)
  })

  /**
   * ⚠️ AND NEVER OFF THE MAP. This paint runs to the left edge of the world, so the nearest spot
   * with no paint under it is past that edge: nine cells left, against fifteen right. Past the
   * edge is not open ground, it is nowhere, so the start has to be the way that is still grass.
   */
  it('and onto grass that is on the map, when the nearest gap in the paint is off its edge', async () => {
    const cells = slab(0, 24, 40, 80)
    const spawn = { x: 9 / ZONE.w, y: 0.5 }
    expect(inPaint(cells, spawn)).toBe(true)
    await walk({ spawn, block: packZone(cells) })
    const at = where()
    expect(inPaint(cells, at)).toBe(false)
    expect(at.x).toBeGreaterThan(24 / ZONE.w)
    expect(at.y).toBeCloseTo(0.5, 10)
  })
})

describe('the three chips, pressed with a mouse', () => {
  const mouse = (button: number) => ({ pointerType: 'mouse', pointerId: 1, button })
  const out = () =>
    [...document.querySelectorAll('.park-belt-one')].map((c) => c.classList.contains('is-out'))

  /**
   * ⚠️ THE ONE YOU PRESSED, AND NOT THE FIRST ONE AS WELL. The field under the chips throws slot
   * one on a left click, so a press that reaches both throws slot one whichever chip it was.
   */
  it('throw the move on the chip that was pressed', async () => {
    await walk({}, ['mark', 'wave', 'bloom'])
    expect(chip(2).textContent).toContain('fissure')
    fireEvent.pointerDown(chip(2), mouse(0))
    await run(2)
    expect(out()).toEqual([false, true, false])
    fireEvent.pointerUp(chip(2), mouse(0))
  })

  /**
   * ⚠️ A MOUSE HAS NO CAPTURE. Press the bolt, slide off the chip, let go somewhere else: the
   * chip never hears that release. Without a leave it goes on winding with nobody holding it.
   */
  it('let go of a bolt when the pointer slides off the chip', async () => {
    await walk({}, ['bolt', 'mark', 'wave'])
    expect(chip(1).textContent).toContain('bolt')
    fireEvent.pointerDown(chip(1), mouse(0))
    await run(12)
    expect(chip(1).classList.contains('is-winding')).toBe(true)
    fireEvent.pointerLeave(chip(1), mouse(0))
    await run(2)
    expect(chip(1).classList.contains('is-winding')).toBe(false)
    /* and it was thrown, not thrown away */
    expect(out()).toEqual([true, false, false])
  })

  /**
   * ⚠️ BUT A MOUSE THAT IS ONLY PASSING LETS GO OF NOTHING. pointerleave fires for every cursor
   * that crosses a chip, pressed or not. A bolt being wound on the 1 key is not the chip's to drop.
   */
  it('do not let go of a bolt somebody is winding on the keyboard', async () => {
    await walk({}, ['bolt', 'mark', 'wave'])
    key('keydown', { key: '1' })
    await run(12)
    expect(chip(1).classList.contains('is-winding')).toBe(true)
    fireEvent.pointerEnter(chip(1), mouse(0))
    fireEvent.pointerLeave(chip(1), mouse(0))
    fireEvent.pointerUp(chip(1), mouse(0))
    await run(4)
    expect(chip(1).classList.contains('is-winding')).toBe(true)
    key('keyup', { key: '1' })
  })

  /* right is the guard everywhere on the field, and a chip is on the field */
  it('leave the right button to the guard', async () => {
    await walk({}, ['mark', 'wave', 'bloom'])
    expect(document.querySelector('.park-guard')).toBeNull()
    fireEvent.pointerDown(chip(2), mouse(2))
    await run(2)
    expect(document.querySelector('.park-guard')).not.toBeNull()
    expect(out()).toEqual([false, false, false])
  })
})

describe('a stamp, walked up to', () => {
  /**
   * ⚠️ IT STOPS YOU WHERE ITS PICTURE IS, NOT WHERE A SQUARE WOULD BE. In pixels of a world 4800 by
   * 3000, read off the little map: a stamp 528 across is 176 tall when it is three times as wide as
   * it is tall, and 1320 when it is 0.4 as wide. The wall used to be 330 tall under both, so you
   * were stopped 77 short of the fence by nothing, and walked through the top of the tree.
   */
  const shaped = (
    ratio: number,
    over: Partial<MapDoc['pieces'][number]> = {},
  ): Partial<MapDoc> => ({
    palette: [{ ...art('rock'), ratio }],
    pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 528 / 4800, kind: 'wall', top: 0, ...over }],
  })
  /** the start, in pixels from the middle of the stamp */
  const from = (dx: number, dy: number) => ({ x: 0.5 + dx / 4800, y: 0.5 + dy / 3000 })
  const off = () => ({ x: (where().x - 0.5) * 4800, y: (where().y - 0.5) * 3000 })
  /** hold a key until the stamp has you, or for that many frames */
  const into = async (k: string, n = 120) => {
    key('keydown', { key: k })
    await run(n)
    key('keyup', { key: k })
    return off()
  }

  it('from below a wide one: at its edge, not 77 pixels before it', async () => {
    await walk({ ...shaped(3), spawn: from(0, 200) })
    const at = await into('w')
    expect(at.y).toBeGreaterThan(88)
    expect(at.y).toBeLessThan(88 + 8)
  })

  it('and the side of a tall one, near its top', async () => {
    await walk({ ...shaped(0.4), spawn: from(-380, -600) })
    const at = await into('d')
    expect(at.x).toBeLessThan(-264)
    expect(at.x).toBeGreaterThan(-264 - 12)
    /* the control: 80 pixels over its top you walk on past */
    cleanup()
    await walk({ ...shaped(0.4), spawn: from(-380, -740) })
    expect((await into('d')).x).toBeGreaterThan(-264 + 100)
  })

  /**
   * ⚠️ A MAP WHOSE START IS IN THE PART OF A WALL THAT IS NEW. It was open ground while the wall was
   * 330 tall, so somebody may well have put a start there. You begin beside the tree and can walk.
   */
  it('and a start inside a tall one is beside it, and the keys work', async () => {
    await walk({ ...shaped(0.4), spawn: from(-200, -400) })
    const began = off()
    expect(began.x).toBeLessThan(-264)
    expect(began.x).toBeGreaterThan(-264 - 12)
    expect(began.y).toBeCloseTo(-400, 6)
    expect((await into('a', 30)).x).toBeLessThan(began.x - 20)
  })

  /**
   * ⚠️ A DOOR DRAWN ON THE FRONT OF A HOUSE. Its middle is 113 pixels up from the foot, which is inside
   * the house, and a solid house stops you at the foot.
   */
  const house = (door: [number, number], start: [number, number], more: Partial<MapDoc> = {}) =>
    ({
      ...shaped(1),
      spawn: from(...start),
      doors: [{ at: from(...door), wide: 0.055, to: 'Indoors' }],
      ...more,
    }) as Partial<MapDoc>
  const indoors = async () => {
    const { saveMap } = await import('./maps')
    saveMap(doc({ name: 'Indoors', spawn: { x: 0.1, y: 0.1 } }))
  }
  /** hold a key and say whether you were taken to the other map */
  const through = async (k: string, n = 120) => {
    key('keydown', { key: k })
    for (let i = 0; i < n && where().x > 0.2; i++) await frame()
    key('keyup', { key: k })
    await settle()
    await frame()
    return Math.abs(where().x - 0.1) < 0.01
  }

  /* ⚠️ 60 BELOW THE FOOT AS WELL AS A FIELD AWAY. A map whose house has a cellar starts you there when
     you come up, and a door you are put down on stays shut until you have been off it */
  it.each([30, 60, 156])(
    'a door on the front of a solid house opens when you walk up to it from %s below',
    async (below) => {
      await indoors()
      await walk(house([0, 264 - 113], [0, 264 + below]))
      expect(await through('w')).toBe(true)
    },
  )

  it('and not when you walk past along the street, or when it is deep inside', async () => {
    await indoors()
    await walk(house([0, 264 - 113], [-250, 264 + 50]))
    expect(await through('d')).toBe(false)
    /* the control: that walk went by the whole width of the door */
    expect(off().x).toBeGreaterThan(150)
    cleanup()
    await walk(house([0, 0], [0, 420]))
    expect(await through('w')).toBe(false)
    expect(off().y).toBeGreaterThan(264)
    expect(off().y).toBeLessThan(264 + 8)
  })

  /* somebody may have painted over a door to shut it */
  it('and a door under a painted zone stays shut, as it always did', async () => {
    await indoors()
    const cells = blankZone()
    brushZone(cells, 0.5, 0.5, 0.05, true)
    const paint = { palette: [], pieces: [], block: packZone(cells) }
    await walk(house([0, 0], [0, 420], paint))
    expect(await through('w')).toBe(false)
    const foot = off().y
    /* the control: the paint is what stopped you, a good way from its middle */
    expect(foot).toBeGreaterThan(150)
    cleanup()
    await walk(house([0, foot - 120], [0, 420], paint))
    expect(await through('w')).toBe(false)
    expect(off().y).toBeCloseTo(foot, 0)
  })

  /** lifted off the grass by what is under it: the picture is drawn that much higher */
  it('one you can stand on holds you up on its picture, and not in the air above it', async () => {
    await walk({ ...shaped(3, { kind: 'rocks', top: 0.3 }), spawn: from(0, 0) })
    await run(30)
    const on = lift()
    expect(on).toBeLessThan(0)
    cleanup()
    await walk({ ...shaped(3, { kind: 'rocks', top: 0.3 }), spawn: from(0, -130) })
    await run(30)
    expect(lift()).toBe(0)
  })
})

describe('a wall, against the two things that move you without walking', () => {
  /**
   * ⚠️ A ROLL AND A LUNGE ARE NOT WALKS, AND THE WALLS WERE ONLY EVER ASKED ABOUT A WALK. Both
   * shift the creature a little every frame. What used to keep them out was an accident: the
   * next frame's walk found you inside the wall and pushed you back out of it. Once a creature
   * that is inside a wall is allowed to walk, which is what frees one that STARTS in a painted
   * zone, that push is gone, so one roll at any wall put you in it and you walked out the far
   * side. Every expectation here is the one a person would give: the wall's near face is HERE,
   * you came at it from this side, and you are never found on the other side of that line.
   */

  /** a hedge somebody stamped, straight ahead of the start: one box, the kind that never broke */
  const HEDGE = { x: 0.6, y: 0.5, wide: 0.08 }
  /** its near face, for somebody coming from the start */
  const FACE = HEDGE.x - HEDGE.wide / 2
  const hedged: Partial<MapDoc> = {
    spawn: { x: 0.5, y: 0.5 },
    pieces: [{ art: 0, at: { x: HEDGE.x, y: HEDGE.y }, wide: HEDGE.wide, kind: 'wall', top: 0 }],
  }
  /** and a no-walk zone somebody painted in the same place: many boxes, touching */
  const dab = () => {
    const cells = blankZone()
    brushZone(cells, HEDGE.x, HEDGE.y, HEDGE.wide / 2, true)
    return cells
  }
  const inPaint = (cells: Uint8Array, s: { x: number; y: number }) =>
    cells[Math.floor(s.y * ZONE.h) * ZONE.w + Math.floor(s.x * ZONE.w)] === 1
  /** a creature whose one move is a lunge: the swing that carries whoever throws it */
  const lunger = (): Drawing => ({ ...art('Pebble'), hits: { body: 'lunge' } })
  const rolling = () => document.querySelector('.park-one.is-me')!.classList.contains('is-rolling')

  /** the furthest right the creature gets over the next `n` frames */
  const furthest = async (n: number, each?: () => void) => {
    let far = -Infinity
    for (let i = 0; i < n; i++) {
      await frame()
      far = Math.max(far, where().x)
      each?.()
    }
    return far
  }
  /**
   * Hold right until the wall has you, and leave the key down.
   *
   * ⚠️ PRESSED AGAINST A WALL IS NOT STANDING STILL. The walk keeps its speed and the wall keeps
   * handing you back a hair off its face, so the position saws to and fro inside that hair. What
   * can be said is that you got close, and that with the key still down you get no closer.
   */
  const upAgainst = async () => {
    key('keydown', { key: 'd' })
    await run(150)
    const far = await furthest(30)
    expect(far).toBeLessThanOrEqual(FACE)
    expect(FACE - far).toBeLessThan(PIXEL.x * 3)
  }

  it('a roll at a stamped hedge ends against it, and ends', async () => {
    await walk(hedged)
    await upAgainst()
    key('keydown', { key: 'Shift' })
    await frame()
    /* the control: it did roll, so what follows is a roll being stopped and not a roll refused */
    expect(rolling()).toBe(true)
    key('keyup', { key: 'Shift' })
    /* right is still held the whole time, so anything that got in would walk on through */
    expect(await furthest(150)).toBeLessThanOrEqual(FACE)
    /* and being stopped does not hold the roll open: it is over when a roll is over */
    expect(rolling()).toBe(false)
  })

  it('and at a painted zone, without ever standing on the paint', async () => {
    const cells = dab()
    await walk({ spawn: { x: 0.5, y: 0.5 }, block: packZone(cells) })
    key('keydown', { key: 'd' })
    await run(150)
    expect(inPaint(cells, where())).toBe(false)
    expect(where().x).toBeGreaterThan(0.5 + PIXEL.x)
    key('keydown', { key: 'Shift' })
    await frame()
    expect(rolling()).toBe(true)
    key('keyup', { key: 'Shift' })
    let painted = 0
    const far = await furthest(150, () => {
      if (inPaint(cells, where())) painted++
    })
    expect(painted).toBe(0)
    /* the dab is round, so its own middle is the line nobody coming from the left may reach */
    expect(far).toBeLessThan(HEDGE.x)
  })

  it('a roll along the hedge still goes somewhere: it is the wall that stops the other', async () => {
    await walk(hedged)
    await upAgainst()
    key('keyup', { key: 'd' })
    await run(40)
    const was = where()
    /* straight up the face of the hedge: nothing is in the way in that direction */
    key('keydown', { key: 'w' })
    key('keydown', { key: 'Shift' })
    await run(2)
    key('keyup', { key: 'Shift' })
    key('keyup', { key: 'w' })
    await run(60)
    expect(was.y - where().y).toBeGreaterThan(PIXEL.y * 10)
  })

  it('a lunge carries you on open ground', async () => {
    await walk({ spawn: { x: 0.5, y: 0.5 } }, undefined, lunger())
    const was = where()
    tap({ key: 'f' })
    await run(60)
    /* the control for the next one: this creature's swing really does move it, to the right */
    expect(where().x - was.x).toBeGreaterThan(PIXEL.x * 3)
  })

  it('and at a stamped hedge it carries you nowhere', async () => {
    await walk(hedged, undefined, lunger())
    await upAgainst()
    key('keyup', { key: 'd' })
    await run(40)
    tap({ key: 'f' })
    expect(await furthest(60)).toBeLessThanOrEqual(FACE)
    /* then lean on it again: a lunge that got in would be walked out the far side from here */
    key('keydown', { key: 'd' })
    expect(await furthest(150)).toBeLessThanOrEqual(FACE)
  })
})

describe('which way a move thrown from a chip goes', () => {
  /**
   * ⚠️ A CAST GOES WHERE THE POINTER IS, AND TO PRESS A CHIP THE POINTER IS ON THE CHIP. The
   * chips sit in the bottom-left corner of the field, so a move thrown from one with a mouse
   * ran down and to the left whatever it was meant for, and the chip was the one way of
   * throwing that could not be aimed. The first set of chip tests only asked WHICH move went
   * out, so they could not see it.
   *
   * ⚠️ THE FIELD HAS TO BE GIVEN A SIZE FOR ANY OF THIS TO BE ASKED. happy-dom lays nothing
   * out, a field with no size never takes the pointer as an aim, and every test below would
   * pass with the fault in. The first test is the control for that: the pointer does aim here.
   */
  const FIELD = { w: 960, h: 600 }
  const sized = async () => {
    const el = document.querySelector<HTMLElement>('.park-field')!
    const box = { left: 0, top: 0, x: 0, y: 0, right: FIELD.w, bottom: FIELD.h }
    el.getBoundingClientRect = () => ({ ...box, width: FIELD.w, height: FIELD.h }) as DOMRect
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
  }
  /** the mouse, somewhere on the field given as a fraction of it */
  const at = (fx: number, fy: number, button = 0) => ({
    pointerType: 'mouse',
    pointerId: 1,
    button,
    clientX: fx * FIELD.w,
    clientY: fy * FIELD.h,
  })
  const grass = () => document.querySelector<HTMLElement>('.park-ground')!
  /** where the chips are: the bottom-left corner, which is down and to the left of you */
  const CHIP = [0.07, 0.97] as const
  /**
   * Where your move has landed, from where you are drawn: right and down are positive.
   *
   * Read off the ground the way a person reads it: the lit patches, against the creature's feet.
   */
  const thrown = () => {
    const pc = (v: string) => parseFloat(v) / 100
    const me = document.querySelector<HTMLElement>('.park-one.is-me')!
    const lit = [...document.querySelectorAll<HTMLElement>('.park-patch.is-mine')]
    expect(lit.length).toBeGreaterThan(0)
    const mid = (side: 'left' | 'top') =>
      lit.reduce((sum, p) => sum + pc(p.style[side]), 0) / lit.length - pc(me.style[side])
    return { x: mid('left'), y: mid('top') }
  }

  it('the pointer aims a move thrown from the keyboard: the control', async () => {
    await walk({}, ['mark', 'wave', 'bloom'])
    await sized()
    fireEvent.pointerMove(grass(), at(0.1, 0.5))
    key('keydown', { key: '1' })
    await run(3)
    key('keyup', { key: '1' })
    /* the cursor is to the left of you and level with you, and so is the mark */
    expect(thrown().x).toBeLessThan(-0.05)
    expect(Math.abs(thrown().y)).toBeLessThan(0.02)
  })

  it('by the keys you are holding, not at the chip', async () => {
    await walk({}, ['mark', 'wave', 'bloom'])
    await sized()
    fireEvent.pointerMove(grass(), at(0.9, 0.5))
    key('keydown', { key: 'w' })
    /* the mouse travels to the chip, presses it, and is not perfectly still while it does */
    fireEvent.pointerMove(chip(1), at(...CHIP))
    fireEvent.pointerDown(chip(1), at(...CHIP))
    fireEvent.pointerMove(chip(1), at(CHIP[0] + 0.002, CHIP[1]))
    await run(3)
    fireEvent.pointerUp(chip(1), at(...CHIP))
    /* up is held, so it lands straight up the screen from you: not down, and not to one side */
    expect(thrown().y).toBeLessThan(-0.05)
    expect(Math.abs(thrown().x)).toBeLessThan(0.02)
  })

  it('and with no key held, the way you were already facing', async () => {
    await walk({}, ['mark', 'wave', 'bloom'])
    await sized()
    fireEvent.pointerMove(chip(2), at(...CHIP))
    fireEvent.pointerDown(chip(2), at(...CHIP))
    fireEvent.pointerMove(chip(2), at(CHIP[0] + 0.002, CHIP[1]))
    await run(30)
    fireEvent.pointerUp(chip(2), at(...CHIP))
    /* a creature that has just walked in faces right, and the fissure runs out to its right */
    expect(thrown().x).toBeGreaterThan(0.02)
    expect(Math.abs(thrown().y)).toBeLessThan(0.02)
  })

  /**
   * ⚠️ A FINGER ARRIVES WITHOUT A MOVE. A touch goes down where it goes down, so the last place
   * the field heard from a pointer can be anywhere it was dragged a minute ago. That is not an
   * aim for a chip either.
   */
  it('and not at wherever a pointer was last, when the press arrives with no move', async () => {
    await walk({}, ['mark', 'wave', 'bloom'])
    await sized()
    fireEvent.pointerMove(grass(), at(0.1, 0.5))
    fireEvent.pointerDown(chip(1), { ...at(...CHIP), pointerType: 'touch' })
    await run(3)
    fireEvent.pointerUp(chip(1), { ...at(...CHIP), pointerType: 'touch' })
    expect(thrown().x).toBeGreaterThan(0.05)
  })

  it('a bolt wound up on its chip goes the same way when it is let go', async () => {
    await walk({}, ['bolt', 'mark', 'wave'])
    await sized()
    fireEvent.pointerMove(grass(), at(0.5, 0.05))
    fireEvent.pointerMove(chip(1), at(...CHIP))
    fireEvent.pointerDown(chip(1), at(...CHIP))
    await run(12)
    fireEvent.pointerMove(chip(1), at(CHIP[0] + 0.002, CHIP[1]))
    fireEvent.pointerUp(chip(1), at(...CHIP))
    await run(8)
    expect(thrown().x).toBeGreaterThan(0.01)
    expect(Math.abs(thrown().y)).toBeLessThan(0.02)
  })

  it('and the pointer has the aim back as soon as it is over the grass again', async () => {
    await walk({}, ['mark', 'wave', 'bloom'])
    await sized()
    fireEvent.pointerMove(chip(1), at(...CHIP))
    fireEvent.pointerMove(grass(), at(0.1, 0.5))
    key('keydown', { key: '1' })
    await run(3)
    key('keyup', { key: '1' })
    expect(thrown().x).toBeLessThan(-0.05)
  })
})

describe('where a boss is put down', () => {
  /**
   * ⚠️ A BOSS IS SET DOWN, NOT WALKED IN, AND A WALL NO LONGER TIDIES UP AFTER THAT. Call a boss
   * and it stands at the nearest landmark. A hedge somebody stamped is a landmark, so it stood in
   * the middle of the hedge. It used to be pushed out on its first frame. Once a creature inside
   * a wall was allowed to stay there until it walked out, it stayed: a spot inside a wall cannot
   * see out of it, so the boss never noticed anybody and never took a step. Measured on this
   * tree before the fix: 400 frames at the hedge's exact middle, with you a tenth of the world
   * away in the open.
   */
  const HEDGE = { x: 0.6, y: 0.5, wide: 0.08 }
  type At = { x: number; y: number }
  const apart = (a: At, b: At) => Math.hypot(a.x - b.x, a.y - b.y)
  /** where the little map says the boss is */
  const boss = () => {
    const dot = document.querySelector<HTMLElement>('.park-map-dot.is-boss')!
    return { x: parseFloat(dot.style.left) / 100, y: parseFloat(dot.style.top) / 100 }
  }
  /** an upright block of paint: wide enough to hide behind, and tall, so its sides are its near edges */
  const SLAB = { c0: 110, c1: 126, r0: 40, r1: 80 }
  const slab = () => {
    const cells = blankZone()
    for (let r = SLAB.r0; r < SLAB.r1; r++)
      for (let c = SLAB.c0; c < SLAB.c1; c++) cells[r * ZONE.w + c] = 1
    return cells
  }
  const inPaint = (cells: Uint8Array, s: At) =>
    cells[Math.floor(s.y * ZONE.h) * ZONE.w + Math.floor(s.x * ZONE.w)] === 1
  /** a cell and a half in from the slab's left side, half way up it */
  const STAMP = { x: (SLAB.c0 + 1.5) / ZONE.w, y: (SLAB.r0 + SLAB.r1) / 2 / ZONE.h }
  const ogre = (at: At): MapDoc['pieces'][number] => ({
    art: 1,
    at,
    wide: 0.08,
    kind: 'flat',
    top: 0,
    life: 'boss',
  })

  it('beside a hedge, when the hedge is the nearest place to call it to', async () => {
    await walk({
      spawn: { x: 0.5, y: 0.5 },
      pieces: [{ art: 0, at: { x: HEDGE.x, y: HEDGE.y }, wide: HEDGE.wide, kind: 'wall', top: 0 }],
    })
    fireEvent.click(screen.getByRole('button', { name: /Call a boss/ }))
    await settle()
    await frame()
    const at = boss()
    /* ⚠️ IN PIXELS, of a world 4800 by 3000: the hedge's picture is square, 384 each way, and the
       same number of pixels is a different fraction of each side. Out of it on one side or another,
       by more than the little map rounds to */
    const out = Math.max(
      Math.abs(at.x - HEDGE.x) * 4800 - 192,
      Math.abs(at.y - HEDGE.y) * 3000 - 192,
    )
    expect(out).toBeGreaterThan(0)
    /* and still AT the hedge, which is the point of calling it to a place: a step, not a walk */
    expect(out).toBeLessThan(30)
  })

  it('and beside a painted zone it was stamped on, where it can see you and come', async () => {
    const cells = slab()
    expect(inPaint(cells, STAMP)).toBe(true)
    await walk({
      /* in the open on the slab's left, and near enough to be noticed standing still */
      spawn: { x: 0.49, y: STAMP.y },
      palette: [art('rock'), art('Ogre')],
      pieces: [ogre(STAMP)],
      block: packZone(cells),
    })
    const first = boss()
    expect(inPaint(cells, first)).toBe(false)
    /* out through the side it was stamped beside: your side, a cell and a half away */
    expect(first.x).toBeLessThan(SLAB.c0 / ZONE.w)
    expect(apart(first, STAMP)).toBeLessThan(3 / ZONE.w)
    /* ⚠️ the half that was missing: nothing is between you now, so it notices you and comes.
       The CLOSEST it gets, because what it does on arriving is knock you back again. */
    const gap = apart(first, where())
    let closest = gap
    for (let i = 0; i < 300; i++) {
      await frame()
      closest = Math.min(closest, apart(boss(), where()))
    }
    expect(closest).toBeLessThan(gap / 2)
  })

  it('and exactly where it was stamped, when that is open ground', async () => {
    await walk({
      spawn: { x: 0.5, y: 0.5 },
      palette: [art('rock'), art('Ogre')],
      pieces: [ogre({ x: 0.62, y: 0.47 })],
    })
    expect(boss().x).toBeCloseTo(0.62, 10)
    expect(boss().y).toBeCloseTo(0.47, 10)
  })
})
