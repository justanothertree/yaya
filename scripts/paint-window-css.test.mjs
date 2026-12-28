import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Paint in a canvas window: how wide the paper and the tools come out, asked of the stylesheet's
 * own sums at every window width.
 *
 * ⚠️ THE PAPER WAS 18px WIDE. The rail layout caps a shaped paper at `100% - 22rem` so the tools
 * keep their column, and it is chosen by the VIEWPORT (`min-width: 64rem`). A canvas window is a
 * box somebody drags to any width on a wide screen, so a default window, 406px inside, passed the
 * media query and left the paper 406 - 387.55 = 18.45px (seen 23 Dec 2026, measured again on the
 * 24th in the Browser pane). The repair picks the layout from the window's own width instead.
 *
 * Vitest has no layout, so this reads the declarations out of src/index.css and works the
 * `min()`, `max()` and `calc()` out itself, with a window width for `100%` and a root size for
 * `rem`. That shares the stylesheet's TEXT with the browser and none of its arithmetic, and the
 * expectations are about the shape: a paper nobody could draw on, tools wider than their window,
 * two things that do not fit on the line they were put on. What it cannot see is flex wrapping
 * itself, which is why the same sweep was also run in the pane.
 */

const CSS = readFileSync(join('src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** every leaf rule, with the at-rules it sits inside */
const RULES = []
{
  const stack = []
  let from = 0
  for (let i = 0; i < CSS.length; i++) {
    const ch = CSS[i]
    if (ch === '{') {
      stack.push({ prelude: CSS.slice(from, i).trim(), bodyFrom: i + 1, nested: false })
      from = i + 1
    } else if (ch === '}') {
      const top = stack.pop()
      if (top && !top.nested) {
        RULES.push({
          selector: top.prelude.replace(/\s+/g, ' '),
          inside: stack.map((s) => s.prelude.replace(/\s+/g, ' ')),
          body: CSS.slice(top.bodyFrom, i),
        })
      }
      if (stack.length) stack[stack.length - 1].nested = true
      from = i + 1
    } else if (ch === ';') {
      from = i + 1
    }
  }
}

const rulesFor = (selector) => RULES.filter((r) => r.selector === selector)
const decl = (rule, name) => {
  const found = rule.body
    .split(';')
    .map((d) => d.trim())
    .filter((d) => d.startsWith(name + ':'))
  return found.length
    ? found[found.length - 1]
        .slice(name.length + 1)
        .replace(/\s+/g, ' ')
        .trim()
    : null
}
const only = (selector, where) => {
  const all = rulesFor(selector).filter((r) => (where ? r.inside.includes(where) : true))
  expect(all.length, `${selector}${where ? ` inside ${where}` : ''}`).toBe(1)
  return all[0]
}

/**
 * A CSS length expression worked out to pixels.
 * `pct` is what `100%` means, `rem` the root size, `vars` what each custom property holds.
 */
function px(text, { pct, rem, vars }) {
  const tokens = text.match(/--[\w-]+|[a-z]+(?=\()|-?\d*\.?\d+(?:px|rem|%)?|[(),+*/-]/g)
  let at = 0
  const peek = () => tokens[at]
  const take = (want) => {
    const t = tokens[at++]
    if (want && t !== want) throw new Error(`expected ${want} at ${at} in ${text}, got ${t}`)
    return t
  }
  const sum = () => {
    let v = product()
    while (peek() === '+' || peek() === '-') v = take() === '+' ? v + product() : v - product()
    return v
  }
  const product = () => {
    let v = atom()
    while (peek() === '*' || peek() === '/') v = take() === '*' ? v * atom() : v / atom()
    return v
  }
  const list = () => {
    const out = [sum()]
    while (peek() === ',') {
      take(',')
      out.push(sum())
    }
    return out
  }
  const atom = () => {
    const t = take()
    if (t === '(') {
      const v = sum()
      take(')')
      return v
    }
    if (t === 'calc') {
      take('(')
      const v = sum()
      take(')')
      return v
    }
    if (t === 'min' || t === 'max') {
      take('(')
      const all = list()
      take(')')
      return t === 'min' ? Math.min(...all) : Math.max(...all)
    }
    if (t === 'var') {
      take('(')
      const name = take()
      take(')')
      if (!(name in vars)) throw new Error(`no value for ${name} in ${text}`)
      const held = vars[name]
      return typeof held === 'number' ? held : px(held, { pct, rem, vars })
    }
    const m = /^(-?\d*\.?\d+)(px|rem|%)?$/.exec(t)
    if (!m) throw new Error(`cannot read ${t} in ${text}`)
    const n = Number(m[1])
    return m[2] === 'rem' ? n * rem : m[2] === '%' ? (n / 100) * pct : n
  }
  const v = sum()
  if (at !== tokens.length) throw new Error(`left over after ${at} in ${text}`)
  return v
}

const WIDE = '@media (min-width: 64rem)'
const WINDOW = '.paint-wrap.is-inwindow'
const TOOLS = `${WINDOW}:not(.tools-hidden) .paint-tools-panel`
const PAPER = `${WINDOW}:not(.tools-hidden) .paint-board`
const SHAPED = `${WINDOW}:not(.tools-hidden) .paint-board.has-shape`

/** the page's own rail and gap, read rather than typed in */
const pageRail = () => decl(only('.paint-wrap:not(.tools-hidden) .paint-tools-panel', WIDE), 'flex')
const railRem = () => Number(/^0 0 (\d+(?:\.\d+)?)rem$/.exec(pageRail())[1])
const gapRem = () => Number(/^(\d*\.?\d+)rem$/.exec(decl(rulesFor('.paint-wrap')[0], 'gap'))[1])

/** what one window makes of the three rules */
function laidOut(windowPx, rem, { paperH = 641, ar = 16 / 9 } = {}) {
  const stack = decl(only(WINDOW, WIDE), '--paint-stack')
  const vars = { '--paint-stack': stack, '--paint-h': paperH, '--paint-ar': ar }
  const tools = only(TOOLS, WIDE)
  const basis = /^0 0 (.+)$/.exec(decl(tools, 'flex'))[1]
  const cap = decl(tools, 'max-width')
  const env = { pct: windowPx, rem, vars }
  const toolsW = Math.min(px(basis, env), cap ? px(cap, env) : Infinity)
  const shapedW = Math.max(0, px(decl(only(SHAPED, WIDE), 'width'), env))
  const plainBasis = Math.max(0, px(/^1 1 (.+)$/.exec(decl(only(PAPER, WIDE), 'flex'))[1], env))
  return { toolsW, shapedW, plainBasis, rail: railRem() * rem, gap: gapRem() * rem }
}

/** the root size is fluid here: 13.6px at its smallest, and 17.6px was measured at 1280 wide */
const ROOTS = [13.6, 15, 16, 17.616, 19]
const WINDOWS = []
for (let w = 240; w <= 2000; w += 7) WINDOWS.push(w)

describe('Paint in a canvas window', () => {
  it('reads the evaluator against sums worked by hand', () => {
    const env = { pct: 400, rem: 10, vars: { '--a': 'calc(50% - 1rem)', '--n': 3 } }
    expect(px('calc(100% - 22rem)', env)).toBe(180)
    expect(px('min(100%, calc(var(--n) * 50), max(calc(100% - 22rem), var(--a)))', env)).toBe(150)
    expect(px('max(21rem, min(100%, calc((44rem - 100%) * 999)))', env)).toBe(400)
    expect(px('max(21rem, min(100%, calc((44rem - 100%) * 999)))', { ...env, pct: 500 })).toBe(210)
  })

  it('finds the three rules, in the block where the wrap is a row', () => {
    for (const sel of [WINDOW, TOOLS, PAPER, SHAPED]) only(sel, WIDE)
    /* ⚠️ below 64rem the wrap is a column and a flex basis is a height */
    for (const sel of [TOOLS, PAPER, SHAPED])
      expect(rulesFor(sel).filter((r) => !r.inside.includes(WIDE)).length, sel).toBe(0)
  })

  it('the measured window: 406px inside at a 17.616px root keeps its paper', () => {
    const { shapedW, toolsW } = laidOut(406, 17.616)
    /* it was 18.45px: 406 less the 22rem the rail is promised */
    expect(shapedW).toBeCloseTo(406, 5)
    expect(toolsW).toBeCloseTo(406, 5)
  })

  it('a shaped paper is never narrower than the tools beside it, the window, or its own shape', () => {
    for (const rem of ROOTS)
      for (const w of WINDOWS)
        for (const ar of [9 / 16, 3 / 4, 1, 16 / 9]) {
          const { shapedW, rail } = laidOut(w, rem, { ar })
          const least = Math.min(w, rail, 641 * ar)
          expect(
            shapedW,
            `window ${w}, root ${rem}, shape ${ar.toFixed(2)}`,
          ).toBeGreaterThanOrEqual(least - 1e-6)
        }
  })

  it('the tools are never wider than their window', () => {
    for (const rem of ROOTS)
      for (const w of WINDOWS)
        expect(laidOut(w, rem).toolsW, `window ${w}, root ${rem}`).toBeLessThanOrEqual(w + 1e-6)
  })

  it('at every width it is one layout or the other, and both rules agree which', () => {
    let side = 0
    let stacked = 0
    for (const rem of ROOTS)
      for (const w of WINDOWS) {
        const { toolsW, shapedW, plainBasis, rail, gap } = laidOut(w, rem)
        const said = `window ${w}, root ${rem}`
        if (toolsW + gap + shapedW <= w + 1e-6) {
          /* side by side: the tools are a rail, and an unshaped paper shares the line */
          side++
          expect(toolsW, said).toBeCloseTo(rail, 5)
          expect(shapedW, said).toBeGreaterThanOrEqual(rail)
          expect(plainBasis, said).toBe(0)
        } else {
          /* stacked: each takes a whole line, so neither can be left as a strip in an empty row */
          stacked++
          expect(toolsW, said).toBeCloseTo(w, 5)
          expect(shapedW, said).toBeCloseTo(Math.min(w, 641 * (16 / 9)), 5)
          expect(plainBasis, said).toBeCloseTo(w, 5)
        }
      }
    /* ⚠️ a sweep that only ever saw one layout proves nothing about the switch */
    expect(side).toBeGreaterThan(100)
    expect(stacked).toBeGreaterThan(100)
  })

  it('the switch is where the paper would be narrower than the rail, by the page’s own numbers', () => {
    const stack = decl(only(WINDOW, WIDE), '--paint-stack')
    const at = Number(/^calc\(\((\d+(?:\.\d+)?)rem - 100%\) \* \d+\)$/.exec(stack)[1])
    const cap = decl(only('.paint-wrap:not(.tools-hidden) .paint-board.has-shape', WIDE), 'width')
    const kept = Number(/calc\(100% - (\d+(?:\.\d+)?)rem\)/.exec(cap)[1])
    /* the page keeps `kept` rem for the rail and its gap, so the paper beats it from twice that */
    expect(kept).toBeGreaterThanOrEqual(railRem() + gapRem())
    expect(at).toBe(kept * 2)
  })
})
