// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import gameCss from '../game/game.css?raw'
import labCss from '../gpu/lab.css?raw'
import siteCss from '../index.css?raw'

/**
 * The call dock's rows, what stacks above them and what they float over, asked of the stylesheets'
 * own rules: index.css's, and lab.css's and game.css's for what is pinned in the dock's band.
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
 * a number times a length, and dvh, which it leaves as written (vh it resolves itself). An
 * `env(safe-area-inset-bottom, 0px)` is its fallback: there is no notch here.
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
    const env = /^env\(\s*[\w-]+\s*,/.exec(s.slice(i))
    if (env) {
      i += env[0].length
      const fallback = sum()
      gap()
      if (s[i++] !== ')') throw new Error(`unclosed env() in ${v}`)
      return fallback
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

describe('what the dock floats over', () => {
  /**
   * ⚠️ THE DOCK FLOATS OVER THE BOTTOM OF EVERY PAGE, AND NOTHING MADE ROOM FOR IT (queued by Evan
   * for the week of 14 Dec, docs/OPEN-DECISIONS.md §32). Measured with Playwright against the dev
   * server, a call of two, each page scrolled as far down as it goes: the page's last line sat 64 px
   * under the dock's top edge at 1440 and 820 and 78 px under it at 375, on home, Feed, a Lab toy,
   * Snake and the instrument alike, so nothing in that band could be read or pressed in a call. A
   * page ends with the footer's own clearance for what is pinned at the bottom without a call (the
   * phone's bottom bar, or the window's edge); a call adds the dock on top of that stack, so the
   * document has to grow by everything from that bar up to the dock's top edge.
   *
   * The match's corner (Send and Undo on a phone, what became of a send at every width) and the
   * snake games' chat are pinned in the same band, and were placed from the bottom guard as though
   * the dock were not there: in a call both sat behind it (z-index 900000 over their 2 and 55).
   */
  let extra: HTMLStyleElement
  beforeEach(() => {
    extra = document.head.appendChild(document.createElement('style'))
    extra.textContent = (labCss + gameCss).replace(/\s+/g, ' ')
  })
  afterEach(() => {
    extra.remove()
    delete document.documentElement.dataset.inCall
  })

  /** the bottom guard: the phone's bottom bar, 60 px measured at 375 (--mnav-h); none on a desktop */
  const guardAt = (width: number) => (width <= 375 ? 60 : 0)
  /** every height the dock has been measured at (the note on the audio dock above), and taller */
  const HEIGHTS = [84, 85, 87, 122, 123, 125, 161, 164, 197, 235, 272]
  const tokens = (width: number, dock: number | null) => {
    at(width, width <= 375 ? 812 : 900)
    const root = document.documentElement
    root.style.setProperty('--bottom-guard', `${guardAt(width)}px`)
    root.style.setProperty('--dock-h', `${dock ?? 0}px`)
    if (dock === null) delete root.dataset.inCall
    else root.dataset.inCall = '1'
  }
  /** the dock's top edge, measured up from the bottom of the window */
  const dockTop = (h: number) => px(getComputedStyle(el('div', 'call-dock')).bottom) + h

  /**
   * What the document keeps below the footer's last line: the bottom padding and margin of the
   * footer and of every box it sits in. App gives the footer an inline clearance for the bottom bar
   * that no stylesheet sees; it is there in a call and out of one alike, so the difference is what
   * the call adds.
   */
  const reserve = () => {
    const root = el('div', '')
    root.id = 'root'
    const page = el('div', '', root)
    page.setAttribute('data-page', 'home')
    el('main', '', page).id = 'content'
    const footer = el('footer', '', page)
    let sum = 0
    for (let e: Element | null = footer; e; e = e.parentElement) {
      const s = getComputedStyle(e)
      sum += px(s.paddingBottom || '0px') + px(s.marginBottom || '0px')
    }
    return sum
  }

  it('lets a page’s last line be scrolled up past the dock’s top in a call', () => {
    for (const width of [375, 820, 1440]) {
      tokens(width, null)
      const without = reserve()
      for (const h of HEIGHTS) {
        tokens(width, h)
        const covered = dockTop(h) - guardAt(width)
        expect(
          reserve() - without,
          `at ${width} with the dock ${h} px tall`,
        ).toBeGreaterThanOrEqual(covered)
      }
    }
  })

  it('moves no page by a pixel outside a call', () => {
    for (const width of [375, 820, 1440]) {
      tokens(width, null)
      expect(reserve(), `at ${width}`).toBe(0)
    }
  })

  /**
   * The corner of a match by turns, after the board. Sticky at the bottom of the window: on a phone
   * always (Send and Undo under the thumb), and at every width once a send has something to say
   * (`is-said`, lab.css). Wherever it is sticky, it must stop one gap above the dock.
   */
  const corners = () => {
    const page = el('div', 'lab')
    const said = el('div', 'lab-controls match-send is-said', page)
    const send = el('div', 'lab-controls match-send', page)
    return [
      ['what became of a send', said],
      ['Send and Undo', send],
    ] as const
  }

  it('floats the match’s corner one gap above the dock in a call', () => {
    let asked = 0
    for (const width of [375, 820, 1440]) {
      for (const h of HEIGHTS) {
        tokens(width, h)
        const top = dockTop(h)
        for (const [name, corner] of corners()) {
          const s = getComputedStyle(corner)
          if (s.position !== 'sticky') continue
          asked++
          expect(px(s.bottom), `${name} at ${width}, the dock ${h} px tall`).toBeGreaterThanOrEqual(
            top + GAP,
          )
        }
      }
    }
    /* the said line at all three widths, Send and Undo on the phone only */
    expect(asked).toBe(HEIGHTS.length * 4)
  })

  it('leaves the corner where it was outside a call: half a rem over the bottom guard', () => {
    for (const width of [375, 820, 1440]) {
      tokens(width, null)
      for (const [name, corner] of corners()) {
        const s = getComputedStyle(corner)
        if (s.position !== 'sticky') continue
        expect(px(s.bottom), `${name} at ${width}`).toBe(guardAt(width) + 8)
      }
    }
  })

  /**
   * The snake games' chat, pinned bottom-left over the board (game.css). Its own note said it
   * cleared the call dock through the bottom-guard chain, but the dock is not in that chain:
   * the chat sat at the dock's own bottom edge, and wherever the two met, behind it.
   */
  it('floats the snake games’ chat one gap above the dock in a call', () => {
    for (const width of [375, 820, 1440]) {
      for (const h of HEIGHTS) {
        tokens(width, h)
        const chat = el('div', 'snake-chat')
        expect(
          px(getComputedStyle(chat).bottom),
          `at ${width}, the dock ${h} px tall`,
        ).toBeGreaterThanOrEqual(dockTop(h) + GAP)
      }
    }
  })

  it('leaves the snake games’ chat where it was outside a call', () => {
    for (const width of [375, 820, 1440]) {
      tokens(width, null)
      const chat = el('div', 'snake-chat')
      expect(px(getComputedStyle(chat).bottom), `at ${width}`).toBe(guardAt(width) + GAP)
    }
  })

  /**
   * ⚠️ AND THE SITE'S OWN CORNER: back to top, and the pet that keeps you company, are pinned at
   * the bottom right of every page, and the dock is centred, 92% of a phone's width, at z-index
   * 900000 over their 30 and 600. Both were placed from the bottom bar alone — back to top at a
   * fixed 84 px on a phone — so in a call on a phone both sat under the dock, and a tap on either
   * landed on the dock. Measured with Playwright (OPEN-DECISIONS.md §32, 16 Dec 2026).
   */
  const corner = [
    ['back to top', 'button', 'back-to-top'],
    ['the corner pet', 'div', 'pet-corner'],
  ] as const

  for (const [name, tag, className] of corner) {
    it(`floats ${name} one gap above the dock in a call`, () => {
      for (const width of [375, 820, 1440]) {
        for (const h of HEIGHTS) {
          tokens(width, h)
          expect(
            px(getComputedStyle(el(tag, className)).bottom),
            `at ${width}, the dock ${h} px tall`,
          ).toBeGreaterThanOrEqual(dockTop(h) + GAP)
        }
      }
    })
  }

  /**
   * A match by turns' chat floats in the same corner from 700 px up, raised clear of back to top
   * (lab.css). With the button standing on the dock's top in a call, the chat has to clear it by as
   * much as it does without a call, or the two meet: 1.4 px apart at 768 in a call of two, 1.7 at
   * 820 and 5.5 at 1440, where without a call they are 3.1, 12.6 and 18.4 (measured with
   * Playwright, 16 Dec 2026).
   */
  it('keeps the floating match chat as clear of back to top in a call as out of one', () => {
    const clear = () => {
      const button = getComputedStyle(el('button', 'back-to-top'))
      const chat = getComputedStyle(el('section', 'lab-chat is-floating'))
      return px(chat.bottom) - (px(button.bottom) + px(button.height))
    }
    for (const width of [820, 1440]) {
      tokens(width, null)
      const without = clear()
      for (const h of HEIGHTS) {
        tokens(width, h)
        expect(clear(), `at ${width}, the dock ${h} px tall`).toBeGreaterThanOrEqual(without)
      }
    }
  })

  it('leaves back to top and the corner pet where they were outside a call', () => {
    /* back to top: 84 px over a phone's bottom bar below 820, 14 px from the edge from there up;
       the pet: 0.6rem over the bottom guard.
       ⚠️ EACH ASKED ALONE (21 Dec 2026): while Back to top shows, the pet stands one gap above it
       rather than on it (Gemini found it covering the button) — see src/pets/cornerLayout.test.ts.
       This asks where each one's own corner is, so the other is taken away before it is asked. */
    const was = { 375: [84, 60 + 9.6], 820: [14, 9.6], 1440: [14, 9.6] }
    for (const width of [375, 820, 1440] as const) {
      tokens(width, null)
      corner.forEach(([name, tag, className], i) => {
        const one = el(tag, className)
        expect(px(getComputedStyle(one).bottom), `${name} at ${width}`).toBe(was[width][i])
        one.remove()
      })
    }
  })

  /**
   * ⚠️ AND WHERE THE KEYBOARD PUTS A CONTROL ON A LAB PAGE. A control focused by Tab is scrolled
   * just into view, and the Lab tells the scroller what covers the bottom of the window through
   * `scroll-padding-bottom` (lab.css, WCAG 2.4.11), which was the bottom bar alone: in a call the
   * dock covers what the scroller thinks is in view, and a control can come to rest under it.
   */
  const labPadding = () => {
    el('div', 'lab')
    return px(getComputedStyle(document.documentElement).scrollPaddingBottom)
  }

  it('brings a control the keyboard reaches on a Lab page to rest one gap above the dock', () => {
    for (const width of [375, 820, 1440]) {
      for (const h of HEIGHTS) {
        tokens(width, h)
        expect(labPadding(), `at ${width}, the dock ${h} px tall`).toBeGreaterThanOrEqual(
          dockTop(h) + GAP,
        )
      }
    }
  })

  it('leaves the Lab’s scroll padding at the bottom guard outside a call', () => {
    for (const width of [375, 820, 1440]) {
      tokens(width, null)
      expect(labPadding(), `at ${width}`).toBe(guardAt(width))
    }
  })
})
