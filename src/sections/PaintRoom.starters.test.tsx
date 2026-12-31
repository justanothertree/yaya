// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { paintSession } from '../draw/session'
import { gallery } from '../draw/gallery'
import { STARTERS, STRIP_KEY } from '../draw/starters'
import type { Stroke } from '../draw/strokes'
import { drawParty } from '../party/draw'

/**
 * "Start from a doodle", with the paint room itself mounted.
 *
 * ⚠️ WHAT A STARTER IS gets asked in src/draw/starters.test.ts, without a room. This asks what the
 * room does with one: when the strip is there, what a press puts on the page, and — the half with
 * something to lose — everything a press must NOT do. It writes to no store, it is not unsaved
 * work until somebody draws on it, and it carries no name for the next Keep to overwrite.
 *
 * ⚠️ NOTHING HERE SEES A PIXEL. happy-dom has no layout and no canvas, so the board is given a
 * phone's size by hand and the page is read back through paintSession, which is the room's own
 * copy of what is on it.
 */

/* the map maker asks on mount whether anybody is signed in, and a test has no Supabase to ask */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

/* ⚠️ THIS DEVICE'S DRAFTS, IN MEMORY. The real ones are in IndexedDB, which happy-dom has not got
   — so every "no draft was left" below would be true of a room that tried to leave one. */
const { rows } = vi.hoisted(() => ({ rows: new Map<string, unknown>() }))
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(rows), () => null) }
})

const { PaintRoom } = await import('./PaintRoom')

const VISITOR = { financeOn: true, authed: false, suspended: false }
const MEMBER = { financeOn: true, authed: true, suspended: false }
const PAUSED = { financeOn: true, authed: true, suspended: true }

/** the board at 360 × 800, which is the page every starter below lands on */
const BOARD = { w: 328, h: 336 }

const EMPTY = { strokes: [], bg: null, hidden: [], layerNames: [] }
/* ⚠️ NOT INSIDE act(). An open guide plays the creature's moves from its own frames, and act waits
   for a room with nothing left to do — which that one never is, so the wait never ended */
const settle = () => new Promise<void>((r) => setTimeout(r, 30))

beforeEach(async () => {
  localStorage.clear()
  rows.clear()
  paintSession.keep({ ...EMPTY })
  window.location.hash = '#paint'
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const board = /paint-(board|canvas)/.test(this.className)
    return new DOMRect(0, 0, board ? BOARD.w : 0, board ? BOARD.h : 0)
  })
  await settle()
})

