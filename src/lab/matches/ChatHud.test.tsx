// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import labCss from '../../gpu/lab.css?raw'
import { ChatHud } from './ChatHud'

/**
 * The floating match chat, mounted: when it is awake (`is-live`), when it has been put to rest by
 * a line you sent (`is-resting`), and when a change to either waits for a press to end. lab.css
 * turns those classes into what takes the pointer, and docs/2026-12-04-lab-chat-taps-through.md
 * has that measured in a browser; this file pins the half that is React's, and for a mouse
 * (`is-pointed`, 11 Dec) asks lab.css's own rules what takes the pointer.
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

  it('a press in the row ends the rest even when a 6 s runs out under the press', async () => {
    // found by the recheck of 10 Dec by reading, measured since: the press queued the end of the
    // rest, the 6 s ending inside the press queued a sleep, and only the sleep ran, so the box you
    // had just pressed into stayed at rest (faded, and on touch letting taps through) until your
    // next keystroke
    const h = idle()
    await send(h)
    h.lines([...HISTORY, mine(4), theirs(5)])
    expect([h.live(), h.resting()]).toEqual([true, true])
    later(5500)
    down(h.input())
    later(800) // 6,300 ms: the friend's 6 s ran out at 6,000, under the press
    up(h.input())
    fireEvent.click(h.input())
    later(0)
    expect(h.resting()).toBe(false)
    expect(document.activeElement).toBe(h.input())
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

  it("a friend's line mid-press keeps its 6 s when an earlier line's 6 s runs out under the press", () => {
    // the recheck of 10 Dec, measured: line A's 6 s ended inside the press and its sleep took the
    // place of line B's wake, so at the release the panel was live for under one 25 ms sample
    const h = hud(HISTORY) // its last line is a friend's: live from 0
    expect(h.live()).toBe(true)
    later(5500)
    down(toy)
    later(100)
    h.lines([...HISTORY, theirs(4)])
    later(700) // 6,300 ms: line A's 6 s has run out, and nothing changed under the press
    expect(h.live()).toBe(true)
    up(toy)
    fireEvent.click(toy)
    later(1)
    expect(h.live()).toBe(true)
    // line B's 6 s, counted from the press's end
    later(5899)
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

/**
 * ⚠️ THE MOUSE IS ASKED OF THE STYLESHEET, because what keeps the idle panel a target under a mouse
 * is lab.css's to say: these tests load lab.css's own rules for the chat and read the panel's
 * `pointer-events` from them, so the answer is the one a browser would hit-test with.
 *
 * happy-dom keeps no hover and does no hit test (`:hover` never matches there), so the browser's are
 * stood in for, from what Chromium does (measured, 11 Dec, at 1440 and at 820 with a mouse):
 * - the mouse is over whatever the hit test finds at its point: the toy under the log when the
 *   panel lets the mouse through, the panel's own element when it takes it, the row always;
 * - hover is that element and every ancestor, and it changes with pointerout/pointerover and
 *   mouseout/mouseover as the mouse crosses an edge, then a moving mouse sends pointermove;
 * - a mouse that does NOT move is hit-tested afresh only at the next layout, anywhere in the page
 *   (a style change alone does not do it): so the idle panel made live under it by a friend's line
 *   gets the edge's over/out events, and no pointermove or mousemove at all.
 */
