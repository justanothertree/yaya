// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatHud } from './ChatHud'

/**
 * The floating match chat, mounted: when it is awake (`is-live`), when it has been put to rest by
 * a line you sent (`is-resting`), and when a change to either waits for a press to end. lab.css
 * turns those classes into what takes the pointer, and docs/2026-12-04-lab-chat-taps-through.md
 * has that measured in a browser; this file pins the half that is React's.
 *
 * ⚠️ WIDE, AS IN THE CORNER. happy-dom's window is 1024 px, so `(min-width: 700px)` matches and
 * the panel is portalled and floating — the case every rule here is about. The first test says so
 * rather than assuming it.
 *
 * ⚠️ PRESSES ARE DISPATCHED THE WAY A BROWSER ORDERS THEM, from the element pressed, pointerId 1
 * (CLAUDE.md §2). On touch the click comes after `touchend` and is hit-tested then, which is the
 * whole of why a press is not over at `pointerup`.
 */

type Line = { key: number; who: string; mine: boolean; text: string }
const theirs = (key: number): Line => ({ key, who: 'Amy', mine: false, text: `line ${key}` })
const mine = (key: number): Line => ({ key, who: 'You', mine: true, text: `line ${key}` })
const HISTORY = [theirs(1), mine(2), theirs(3)]

function hud(lines: Line[], onSend = vi.fn<(text: string) => Promise<boolean>>(async () => true)) {
  const props = { onSend, label: 'Chat with Amy', busy: false, empty: 'Only you and Amy.' }
  const view = render(<ChatHud {...props} lines={lines} />)
  const panel = () => document.querySelector<HTMLElement>('section.lab-chat')!
  const input = () => panel().querySelector('input')!
  return {
    onSend,
    panel,
    input,
    live: () => panel().classList.contains('is-live'),
    resting: () => panel().classList.contains('is-resting'),
    lines: (next: Line[]) => view.rerender(<ChatHud {...props} lines={next} />),
  }
}

/** a press as a browser dispatches it, from `el`; `click: false` is a press that never clicks */
const down = (el: Element) =>
  fireEvent(el, new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true }))
const up = (el: Element) =>
  fireEvent(el, new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }))
const cancel = (el: Element) =>
  fireEvent(el, new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, isPrimary: true }))

let toy: HTMLButtonElement
beforeEach(() => {
  vi.useFakeTimers()
  toy = document.body.appendChild(document.createElement('button'))
  toy.textContent = 'Score 1 in ones'
})
afterEach(() => {
  cleanup()
  toy.remove()
  vi.useRealTimers()
})
const later = (ms: number) => act(() => vi.advanceTimersByTime(ms))

/** open with three lines read, then let the 6 s they wake it for run out */
function idle(lines = HISTORY) {
  const h = hud(lines)
  expect(h.panel().classList.contains('is-floating')).toBe(true)
  later(6001)
  expect(h.live()).toBe(false)
  return h
}

describe('a line arriving', () => {
  it("a friend's line wakes the panel for 6 s", () => {
    const h = idle()
    h.lines([...HISTORY, theirs(4)])
    expect(h.live()).toBe(true)
    later(5900)
    expect(h.live()).toBe(true)
    later(200)
    expect(h.live()).toBe(false)
  })

  it('your own line arriving does not wake it (Evan, 10 Dec)', () => {
    const h = idle()
    h.lines([...HISTORY, mine(4)])
    expect(h.live()).toBe(false)
  })

  it('a line still wakes it once the chat holds its 100, when the count stops moving', () => {
    // useMatchChat keeps the last 100 (mergeLines), so from the 101st line on, a new line changes
    // which lines are held but not how many
    const full = Array.from({ length: 100 }, (_, i) => (i % 2 ? mine(i + 1) : theirs(i + 1)))
    const h = idle(full)
    h.lines([...full.slice(1), theirs(101)])
    expect(h.live()).toBe(true)
  })
})

