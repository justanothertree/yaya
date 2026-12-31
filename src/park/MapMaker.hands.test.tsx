// @vitest-environment happy-dom
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc, Piece } from './mapDoc'

/**
 * What a hand does on the map: the wheel over it, a drag across it, two fingers on it.
 *
 * All asked for on 30 Dec 2026, or found beside what was:
 *
 * - The wheel over the map moved the Fat slider and the page would not scroll.
 * - A drag laid paint only where the browser happened to report the pointer: a no-walk wall drawn
 *   quickly was a row of dots, a long scribble stopped part way, and a line of stamps came out
 *   closer together going down than going across.
 * - Two fingers put on the map in No-walk zones took every tree and rock off it.
 * - One finger sliding past the map in Doors left a door on it.
 *
 * ⚠️ THE FIELD IS GIVEN A SIZE, or none of this is asked: happy-dom lays nothing out, and a press on
 * a field with no width lands nowhere. And ⚠️ WHAT A DRAG LEFT IS READ FROM THE MAP AS IT IS KEPT —
 * the ⬇ button, then the store — so it is what the park would be handed, through the reader that
 * cuts a stroke at its own longest.
 *
 * One cause of the cut-off drags cannot be seen from here, because happy-dom selects nothing: see
 * "a drag on the map" in scripts/map-maker-css.test.mjs.
 */

/* signed out: the maker asks on mount whether anybody is, and none of this is about the account */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null, status: 200 }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

/** the draft store, in memory: what a reload finds — as MapMaker.account.test.tsx keeps it */
const draftRows = new Map<string, unknown>()
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

const art: Drawing = {
  v: 1,
  name: 'rock',
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
}
const piece = (x: number): Piece => ({ art: 0, at: { x, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 })
const map = (over: Partial<MapDoc> = {}): MapDoc => ({
  v: 1,
  name: 'Here',
  palette: [art],
  pieces: [piece(0.5)],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
  ...over,
})

/** the world's shape, in pixels: 16 by 10, three screens each way */
const FIELD = { w: 1100, h: 687.5 }
const sized = () => {
  const el = document.querySelector<HTMLElement>('.map-field')!
  const box = { left: 0, top: 0, x: 0, y: 0, right: FIELD.w, bottom: FIELD.h }
  el.getBoundingClientRect = () => ({ ...box, width: FIELD.w, height: FIELD.h }) as DOMRect
  return el
}

/** the maker, with this kept map opened onto its board, and one picture kept to stamp */
async function onBoard(doc: MapDoc) {
  const { saveArt } = await import('../draw/gallery')
  saveArt(art)
  const { saveMap } = await import('./maps')
  saveMap(doc)
  const { MapMaker } = await import('./MapMaker')
  render(<MapMaker />)
  await settle()
  press(new RegExp(`🗺 ${doc.name}`))
  await settle()
  return sized()
}
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name })
const press = (name: string | RegExp) => fireEvent.click(button(name))
const undo = () => button('↶ Undo')

const STAMP = '🧷 Stamp things'
const DRAW = '🖌 Draw the ground'
const ZONES = '🚧 No-walk zones'
const DOORS = '🚪 Doors'
const START = '◎ Where you start'

/** the map as it is kept: pressed, and read back out of the store */
async function kept(): Promise<MapDoc> {
  press(/^⬇/)
  await settle()
  const { parkMaps } = await import('./maps')
  return parkMaps().find((m) => m.name === 'Here')!.doc
}
const things = () => document.querySelector('.map-bar .map-count')!.textContent!

type At = readonly [number, number]
/** the mouse, or a finger, at a place on the field in pixels */
const hand = ([clientX, clientY]: At, pointerId = 1, pointerType = 'mouse') => ({
  pointerId,
  pointerType,
  button: 0,
  clientX,
  clientY,
})
/** a press carried along these places and let go at the last of them */
const drag = (field: Element, places: readonly At[]) => {
  fireEvent.pointerDown(field, hand(places[0]))
  for (const p of places.slice(1)) fireEvent.pointerMove(field, hand(p))
  fireEvent.pointerUp(field, hand(places.at(-1)!))
}
/**
 * One finger's event, at this many ms by the browser's own clock. ⚠️ How long a press has gone on is
 * read from there, and events made here one after another all happen at once.
 */
