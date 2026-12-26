import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * Where the armed dropper's words land, asked of the markup and the stylesheet.
 *
 * ⚠️ A LINE THAT APPEARS WHEN YOU PRESS SOMETHING MUST NOT APPEAR ABOVE THE THING YOU PRESSED.
 * "Choose a spot on the picture to copy its colour." came off the 💧 button onto a line of its
 * own, and the line went in the tools panel beside the room's other note. In the rail (64rem and
 * up, tools showing) that panel is a flex column ordered by row — the bar 0, the colour row 1, the
 * layers 2 — and a line with no order of its own is 0, so it rendered ABOVE the colour row: arming
 * the dropper dropped the button it lives in by a line and the panel's gap, and the second press,
 * to cancel, landed on the swatches — a new colour, with the dropper still armed. Below 64rem the
 * same line landed after the row, so only the layout nobody had looked at was wrong.
 *
 * Inside the row, after the button, no order any breakpoint gives the panel's rows can put the
 * line above the button: it moves with the row. That is the property this holds, in two halves —
 * the markup puts the line there, and no `order` rule reaches inside the row to undo it.
 *
 * Vitest has no layout, so this cannot see a pixel; whether the line reads well at 375 and 1440
 * is a Browser-pane question. TypeScript's own parser reads the JSX, so "inside" means the tree
 * says so, not a count of `<div`s past an apostrophe.
 */

const FILE = join('src', 'sections', 'PaintRoom.tsx')
const tree = ts.createSourceFile(
  FILE,
  readFileSync(FILE, 'utf8'),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
)

const ELEMENTS = []
;(function visit(node) {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) ELEMENTS.push(node)
  ts.forEachChild(node, visit)
})(tree)

const opening = (el) => (ts.isJsxElement(el) ? el.openingElement : el)
const tagOf = (el) => opening(el).tagName.getText(tree)
/** an attribute as written — `"…"` or `{…}` — or null where the element has none */
const attrOf = (el, name) => {
  const a = opening(el).attributes.properties.find(
    (p) => ts.isJsxAttribute(p) && p.name.getText(tree) === name,
  )
  return a ? (a.initializer?.getText(tree) ?? '{true}') : null
}
/** the box an element sits in: its nearest enclosing element, through `{cond && …}` and `<>` */
const boxOf = (el) => {
  for (let n = el.parent; n; n = n.parent) if (ts.isJsxElement(n)) return n
  return null
}
const where = (el) => `${FILE}:${tree.getLineAndCharacterOfPosition(el.getStart(tree)).line + 1}`

const ROWS = ELEMENTS.filter(
  (el) => tagOf(el) === 'div' && attrOf(el, 'className') === '"paint-row paint-draw"',
)
const DROPPERS = ELEMENTS.filter(
  (el) => tagOf(el) === 'button' && attrOf(el, 'aria-pressed') === '{dropper}',
)
const LINES = ELEMENTS.filter(
  (el) => tagOf(el) === 'p' && /Choose a spot on the picture/.test(el.getText(tree)),
)

