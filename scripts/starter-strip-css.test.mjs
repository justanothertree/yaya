import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/* ⚠️ IN scripts/ AND .mjs FOR THE SAME REASON AS motion-sweep.test.mjs: it reads files with
   node:fs, and src's tsconfig has no node types. */

/**
 * Paint's starter strip, asked of its stylesheet.
 *
 * ⚠️ WHAT IS HELD HERE IS WHERE THE PAPER IS. On a phone the paper is the first thing in the room,
 * and the strip is offered on exactly the visit that has not drawn anything — so if it ever took a
 * place in the layout, the page would jump by its height the moment somebody drew, hid it or
 * pressed a doodle. Two facts in two files keep that from happening: the strip is out of the flow,
 * and the board it sits in is what it is placed against and cut off by.
 *
 * Vitest has no layout, so this cannot see a pixel. What it looks like at 360 and 1440 is a
 * Browser-pane question.
 */
const read = (...path) =>
  readFileSync(join('src', ...path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const STRIP = read('draw', 'StarterStrip.css')
const SITE = read('index.css')

/**
 * Every innermost rule, with the conditions it sits inside: `{ media, selectors, body }`.
 *
 * ⚠️ THE CONDITION IS PART OF THE ANSWER. "There is a 44px floor somewhere in the file" stays true
 * of a floor nobody with a tablet ever gets, which is the bug this file exists to keep out.
 */
function rulesOf(css) {
  const out = []
  const open = []
  let from = 0
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      open.push({ head: css.slice(from, i).split(/[;}]/).pop().trim().replace(/\s+/g, ' '), at: i })
      from = i + 1
    } else if (css[i] === '}') {
      const { head, at } = open.pop()
      if (!head.startsWith('@'))
        out.push({
          media: open.map((o) => o.head).join(' '),
          selectors: head.split(',').map((s) => s.trim()),
          body: css.slice(at + 1, i),
        })
      from = i + 1
    }
  }
  return out
}
const bodies = (css, selector) =>
  rulesOf(css)
    .filter((r) => r.selectors.includes(selector) && r.media === '')
    .map((r) => r.body)
    .join('\n')