const touch = (
  what: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel',
  field: Element,
  place: At,
  pointerId: number,
  ms: number,
) => {
  const e = createEvent[what](field, hand(place, pointerId, 'touch'))
  Object.defineProperty(e, 'timeStamp', { value: ms })
  fireEvent(field, e)
}
/** a straight line, reported this many times after the press */
const line = (a: At, b: At, times: number): At[] =>
  Array.from({ length: times + 1 }, (_, i) => [
    a[0] + ((b[0] - a[0]) * i) / times,
    a[1] + ((b[1] - a[1]) * i) / times,
  ])
/** filling something in: back and forth, `every` pixels a move, for this many moves */
const scribble = (moves: number, every = 6): At[] =>
  Array.from({ length: moves + 1 }, (_, i) => {
    const across = 600
    const row = Math.floor((i * every) / across)
    const along = (i * every) % across
    return [100 + (row % 2 ? across - along : along), 40 + ((i * every) / across) * 14]
  })

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  draftRows.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type Turn = { y?: number; x?: number; shift?: boolean; ctrl?: boolean; after?: number }
/** the browser's clock, for the wheel: how long since its last turn is part of what it says */
let clock = 0
/**
 * One wheel event, the way a browser sends it, `after` this many ms with the wheel still. ⚠️ happy-dom's
 * WheelEvent takes the keys and the position and drops them (see PaintRoom.steady.test.tsx), so they
 * are put on by hand — and asked for once below, or every event here would be a plain wheel.
 */
const wheel = (el: Element, { y = 0, x = 0, shift = false, ctrl = false, after = 500 }: Turn) => {
  const e = new WheelEvent('wheel', { deltaY: y, deltaX: x, bubbles: true, cancelable: true })
  const keys = { deltaY: y, deltaX: x, shiftKey: shift, ctrlKey: ctrl, clientX: 550, clientY: 300 }
  const put = { ...keys, timeStamp: (clock += after) }
  for (const [k, value] of Object.entries(put)) Object.defineProperty(e, k, { value })
  act(() => {
    el.dispatchEvent(e)
  })
  return e
}
/** a click of a mouse wheel, in Chrome */
const CLICK = 100

/** what each tab's own size slider says; null where there is none */
const size = () => {
  const s = document.querySelector<HTMLInputElement>('.map-row .map-size input[type="range"]')
  return s && Number(s.value)
}

