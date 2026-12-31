// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc, Piece } from './mapDoc'

/**
 * The map maker's five tabs, and what the field shows in each.
 *
 * All from the live playtest on build 177d306 (22 Dec 2026):
 *
 * - "🧷 Stamp things" stayed pressed beside No-walk zones, Doors and Where you start, so three of
 *   the five modes showed two pressed tabs.
 * - The red no-walk zones were on the field only while they were being painted, so a door or the
 *   place you start could be put inside one without anybody seeing it.
 * - A placed door's name was a 10px pill and the start had no words at all: four green dots.
 * - The count read "3 thing s" to anything that walks text nodes.
 *
 * ⚠️ happy-dom does no layout and returns a zero-size rectangle, so a press on the field lands
 * nowhere and nothing is painted. Doors, the zone, the start and the pieces are seeded through a
 * kept map, the way MapMaker.account.test.tsx seeds its board; what is asked here is what is ON
 * the page and what it says. Which of them is drawn over which is the stylesheet's, and is asked
 * of the stylesheet in scripts/map-maker-css.test.mjs.
 *
 * The one exception is marked where it is: whether the zone's red is PAINTED after a change of
 * tab cannot be asked of an element that is merely there, so that test lends the zone's canvas a
 * size and a context for as long as it runs.
 */

/* signed out: the maker asks on mount whether anybody is signed in, and nothing here is about
   the account */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null, status: 200 }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

/* the draft store, in memory, as MapMaker.account.test.tsx has it */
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

/** the maker, with this kept map opened onto its board */
async function onBoard(doc: MapDoc) {
  const { saveMap } = await import('./maps')
  saveMap(doc)
  const { MapMaker } = await import('./MapMaker')
  const view = render(<MapMaker />)
  await settle()
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`🗺 ${doc.name}`) }))
  await settle()
  return view.container
}

/** a zone with something painted in it, packed the way a kept map carries one */
async function aZone() {
  const { blankZone, brushZone, packZone } = await import('./zone')
  const cells = blankZone()
  brushZone(cells, 0.5, 0.5, 0.08, true)
  return packZone(cells)
}

const TABS = [
  '🧷 Stamp things',
  '🖌 Draw the ground',
  '🚧 No-walk zones',
  '🚪 Doors',
  '◎ Where you start',
] as const
const tabs = () => screen.getByRole('group', { name: 'What you are doing' })
const tab = (name: string) => within(tabs()).getByRole('button', { name })
const go = (name: string) => fireEvent.click(tab(name))

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  draftRows.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('the five tabs', () => {
  /* ⚠️ ARRIVED AT FROM ANOTHER TAB, never from the page as it opens: Stamp is where the maker
     starts, so asking it first would pass on a button that is simply always pressed. */
  it.each(TABS)('%s is the one pressed tab after it is pressed', async (name) => {
    await onBoard(map())
    go(TABS[(TABS.indexOf(name) + 1) % TABS.length])
    go(name)

    const all = within(tabs()).getAllByRole('button')
    expect(all.map((b) => b.textContent)).toEqual([...TABS])
    /* said to a screen reader ... */
    expect(all.filter((b) => b.getAttribute('aria-pressed') === 'true')).toEqual([tab(name)])
    /* ... and drawn for the eye, which the shared button look takes from either */
    expect(all.filter((b) => b.classList.contains('is-on'))).toEqual([tab(name)])
  })
})

describe('the no-walk zone on the field', () => {
  const zone = (c: Element) => c.querySelector('.map-fence')

  it('is shown while it is painted, and while a door or the start is placed', async () => {
    const c = await onBoard(map({ block: await aZone() }))
    const shown: Record<string, boolean> = {}
    for (const name of TABS) {
      go(name)
      shown[name] = zone(c) !== null
    }
    expect(shown).toEqual({
      /* a red film over the map is not what you want while placing a tree, or drawing under one */
      '🧷 Stamp things': false,
      '🖌 Draw the ground': false,
      '🚧 No-walk zones': true,
      '🚪 Doors': true,
      '◎ Where you start': true,
    })
  })

  /* ⚠️ what `is-under` MEANS is the stylesheet's (scripts/map-maker-css.test.mjs): this is that
     the maker asks for it in the two modes where a sign has to stay readable, and not in the one
     where the zone is the thing being looked at */
  it('goes under the signs where something is being placed, and stays on top where it is painted', async () => {
    const c = await onBoard(map({ block: await aZone() }))
    const under: Record<string, boolean | undefined> = {}
    for (const name of TABS.slice(2)) {
      go(name)
      under[name] = zone(c)?.classList.contains('is-under')
    }
    expect(under).toEqual({
      '🚧 No-walk zones': false,
      '🚪 Doors': true,
      '◎ Where you start': true,
    })
  })

  /**
   * ⚠️ ON THE PAGE IS NOT THE SAME AS PAINTED, and the first test here only asks the first. The
   * zone's canvas is not in the DOM in Stamp or Draw, so arriving at Doors mounts a BLANK one, and
   * the red is on it only if the effect that paints it runs again for the new mode. happy-dom
   * gives a canvas no size and no context, so that effect returns before it draws — a canvas
   * nothing ever painted passed as "shown".
   *
   * So here the zone's canvas (and only it) is given a size and a context that remembers the last
   * picture put on it. The zone was brushed at the middle of the map: red there, none in a corner.
   */
  it.each(TABS.slice(2))('is painted on arriving at %s from Stamp', async (name) => {
    type Picture = { data: Uint8ClampedArray }
    const put = new Map<HTMLCanvasElement, Picture>()
    const isZone = (el: Element) => el.classList.contains('map-fence')
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const [width, height] = isZone(this) ? [320, 200] : [0, 0]
      return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height } as DOMRect
    })
    /* typed as the method itself: getContext is overloaded by what is asked for, and a spy takes
       its type from the last overload, which is WebGPU's and not the one a 2d canvas answers */
    const context = function (this: HTMLCanvasElement) {
      if (!isZone(this)) return null
      return {
        clearRect: () => {},
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: (img: Picture) => put.set(this, img),
      }
    } as unknown as HTMLCanvasElement['getContext']
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(context)

    const c = await onBoard(map({ block: await aZone() }))
    expect(zone(c)).toBeNull()
    go(name)

    const { ZONE } = await import('./zone')
    const img = put.get(zone(c) as HTMLCanvasElement)
    const inked = (x: number, y: number) => (img?.data[(y * ZONE.w + x) * 4 + 3] ?? 0) > 0
    expect([inked(ZONE.w >> 1, ZONE.h >> 1), inked(0, 0)]).toEqual([true, false])
  })
})

