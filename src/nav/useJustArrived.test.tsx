// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Section } from './places'
import { useJustArrived } from './useJustArrived'

/**
 * Whether a page may load itself again rests on this: it is only ever yes when there is nothing
 * on the page that somebody did.
 */

let clock = 0
beforeEach(() => {
  clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** a page open on `room`; `after` moves the clock on */
function visit(room: Section) {
  const hook = renderHook(({ r }) => useJustArrived(r), { initialProps: { r: room } })
  const at = (type: string, from: EventTarget = document.body) =>
    from.dispatchEvent(new Event(type, { bubbles: true }))
  return {
    after: (ms: number) => void (clock += ms),
    /** a tap or a click: the finger goes down, and comes up in the same place */
    press: () => {
      at('pointerdown')
      at('pointerup')
      at('click')
    },
    /** the same through a screen reader in Firefox, which sends no pointer with it */
    byName: () => at('click'),
    /** a finger that scrolls: the browser takes the pointer over, and there is no `pointerup` */
    scroll: () => {
      at('pointerdown')
      at('pointercancel')
    },
    key: () => at('keydown'),
    at,
    /** the address changes, and with it the room */
    open: (r: Section) => hook.rerender({ r }),
    get arrived() {
      return hook.result.current()
    },
  }
}

describe('has anybody done anything here but open this room?', () => {
  it('no, on a page opened straight at it, however long it takes to come', () => {
    const v = visit('paint')
    expect(v.arrived).toBe(true)
    v.after(60_000)
    expect(v.arrived).toBe(true)
  })

  it('no, when the room was put on screen by the site: a member’s first page is their Feed', () => {
    const v = visit('home')
    v.after(900)
    v.open('feed')
    v.after(2000)
    expect(v.arrived).toBe(true)
  })

  it('no, when somebody read the front page, scrolling with a finger, and pressed one door', () => {
    const v = visit('home')
    for (let i = 0; i < 5; i++) {
      v.after(3000)
      v.scroll()
    }
    v.after(4000)
    v.press()
    v.after(120)
    v.open('lab')
    v.after(2500)
    expect(v.arrived).toBe(true)
  })

  it('no, when the door was in a menu: one press for the menu and one for the room', () => {
    const v = visit('home')
    v.after(8000)
    v.press()
    v.after(2500)
    v.press()
    v.after(120)
    v.open('lab')
    v.after(2500)
    expect(v.arrived).toBe(true)
  })

  it('yes, once anything on the front page was played with first', () => {
    const v = visit('home')
    v.after(3000)
    v.press()
    v.after(9000)
    v.press()
    v.after(120)
    v.open('lab')
    expect(v.arrived).toBe(false)
  })

  it('yes, once a key was typed anywhere', () => {
    const v = visit('home')
    v.after(3000)
    v.key()
    v.after(9000)
    v.press()
    v.after(100)
    v.open('lab')
    expect(v.arrived).toBe(false)
  })

  it('yes, once anything was put into a field, however quickly they moved on', () => {
    /* the bug report box stays open from one room to the next, and nothing else keeps what is in
       it. Typed, pasted or spoken, it is an `input`. */
    const v = visit('home')
    const box = document.body.appendChild(document.createElement('textarea'))
    v.after(3000)
    v.press()
    v.after(300)
    v.at('input', box)
    v.after(300)
    v.press()
    v.after(100)
    v.open('lab')
    v.after(2000)
    expect(v.arrived).toBe(false)
    box.remove()
  })

  it('yes, in the second room of a visit, however quickly it was reached', () => {
    const v = visit('paint')
    v.after(3000)
    v.press()
    v.after(100)
    v.open('ratings')
    expect(v.arrived).toBe(false)
    /* and by way of the front page, which is not a room anybody leaves things in */
    const w = visit('home')
    w.after(3000)
    w.press()
    w.after(100)
    w.open('paint')
    expect(w.arrived).toBe(true)
    w.after(1000)
    w.press()
    w.after(100)
    w.open('home')
    w.after(1000)
    w.press()
    w.after(100)
    w.open('ratings')
    expect(w.arrived).toBe(false)
  })

  it('yes, when something was pressed while the room was on its way', () => {
    const v = visit('paint')
    v.after(800)
    v.press()
    v.after(800)
    expect(v.arrived).toBe(false)
    const typed = visit('paint')
    typed.after(800)
    typed.key()
    typed.after(800)
    expect(typed.arrived).toBe(false)
  })

  it('counts a press made through a screen reader, which can come as a bare click', () => {
    /* the door itself, first: still only arriving */
    const v = visit('home')
    v.after(8000)
    v.byName()
    v.after(5)
    v.open('instrument')
    v.after(2000)
    expect(v.arrived).toBe(true)
    /* and then a loop set going in the room */
    v.byName()
    v.after(7000)
    expect(v.arrived).toBe(false)
    /* and something on the front page, well before the door */
    const w = visit('home')
    w.after(3000)
    w.byName()
    w.after(9000)
    w.byName()
    w.after(5)
    w.open('lab')
    expect(w.arrived).toBe(false)
  })

  it('hears a press that whatever was pressed keeps to itself', () => {
    const v = visit('paint')
    const greedy = document.body.appendChild(document.createElement('button'))
    greedy.addEventListener('pointerup', (e) => e.stopPropagation())
    v.after(500)
    v.at('pointerup', greedy)
    v.after(500)
    expect(v.arrived).toBe(false)
    greedy.remove()
  })
})