describe('the wheel over the map', () => {
  it('carries the keys it is given, in these tests', () => {
    const e = wheel(document.body, { y: 5, x: 3, shift: true, ctrl: true })
    expect([e.deltaY, e.deltaX, e.shiftKey, e.ctrlKey, e.clientX]).toEqual([5, 3, true, true, 550])
  })

  it('is the page’s in every tab, and changes nothing', async () => {
    const field = await onBoard(map())
    const heard = vi.fn()
    window.addEventListener('wheel', heard)
    for (const tab of [STAMP, DRAW, ZONES, DOORS, START]) {
      press(tab)
      const was = size()
      const down = wheel(field, { y: CLICK })
      const up = wheel(field, { y: -CLICK })
      expect([tab, down.defaultPrevented, up.defaultPrevented]).toEqual([tab, false, false])
      expect([tab, size()]).toEqual([tab, was])
    }
    window.removeEventListener('wheel', heard)
    expect(heard).toHaveBeenCalledTimes(10)
  })

  it('with Shift, sizes what this tab puts down, whichever way the browser turns it', async () => {
    const field = await onBoard(map())
    for (const tab of [STAMP, DRAW, ZONES]) {
      press(tab)
      const start = size()!
      /* up is bigger, as in every drawing program */
      expect(wheel(field, { y: -CLICK, shift: true }).defaultPrevented).toBe(true)
      const up = size()!
      expect(up, tab).toBeGreaterThan(start)
      /* ⚠️ Shift makes a wheel a sideways one in most browsers, and then the turn is all in x */
      expect(wheel(field, { x: CLICK, shift: true }).defaultPrevented).toBe(true)
      expect(size()!, tab).toBeLessThan(up)
    }
  })

  it('and with Shift is still the page’s in the two tabs with nothing to size', async () => {
    const field = await onBoard(map())
    for (const tab of [DOORS, START]) {
      press(tab)
      expect(wheel(field, { y: CLICK, shift: true }).defaultPrevented, tab).toBe(false)
    }
  })

  it('never leaves a size stuck at the bottom', async () => {
    const field = await onBoard(map())
    for (const tab of [STAMP, DRAW, ZONES]) {
      press(tab)
      const slider = document.querySelector<HTMLInputElement>('.map-row input[type="range"]')!
      for (let i = 0; i < 60; i++) wheel(field, { y: CLICK, shift: true })
      /* all the way down, which is the slider's own end */
      expect(size(), tab).toBeCloseTo(Number(slider.min), 6)
      wheel(field, { y: -CLICK, shift: true })
      expect(size()!, tab).toBeGreaterThan(Number(slider.min))
    }
  })

  /* a trackpad says one push of two fingers in dozens of small events, a few ms apart */
  it('counts how far it was turned and not how many events said so', async () => {
    const field = await onBoard(map())
    const push = (events: number) => {
      wheel(field, { y: -5, shift: true })
      for (let i = 1; i < events; i++) wheel(field, { y: -5, shift: true, after: 12 })
    }
    const start = size()!
    push(1)
    const one = size()!
    /* the start of a push is felt at once, and the rest of it by how far it goes */
    expect(one).toBeGreaterThan(start)
    push(4)
    const two = size()!
    push(40)
    const long = size()!

    cleanup()
    localStorage.clear()
    const again = await onBoard(map())
    const clicks = [size()!]
    for (let i = 0; i < 40; i++) {
      wheel(again, { y: -CLICK, shift: true })
      clicks.push(size()!)
    }
    /* four small events are one click's worth, and forty are 200px: the start and four more */
    expect([one, two, long]).toEqual([clicks[1], clicks[2], clicks[6]])
  })

  /* ⚠️ a Mac says a slow click of a mouse is about 4px, and with Shift held it says it sideways */
  it('and every click of a slow wheel is one, however small the browser says it was', async () => {
    const field = await onBoard(map())
    const slow = 4.000244140625
    const said = [size()!]
    for (const x of [-slow, -slow, -slow, slow]) {
      wheel(field, { x, shift: true, after: 250 })
      said.push(size()!)
    }
    expect(said[1]).toBeGreaterThan(said[0])
    expect(said[2]).toBeGreaterThan(said[1])
    expect(said[3]).toBeGreaterThan(said[2])
    expect(said[4]).toBeLessThan(said[3])
  })

  it('with Ctrl, zooms the map, and nothing outside it hears', async () => {
    const field = await onBoard(map())
    const heard = vi.fn()
    window.addEventListener('wheel', heard)
    const e = wheel(field, { y: -CLICK, ctrl: true })
    window.removeEventListener('wheel', heard)
    expect(e.defaultPrevented).toBe(true)
    expect(heard).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'All of it' })).toBeNull()
  })

  /* the question about an unkept map takes the field off the page, and the next one is a new one */
  it.each(['Bring it back', 'Start fresh'])(
    'still zooms the map after a kept draft is answered with %s',
    async (answer) => {
      const { draftKey } = await import('../drafts/drafts')
      draftRows.set(draftKey('map', 'u1'), { v: 1, at: Date.now(), body: map() })
      const { MapMaker } = await import('./MapMaker')
      render(<MapMaker />)
      await settle()
      press(answer)
      if (answer === 'Start fresh') press('Throw it away')
      await settle()
      expect(wheel(sized(), { y: -CLICK, ctrl: true }).defaultPrevented).toBe(true)
      expect(screen.queryByRole('button', { name: 'All of it' })).toBeNull()
    },
  )
})

