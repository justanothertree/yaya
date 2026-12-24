// @vitest-environment happy-dom
/**
 * Five Lab toys on a 320 px phone (docs/2026-11-30-lab-send-on-tap.md, the note of 16 Dec under
 * "Every match toy at 320"). Played alone, Ultimate laid the page out 332 px wide and Hearts and
 * Spades 358, Gin's hand ran 8 px past its box with ten cards and 34 with eleven (the page 330), and
 * Poker's room ran 11 px past `.lab` once a hand was dealt. In a match the same, and Hearts' scores
 * ran 37 px out of their cells.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so no box is measured here. Playwright measured them, before and
 * after, at 320, 375 and 1440 (the doc has the runs). What happy-dom can answer is what a layout is
 * made FROM: the lengths lab.css declares at a width, and what the toys hand the stylesheet. Each is
 * asked against the phone's own shape, not against lab.css's numbers:
 *   - 272 px of room. `.lab`'s content box at 320, measured: the page keeps 24 px a side.
 *   - 24 px, a fingertip: WCAG 2.5.8's floor, and the one every control here is held to.
 * A narrowest width below is the sum a browser makes of those lengths for a row that cannot wrap
 * (cells and gaps and padding across). Before the fix each one equalled the width Playwright
 * measured, 308 for Ultimate's board and 283 for Poker's table, which is what makes it the right
 * sum to ask.
 *
 * What only a layout can show stays with Playwright: that the fan's break takes no room until one
 * row cannot hold the hand and the card before it shows its whole face (two clamps on --over,
 * lab.css's `.fan-break`), and that Spades' side seats give way to a long name in the middle.
 *
 * ⚠️ AND IT DROPS A DECLARATION THAT BREAKS ACROSS LINES, and keeps an element's computed style
 * once asked, across a change of viewport (src/voice/CallDock.rows.test.ts found both). So the
 * sheet goes in on one line, and every width renders its toy afresh.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import labCss from './lab.css?raw'
import { GinDemo } from './GinDemo'
import { HeartsDemo } from './HeartsDemo'
import { PokerDemo } from './PokerDemo'
import { SpadesDemo } from './SpadesDemo'
import { UltimateDemo } from './UltimateDemo'

type HappyWindow = { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }
const at = (width: number) =>
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height: 812 })

/** `.lab`'s content box on a 320 px phone */
const ROOM = 272
/** a fingertip */
const FINGER = 24
/** the root size on a phone: index.css's clamp floor, 1rem, 16 px from 320 to past 375 */
const REM = 16

/** a computed length in px; happy-dom leaves rem as written, and an unset one as '' */
function px(v: string): number {
  if (v === '' || v === 'auto' || v === 'normal') return 0
  const m = /^(-?\d*\.?\d+)(px|rem)$/.exec(v.trim())
  if (!m) throw new Error(`not a plain length: ${v}`)
  return parseFloat(m[1]) * (m[2] === 'rem' ? REM : 1)
}
const style = (e: Element | null) => {
  if (!e) throw new Error('not rendered')
  return getComputedStyle(e)
}
/** `gap: a b` or `gap: a`, which happy-dom keeps as the shorthand, as the gap across a row */
const across = (e: Element) => {
  const g = style(e).gap.split(' ')
  return px(g[1] ?? g[0])
}
/**
 * a border's width as lab.css's rule for `selector` writes it: happy-dom drops a `border`
 * shorthand that holds a var() whole, so `.pk-table`'s `1px solid var(--border)` computes as ''
 */
function border(selector: string): number {
  // the rule itself, at the start of a line, not a compound selector that begins with it
  const rule = new RegExp(`\\n${selector.replace('.', '\\.')} \\{([^}]*)\\}`).exec(labCss)
  const m = rule && /(?:^|;)\s*border:\s*(\d+)px/.exec(rule[1])
  if (!m) throw new Error(`no border on ${selector}`)
  return Number(m[1])
}

let sheet: HTMLStyleElement
beforeEach(() => {
  sheet = document.head.appendChild(document.createElement('style'))
  sheet.textContent = labCss.replace(/\s+/g, ' ')
  document.documentElement.style.fontSize = `${REM}px`
})
afterEach(() => {
  cleanup()
  sheet.remove()
  document.documentElement.removeAttribute('style')
  at(1024)
})