afterEach(() => {
  cleanup()
  drawParty.setOn(false)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** the room, with its own first look for a draft finished */
async function open(viewer = VISITOR) {
  const { container } = render(<PaintRoom viewer={viewer} />)
  await settle()
  return container
}

const strip = () => screen.queryByRole('group', { name: 'Starters' })
const doodle = (label: string) => within(strip()!).getByRole('button', { name: label })
const pick = (label: string) => fireEvent.click(doodle(label))
const paper = (c: HTMLElement) => c.querySelector<HTMLElement>('.paint-canvas')!
const onThePage = () => paintSession.restore()!
const makeMinion = () => screen.getByRole('button', { name: '🐾 Make a minion' })
const guideIsOpen = () => makeMinion().getAttribute('aria-expanded') === 'true'
const undo = () => fireEvent.click(screen.getByRole('button', { name: '↶ Undo' }))
const redo = () => fireEvent.click(screen.getByRole('button', { name: '↷ Redo' }))
/** half a second after a press on the strip, which is when it listens again */
const shieldGone = (c: HTMLElement) =>
  waitFor(() => expect(c.querySelector('.paint-starters-shield')).toBeNull(), { timeout: 4000 })
/** which layer the next stroke goes on, by the row that is lit */
const activeLayer = (c: HTMLElement) =>
  c.querySelector('.paint-layer-pick[aria-pressed="true"]')?.textContent
/** the layer rows as the room lists them, turned bottom layer first */
const layerRows = (c: HTMLElement) =>
  [...c.querySelectorAll('.paint-layer-pick')].map((b) => b.textContent).reverse()
/** a button by its name, and the room settled after it */
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
/** which frame of how many, or undefined with Frames closed */
const at = (c: HTMLElement) => c.querySelector('.paint-frame-at')?.textContent
const hold = async (value: string) => {
  const list = screen.getByRole('combobox', { name: 'How long frame 1 stays up' })
  fireEvent.change(list, { target: { value } })
  await settle()
}
const nameIt = async (value: string) => {
  fireEvent.change(screen.getByLabelText('frame 1 is'), { target: { value } })
  await settle()
}
const roomSays = (c: HTMLElement) => c.querySelector('p.paint-note[role="status"]')?.textContent
/** whether leaving now would ask "Leave site?" */
function askedOnLeaving() {
  const e = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(e)
  return e.defaultPrevented
}
/** a line drawn on the paper with a mouse */
function draw(c: HTMLElement) {
  const at = (x: number, y: number) => ({
    pointerId: 1,
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: y,
  })
  fireEvent.pointerDown(paper(c), at(40, 40))
  fireEvent.pointerMove(paper(c), at(90, 60))
  fireEvent.pointerUp(paper(c), at(90, 60))
}

describe('when the starters are there', () => {
  it('an empty page offers six, each a button named in words', async () => {
    await open()
    const names = within(strip()!)
      .getAllByRole('button')
      .map((b) => b.textContent)
    expect(names).toEqual([
      'Hide',
      'Star Sprite',
      'Neon Bot',
      'Sprout Frog',
      'Crystal Tree',
      'Glow Shroom',
      'Park Lantern',
    ])
    expect(within(strip()!).getByText('Start from a doodle')).toBeTruthy()
  })

  it('a page with a drawing on it offers none', async () => {
    const mine: Stroke = {
      t: 'marker',
      c: '#aa3311',
      a: 0.6,
      w: 0.04,
      l: 1,
      p: [0.2, 0.3, 0.6, 0.7],
    }
    paintSession.keep({ strokes: [mine], bg: '#fafafa', hidden: [], layerNames: ['a', 'b'] })
    await open()
    expect(strip()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Starters' })).toBeNull()
  })

  it('an unsaved drawing being offered back is asked about first', async () => {
    /* a drawing begun, the page left, and a new visit: the draft is on the device and the page is
       empty, which is exactly when both the offer and the starters would like the paper */
    const c = await open()
    draw(c)
    window.dispatchEvent(new Event('pagehide'))
    await settle()
    expect(rows.size).toBe(1)
    cleanup()
    paintSession.keep({ ...EMPTY })
    await open()
    expect(screen.getByRole('group', { name: 'Unsaved work' })).toBeTruthy()
    expect(strip()).toBeNull()

    /* the control: once it has been answered the page is just an empty page */
    fireEvent.click(screen.getByRole('button', { name: 'Start fresh' }))
    fireEvent.click(screen.getByRole('button', { name: 'Throw it away' }))
    await settle()
    expect(strip()).not.toBeNull()
  })

  it('drawing together offers none — a starter would be on one screen only', async () => {
    await open()
    expect(strip()).not.toBeNull()
    act(() => drawParty.setOn(true))
    expect(strip()).toBeNull()
    act(() => drawParty.setOn(false))
    expect(strip()).not.toBeNull()
  })

  it('words being typed onto the page are not covered', async () => {
    localStorage.setItem('paint_belt_v1', JSON.stringify(['text', 'brush']))
    const c = await open()
    fireEvent.click(screen.getByRole('button', { name: 'Text' }))
    draw(c)
    /* the line has been drawn and nothing is on the page yet: the words are still being written */
    const words = screen.getByRole('textbox', { name: 'The words to put on the picture' })
    expect(onThePage().strokes).toEqual([])
    expect(strip()).toBeNull()
    /* and giving up on them gives the empty page back */
    fireEvent.keyDown(words, { key: 'Escape' })
    expect(strip()).not.toBeNull()
  })

  it('says the three steps to a member, and a loop a visitor can finish to a visitor', async () => {
    await open(MEMBER)
    expect(strip()!.textContent).toContain('Draw a minion. Draw it a park. Walk in together.')
    cleanup()
    await open(VISITOR)
    expect(strip()!.textContent).toContain('Draw a minion. Save it. Play it in Games.')
    expect(strip()!.textContent).not.toMatch(/walk in/i)
    cleanup()
    /* signed in is not enough: the relay turns a paused member away from every park */
    await open(PAUSED)
    expect(strip()!.textContent).toContain('Draw a minion. Save it. Play it in Games.')
  })
})

describe('picking a minion', () => {
  it('puts it on the page in its layers, and opens the guide at its parts', async () => {
    const c = await open()
    expect(guideIsOpen()).toBe(false)
    pick('Star Sprite')
    await settle()

    expect(strip()).toBeNull()
    expect(layerRows(c)).toEqual(['leg', 'body', 'arm', 'head'])
    expect(guideIsOpen()).toBe(true)
    expect(screen.getByText('Add a part that moves.')).toBeTruthy()
    /* the three things the note says */
    expect(roomSays(c)).toBe(
      '“Star Sprite” is on the page, a layer for each part. You are drawing on its head. ▶ Walk it around is in the guide.',
    )
    expect(activeLayer(c)).toBe('head')
    expect(screen.getByRole('button', { name: '▶ Walk it around' })).toBeTruthy()
  })

  it('a line drawn on it is on top of it, so it is still there when the pointer lifts', async () => {
    const c = await open()
    pick('Star Sprite')
    await settle()
    const doodled = onThePage().strokes
    draw(c)
    const now = onThePage().strokes
    expect(now).toHaveLength(doodled.length + 1)
    expect(now.at(-1)!.l ?? 0).toBe(Math.max(...doodled.map((k) => k.l ?? 0)))
  })

  it('is the shape it is on its button, on a phone’s paper', async () => {
    await open()
    pick('Park Lantern')
    /* a lamp post is far taller than it is wide; laid on a page of another shape by mistake it is
       squashed or stretched. Read in the board's own pixels */
    const lamp = STARTERS.find((s) => s.label === 'Park Lantern')!.art.strokes
    const box = (strokes: Stroke[], w: number, h: number) => {
      const xs = strokes.flatMap((k) => k.p.filter((_, i) => i % 2 === 0).map((v) => v * w))
      const ys = strokes.flatMap((k) => k.p.filter((_, i) => i % 2 === 1).map((v) => v * h))
      return (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys))
    }
    expect(box(onThePage().strokes, BOARD.w, BOARD.h)).toBeCloseTo(box(lamp, 500, 500), 6)
  })

  it('from Make a minion, moves the guide on instead of waiting for a body', async () => {
    window.location.hash = '#paint?make=minion'
    await open()
    expect(screen.getByText('1 · Draw the body.')).toBeTruthy()
    pick('Neon Bot')
    await settle()
    expect(screen.queryByText('1 · Draw the body.')).toBeNull()
    expect(screen.getByText('Add a part that moves.')).toBeTruthy()
  })

  it('leaves the Select and Text tools, so the next drag draws', async () => {
    localStorage.setItem('paint_belt_v1', JSON.stringify(['text', 'brush']))
    await open()
    const pressed = (name: string) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed')
    fireEvent.click(screen.getByRole('button', { name: 'Text' }))
    fireEvent.click(screen.getByRole('button', { name: '⬚ Select' }))
    expect([pressed('⬚ Select'), pressed('Text'), pressed('Brush')]).toEqual([
      'true',
      'true',
      'false',
    ])
    pick('Sprout Frog')
    expect([pressed('⬚ Select'), pressed('Text'), pressed('Brush')]).toEqual([
      'false',
      'false',
      'true',
    ])
  })
})

describe('picking a prop', () => {
  it('puts one flat picture on the page and opens nothing', async () => {
    const c = await open()
    pick('Crystal Tree')
    await settle()
    expect(strip()).toBeNull()
    expect(onThePage().strokes.length).toBeGreaterThan(3)
    expect(onThePage().layerNames).toEqual([])
    expect(guideIsOpen()).toBe(false)
    expect(roomSays(c)).toBe('“Crystal Tree” is on the page. Draw on it, then ⬇ Keep.')
  })

  it('under the open guide is the body, and is still nothing to lose', async () => {
    window.location.hash = '#paint?make=minion'
    await open()
    pick('Glow Shroom')
    await settle()
    expect(screen.getByText('Add a part that moves.')).toBeTruthy()
    expect(onThePage().layerNames).toEqual(['body'])
    expect(askedOnLeaving()).toBe(false)
    /* one press put it there, so one Undo takes all of it away */
    undo()
    expect(onThePage().strokes).toEqual([])
    expect(onThePage().layerNames).toEqual([])
  })
})

describe('undoing a pick', () => {
  it('gives back the empty page and the starters, and says what it undoes', async () => {
    await open()
    pick('Sprout Frog')
    expect(strip()).toBeNull()
    expect(screen.getByRole('button', { name: '↶ Undo' }).title).toBe(
      'Undo starting from “Sprout Frog” (Ctrl+Z)',
    )
    undo()
    expect(onThePage().strokes).toEqual([])
    expect(strip()).not.toBeNull()
  })

  it('and the room as it was: the layer, the guide, and nothing still said about it', async () => {
    const c = await open()
    pick('Star Sprite')
    await settle()
    expect([activeLayer(c), guideIsOpen()]).toEqual(['head', true])
    undo()
    expect(guideIsOpen()).toBe(false)
    expect(roomSays(c)).toBeUndefined()
    /* ⚠️ the next line went on the starter's layer, over empty ones nobody had made */
    draw(c)
    expect(onThePage().strokes.map((k) => k.l ?? 0)).toEqual([0])
    expect(layerRows(c)).toEqual(['Layer 1'])
  })

  it('and a prop picked next is a prop, not the last minion’s body', async () => {
    const c = await open()
    pick('Star Sprite')
    await settle()
    undo()
    await shieldGone(c)
    pick('Crystal Tree')
    await settle()
    expect(onThePage().strokes.length).toBeGreaterThan(3)
    expect(onThePage().layerNames).toEqual([])
    expect(guideIsOpen()).toBe(false)
    expect(roomSays(c)).toBe('“Crystal Tree” is on the page. Draw on it, then ⬇ Keep.')
  })

  it('a guide that was waiting for a body is waiting for one again', async () => {
    window.location.hash = '#paint?make=minion'
    await open()
    pick('Neon Bot')
    await settle()
    expect(screen.queryByText('1 · Draw the body.')).toBeNull()
    undo()
    expect(screen.getByText('1 · Draw the body.')).toBeTruthy()
  })

  it('never opens a guide that was closed after the pick', async () => {
    window.location.hash = '#paint?make=minion'
    await open()
    pick('Neon Bot')
    await settle()
    fireEvent.click(makeMinion())
    undo()
    expect(guideIsOpen()).toBe(false)
  })

  it('Redo is the pick again: its layer, its guide, and still nothing to lose', async () => {
    const c = await open()
    pick('Star Sprite')
    await settle()
    const doodled = onThePage().strokes
    undo()
    redo()
    await settle()
    expect(onThePage().strokes).toEqual(doodled)
    expect([activeLayer(c), guideIsOpen()]).toEqual(['head', true])
    expect(askedOnLeaving()).toBe(false)
  })

  it('undoing a line drawn on a starter leaves you on the layer you had chosen', async () => {
    /* only the pick moves these; every other step is restored as it always was */
    const c = await open()
    pick('Star Sprite')
    await settle()
    const rows = [...c.querySelectorAll<HTMLElement>('.paint-layer-pick')]
    fireEvent.click(rows.find((r) => r.textContent === 'arm')!)
    draw(c)
    undo()
    redo()
    undo()
    expect(activeLayer(c)).toBe('arm')
    expect(guideIsOpen()).toBe(true)
  })

  it('past a Clear, the minion that was there has its rig back and is still a kept one', async () => {
    const rig = {
      acts: { '1': 'wing' },
      poses: { '0': 'hit' },
      spells: { '1': 'bolt' },
    }
    const mine: Stroke = { t: 'brush', c: '#aa3311', a: 1, w: 0.1, l: 1, p: [0.4, 0.4, 0.6, 0.6] }
    paintSession.keep(
      { strokes: [mine], bg: null, hidden: [], layerNames: ['body', 'cape'], ...rig },
      { saved: true },
    )
    await open()
    expect(askedOnLeaving()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '✕ Clear' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Clear it' })))
    pick('Neon Bot')
    await settle()
    /* nor the name of its first frame, which a pick keeps when the page still has one */
    expect([onThePage().acts, onThePage().poses]).toEqual([undefined, undefined])

    undo()
    expect(onThePage().strokes).toEqual([])
    undo()
    await settle()
    const page = onThePage()
    expect(page.strokes).toEqual([mine])
    expect({ acts: page.acts, poses: page.poses, spells: page.spells }).toEqual(rig)
    expect(askedOnLeaving()).toBe(false)
  })
})

describe('what a pick must not do', () => {
  it('writes to no store: not the gallery, the minions, the maps, or its own key', async () => {
    for (const s of STARTERS) {
      await open()
      pick(s.label)
      await settle()
      /* it landed, or the rest of this is about a press that did nothing */
      expect(onThePage().strokes.length, s.label).toBe(s.art.strokes.length)
      undo()
      cleanup()
    }
    for (const key of ['paint_gallery_v1', 'pets_v1', 'park_maps_v1', STRIP_KEY])
      expect(localStorage.getItem(key), key).toBeNull()
    expect(gallery()).toEqual([])
  })

  it('an untouched one is nothing to lose: no question on leaving, no draft left behind', async () => {
    const c = await open()
    pick('Star Sprite')
    await settle()
    expect(askedOnLeaving()).toBe(false)
    window.dispatchEvent(new Event('pagehide'))
    await settle()
    expect(rows.size).toBe(0)

    /* ⚠️ THE CONTROL, AND THE HALF THAT MATTERS MORE: the first mark on it is somebody's work */
    draw(c)
    await settle()
    expect(askedOnLeaving()).toBe(true)
    window.dispatchEvent(new Event('pagehide'))
    await settle()
    expect(rows.size).toBe(1)
  })

  it('brings nothing over from what the page was before, and leaves its shape alone', async () => {
    /* an emptied page still carrying everything a picture can leave behind it */
    paintSession.keep({
      strokes: [],
      bg: null,
      hidden: [3],
      layerNames: ['cloud', 'sun'],
      name: 'My best one',
      ratio: 1.25,
      hits: { arm: 'slam' },
      acts: { '3': 'body' },
      poses: { '1': 'hit' },
      spells: { '2': 'bolt' },
    })
    await open()
    pick('Neon Bot')
    await settle()
    const page = onThePage()
    /* its head is on layer 3, and would have arrived switched off */
    expect(page.hidden).toEqual([])
    expect(page.layerNames).toEqual(['leg', 'body', 'arm', 'head'])
    expect([page.hits, page.acts, page.poses, page.spells]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    /* the shape is a choice about this page, made before the pick */
    expect(page.ratio).toBe(1.25)
  })

  it('suggests no name at Keep, so a second remix never replaces the first', async () => {
    paintSession.keep({ ...EMPTY, name: 'My best one' })
    await open()
    /** the name the question that is up suggests, and then Cancel. ⚠️ No awaited act: the guide's
        preview is moving, and act waits for a page that has stopped changing */
    const offered = async () => {
      const box = within(screen.getByRole('dialog'))
      const { value } = box.getByLabelText<HTMLInputElement>('Name')
      fireEvent.click(box.getByRole('button', { name: 'Cancel' }))
      await settle()
      return value
    }
    pick('Star Sprite')
    await settle()
    fireEvent.click(screen.getByRole('button', { name: '⬇ Keep' }))
    expect(await offered()).toBe('')
    fireEvent.click(screen.getAllByRole('button', { name: /Save minion/ })[0])
    expect(await offered()).toBe('')
  })
})

/**
 * ⚠️ NOTHING DRAWN IS NOT NOTHING MADE. Each of these was offered the six (Gemini's audit, 28 Dec
 * 2026), and picking one threw away the frames, the holds, the names and the guide layers. Never the
 * paper's colour: that one hides them because choosing it is starting a picture.
 *
 * Every one but the frame Undo emptied ends with the six back, because a strip that never came back
 * would pass the first half.
 */
describe('a page with nothing drawn on it that is not an empty page', () => {
  it('a blank frame of a reel offers none, and the reel is left as it was', async () => {
    const c = await open()
    await press('🎬 Frames')
    /* one frame with nothing on it is still an empty page */
    expect([at(c), !!strip()]).toEqual(['1 / 1', true])
    await press('+ Blank frame')
    expect([at(c), !!strip()]).toEqual(['2 / 2', false])
    /* the first of the two is as blank, and as much a frame of the reel */
    await press('◀')
    expect([at(c), !!strip()]).toEqual(['1 / 2', false])
    await press('🎬 Frames')
    expect(strip()).toBeTruthy()
  })

  it('nor does one that Undo has emptied', async () => {
    const c = await open()
    draw(c)
    await settle()
    await press('🎬 Frames')
    await press('+ Blank frame')
    undo()
    await settle()
    expect(onThePage().strokes).toEqual([])
    expect([at(c), !!strip()]).toEqual(['2 / 2', false])
  })

  it('a paper colour is the start of a picture', async () => {
    paintSession.keep({ ...EMPTY, bg: '#204060' })
    await open()
    expect(strip()).toBeNull()
    await press('Paper')
    await press('None')
    expect(strip()).toBeTruthy()
  })

  it('so is a guide layer with nothing on it yet', async () => {
    await open()
    await press('Guide layer')
    expect(onThePage().guide?.layers).toEqual([0])
    expect(strip()).toBeNull()
    await press('Guide layer')
    expect(strip()).toBeTruthy()
  })

  it('and a first frame that is held, until it is not', async () => {
    await open()
    await press('🎬 Frames')
    await hold('3')
    expect(strip()).toBeNull()
    await hold('1')
    expect(strip()).toBeTruthy()
  })

  it('and one that is named as a pose, until it is not', async () => {
    await open()
    await press('🎬 Frames')
    await nameIt('down')
    expect(onThePage().poses).toEqual({ '0': 'down' })
    expect(strip()).toBeNull()
    await nameIt('')
    expect(strip()).toBeTruthy()
  })

  it('and a later frame Clear has left you on, until you go back to the first', async () => {
    const line = (f: number): Stroke => ({
      t: 'brush',
      c: '#aa3311',
      a: 1,
      w: 0.1,
      f,
      p: [0, 0, 1, 1],
    })
    paintSession.keep({ ...EMPTY, strokes: [line(0), line(1), line(2)] })
    const c = await open()
    await press('🎬 Frames')
    await press('▶')
    await press('▶')
    fireEvent.click(screen.getByRole('button', { name: '✕ Clear' }))
    await press('Clear it')
    expect([at(c), !!strip()]).toEqual(['3 / 3', false])
    await press('◀')
    await press('◀')
    expect([at(c), !!strip()]).toEqual(['1 / 1', true])
  })
})

/**
 * ⚠️ A HOLD AND A NAME ARE ONLY ON THE SCREEN WITH FRAMES OPEN. With it closed a hold hid the six
 * and there was nothing to say why, so they are offered there, and the pick is what keeps both.
 */
describe('a first frame that was held or named, with Frames closed', () => {
  const both = async (c: HTMLElement) => {
    await press('🎬 Frames')
    await hold('3')
    await nameIt('down')
    expect([at(c), !!strip()]).toEqual(['1 / 1', false])
  }
  const given = () => [onThePage().holds, onThePage().poses]
  /** what the frame bar says about frame 1, which is where somebody would look for either */
  const shown = () => [
    screen.getByRole<HTMLSelectElement>('combobox', { name: 'How long frame 1 stays up' }).value,
    screen.getByLabelText<HTMLSelectElement>('frame 1 is').value,
  ]

  it.each(['Crystal Tree', 'Star Sprite'])('%s is offered, and lands on it', async (label) => {
    const c = await open()
    await both(c)
    await press('🎬 Frames')
    expect(strip()).toBeTruthy()

    pick(label)
    await settle()
    const doodled = onThePage().strokes
    expect(doodled.length).toBeGreaterThan(3)
    expect(given()).toEqual([{ '0': 3 }, { '0': 'down' }])
    /* and it is still nobody's unsaved work */
    expect(askedOnLeaving()).toBe(false)

    undo()
    await settle()
    expect([onThePage().strokes, ...given()]).toEqual([[], { '0': 3 }, { '0': 'down' }])
    redo()
    await settle()
    expect([onThePage().strokes, ...given()]).toEqual([doodled, { '0': 3 }, { '0': 'down' }])

    await press('🎬 Frames')
    expect([at(c), ...shown()]).toEqual(['1 / 1', '3', 'down'])
  })

  it('Make a minion closes Frames, and the six are there to pick from', async () => {
    const c = await open()
    await both(c)
    await press('🐾 Make a minion')
    expect(at(c)).toBeUndefined()
    pick('Star Sprite')
    await settle()
    expect(guideIsOpen()).toBe(true)
    expect(given()).toEqual([{ '0': 3 }, { '0': 'down' }])
  })

  /* the guide draws one picture, so a minion picked with Frames open puts Frames away */
  it('and so does picking a minion with Frames open', async () => {
    const c = await open()
    await press('🎬 Frames')
    expect([at(c), !!strip()]).toEqual(['1 / 1', true])
    pick('Star Sprite')
    await settle()
    expect([at(c), guideIsOpen()]).toEqual([undefined, true])
  })

  it('what a frame that has gone left behind is dropped, and Undo gives back every one', async () => {
    const holds = { '0': 3, '1': 5 }
    const poses = { '0': 'down', '2': 'hurt' }
    paintSession.keep({ ...EMPTY, holds, poses })
    await open()
    pick('Crystal Tree')
    await settle()
    expect(given()).toEqual([{ '0': 3 }, { '0': 'down' }])
    undo()
    await settle()
    expect(given()).toEqual([holds, poses])
    redo()
    await settle()
    expect(given()).toEqual([{ '0': 3 }, { '0': 'down' }])
  })
})

describe('hiding the strip', () => {
  it('is remembered, and one small button brings it back', async () => {
    await open()
    /* ⚠️ arriving writes nothing: only a press says anything about somebody */
    expect(localStorage.getItem(STRIP_KEY)).toBeNull()
    fireEvent.click(within(strip()!).getByRole('button', { name: 'Hide' }))
    expect(strip()).toBeNull()
    expect(localStorage.getItem(STRIP_KEY)).toBe('shut')
    const back = screen.getByRole('button', { name: 'Starters' })
    expect(back.getAttribute('aria-expanded')).toBe('false')
    /* the button that was pressed is gone, so the keyboard goes to the one that took its place */
    expect(document.activeElement).toBe(back)

    cleanup()
    await open()
    expect(strip()).toBeNull()
    const again = screen.getByRole('button', { name: 'Starters' })
    /* but a visit that opens shut does not take the keyboard off anything */
    expect(document.activeElement).not.toBe(again)
    fireEvent.click(again)
    expect(strip()).not.toBeNull()
    expect(localStorage.getItem(STRIP_KEY)).toBe('open')
    expect(document.activeElement).toBe(within(strip()!).getByRole('button', { name: 'Hide' }))
  })

  it('a double tap on Starters opens it and picks nothing', async () => {
    /* ⚠️ on a phone the first doodle opens under the finger that pressed the button */
    localStorage.setItem(STRIP_KEY, 'shut')
    const c = await open()
    fireEvent.click(screen.getByRole('button', { name: 'Starters' }))
    pick('Star Sprite')
    expect(onThePage().strokes).toEqual([])
    expect(strip()).not.toBeNull()
    /* the control: the same press, once the double tap is over */
    await shieldGone(c)
    pick('Star Sprite')
    expect(onThePage().strokes.length).toBeGreaterThan(3)
  })
})

describe('picking one from the keyboard', () => {
  it('the focus goes to the paper with the doodle, not to the top of the page', async () => {
    for (const label of ['Star Sprite', 'Crystal Tree']) {
      const c = await open()
      const board = c.querySelector<HTMLElement>('.paint-board')!
      doodle(label).focus()
      pick(label)
      expect(document.activeElement, label).toBe(board)
      /* and it is only lent: afterwards a press on the paper takes the focus off nothing */
      act(() => makeMinion().focus())
      expect(board.hasAttribute('tabindex'), label).toBe(false)
      cleanup()
      paintSession.keep({ ...EMPTY })
    }
  })

  it('leaves the focus alone when it was somewhere else', async () => {
    await open()
    makeMinion().focus()
    pick('Star Sprite')
    expect(document.activeElement).toBe(makeMinion())
  })
})

describe('staying out of the way of a stroke', () => {
  it('goes while the paper is pressed, and comes back if the press left nothing', async () => {
    const c = await open()
    /* the right button moves the paper about and draws nothing */
    fireEvent.pointerDown(paper(c), { pointerId: 1, isPrimary: true, button: 2 })
    expect(strip()).toBeNull()
    fireEvent.pointerUp(window, { pointerId: 1 })
    expect(strip()).not.toBeNull()
  })

  it('a stroke takes it away for good', async () => {
    const c = await open()
    draw(c)
    expect(onThePage().strokes).toHaveLength(1)
    expect(strip()).toBeNull()
  })

  it('pressing a doodle’s own picture is not pressing the paper', async () => {
    await open()
    /* ⚠️ the picture is a canvas inside the board too, so "a canvas was pressed" took the button
       away between the press and the click */
    const picture = doodle('Glow Shroom').querySelector('canvas')!
    fireEvent.pointerDown(picture, { pointerId: 1, isPrimary: true, button: 0 })
    expect(strip()).not.toBeNull()
  })

  it('covers the paper for half a second after a pick, so a double-click is one pick', async () => {
    const full = vi.fn(() => Promise.resolve())
    const c = await open()
    c.querySelector<HTMLElement>('.paint-wrap')!.requestFullscreen = full
    vi.useFakeTimers()
    pick('Park Lantern')
    const placed = onThePage().strokes.length
    const shield = c.querySelector<HTMLElement>('.paint-starters-shield')!
    expect(shield).not.toBeNull()
    /* the second press of a double-click lands on whatever is there now */
    fireEvent.pointerDown(shield, { pointerId: 1, isPrimary: true, button: 0 })
    fireEvent.pointerUp(shield, { pointerId: 1, isPrimary: true, button: 0 })
    fireEvent.doubleClick(shield)
    expect(onThePage().strokes).toHaveLength(placed)
    expect(full).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(499))
    expect(c.querySelector('.paint-starters-shield')).not.toBeNull()
    act(() => vi.advanceTimersByTime(1))
    expect(c.querySelector('.paint-starters-shield')).toBeNull()
    /* the control: the paper itself still goes fullscreen when it is double-clicked */
    fireEvent.doubleClick(paper(c))
    expect(full).toHaveBeenCalledTimes(1)
  })
})