describe('a no-walk wall drawn quickly', () => {
  it('has no way through it', async () => {
    const field = await onBoard(map())
    press(ZONES)
    /* two events, seven hundred pixels apart: across, then on down */
    drag(field, [
      [200, 200],
      [900, 200],
      [900, 600],
    ])
    const { readZone, ZONE } = await import('./zone')
    const cells = readZone((await kept()).block)!
    const open: string[] = []
    for (const [x, y] of [
      ...line([200, 200], [900, 200], 500),
      ...line([900, 200], [900, 600], 500),
    ])
      if (!cells[Math.floor((y / FIELD.h) * ZONE.h) * ZONE.w + Math.floor((x / FIELD.w) * ZONE.w)])
        open.push(`${x},${y}`)
    expect(open).toEqual([])
  })

  it('and starts where it is pressed, not where the last one ended', async () => {
    const field = await onBoard(map())
    press(ZONES)
    drag(field, line([100, 100], [300, 100], 2))
    drag(field, line([800, 600], [1000, 600], 2))
    const { readZone, ZONE } = await import('./zone')
    const cells = readZone((await kept()).block)!
    /* half way between the two, where a wall joining them would be */
    const [x, y] = [550, 350]
    expect(
      cells[Math.floor((y / FIELD.h) * ZONE.h) * ZONE.w + Math.floor((x / FIELD.w) * ZONE.w)],
    ).toBe(0)
  })
})

describe('a long scribble', () => {
  /** every stroke the ground was kept as, as places on the field */
  const strokes = (doc: MapDoc): At[][] =>
    (doc.ground?.strokes ?? []).map((k) =>
      Array.from({ length: k.p.length / 2 }, (_, i) => [
        k.p[i * 2] * FIELD.w,
        k.p[i * 2 + 1] * FIELD.h,
      ]),
    )
  const apart = (a: At, b: At) => Math.hypot(a[0] - b[0], a[1] - b[1])
  /* a kept map is written in thousandths of its width */
  const NEAR = 1.5

  /* ⚠️ both counts are past where the brush used to stop, at 400 places, and the second is past the
     2000 that one stroke may be kept with: a drag held in one stroke beyond that loses its end to
     the reader, which is why this reads it back out of the store */
  it.each([
    ['Brush', 900],
    ['Spray', 900],
    ['Crayon', 2300],
    ['Brush', 2300],
  ])('%s, %i moves: goes on to where it was let go', async (tool, moves) => {
    const field = await onBoard(map())
    press(DRAW)
    press(tool)
    const way = scribble(moves)
    drag(field, way)
    const got = strokes(await kept())
    expect(apart(got.at(-1)!.at(-1)!, way.at(-1)!)).toBeLessThan(NEAR)
    /* and nowhere skipped: every place it was taken has ink from the drag beside it */
    const inked = got.flat()
    for (let i = 0; i < way.length; i += 50)
      expect(Math.min(...inked.map((p) => apart(p, way[i]))), `move ${i}`).toBeLessThan(6)
    /* kept as several lines, each beginning where the one before it ends */
    for (let i = 1; i < got.length; i++) expect(apart(got[i][0], got[i - 1].at(-1)!)).toBe(0)
  })

  /* ⚠️ where a line at less than full strength starts over it shows darker, and crayon always is: one
     patch filled in with it, in strokes of 400, was in blocks. Spray is dots and shows no join. */
  it.each(['Brush', 'Marker', 'Crayon', 'Pencil'])(
    'with %s is one line for as long as one may be',
    async (tool) => {
      const field = await onBoard(map())
      press(DRAW)
      press(tool)
      drag(field, scribble(1900))
      expect(strokes(await kept())).toHaveLength(1)
    },
  )

  it('is one press of Undo, however many lines it was kept as', async () => {
    const field = await onBoard(map())
    press(DRAW)
    press('Spray')
    const { parkMaps } = await import('./maps')
    drag(field, scribble(900))
    expect(strokes(await kept()).length).toBeGreaterThan(1)
    press('↶ Undo')
    expect(things()).not.toContain('line')
    press('↷ Redo')
    expect(strokes(await kept())).toHaveLength(strokes(parkMaps()[0].doc).length)
    expect(things()).toContain('line')
  })

  /* the last few pixels of a stroke are nearer than a step, so nothing recorded them */
  it('ends under the pointer, and not a step short of it', async () => {
    const field = await onBoard(map())
    press(DRAW)
    drag(field, [
      [200, 200],
      [400, 200],
      [402, 200],
    ])
    expect(strokes(await kept())[0].at(-1)![0]).toBeCloseTo(402, 0)
  })

  it('and a two-point tool is still two points', async () => {
    const field = await onBoard(map())
    press(DRAW)
    press('Line')
    drag(field, scribble(900))
    expect(strokes(await kept()).map((s) => s.length)).toEqual([2])
  })

  it('zoomed right in, follows a small circle round', async () => {
    const field = await onBoard(map())
    press(DRAW)
    for (let i = 0; i < 20 && !button('Closer in').disabled; i++) press('Closer in')
    const r = 60
    const round = Array.from({ length: 361 }, (_, i): At => {
      const a = (i * Math.PI) / 180
      return [500 + r * Math.cos(a), 300 + r * Math.sin(a)]
    })
    drag(field, round)
    /* on the screen, a place at least every ten pixels of the way round */
    const [ring] = strokes(await kept())
    expect(ring.length).toBeGreaterThan((2 * Math.PI * r) / 10)
  })
})

