// @vitest-environment happy-dom
/**
 * The floating match chat (ChatHud.tsx) against the Lab's real stylesheet: what a press on its
 * parts reaches.
 *
 * ⚠️ IDLE, IT TOOK THE PRESSES ON WHATEVER SHOWED THROUGH IT. From 700px up the chat floats in the
 * bottom-right corner at 45% opacity over a transparent panel, and the whole 22rem of it still took
 * pointer events, so Yacht's score boxes, Backgammon's points and Sea battle's cells, drawn plainly
 * through its log, could not be pressed there: two presses on Yacht's 0 asked nothing and sent
 * nothing. lab.css now lets the idle panel's presses through but on its two controls, and gives the
 * whole panel back once it wakes (a line arriving, typing, the box focused, the pointer on the box
 * or Send).
 *
 * ⚠️ WHAT HAPPY-DOM DOES AND DOES NOT MODEL, so the reading below is honest about it. It applies
 * lab.css's rules by selector and gives each element the `pointer-events` declared ON it — and
 * nothing for an element with no declaration of its own, where a browser inherits the parent's.
 * `takes` walks up for the first declared value, which is what inheritance means for this
 * property, and answers `auto`, the initial value, at the top. It does not apply `:hover` or
 * `:focus-within` at all, so the woken state here is the component's own `is-live` (which focusing
 * the box and typing also set); the two pseudo-classes, and a real press landing, were measured in
 * Chromium with Playwright (docs/2026-12-04-lab-chat-presses-through.md). The whole of lab.css is
 * loaded, so a rule anywhere in it that reaches these parts is asked too.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatHud } from './ChatHud'
// the stylesheet's own text: vite.config lets a `.css?raw` through as text, where vitest blanks CSS
import labCss from '../../gpu/lab.css?raw'

/** the pointer-events an element ends up with: its own, or the nearest ancestor's */
const takes = (el: Element) => {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const v = getComputedStyle(e).pointerEvents
    if (v) return v
  }
  return 'auto'
}

let wide = true
const realMatchMedia = window.matchMedia
let sheet: HTMLStyleElement
beforeAll(() => {
  // ⚠️ AND IT MUST NOT BE EMPTY: a blank sheet would leave every part at `auto` and fail loudly
  // here rather than pass, but say so first, in the words of the failure
  expect(labCss).toContain('.lab-chat.is-floating')
  sheet = document.createElement('style')
  sheet.textContent = labCss
  document.head.append(sheet)
  window.matchMedia = ((q: string) => ({
    matches: q === '(min-width: 700px)' ? wide : false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
})
afterAll(() => {
  sheet.remove()
  window.matchMedia = realMatchMedia
})
beforeEach(() => {
  wide = true
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

type Line = { key: number; who: string; mine: boolean; text: string }
const hud = (lines: Line[] = []) => (
  <ChatHud
    lines={lines}
    onSend={async () => true}
    label="Chat with Bo"
    busy={false}
    empty="Only you and Bo can see this. It stays with the match."
  />
)
const parts = () => ({
  panel: document.querySelector('section.lab-chat')!,
  log: document.querySelector('.lab-chat-log')!,
  empty: document.querySelector('.lab-chat-empty'),
  input: document.querySelector('.lab-chat-form input')!,
  send: document.querySelector('.lab-chat-form button')!,
})
const LINE: Line = { key: 1, who: 'Bo', mine: false, text: 'good luck' }

describe('the floating chat (700px and up)', () => {
  it('idle, a press on its log or its empty line reaches what shows through it', () => {
    render(hud())
    const p = parts()
    expect(p.panel.className).toBe('lab-chat is-floating')
    expect(takes(p.log)).toBe('none')
    expect(takes(p.empty!)).toBe('none')
    expect(takes(p.panel)).toBe('none')
  })

  it('idle, the box and Send still take a press: they are drawn as controls', () => {
    render(hud())
    const p = parts()
    expect(takes(p.input)).toBe('auto')
    expect(takes(p.send)).toBe('auto')
  })

  it('a line arriving gives the whole panel back, and six seconds later lets presses through again', () => {
    vi.useFakeTimers()
    const { rerender } = render(hud())
    expect(takes(parts().log)).toBe('none')
    rerender(hud([LINE]))
    const p = parts()
    expect(p.panel.classList.contains('is-live')).toBe(true)
    expect(takes(p.log)).toBe('auto')
    expect(takes(p.log.querySelector('.lab-chat-line')!)).toBe('auto')
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(p.panel.classList.contains('is-live')).toBe(false)
    expect(takes(p.log)).toBe('none')
    expect(takes(p.log.querySelector('.lab-chat-line')!)).toBe('none')
  })

  it('focusing the box gives the log back, so a finger that tapped the box can scroll it', () => {
    render(hud())
    const p = parts()
    expect(takes(p.log)).toBe('none')
    act(() => (p.input as HTMLInputElement).focus())
    expect(p.panel.classList.contains('is-live')).toBe(true)
    expect(takes(p.log)).toBe('auto')
  })

  it('typing in the box gives the log back too', () => {
    render(hud())
    const p = parts()
    fireEvent.change(p.input, { target: { value: 'hi' } })
    expect(takes(p.log)).toBe('auto')
  })
})

describe('the chat in the page (under 700px)', () => {
  it('takes every press: nothing is drawn through it there, and its log scrolls by touch', () => {
    wide = false
    vi.useFakeTimers()
    render(hud([LINE]))
    const p = parts()
    expect(p.panel.classList.contains('is-floating')).toBe(false)
    // and not only while a line has just woken it: idle in the page is the same
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(p.panel.className).toBe('lab-chat')
    expect(takes(p.panel)).toBe('auto')
    expect(takes(p.log)).toBe('auto')
    expect(takes(p.input)).toBe('auto')
  })
})
