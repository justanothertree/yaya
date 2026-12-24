// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLICK_WAIT, useAfterPress } from './useAfterPress'

/**
 * useAfterPress, mounted: `later(fn)` runs now, or once every press under way has ended with its
 * click, with everything else asked for meanwhile, in the order asked. ChatHud.test.tsx has what
 * that means for the chat; this has the edges of a press itself —
 * the click that comes after `pointerup`, a press cancelled, a press that never clicks, two fingers,
 * a `pointerup` that never arrived, and the window losing focus.
 *
 * ⚠️ EVENTS GO WHERE A BROWSER SENDS THEM: dispatched from an element in the page and bubbling to
 * the window, whose capture listeners are the hook's (CLAUDE.md §2: never dispatched ON the window,
 * whose own listeners then fire in the order they were added).
 */

let el: HTMLButtonElement
beforeEach(() => {
  vi.useFakeTimers()
  el = document.body.appendChild(document.createElement('button'))
})
afterEach(() => {
  cleanup()
  el.remove()
  vi.useRealTimers()
})

const ptr = (type: string, pointerId = 1, isPrimary = pointerId === 1) =>
  act(() => {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, isPrimary }))
  })
const click = () => act(() => el.click())
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

function mount() {
  const fn = vi.fn()
  const { result, unmount } = renderHook(() => useAfterPress())
  return { fn, later: (f: () => void = fn) => act(() => result.current(f)), unmount }
}

describe('useAfterPress', () => {
  it('runs at once when nothing is pressed', () => {
    const h = mount()
    h.later()
    expect(h.fn).toHaveBeenCalledTimes(1)
  })

  it('waits through a press and its click, then runs what was asked for, once', () => {
    const h = mount()
    const between = vi.fn()
    ptr('pointerdown')
    h.later()
    ptr('pointerup')
    expect(h.fn).not.toHaveBeenCalled()
    // asked for between the let-go and the click, it still waits: the click is not hit-tested yet
    h.later(between)
    expect(between).not.toHaveBeenCalled()
    click()
    expect(h.fn).not.toHaveBeenCalled()
    wait(0)
    expect(h.fn).toHaveBeenCalledTimes(1)
    expect(between).toHaveBeenCalledTimes(1)
  })

  it('everything asked for runs, once each and in the order asked, so the last word wins', () => {
    // ChatHud's three: a wake and a sleep, whose order decides whether the panel ends up live, and
    // the end of a rest, which is about something else and must not be dropped for either (the
    // recheck of 10 Dec: a sleep asked for after it took its place, and the box stayed at rest)
    const h = mount()
    const did: string[] = []
    ptr('pointerdown')
    h.later(() => did.push('end the rest'))
    h.later(() => did.push('wake'))
    h.later(() => did.push('sleep'))
    ptr('pointerup')
    click()
    expect(did).toEqual([])
    wait(0)
    expect(did).toEqual(['end the rest', 'wake', 'sleep'])
    // and once each: the next press finds nothing left over
    ptr('pointerdown')
    ptr('pointerup')
    click()
    wait(0)
    expect(did).toHaveLength(3)
  })

  it('a press cancelled ends at once: no click follows a cancel', () => {
    const h = mount()
    ptr('pointerdown')
    h.later()
    ptr('pointercancel')
    expect(h.fn).toHaveBeenCalledTimes(1)
  })

  it('a press with no click ends CLICK_WAIT after it let go, and not before', () => {
    const h = mount()
    ptr('pointerdown')
    h.later()
    ptr('pointerup')
    wait(CLICK_WAIT - 1)
    expect(h.fn).not.toHaveBeenCalled()
    wait(1)
    expect(h.fn).toHaveBeenCalledTimes(1)
  })

  it('waits for the click past the 300 ms a browser may hold a tap back for a double tap', () => {
    expect(CLICK_WAIT).toBeGreaterThan(300)
  })

  it('two fingers: it waits for the last to let go', () => {
    const h = mount()
    ptr('pointerdown', 1)
    ptr('pointerdown', 2)
    h.later()
    ptr('pointerup', 1)
    wait(CLICK_WAIT * 2)
    expect(h.fn).not.toHaveBeenCalled()
    ptr('pointerup', 2)
    click()
    wait(0)
    expect(h.fn).toHaveBeenCalledTimes(1)
  })

  it('a let-go never seen cannot hold it for good: the next first press starts afresh', () => {
    const h = mount()
    // a touch's id is new on every touch, so a lost pointerup leaves an id nothing will remove
    ptr('pointerdown', 5, true)
    h.later()
    ptr('pointerdown', 6, true)
    ptr('pointerup', 6, true)
    click()
    wait(0)
    expect(h.fn).toHaveBeenCalledTimes(1)
  })

  it('the window losing focus mid-press ends the press', () => {
    const h = mount()
    ptr('pointerdown')
    h.later()
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(h.fn).toHaveBeenCalledTimes(1)
  })

  it('a click with no press under way (Enter on a button) changes nothing', () => {
    const h = mount()
    click()
    h.later()
    expect(h.fn).toHaveBeenCalledTimes(1)
  })

  it('unmounted, it lets go of the window and drops what was waiting', () => {
    const h = mount()
    ptr('pointerdown')
    h.later()
    h.unmount()
    ptr('pointerup')
    click()
    wait(CLICK_WAIT)
    expect(h.fn).not.toHaveBeenCalled()
  })
})