describe('a line of stamps', () => {
  /** how far each stamp is from the one before it, on the screen */
  const gaps = (pieces: Piece[]) =>
    pieces
      .slice(1)
      .map((p, i) =>
        Math.hypot((p.at.x - pieces[i].at.x) * FIELD.w, (p.at.y - pieces[i].at.y) * FIELD.h),
      )

  it('is spaced the same going down as going across, however quickly it was drawn', async () => {
    const field = await onBoard(map())
    press('✧ Scatter')
    const rows: number[][] = []
    for (const times of [120, 2])
      for (const to of [
        [640, 40],
        [40, 640],
      ] as At[]) {
        const before = (await kept()).pieces.length
        drag(field, line([40, 40], to, times))
        rows.push(gaps((await kept()).pieces.slice(before)))
      }
    const every = rows.flat()
    expect(rows[0].length).toBeGreaterThan(2)
    expect(rows.map((r) => r.length)).toEqual(rows.map(() => rows[0].length))
    expect(Math.max(...every) - Math.min(...every)).toBeLessThan(1)
  })

  it('is one press of Undo', async () => {
    const field = await onBoard(map())
    drag(field, line([40, 40], [900, 40], 2))
    expect(things()).not.toMatch(/^1 thing\b/)
    press('↶ Undo')
    expect(things()).toMatch(/^1 thing\b/)
  })

  it('and a creature is still one to a press', async () => {
    const field = await onBoard(map())
    fireEvent.change(screen.getByRole('combobox', { name: 'What it does' }), {
      target: { value: 'boss' },
    })
    drag(field, line([40, 40], [900, 40], 2))
    expect(things()).toMatch(/^2 things/)
  })

  it('stops at as many as one map holds', async () => {
    const { MAX_PIECES } = await import('./mapDoc')
    const field = await onBoard(
      map({ pieces: Array.from({ length: MAX_PIECES - 2 }, () => piece(0.5)) }),
    )
    drag(field, line([40, 40], [1000, 40], 1))
    expect(things()).toMatch(new RegExp(`^${MAX_PIECES} things`))
  })
})

/**
 * ⚠️ THE ONE THAT LOST WORK. Open a kept map on a phone, choose No-walk zones, put two fingers on it
 * to look closer — and every tree and rock was gone, with Undo putting back the zone. The count it
 * cut the pieces to was only ever taken by a stamping press.
 */