describe("the armed dropper's line", () => {
  it('finds the row, the button and the line, one of each', () => {
    expect(ROWS.length, 'the colour row, `paint-row paint-draw`').toBe(1)
    expect(DROPPERS.length, 'the 💧 Copy a colour switch').toBe(1)
    expect(LINES.length, 'the line that says what the armed dropper is waiting for').toBe(1)
  })

  it('sits in the row that holds the button, after the button', () => {
    const [row] = ROWS
    const [button] = DROPPERS
    const [line] = LINES
    expect(boxOf(button), `${where(button)} — the dropper lives in the colour row`).toBe(row)
    expect(
      boxOf(line) === row,
      `${where(line)} is in ${boxOf(line) ? where(boxOf(line)) : 'nothing'} — a sibling of the row is ordered against it, and in the rail that put it above the button`,
    ).toBe(true)
    expect(
      line.getStart(tree) > button.getEnd(),
      'after the button in the row, so arming it never moves the button',
    ).toBe(true)
  })

  /* ⚠️ FULLSCREEN HIDES THE PROSE AND KEEPS THIS. Fullscreen keeps the tools — an overlay on a
     phone, the rail on a wide screen — and a touch screen has no `copy` cursor, so this line is
     the only thing that says the next tap on the picture takes a colour rather than painting one.
     It is read while drawing, which is exactly what the hide is not for. */
  it('is a note in the row, which fullscreen shows while it hides the rest of the prose', () => {
    expect(attrOf(LINES[0], 'className')).toMatch(/(^|[\s"'])paint-note(?=[\s"']|$)/)
    const shown = (selector) => DISPLAYS.filter((d) => d.selector === selector).map((d) => d.value)
    for (const full of ['.paint-wrap:fullscreen', '.paint-wrap.is-full']) {
      expect(shown(`${full} .paint-note`), `${full}: the room's other notes still go`).toEqual([
        'none',
      ])
      expect(
        shown(`${full} .paint-row > .paint-note`),
        `${full}: the armed dropper's line stays, by a rule that outranks the hide`,
      ).toEqual(['block'])
    }
  })
})

/**
 * The line under "Guide layer", which went wrong the same way and in the same layout.
 *
 * ⚠️ IT WAS PUT AFTER THE LAYER ROW, where the panel's order is what places it: above the row in the
 * rail, so pressing the switch moved it down a line, and nowhere at all in full screen. What that
 * line says is that the layer is left out of what you save. The rule is the dropper's rule, so it is
 * held here rather than in a second file that would have to agree with this one.
 */
describe('the line under Guide layer', () => {
  const ROW = ELEMENTS.filter(
    (el) => tagOf(el) === 'div' && attrOf(el, 'className') === '"paint-row paint-select"',
  )
  const SWITCH = ELEMENTS.filter(
    (el) => tagOf(el) === 'button' && attrOf(el, 'onClick') === '{toggleGuide}',
  )
  const SAYS = ELEMENTS.filter(
    (el) => tagOf(el) === 'p' && /You see a guide layer while you draw/.test(el.getText(tree)),
  )

  it('is one line and one switch, in the layer row, the line after the switch', () => {
    expect([SWITCH.length, SAYS.length]).toEqual([1, 1])
    const row = boxOf(SWITCH[0])
    expect(ROW, `${where(SWITCH[0])} — the switch lives in the layer row`).toContain(row)
    expect(
      boxOf(SAYS[0]) === row,
      `${where(SAYS[0])} — beside the row it is ordered against it, above the switch in the rail`,
    ).toBe(true)
    expect(SAYS[0].getStart(tree)).toBeGreaterThan(SWITCH[0].getEnd())
  })

  /* ⚠️ the switch writes "guide" on the chip before it, and with one layer that wider chip pushed
     "+ layer" to where the switch had been: a second press, to change your mind, added a layer */
  it('and nothing the switch writes on a chip can move the switch', () => {
    const add = ELEMENTS.filter(
      (el) => tagOf(el) === 'button' && attrOf(el, 'onClick') === '{addLayer}',
    )
    const breaks = ELEMENTS.filter((el) => attrOf(el, 'className') === '"paint-line-break"')
    const chips = ELEMENTS.filter((el) => attrOf(el, 'className') === '"paint-layer-tag"')
    expect([add.length, breaks.length, chips.length]).toEqual([1, 1, 1])
    expect([boxOf(add[0]), boxOf(breaks[0])]).toEqual([ROW[0], ROW[0]])
    const order = [chips[0], breaks[0], add[0], SWITCH[0]].map((el) => el.getStart(tree))
    expect(order, 'the chips, the break, then the two buttons').toEqual(
      [...order].sort((a, b) => a - b),
    )
    expect(CSS).toMatch(/\.paint-line-break\s*\{[^}]*flex:\s*0 0 100%/)
  })

  it('is a note, which is what full screen brings back inside a row', () => {
    expect(attrOf(SAYS[0], 'className')).toMatch(/(^|[\s"'])paint-note(?=[\s"']|$)/)
  })
})

/** split at a character, but never inside (…) or […] — `:not(a, b)` is one selector */
function splitTop(text, at) {
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (depth === 0 && at.test(ch)) {
      out.push(cur, ch)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

/**
 * A selector as its compounds and the combinators between them: `.a:not(.b) > .c d` gives
 * compounds ['.a:not(.b)', '.c', 'd'] and combinators ['>', ' '].
 */
function compoundsOf(selector) {
  const parts = splitTop(selector.trim().replace(/\s*([>+~])\s*/g, '$1'), /[\s>+~]/)
  const compounds = []
  const combinators = []
  for (let i = 0; i < parts.length; i += 2) {
    compounds.push(parts[i])
    if (i + 1 < parts.length) combinators.push(parts[i + 1])
  }
  return { compounds, combinators }
}

const CSS = readFileSync(join('src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
/** every selector, one at a time, of every innermost rule that declares `order` */
const ORDERED = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((m) => /(^|[;\s])order\s*:/.test(m[2]))
  .flatMap((m) => splitTop(m[1], /,/).filter((s, i) => i % 2 === 0))
  .map((s) => s.trim().replace(/\s+/g, ' '))
  .filter(Boolean)

/** every selector of every innermost rule that sets `display`, with the value it sets */
const DISPLAYS = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((m) => {
  const value = /(?:^|[;\s])display\s*:\s*([^;]+)/.exec(m[2])?.[1].trim()
  if (!value) return []
  return splitTop(m[1], /,/)
    .filter((s, i) => i % 2 === 0)
    .map((s) => ({ selector: s.trim().replace(/\s+/g, ' '), value }))
})

const ROW_CLASS = /\.paint-(?:row|draw|select)(?![\w-])/
/**
 * Whether an `order` rule can reach the line or the button inside the colour row: a rule about
 * the dropper itself, one about anything INSIDE a row, or one about a note that is not limited to
 * a note whose parent is something other than a row.
 */
function reachesInsideTheRow(selector) {
  const { compounds, combinators } = compoundsOf(selector)
  const subject = compounds[compounds.length - 1]
  if (/\.paint-dropper(?![\w-])/.test(subject)) return true
  if (compounds.slice(0, -1).some((c) => ROW_CLASS.test(c))) return true
  if (/\.paint-note(?![\w-])/.test(subject))
    return !(
      combinators[combinators.length - 1] === '>' &&
      !ROW_CLASS.test(compounds[compounds.length - 2])
    )
  return false
}

describe('no order rule reaches inside the colour row', () => {
  it('finds the rows it is about', () => {
    /* a floor, so a rule reader that stopped matching cannot pass by finding nothing: the colour
       row is ordered in both stacked layouts and in the rail */
    expect(ORDERED.filter((s) => /\.paint-draw(?![\w-])/.test(s)).length).toBeGreaterThanOrEqual(2)
    expect(ORDERED.filter((s) => /\.paint-note(?![\w-])/.test(s)).length).toBeGreaterThanOrEqual(2)
  })

  it('reads a selector the way the cascade would', () => {
    /* a checker that has not been made to fail is a checker reporting that it ran (CLAUDE.md §2) */
    expect(reachesInsideTheRow('.paint-wrap:not(.tools-hidden) > .paint-note')).toBe(false)
    expect(reachesInsideTheRow('.paint-wrap > .paint-note')).toBe(false)
    expect(reachesInsideTheRow('.paint-wrap:not(.tools-hidden) .paint-row.paint-draw')).toBe(false)
    expect(reachesInsideTheRow('.paint-row.paint-pet-guide')).toBe(false)
    expect(reachesInsideTheRow('.paint-tools-panel .paint-note')).toBe(true)
    expect(reachesInsideTheRow('.paint-note')).toBe(true)
    expect(reachesInsideTheRow('.paint-row.paint-draw > .paint-note')).toBe(true)
    expect(reachesInsideTheRow('.paint-wrap .paint-draw .btn')).toBe(true)
    expect(reachesInsideTheRow('.paint-dropper')).toBe(true)
  })

  it('leaves the line and the button in the order the markup gives them', () => {
    expect(
      ORDERED.filter(reachesInsideTheRow),
      'an order inside the colour row can put the line above the button it describes',
    ).toEqual([])
  })
})