describe('sending a line', () => {
  /** focus the box, type, and send with Enter (the form's submit), the answer awaited */
  async function send(h: ReturnType<typeof hud>, text = 'gl') {
    act(() => h.input().focus())
    fireEvent.change(h.input(), { target: { value: text } })
    expect(h.live()).toBe(true)
    await act(async () => {
      fireEvent.submit(h.input().form!)
    })
    expect(h.onSend).toHaveBeenCalledWith(text)
  }

  it('puts the panel to rest at once, with the box still focused (Evan, 10 Dec)', async () => {
    const h = idle()
    await send(h)
    expect(h.live()).toBe(false)
    expect(h.resting()).toBe(true)
    expect(document.activeElement).toBe(h.input())
    // and the line coming back from the server does not wake it either
    h.lines([...HISTORY, mine(4)])
    expect(h.live()).toBe(false)
    expect(h.resting()).toBe(true)
  })

  it('a line refused leaves it as it was: awake, with what you wrote', async () => {
    const h = idle()
    h.onSend.mockResolvedValueOnce(false)
    await send(h)
    expect(h.live()).toBe(true)
    expect(h.resting()).toBe(false)
    expect(h.input().value).toBe('gl')
  })

  it('the next keystroke, a press in the row or a fresh focus wakes it again', async () => {
    const h = idle()
    await send(h)
    fireEvent.change(h.input(), { target: { value: 'a' } })
    expect([h.live(), h.resting()]).toEqual([true, false])

    await send(h, 'again')
    expect(h.resting()).toBe(true)
    down(h.input())
    up(h.input())
    fireEvent.click(h.input())
    later(0)
    expect(h.resting()).toBe(false)

    await send(h, 'once more')
    act(() => h.input().blur())
    act(() => h.input().focus())
    expect([h.live(), h.resting()]).toEqual([true, false])
  })

  it("a friend's line after it still wakes the panel for 6 s, and it rests again after", async () => {
    const h = idle()
    await send(h)
    h.lines([...HISTORY, mine(4), theirs(5)])
    expect(h.live()).toBe(true)
    later(6001)
    expect(h.live()).toBe(false)
    expect(h.resting()).toBe(true)
  })
})

describe('a press already under way finishes where it started', () => {
  it("a friend's line arriving mid-press waits until the press has ended, its click included", () => {
    const h = idle()
    down(toy)
    h.lines([...HISTORY, theirs(4)])
    expect(h.live()).toBe(false)
    up(toy)
    // on touch the compat mouse events and the click are hit-tested after touchend
    expect(h.live()).toBe(false)
    fireEvent.click(toy)
    later(0)
    expect(h.live()).toBe(true)
    // and the line keeps its 6 s, counted from there
    later(5900)
    expect(h.live()).toBe(true)
    later(200)
    expect(h.live()).toBe(false)
  })

  it('a press cancelled (the finger became a scroll) wakes it at once', () => {
    const h = idle()
    down(toy)
    h.lines([...HISTORY, theirs(4)])
    expect(h.live()).toBe(false)
    cancel(toy)
    expect(h.live()).toBe(true)
  })

  it('a press that ends with no click (a drag, a long press) does not leave it asleep', () => {
    const h = idle()
    down(toy)
    h.lines([...HISTORY, theirs(4)])
    up(toy)
    expect(h.live()).toBe(false)
    later(1000)
    expect(h.live()).toBe(true)
  })

  it('a press begun on the live panel keeps it a target past its 6 s, until it ends', () => {
    const h = hud(HISTORY)
    const line = h.panel().querySelector('.lab-chat-line')!
    later(5800)
    down(line)
    later(500)
    expect(h.live()).toBe(true)
    up(line)
    fireEvent.click(line)
    later(0)
    expect(h.live()).toBe(false)
  })
})

describe('the keys', () => {
  it('typing keeps it awake, and Escape clears the box and leaves it', () => {
    const h = idle()
    act(() => h.input().focus())
    for (let i = 0; i < 4; i++) {
      fireEvent.change(h.input(), { target: { value: 'x'.repeat(i + 1) } })
      later(4000)
      expect(h.live()).toBe(true)
    }
    fireEvent.keyDown(h.input(), { key: 'Escape' })
    expect(h.input().value).toBe('')
    expect(document.activeElement).not.toBe(h.input())
  })
})