describe('two fingers on the map', () => {
  const three = () => map({ pieces: [piece(0.2), piece(0.5), piece(0.8)] })
  const reachIn = (field: Element) => {
    fireEvent.pointerDown(field, hand([300, 200], 1, 'touch'))
    fireEvent.pointerMove(field, hand([310, 200], 1, 'touch'))
    fireEvent.pointerDown(field, hand([600, 400], 2, 'touch'))
    fireEvent.pointerMove(field, hand([700, 460], 2, 'touch'))
    fireEvent.pointerUp(field, hand([310, 200], 1, 'touch'))
    fireEvent.pointerUp(field, hand([700, 460], 2, 'touch'))
  }

  it.each([STAMP, DRAW, ZONES, DOORS, START])(
    'move the view in %s and leave the map as it was',
    async (tab) => {
      const { saveMap } = await import('./maps')
      saveMap(map({ name: 'Cellar' }))
      const field = await onBoard(three())
      const was = await kept()
      press(tab)
      if (tab === DOORS)
        fireEvent.change(screen.getByRole('combobox', { name: /Leads to/ }), {
          target: { value: 'Cellar' },
        })
      reachIn(field)
      /* the control: that was a pinch, and it did zoom */
      expect(screen.queryByRole('button', { name: 'All of it' })).toBeNull()
      /* nothing was done, so there is nothing to take back */
      expect(undo().disabled).toBe(true)
      /* everything on it. Not the palette: a picture joins that at its first stamp and stays when the
         stamp is taken back, by a pinch as by Undo */
      const now = await kept()
      for (const part of ['pieces', 'ground', 'spawn', 'block', 'doors'] as const)
        expect(now[part], part).toEqual(was[part])
    },
  )

  /**
   * ⚠️ BUT A HAND THAT BRUSHES THE MAP AT THE END OF A LONG DRAG IS NOT REACHING IN. Taking the first
   * finger's work back then lost all of it, with Undo and Redo both grey.
   */
  describe('after a long drag', () => {
    /** one finger along this way for three seconds, and still down */
    const work = (field: Element, way: readonly At[]) => {
      touch('pointerDown', field, way[0], 1, 1000)
      way.slice(1).forEach((p, i) => {
        touch('pointerMove', field, p, 1, 1000 + (3000 * (i + 1)) / (way.length - 1))
      })
    }
    const wall = line([100, 100], [900, 100], 60)
    const count = (doc: MapDoc) => ({
      pieces: doc.pieces.length,
      lines: doc.ground?.strokes.length ?? 0,
      block: doc.block,
    })

    it.each([
      [STAMP, null, wall],
      [DRAW, 'Brush', wall],
      [DRAW, 'Box', wall],
      /* more than one line's worth */
      [DRAW, 'Spray', scribble(900)],
      [ZONES, null, wall],
    ] as const)('in %s (%s) keep it, as one press of Undo', async (tab, tool, way) => {
      /* what letting go would have kept */
      const field = await onBoard(three())
      press('✧ Scatter')
      press(tab)
      if (tool) press(tool)
      const before = count(await kept())
      work(field, way)
      touch('pointerUp', field, way.at(-1)!, 1, 4000)
      const whole = count(await kept())
      expect(whole).not.toEqual(before)
      press('↶ Undo')
      expect(count(await kept())).toEqual(before)

      /* the same, and a palm instead */
      work(field, way)
      touch('pointerDown', field, [600, 400], 2, 4000)
      touch('pointerMove', field, [640, 430], 2, 4020)
      touch('pointerUp', field, [640, 430], 2, 4040)
      touch('pointerMove', field, [500, 300], 1, 4060)
      touch('pointerUp', field, [500, 300], 1, 4080)
      expect(count(await kept())).toEqual(whole)
      press('↶ Undo')
      expect(count(await kept())).toEqual(before)
      expect(undo().disabled).toBe(true)
    })

    /* the two halves of telling them apart: a finger that has only rested, and one that has only just
       landed. Neither is work, however long the one and however far the other */
    it.each([
      ['rested there for five seconds', [303, 200], 5000],
      ['moved a long way in a moment', [500, 200], 150],
    ] as const)('and still take back a finger that %s', async (_, to, ms) => {
      const field = await onBoard(three())
      const was = await kept()
      for (const tab of [STAMP, DRAW, ZONES]) {
        press(tab)
        touch('pointerDown', field, [300, 200], 1, 1000)
        touch('pointerMove', field, to, 1, 1000 + ms / 2)
        touch('pointerDown', field, [600, 400], 2, 1000 + ms)
        touch('pointerUp', field, [600, 400], 2, 1100 + ms)
        touch('pointerUp', field, to, 1, 1200 + ms)
        expect(count(await kept()), tab).toEqual(count(was))
        expect(undo().disabled, tab).toBe(true)
      }
    })
  })

  /* the one left down when the other is lifted was moving the map, and goes on doing nothing */
  it.each([STAMP, DRAW, ZONES])('lifted one at a time, leave no mark in %s', async (tab) => {
    const field = await onBoard(three())
    const was = await kept()
    press(tab)
    for (const [first, second] of [
      [1, 2],
      [2, 1],
    ]) {
      fireEvent.pointerDown(field, hand([300, 200], 1, 'touch'))
      fireEvent.pointerDown(field, hand([600, 400], 2, 'touch'))
      fireEvent.pointerUp(field, hand([300, 200], first, 'touch'))
      fireEvent.pointerMove(field, hand([700, 100], second, 'touch'))
      fireEvent.pointerMove(field, hand([200, 600], second, 'touch'))
      fireEvent.pointerUp(field, hand([200, 600], second, 'touch'))
      expect(undo().disabled).toBe(true)
      const now = await kept()
      for (const part of ['pieces', 'ground', 'block'] as const)
        expect(now[part], part).toEqual(was[part])
    }
  })

  it('and one finger still does what the tab is for', async () => {
    const field = await onBoard(three())
    fireEvent.pointerDown(field, hand([300, 200], 1, 'touch'))
    fireEvent.pointerUp(field, hand([300, 200], 1, 'touch'))
    expect(things()).toMatch(/^4 things/)
    expect(undo().disabled).toBe(false)
  })

  /* ⚠️ a press in Doors with no map chosen does nothing, so there is nothing of its own to put back —
     and what the press BEFORE it remembered is work that was finished */
  it('take back nothing where the first finger did nothing', async () => {
    const field = await onBoard(three())
    press(ZONES)
    drag(field, line([100, 100], [300, 100], 2))
    const wall = (await kept()).block
    expect(wall).not.toBeNull()
    press(DOORS)
    reachIn(field)
    expect((await kept()).block).toBe(wall)
    expect(undo().disabled).toBe(false)
  })

  it('keep what was done before them, and its place in Undo', async () => {
    const field = await onBoard(three())
    press(ZONES)
    drag(field, line([100, 100], [300, 100], 2))
    const wall = (await kept()).block
    expect(wall).not.toBeNull()
    reachIn(field)
    expect((await kept()).block).toBe(wall)
    press('↶ Undo')
    expect((await kept()).block).toBeNull()
    expect(things()).toMatch(/^3 things/)
  })
})

