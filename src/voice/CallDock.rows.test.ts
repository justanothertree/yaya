// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import siteCss from '../index.css?raw'

/**
 * The call dock's rows, and what stacks above them, asked of index.css's own rules.
 *
 * ⚠️ WITH TWELVE ON THE CALL THE DOCK RAN SIDEWAYS (Evan, 10 Dec 2026: "the call dock spilling
 * sideways with 12 people"). Only a phone's dock wrapped. From 641 px up it was one row, 26rem at
 * most, with every control keeping its size, so the call's name took what was left — and what was
 * left was 0 px at 1440 and at 820 with two on the call. Anything more ran out of the dock: twelve
 * on the call put Leave 91 px past it at 1440 and 97 px at 820, and with eleven of them sharing it
 * was 832 and 782 px, past the screen's edge, where nothing could press it.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so none of those numbers can be measured here; they were measured
 * with Playwright against the dev server, twelve tabs on a #dev-call. What it can answer is the
 * cascade a browser lays out FROM — which rules apply at a width, what a `bottom` resolves to — and
 * the dock's faults were all in that: a wrap only a phone was given, and two things stacked above
 * the dock by a one-row dock's height, written in as a constant.
 *
 * ⚠️ AND IT KEEPS AN ELEMENT'S COMPUTED STYLE ONCE ASKED, across a change of viewport. Every
 * question here builds its elements afresh, or the second width answers with the first one's.
 */

type HappyWindow = { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }
const at = (width: number, height = 900) =>
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height })
/** the stack's gap, --pin-gap: 0.75rem, 12 px at a phone's root size */
const GAP = 12

const made: Element[] = []
function el(tag: string, className: string, parent: Element = document.body) {
  const e = document.createElement(tag)
  e.className = className
  parent.appendChild(e)
  if (parent === document.body) made.push(e)
  return e
}

/**
 * A length happy-dom resolves only as far as an expression, e.g.
 * `calc(0px + 0px + 12px + max(49.6px, 85px + 12px))`, summed here: px, +, -, calc, max and min,
 * a number times a length, and dvh, which it leaves as written (vh it resolves itself).
 */
