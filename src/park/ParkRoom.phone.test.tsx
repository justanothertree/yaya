// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'

/**
 * What the park puts on a phone, as markup: the pad inside the stage, the keys and their words,
 * and the button over the corner map.
 *
 * ⚠️ HALF OF EACH CLAIM, AND WHICH HALF. happy-dom lays nothing out and applies no stylesheet,
 * so where a key sits and how big it is are scripts/park-phone-css.test.mjs's, and the Browser
 * pane's after that. What is asked here is what that stylesheet is written AGAINST: the order
 * the arrows come in, the class each action key carries, and that the map's button is a sibling
 * of the map rather than a wrapper round it. Either file alone would stay green with the cross
 * drawn sideways.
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
const meadow: MapDoc = {
  v: 1,
  name: 'Meadow',
  palette: [art('rock')],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })
const frame = (ms = 16) =>
  act(async () => {
    clock += ms
    const run = frames
    frames = []
    for (const cb of run) cb(clock)
  })

async function mount() {
  const { saveMap } = await import('./maps')
  saveMap(meadow)
  const { ParkRoom } = await import('./ParkRoom')
  render(<ParkRoom pets={[{ name: 'Pebble', art: art('Pebble') }]} myName="me" authed />)
  await settle()
  fireEvent.change(screen.getByLabelText('Which park'), { target: { value: 'Meadow' } })
  await settle()
}
async function walk() {
  await mount()
  fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
  await settle()
  await frame()
}

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]

let scrolled: { el: Element; how: unknown }[] = []

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  frames = []
  clock = 1000
  scrolled = []
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  Element.prototype.scrollIntoView = function (this: Element, how?: unknown) {
    scrolled.push({ el: this, how })
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.head.querySelectorAll('style[data-test]').forEach((s) => s.remove())
  document.body.replaceChildren()
})

describe('the walking pad', () => {
  /**
   * ⚠️ FULLSCREEN IS THE STAGE. The pad used to be the stage's next sibling, so the one mode
   * built for playing left it behind and a phone in fullscreen had nothing to play with.
   */
  it('is inside the stage, after the field, and only while you walk', async () => {
    await mount()
    expect($('.park-pad')).toBeNull()
    expect($('.park')!.classList.contains('is-walking')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
    await settle()
    const stage = $('.park-stage')!
    const pad = $('.park-pad')!
    expect(pad.parentElement).toBe(stage)
    expect([...stage.children].indexOf(pad)).toBeGreaterThan(
      [...stage.children].indexOf($('.park-field')!),
    )
    /* the class the phone's edge-to-edge stage and the hidden line of words both hang on */
    expect($('.park')!.classList.contains('is-walking')).toBe(true)
  })

  /* the stylesheet's cross is nth-child(1..4) against exactly this order */
  it('has its arrows in the order left, up, down, right', async () => {
    await walk()
    expect($$('.park-pad-walk > button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Walk left',
      'Walk up',
      'Walk down',
      'Walk right',
    ])
  })

  /**
   * ⚠️ ✦ ✸ ↻ 🛡 ⤒ ARE FIVE MARKS NOBODY HAS BEEN TAUGHT. The word is for eyes; the name a screen
   * reader says is the label, which was already there and says more ("Guard — hold it").
   */
  it('names each of the five things you do, in a word, on the key', async () => {
    await walk()
    const keys = $$('.park-pad-do > button')
    expect(keys.map((b) => b.className.replace('pet-play-key ', ''))).toEqual([
      'is-quick',
      'is-heavy',
      'is-roll',
      'is-guard',
      'is-jump',
    ])
    expect(keys.map((b) => b.querySelector('.park-key-word')?.textContent)).toEqual([
      'Swing',
      'Heavy',
      'Roll',
      'Guard',
      'Jump',
    ])
    expect(keys.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Quick swing',
      'Heavy swing',
      'Roll',
      'Guard — hold it',
      'Jump',
    ])
    /* mark and word are both for eyes: read out as well they would say everything twice */
    for (const b of keys)
      for (const part of b.children) expect(part.getAttribute('aria-hidden')).toBe('true')
  })

  /**
   * ⚠️ WALK USED TO LEAVE THE PAD UNDER THE NAV. At 360x800 the bar above the field is 200px
   * of buttons, so the field and pad together ended at y740 with the nav at 734.
   */
  it('is brought up into view when you walk in', async () => {
    await walk()
    const mine = scrolled.filter((s) => s.el === $('.park-pad'))
    expect(mine.length).toBeGreaterThan(0)
    expect(mine[0].how).toEqual({ block: 'end' })
  })

  /* a desk has no pad (the stylesheet hides it for a mouse), and a page that jumped to the
     bottom of the field on Walk would be a page that moved for nothing */
  it('and the page is left where it is when there is no pad to see', async () => {
    const hide = document.createElement('style')
    hide.dataset.test = ''
    hide.textContent = '.park-pad { display: none; }'
    document.head.appendChild(hide)
    await walk()
    expect(getComputedStyle($('.park-pad')!).display).toBe('none')
    expect(scrolled).toEqual([])
  })
})