describe('a mouse over the floating panel', () => {
  /** every top-level rule or @media block of lab.css that names the chat, hover stood in for */
  function chatSheet() {
    const text = labCss.replace(/\/\*[\s\S]*?\*\//g, '')
    const blocks: string[] = []
    for (let i = 0, depth = 0, start = 0; i < text.length; i++) {
      if (text[i] === '{') depth++
      else if (text[i] === '}' && --depth === 0) {
        const block = text.slice(start, i + 1)
        if (block.includes('.lab-chat')) blocks.push(block)
        start = i + 1
      }
    }
    // `:hover` the pseudo-class, not `(hover: hover)` the media feature
    return blocks.join('\n').replace(/(?<!\(hover\s*):hover/g, '[data-hover]')
  }
  let sheet: HTMLStyleElement
  beforeEach(() => {
    sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent = chatSheet()
  })
  afterEach(() => sheet.remove())

  const takesPointer = (h: ReturnType<typeof hud>) =>
    getComputedStyle(h.panel()).pointerEvents !== 'none'
  const logLine = (h: ReturnType<typeof hud>) => h.panel().querySelector('.lab-chat-line')!
  const AT = { bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'mouse' }

  /** a mouse, as the browser keeps one: `point` is what is drawn at it, `over` what it hits */
  function mouse(h: ReturnType<typeof hud>) {
    let point: Element = document.body
    let over: Element = document.body
    // the toy is under the log: a point on the panel outside its row hits the toy while the panel
    // lets the mouse through
    const hit = () =>
      h.panel().contains(point) && !h.input().form!.contains(point) && !takesPointer(h)
        ? toy
        : point
    const settle = () => {
      const to = hit()
      if (to === over) return
      const from = over
      fireEvent(from, new PointerEvent('pointerout', { ...AT, relatedTarget: to }))
      document.querySelectorAll('[data-hover]').forEach((e) => e.removeAttribute('data-hover'))
      for (let e: Element | null = to; e; e = e.parentElement) e.setAttribute('data-hover', '')
      fireEvent(to, new PointerEvent('pointerover', { ...AT, relatedTarget: from }))
      fireEvent(from, new MouseEvent('mouseout', { bubbles: true, relatedTarget: to }))
      fireEvent(to, new MouseEvent('mouseover', { bubbles: true, relatedTarget: from }))
      over = to
    }
    return {
      /** the mouse moves to a point where `el` is drawn */
      moveTo(el: Element) {
        point = el
        settle()
        fireEvent(over, new PointerEvent('pointermove', AT))
        fireEvent(over, new MouseEvent('mousemove', { bubbles: true }))
      },
      /** the page lays out again, or something appears under the mouse: hit-tested, not moved */
      layout(el: Element = point) {
        point = el
        settle()
      },
      over: () => over,
    }
  }

  it('the stylesheet is the one asked: idle, the panel lets the mouse through and its row does not', () => {
    const h = idle()
    expect(sheet.textContent).toContain('.lab-chat.is-floating')
    expect(matchMedia('(hover: hover)').matches).toBe(true)
    expect(takesPointer(h)).toBe(false)
    expect(getComputedStyle(h.input().form!).pointerEvents).toBe('auto')
    const m = mouse(h)
    m.moveTo(logLine(h))
    expect(m.over()).toBe(toy)
  })

  it("a mouse parked under the idle log gets the panel for a friend's 6 s, and no longer", () => {
    // the recheck of 11 Dec, at 1440 on 7608223e and 8d8069f9, and on main at 820 with a mouse too:
    // at +7,581 ms the panel was not live and still a target, by :hover, and a press in place went
    // to the chat
    const h = idle()
    const m = mouse(h)
    m.moveTo(logLine(h))
    expect(m.over()).toBe(toy)
    h.lines([...HISTORY, theirs(4)])
    expect(takesPointer(h)).toBe(true)
    m.layout() // the page lays out again, and the mouse, unmoved, is over the log
    expect(m.over()).toBe(logLine(h))
    later(6001)
    expect(h.live()).toBe(false)
    expect(takesPointer(h)).toBe(false)
  })

  it('a mouse that moved onto the live log from outside, not through the row, does not hold it', () => {
    const h = idle()
    const m = mouse(h)
    m.moveTo(toy)
    h.lines([...HISTORY, theirs(4)])
    m.moveTo(logLine(h))
    expect(m.over()).toBe(logLine(h))
    later(6001)
    expect(takesPointer(h)).toBe(false)
  })

  it('a mouse that came in through the row keeps the panel while it stays over it (default 2)', () => {
    const h = idle()
    const m = mouse(h)
    m.moveTo(toy)
    m.moveTo(h.input())
    expect(takesPointer(h)).toBe(true)
    m.moveTo(logLine(h))
    expect(m.over()).toBe(logLine(h))
    h.lines([...HISTORY, theirs(4)])
    later(6001)
    expect(h.live()).toBe(false)
    expect(takesPointer(h)).toBe(true)
    // one move out lets it go, and back onto the log from outside it stays letting the mouse through
    m.moveTo(toy)
    expect(takesPointer(h)).toBe(false)
    m.moveTo(logLine(h))
    expect(m.over()).toBe(toy)
    expect(takesPointer(h)).toBe(false)
  })

  it('a mouse over the row that has not moved does not hold it; its first move there does', () => {
    const h = idle()
    const m = mouse(h)
    m.layout(h.input()) // the panel came to it: the match opened, or the window widened past 700px
    h.lines([...HISTORY, theirs(4)])
    later(6001)
    expect(takesPointer(h)).toBe(false)
    m.moveTo(h.input())
    expect(takesPointer(h)).toBe(true)
  })

  it('a press begun in the row and dragged out keeps the panel until the press has ended', () => {
    // nothing changes under a press (useAfterPress), the mouse's hold included
    const h = idle()
    const m = mouse(h)
    m.moveTo(h.input())
    down(h.input())
    m.moveTo(toy)
    expect(takesPointer(h)).toBe(true)
    up(toy)
    fireEvent.click(document.body) // a click goes to what the press and its release share
    later(0)
    expect(takesPointer(h)).toBe(false)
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