function px(v: string): number {
  const s = v.replace(/\s+/g, ' ').trim()
  let i = 0
  const gap = () => {
    while (s[i] === ' ') i++
  }
  const term = (): number => {
    gap()
    const fn = /^(calc|max|min)?\(/.exec(s.slice(i))
    if (fn) {
      i += fn[0].length
      const args = [sum()]
      gap()
      while (s[i] === ',') {
        i++
        args.push(sum())
        gap()
      }
      if (s[i++] !== ')') throw new Error(`unclosed bracket in ${v}`)
      return fn[1] === 'max' ? Math.max(...args) : fn[1] === 'min' ? Math.min(...args) : args[0]
    }
    const n = /^(-?\d*\.?\d+)(px|dvh)?/.exec(s.slice(i))
    if (!n) throw new Error(`not a length at ${i} in ${v}`)
    i += n[0].length
    return n[2] === 'dvh' ? (parseFloat(n[1]) * innerHeight) / 100 : parseFloat(n[1])
  }
  const product = (): number => {
    let n = term()
    for (;;) {
      gap()
      if (s[i] !== '*') return n
      i++
      n *= term()
    }
  }
  const sum = (): number => {
    let n = product()
    for (;;) {
      gap()
      if (s[i] === '+') {
        i++
        n += product()
      } else if (s[i] === '-' && s[i + 1] === ' ') {
        i++
        n -= product()
      } else return n
    }
  }
  const n = sum()
  if (i !== s.length) throw new Error(`left over in ${v}: ${s.slice(i)}`)
  return n
}

let sheet: HTMLStyleElement
beforeEach(() => {
  sheet = document.head.appendChild(document.createElement('style'))
  /* ⚠️ ON ONE LINE, because happy-dom drops a declaration whose value breaks across lines —
     `calc(\n  …\n)`, which is how Prettier writes a long one — and reads it as unset, where a
     browser reads it whole. Asked of both forms of the same value: one line computed, the other ''. */
  sheet.textContent = siteCss.replace(/\s+/g, ' ')
  const root = document.documentElement.style
  /* the phone's root size, measured at 375 (it is fluid, 16.6 px at 820 and 18 px at 1440), and
     the stack's tokens as a desktop has them: no bottom bar, no keyboard */
  root.fontSize = '16px'
  root.setProperty('--bottom-guard', '0px')
  root.setProperty('--kb', '0px')
  root.setProperty('--pin-gap', `${GAP}px`)
  root.setProperty('--dock-h', '0px')
})
afterEach(() => {
  made.splice(0).forEach((e) => e.remove())
  sheet.remove()
  document.documentElement.removeAttribute('style')
})

describe('the call dock', () => {
  /**
   * The phone's layout is the one measured to hold everything: the name and the volume on the
   * first row, the controls wrapping below, the dock growing taller rather than wider. Twelve on
   * the call with eleven sharing was 197 px tall at 375 and inside the screen, Leave pressable.
   */
  const lays = (width: number) => {
    at(width)
    const dock = el('div', 'call-dock')
    const who = el('a', 'call-dock-who', dock)
    return { wrap: getComputedStyle(dock).flexWrap, name: getComputedStyle(who).flex }
  }

  it('wraps its controls onto rows of their own at a phone’s width', () => {
    const phone = lays(375)
    expect(phone.wrap).toBe('wrap')
    /* a basis the name's own text cannot move — the controls must not shift when a talking
       name gets longer (the note on .call-dock-who) */
    expect(phone.name).not.toMatch(/auto$/)
  })

  it('does the same on a tablet and a desktop, where it ran sideways', () => {
    const phone = lays(375)
    expect(lays(820)).toEqual(phone)
    expect(lays(1440)).toEqual(phone)
  })
})

describe('what rises from above the dock', () => {
  /**
   * ⚠️ ONE PLACE FOR ALL ITS PANELS (CallDock's note on `panel`). The roster was written as an
   * offset from the screen's bottom, a one-row dock's height and a guard, while the chat, the
   * microphone panel and now the Follow menu (all `.call-pop`) say "one gap above the dock's own
   * top edge". A taller dock put the roster over its own top rows: measured 67 px into the dock at
   * 375 with eleven sharing, when each of them was a 👁 of its own.
   */
  it('puts the roster where the chat and the microphone panel go', () => {
    for (const width of [375, 820, 1440]) {
      at(width)
      const dock = el('div', 'call-dock')
      const roster = el('div', 'callroster', dock)
      const pop = el('div', 'call-pop', dock)
      expect(getComputedStyle(roster).bottom, `at ${width}`).toBe(getComputedStyle(pop).bottom)
    }
  })

  /**
   * ⚠️ THE AUDIO DOCK SITS ABOVE THE CALL DOCK, and was told where that is as 3.1rem — a one-row
   * dock's height. A phone's dock is two rows, and the audio dock covered the call's name there by
   * 35 px at 375. The call dock publishes its real height as --dock-h; these are heights measured
   * on it: one row on main (47 at 820, 49 at 1440), two rows (84 at 375, 85 at 820, 87 at 1440),
   * and with eleven sharing a 👁 each (161 at 820, 164 at 1440, 197 at 375). Since the Follow menu
   * of 11 Dec 2026 eleven sharing is three rows (122 at 375, 123 at 820, 125 at 1440); the taller
   * ones stay as bounds the rule must still hold at.
   */
  it('keeps the audio dock clear of the call dock at every height the call dock has', () => {
    const root = document.documentElement.style
    for (const h of [47, 49, 84, 85, 87, 122, 123, 125, 161, 164, 197]) {
      root.setProperty('--dock-h', `${h}px`)
      const call = el('div', 'call-dock')
      const audio = el('div', 'audio-dock')
      const callTop = px(getComputedStyle(call).bottom) + h
      expect(
        px(getComputedStyle(audio).bottom),
        `with the call dock ${h} px tall`,
      ).toBeGreaterThanOrEqual(callTop)
    }
  })

  /**
   * ⚠️ AND NEVER TALLER THAN THE ROOM ABOVE THE DOCK, as the other panels are not. With the roster
   * one gap above the dock, twelve rows of names over a phone's five-row dock (eleven sharing, a 👁
   * each) put its head, and its ✕, 10 px up under the nav at 375×812. A phone's tokens there,
   * measured in a call: a 66 px guard (its bottom bar) and a 48 px nav; and the dock's heights
   * measured at 375: two rows, eleven sharing, then the share refused, then a 39-character name on
   * top of that. Eleven sharing is 122 px since the Follow menu; the taller docks stay as bounds.
   */
  it('keeps the roster’s head below the nav however tall the dock grows', () => {
    const NAV = 48
    at(375, 812)
    const root = document.documentElement.style
    root.setProperty('--bottom-guard', '66px')
    root.setProperty('--nav-h', `${NAV}px`)
    for (const h of [84, 197, 235, 272]) {
      root.setProperty('--dock-h', `${h}px`)
      const dock = el('div', 'call-dock')
      const roster = el('div', 'callroster', dock)
      /* from the nav's bottom edge down to the roster's own, one gap above the dock's top */
      const room = innerHeight - NAV - (px(getComputedStyle(dock).bottom) + h + GAP)
      expect(
        px(getComputedStyle(roster).maxHeight),
        `with the dock ${h} px tall`,
      ).toBeLessThanOrEqual(room)
    }
  })
})