const value = (body, property) =>
  new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`).exec(body)?.[1].trim()

describe('the starter strip takes no room from the paper', () => {
  it('is out of the layout, open and shut and just after a press', () => {
    for (const box of [
      '.paint-starters-over',
      '.paint-starters',
      '.btn.paint-starters-open',
      '.paint-starters-shield',
    ])
      expect(value(bodies(STRIP, box), 'position'), box).toBe('absolute')
    /* and the two that stand for the whole paper cover the whole paper: the shield is an empty
       element, so without this it is a box of no size and catches nothing */
    for (const box of ['.paint-starters-over', '.paint-starters-shield'])
      expect(value(bodies(STRIP, box), 'inset'), box).toBe('0')
  })

  it('is placed against the board, and cut off by it', () => {
    const board = bodies(SITE, '.paint-board')
    expect(value(board, 'position')).toBe('relative')
    expect(value(board, 'overflow')).toBe('hidden')
  })

  it('goes under the question about an unsaved drawing, which owns the paper', () => {
    const strip = Number(value(bodies(STRIP, '.paint-starters-over'), 'z-index'))
    const offer = Number(value(bodies(SITE, '.paint-offer'), 'z-index'))
    expect(strip).toBeGreaterThan(0)
    expect(strip).toBeLessThan(offer)
  })
})

/**
 * ⚠️ THE PAPER CAN BE SHORT ON A TALL SCREEN. In a canvas window it may be squeezed to 6rem, and
 * the first version of these rules asked the screen, so there the panel was taller than the paper
 * and its top — the row with Hide in it — was cut off. How tall anything comes out is a
 * Browser-pane question; what is held here is that the paper is what is asked, and that what is
 * left on a short one is less.
 */
describe('the starter strip on a short paper', () => {
  /** the rules inside `@container paint-starters (max-height: …px)`, with that height */
  const short = rulesOf(STRIP).flatMap((r) => {
    const [, px] = /@container paint-starters \(max-height:\s*(\d+)px\)/.exec(r.media) ?? []
    return px ? [{ ...r, px: Number(px) }] : []
  })
  const goneAt = (selector) =>
    short.find((r) => r.selectors.includes(selector) && value(r.body, 'display') === 'none')?.px

  it('asks how tall the paper is, never how tall the screen is', () => {
    expect(value(bodies(STRIP, '.paint-starters-over'), 'container')).toBe('paint-starters / size')
    expect(rulesOf(STRIP).filter((r) => /@media[^{]*height/.test(r.media))).toEqual([])
    expect(short.length).toBeGreaterThan(0)
  })

  it('never grows past the top of the paper, where Hide is', () => {
    expect(value(bodies(STRIP, '.paint-starters'), 'max-height')).toBe('100%')
    /* what gives way is the row, which can only shrink because it scrolls */
    expect(value(bodies(STRIP, '.paint-starters-row'), 'overflow-x')).toBe('auto')
  })

  it('gives up the line first, then the heading and the pictures, and never a button', () => {
    const line = goneAt('.paint-starters-steps')
    const pictures = goneAt('.btn.paint-starter .art-thumb-box')
    expect(line).toBeGreaterThan(pictures)
    expect(goneAt('.paint-starters-head strong')).toBe(pictures)
    for (const button of ['.btn.paint-starter', '.btn.paint-starters-hide', '.paint-starters-head'])
      expect(goneAt(button), button).toBeUndefined()
    /* one line: the names, with Hide beside them */
    const panel = short.find((r) => r.selectors.includes('.paint-starters'))
    expect([panel.px, value(panel.body, 'flex-direction')]).toEqual([pictures, 'row'])
  })

  it('lets a press on the bare paper through to the paper', () => {
    expect(value(bodies(STRIP, '.paint-starters-over'), 'pointer-events')).toBe('none')
    expect(value(bodies(STRIP, '.paint-starters'), 'pointer-events')).toBe('auto')
  })

  it('keeps the finger’s 44px there too, by coming before it', () => {
    /* the same weight on both sides, so the later one wins */
    const all = rulesOf(STRIP).filter((r) => r.selectors.includes('.btn.paint-starter'))
    const squeezed = all.findLastIndex((r) => /@container/.test(r.media))
    const finger = all.findIndex((r) => /pointer:\s*coarse/.test(r.media))
    expect(squeezed).toBeGreaterThan(-1)
    expect(finger).toBeGreaterThan(squeezed)
    const [, n] = /^(\d+)px$/.exec(value(all[squeezed].body, 'min-height') ?? '') ?? []
    expect(Number(n)).toBeGreaterThanOrEqual(24)
  })
})

describe('the starter strip keeps still', () => {
  it('has no transition and no animation, so reduced motion has nothing to switch off', () => {
    /* the text with its comments taken out, or this would find the comment that says so */
    expect(STRIP).not.toMatch(/transition|animation|@keyframes/)
  })
})

describe('the starter strip under a thumb', () => {
  const BUTTONS = ['.btn.paint-starter', '.btn.paint-starters-hide', '.btn.paint-starters-open']
  const touch = rulesOf(STRIP).filter((r) => /pointer:\s*coarse/.test(r.media))

  it('gives every button 44px on a narrow screen AND on any screen a finger is used on', () => {
    for (const button of BUTTONS) {
      const mine = touch.filter((r) => r.selectors.includes(button))
      expect(mine.length, `${button} has a touch rule`).toBeGreaterThan(0)
      /* ⚠️ A WIDTH QUERY IS NOT A POINTER. On the width alone a tablet held in the hand gets the
         mouse's size — which every field on this site once did (CLAUDE.md §6) */
      expect(mine[0].media).toMatch(/max-width:\s*640px\s*\)\s*,\s*\(\s*pointer:\s*coarse/)
      /* in px: the root size is fluid here, so a rem is not a length a thumb can rely on */
      const [, n] = /^(\d+)px$/.exec(value(mine[0].body, 'min-height') ?? '') ?? []
      expect(Number(n), `${button} min-height`).toBeGreaterThanOrEqual(44)
    }
  })

  it('and never under the 24px floor with a mouse', () => {
    for (const button of BUTTONS.slice(1))
      for (const side of ['min-height', 'min-width']) {
        const [, n] = /^(\d+)px$/.exec(value(bodies(STRIP, button), side) ?? '') ?? []
        expect(Number(n), `${button} ${side}`).toBeGreaterThanOrEqual(24)
      }
  })

  it('scrolls its row rather than squeezing it or running off a phone', () => {
    expect(value(bodies(STRIP, '.paint-starters-row'), 'overflow-x')).toBe('auto')
    /* the buttons hold their width, or there would be nothing left to scroll */
    expect(value(bodies(STRIP, '.btn.paint-starter'), 'flex')).toBe('none')
  })
})