/**
 * ⚠️ TAKEN BY THE BROWSER, NOT LET GO. In Doors and Where you start one finger may still scroll the
 * page past the map, and the browser only says it has taken the finger once it has moved: the door
 * was already down. Seen in Chrome with real touches at 375x812 on 30 Dec 2026: a slide past the map
 * scrolled the page 96px and left one door.
 */
describe('a press the browser takes away', () => {
  it.each([DOORS, START])('puts nothing down in %s', async (tab) => {
    const { saveMap } = await import('./maps')
    saveMap(map({ name: 'Cellar' }))
    const field = await onBoard(map())
    press(tab)
    if (tab === DOORS)
      fireEvent.change(screen.getByRole('combobox', { name: /Leads to/ }), {
        target: { value: 'Cellar' },
      })
    const marks = () => document.querySelectorAll('.map-door, .map-spawn').length
    fireEvent.pointerDown(field, hand([300, 200], 1, 'touch'))
    /* the control: it does go down as the finger lands */
    expect(marks()).toBe(1)
    fireEvent.pointerCancel(field, hand([0, 0], 1, 'touch'))
    expect(marks()).toBe(0)
    expect(undo().disabled).toBe(true)
    /* and the next press is an ordinary one */
    fireEvent.pointerDown(field, hand([300, 200], 2, 'touch'))
    fireEvent.pointerUp(field, hand([300, 200], 2, 'touch'))
    expect(marks()).toBe(1)
    press('↶ Undo')
    expect(marks()).toBe(0)
  })

  /* a cancel says 0,0 for where it was */
  it('keeps a line as far as it was seen to go', async () => {
    const field = await onBoard(map())
    press(DRAW)
    fireEvent.pointerDown(field, hand([300, 200]))
    fireEvent.pointerMove(field, hand([500, 200]))
    fireEvent.pointerMove(field, hand([700, 200]))
    fireEvent.pointerCancel(field, hand([0, 0]))
    const p = (await kept()).ground!.strokes[0].p
    expect(p.at(-2)! * FIELD.w).toBeCloseTo(700, 0)
    expect(p.at(-1)! * FIELD.h).toBeCloseTo(200, 0)
    expect(undo().disabled).toBe(false)
  })
})