describe("Ultimate's board", () => {
  /** nine cells across, in three boards of three: the board's width when every cell is at its floor */
  function board(width: number) {
    at(width)
    render(<UltimateDemo />)
    const big = document.querySelector('.ut-big')
    const small = document.querySelector('.ut-small')
    const cell = document.querySelector('.ut-cell')
    const floor = px(style(cell).minWidth)
    const smallAcross = 3 * floor + 2 * across(small!) + 2 * px(style(small).paddingLeft)
    return {
      floor,
      narrowest: 3 * smallAcross + 2 * across(big!) + 2 * px(style(big).paddingLeft),
      spacing: [
        across(big!),
        px(style(big).paddingLeft),
        across(small!),
        px(style(small).paddingLeft),
      ],
    }
  }

  it('fits 272 px at 320, every cell a fingertip wide', () => {
    const b = board(320)
    expect(b.floor).toBeGreaterThanOrEqual(FINGER)
    expect(b.narrowest).toBeLessThanOrEqual(ROOM)
  })

  it('is the board it was from 360 up', () => {
    // 375 had 327 px for it and its cells were 28 px: nothing there needed to change
    const b = board(375)
    expect(b.floor).toBe(26)
    expect(b.spacing).toEqual([8, 8, 3, 4])
  })
})

describe("Poker's board", () => {
  /** the table across, with its five board cards side by side, dealt */
  function table(width: number) {
    at(width)
    render(<PokerDemo />)
    fireEvent.click(screen.getByRole('button', { name: /Sit down/ }))
    const t = document.querySelector('.pk-table')
    const b = document.querySelector('.pk-board')
    const cards = b!.querySelectorAll('.pk-card')
    const edge = px(style(t).paddingLeft) + border('.pk-table')
    return {
      cards: cards.length,
      card: px(style(cards[0]).width),
      edge,
      narrowest:
        2 * edge + cards.length * px(style(cards[0]).width) + (cards.length - 1) * across(b!),
    }
  }

  it('fits its table in 272 px at 320, with the cards whole', () => {
    const t = table(320)
    expect(t.cards).toBe(5)
    expect(t.card).toBe(46)
    expect(t.narrowest).toBeLessThanOrEqual(ROOM)
  })

  it('keeps the table it had from 360 up', () => {
    expect(table(375).edge).toBe(16 + 1)
  })
})

describe('a fanned hand', () => {
  const HANDS = [
    { name: 'Hearts', Toy: HeartsDemo, hand: '.ht-hand' },
    { name: 'Spades', Toy: SpadesDemo, hand: '.sd-hand' },
    { name: 'Gin', Toy: GinDemo, hand: '.gn-hand' },
  ]
  for (const { name, Toy, hand } of HANDS)
    it(`in ${name}, that one row cannot hold at 320, takes two that can`, () => {
      at(320)
      render(<Toy />)
      const h = document.querySelector<HTMLElement>(hand)!
      const cards = [...h.querySelectorAll('button')]
      const n = cards.length
      // each card but the row's last shows a slice of itself; the last shows its whole face
      const slice = px(style(cards[0]).minWidth)
      const face = px(style(cards[0].querySelector('.pk-card')).width)
      expect(slice).toBeGreaterThanOrEqual(FINGER)
      const row = (k: number) => (k - 1) * slice + face
      // the deal is more than one row of slices can hold in 272 px: 13 cards need 334, Gin's 10 280
      expect(row(n)).toBeGreaterThan(ROOM)
      // so the hand wraps, says how many it holds, and offers its break after the first half
      expect(style(h).flexWrap).toBe('wrap')
      expect(h.style.getPropertyValue('--fan-n')).toBe(String(n))
      const half = Math.ceil(n / 2)
      expect(cards[half - 1].nextElementSibling?.matches('.fan-break')).toBe(true)
      expect(h.querySelectorAll('.fan-break')).toHaveLength(1)
      // and each of the two rows fits
      expect(row(half)).toBeLessThanOrEqual(ROOM)
      expect(row(n - half)).toBeLessThanOrEqual(ROOM)
    })
})

describe("Hearts' scores", () => {
  /** the four seats' scores, as a match draws them (named after people) or as a game alone does */
  function columns(width: number, className: string) {
    at(width)
    const row = document.body.appendChild(document.createElement('div'))
    row.className = className
    for (let i = 0; i < 4; i++)
      row.appendChild(document.createElement('div')).className = 'dice-score'
    const cols = style(row).gridTemplateColumns
    row.remove()
    return cols
  }

  it('take two columns in a match on a phone, where four cannot hold "(computer)"', () => {
    // four across 272 px leaves each name 36 px: "(computer)" is 85 px at the cell's size
    // (Chromium, measured), and "Robin (computer)" is how a match names a seat
    expect(columns(320, 'dice-scores ht-scores is-named')).toBe('repeat(2, minmax(0, 1fr))')
    expect(columns(375, 'dice-scores ht-scores is-named')).toBe('repeat(2, minmax(0, 1fr))')
  })

  it('keep four columns alone, and in a match on a desktop', () => {
    // alone the seats are West, North and East, which four columns hold
    expect(columns(320, 'dice-scores ht-scores')).toBe('repeat(4, minmax(0, 1fr))')
    expect(columns(1440, 'dice-scores ht-scores is-named')).toBe('repeat(4, minmax(0, 1fr))')
  })
})