describe('the button over the corner map', () => {
  const tap = () => $<HTMLButtonElement>('.park-map-tap')!

  it('is not there until you walk', async () => {
    await mount()
    expect($('.park-map-tap')).toBeNull()
  })

  it('makes the map big, and small again, and says which it will do', async () => {
    await walk()
    const map = $('.park-map')!
    expect(map.classList.contains('is-big')).toBe(false)
    expect(tap().getAttribute('aria-pressed')).toBe('false')
    expect(tap().getAttribute('aria-label')).toBe('Make the map bigger')

    fireEvent.click(tap())
    expect($('.park-map')!.classList.contains('is-big')).toBe(true)
    expect(tap().getAttribute('aria-pressed')).toBe('true')
    expect(tap().getAttribute('aria-label')).toBe('Make the map small')

    fireEvent.click(tap())
    expect($('.park-map')!.classList.contains('is-big')).toBe(false)
    expect(tap().getAttribute('aria-pressed')).toBe('false')
  })

  /* `.park-map.is-big + .park-map-tap` is how the button grows with it: a sibling, straight
     after. Wrapped round the map instead, the picture a screen reader is spared would be the
     inside of a button */
  it('comes straight after the map, as its sibling, and is a real button', async () => {
    await walk()
    expect($('.park-map')!.nextElementSibling).toBe(tap())
    expect(tap().type).toBe('button')
    expect(tap().closest('.park-field')).not.toBeNull()
  })

  /**
   * ⚠️ THE FIELD UNDER IT THROWS ON A MOUSE BUTTON. A press on the map that reached the field
   * would throw slot one at the corner of the map, which is the same fault the chips had.
   */
  it('does not throw anything when it is pressed', async () => {
    await walk()
    const out = () => $$('.park-belt-one').filter((c) => c.classList.contains('is-out')).length
    /* the control: the same press on the grass does throw, or the line after proves nothing */
    const field = $('.park-field')!
    const box = { left: 0, top: 0, x: 0, y: 0, right: 960, bottom: 600, width: 960, height: 600 }
    field.getBoundingClientRect = () => box as DOMRect
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
    const press = { pointerType: 'mouse', pointerId: 1, button: 0, clientX: 900, clientY: 40 }
    fireEvent.pointerDown(tap(), press)
    fireEvent.pointerUp(tap(), press)
    await frame()
    await frame()
    expect(out()).toBe(0)

    fireEvent.pointerDown($('.park-ground')!, press)
    fireEvent.pointerUp($('.park-ground')!, press)
    await frame()
    await frame()
    expect(out()).toBe(1)
  })

  it('leaves you on the map, where the other tests read you from', async () => {
    await walk()
    fireEvent.click(tap())
    await frame()
    const dot = $('.park-map-dot.is-me')!
    expect(dot.closest('.park-map')!.classList.contains('is-big')).toBe(true)
    expect(Number.isNaN(parseFloat(dot.style.left))).toBe(false)
  })
})