/**
 * ⚠️ THE COLOURS STEP ASIDE FOR RUB OUT AND THEIR ROW DOES NOT LEAVE. From 700px up it is above the
 * map, so taking it out moved the map under the pointer at the press. What the class does is the
 * stylesheet's (scripts/map-maker-css.test.mjs).
 */
describe('the colours while Rub out is held', () => {
  it('stay on the page, idle, and come back with the next brush', async () => {
    await onBoard(map())
    go('🖌 Draw the ground')
    const row = screen.getByRole('group', { name: 'What colour' })
    const pick = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    expect(row.classList.contains('is-idle')).toBe(false)
    pick('Rub out')
    expect(row.isConnected).toBe(true)
    expect(row.classList.contains('is-idle')).toBe(true)
    pick('Marker')
    expect(row.classList.contains('is-idle')).toBe(false)
  })
})

/**
 * ⚠️ IT IS ON THE PAGE BEFORE IT HAS ANYTHING TO SAY, and it used to be put in and taken out with
 * each message. On a phone the tool rows and the bar are under it, so a line that came and went
 * moved whatever had just been pressed; the stylesheet keeps one line of room for it there
 * (scripts/map-maker-css.test.mjs), which only works for an element that is always there.
 */
describe('the line that says what a press did', () => {
  it('is there and empty at first, and is the same line once something is said', async () => {
    const { saveMap } = await import('./maps')
    saveMap(map())
    const { MapMaker } = await import('./MapMaker')
    render(<MapMaker />)
    await settle()

    const line = screen.getByRole('status')
    expect(line.textContent).toBe('')

    fireEvent.click(screen.getByRole('button', { name: /🗺 Here/ }))
    await settle()
    expect(screen.getByRole('status')).toBe(line)
    expect(line.textContent).toBe('Working on "Here".')
  })
})

describe('what is on the field says what it is', () => {
  it('a door is signed with a door and the map it leads to', async () => {
    const c = await onBoard(
      map({
        doors: [
          { at: { x: 0.3, y: 0.4 }, wide: 0.055, to: 'Cellar' },
          { at: { x: 0.7, y: 0.6 }, wide: 0.055, to: 'The long way round the lake' },
        ],
      }),
    )
    expect([...c.querySelectorAll('.map-door')].map((d) => d.textContent)).toEqual([
      '🚪 Cellar',
      '🚪 The long way round the lake',
    ])
  })

  it('and the place you start says Start', async () => {
    const c = await onBoard(map({ spawn: { x: 0.25, y: 0.75 } }))
    expect(c.querySelector('.map-spawn')?.textContent).toBe('Start')
    expect(within(c.querySelector('.map-field') as HTMLElement).getByText('Start')).toBeTruthy()
  })

  it('a map with no start has no Start on it', async () => {
    const c = await onBoard(map())
    expect(within(c.querySelector('.map-field') as HTMLElement).queryByText('Start')).toBeNull()
  })
})

describe('the count in the bar', () => {
  /* ⚠️ ASKED OF ONE TEXT NODE. `textContent` and getByText both join neighbouring nodes, so
     "3", " thing", "s" reads "3 things" to them and passes either way — the dump that printed
     "3 thing s" walks the nodes, and so does this. */
  const nodes = (c: Element) =>
    [...c.querySelector('.map-bar .map-count')!.childNodes].map((n) => n.nodeValue)

  it('is one piece of text for several things', async () => {
    const c = await onBoard(map({ pieces: [piece(0.2), piece(0.5), piece(0.8)] }))
    expect(nodes(c)).toContain('3 things')
  })

  it('and for one', async () => {
    const c = await onBoard(map())
    expect(nodes(c)).toContain('1 thing')
  })
})