/* what a finger had begun on the last map was the last map's: its next stamp, its line, and the pieces
   a second finger would have put back over the new one's */
describe('another map opened with a finger still down', () => {
  it.each([STAMP, DRAW, ZONES])('is left alone by it in %s', async (tab) => {
    const { saveMap } = await import('./maps')
    const six = Array.from({ length: 6 }, (_, i) => piece(0.1 + i * 0.15))
    for (const name of ['Cellar', 'Attic']) saveMap(map({ name, pieces: six }))
    const field = await onBoard(map())
    press(tab)
    const board = () => [
      document.querySelector<HTMLInputElement>('.map-name')!.value,
      things().split(' ·')[0],
      /line/.test(things()),
      undo().disabled,
    ]
    const open = async (name: string) => {
      press(new RegExp(`🗺 ${name}`))
      await settle()
      /* it asks where the press has already changed the map; a line is not on it until it is let go */
      if (tab !== DRAW) press('Open it')
      await settle()
    }
    /* going on with one finger, then with a second */
    fireEvent.pointerDown(field, hand([300, 200], 1, 'touch'))
    fireEvent.pointerMove(field, hand([330, 200], 1, 'touch'))
    await open('Cellar')
    expect(board()).toEqual(['Cellar', '6 things', false, true])
    fireEvent.pointerMove(field, hand([800, 500], 1, 'touch'))
    fireEvent.pointerUp(field, hand([800, 500], 1, 'touch'))
    expect(board()).toEqual(['Cellar', '6 things', false, true])

    fireEvent.pointerDown(field, hand([300, 200], 1, 'touch'))
    await open('Attic')
    fireEvent.pointerDown(field, hand([600, 400], 2, 'touch'))
    fireEvent.pointerUp(field, hand([600, 400], 2, 'touch'))
    fireEvent.pointerUp(field, hand([300, 200], 1, 'touch'))
    expect(board()).toEqual(['Attic', '6 things', false, true])
    const { readZone } = await import('./zone')
    const { parkMaps } = await import('./maps')
    press(/^⬇/)
    await settle()
    expect(readZone(parkMaps().find((m) => m.name === 'Attic')!.doc.block)).toBeNull()
  })
})

/* the window does not say so when it is a window on the shared canvas that was dragged wider, and the
   map stayed painted for 372px across 672 */
describe('the map made bigger with the browser window left alone', () => {
  it('is painted again at its new size', async () => {
    const watching: Array<{ el: Element; tell: () => void }> = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        tell: () => void
        constructor(tell: () => void) {
          this.tell = tell
        }
        observe(el: Element) {
          watching.push({ el, tell: this.tell })
        }
        unobserve() {}
        disconnect() {
          for (let i = watching.length - 1; i >= 0; i--)
            if (watching[i].tell === this.tell) watching.splice(i, 1)
        }
      },
    )
    try {
      const field = await onBoard(map())
      const inks = [...field.querySelectorAll<HTMLCanvasElement>('.map-ink, .map-things')]
      expect(inks).toHaveLength(2)
      const across = (width: number) => {
        for (const c of inks)
          c.getBoundingClientRect = () => new DOMRect(0, 0, width, width / (FIELD.w / FIELD.h))
        act(() => watching.filter((w) => w.el === field).forEach((w) => w.tell()))
        return inks.map((c) => c.width / Math.min(2, window.devicePixelRatio || 1))
      }
      expect(across(372)).toEqual([372, 372])
      expect(across(672)).toEqual([672, 672])
      cleanup()
      expect(watching).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
