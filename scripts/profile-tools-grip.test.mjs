import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The profile editor's block tools and the grip, asked of the stylesheet.
 *
 * ⚠️ THE GRIP SAT ON TOP OF ✕ REMOVE. The grip hangs over every cell's top-right corner (z-index 4)
 * and the selected block's tools were pinned to that same corner (z-index 3), so the top of ✕ was
 * under it: a press on the upper part of Remove reached the grip, which lifts the block, and the
 * block stayed. The full editor was given its clearance first and Arrange mode kept the old
 * corner, so this asks it of BOTH.
 *
 * ⚠️ AND THE FIRST WAY OUT OF ITS WAY TOOK ARRANGE MODE'S NAMES. Arrange moved the tools LEFT by
 * the grip's clearance and grew the selected tile's padding by the same 0.25rem + 40px, which a
 * third-width tile does not have: on a page set to the column width the padding came to more than
 * the cell, so the name got nothing and the tile stuck out past its own cell. An Arrange tile is
 * nothing BUT its name. So there the tools go DOWN, under the grip, where the tile has height to
 * spare — and this asks three things of each pointer and width: the tools clear the grip; where
 * they share its column they stay inside the tile, because below it is the next row's grip; and
 * the selected tile's padding leaves its name room in the narrowest third-width cell there is.
 *
 * Vitest has no layout, so it reads the rules, each with the media query it sits in, and every
 * length is checked at both ends of the range the root font size can take here — 16px × 0.85 at
 * the smallest A− to 20px × 1.3 at the largest A+ — because these are sums of rem and px, and one
 * that is clear at both ends is clear between them.
 */

const css = readFileSync(join('src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** every style rule in source order, with the at-rules it sits inside */
const RULES = []
{
  const around = []
  let start = 0
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (c === ';') start = i + 1
    else if (c === '}') {
      if (!around.length) throw new Error('a } this reader cannot place')
      around.pop()
      start = i + 1
    } else if (c === '{') {
      const head = css.slice(start, i).trim()
      if (head.startsWith('@')) {
        around.push(head)
        start = i + 1
      } else {
        const end = css.indexOf('}', i)
        const body = css.slice(i + 1, end)
        if (body.includes('{'))
          throw new Error(`a nested rule in ${head}, which this does not read`)
        RULES.push({ sels: head.split(',').map((s) => s.trim()), body, around: [...around] })
        i = end
        start = end + 1
      }
    }
  }
  if (around.length) throw new Error('the stylesheet’s braces do not balance')
}

/** who is looking, as far as the media queries ask */
const WHO = {
  'a mouse, wide': { width: 1280, hover: 'hover', pointer: 'fine' },
  'a finger, wide': { width: 1024, hover: 'none', pointer: 'coarse' },
  'a mouse, narrow': { width: 600, hover: 'hover', pointer: 'fine' },
  'a phone': { width: 375, hover: 'none', pointer: 'coarse' },
}

/* a length in a media query is measured against the browser's default size, never the root's */
const queryPx = (v) => {
  const m = /^(\d*\.?\d+)(px|r?em)$/.exec(v)
  if (!m) throw new Error(`a media query length this test cannot read: ${v}`)
  return Number(m[1]) * (m[2] === 'px' ? 1 : 16)
}
const feature = (f, who) => {
  const m = /^\(\s*([a-z-]+)\s*:\s*([^)]+?)\s*\)$/.exec(f.trim())
  if (!m) throw new Error(`a media query this test cannot read: ${f}`)
  const [, name, value] = m
  if (name === 'min-width') return who.width >= queryPx(value)
  if (name === 'max-width') return who.width <= queryPx(value)
  if (name === 'hover') return value === who.hover
  if (name === 'pointer') return value === who.pointer
  throw new Error(`a media feature this test does not model: ${f}`)
}
const applies = (around, who) =>
  around.every((a) => {
    const m = /^@media\s+(.+)$/.exec(a)
    if (!m) throw new Error(`a rule inside ${a}, which this test does not model`)
    return m[1].split(',').some((q) => q.split(/\s+and\s+/).every((f) => feature(f, who)))
  })

/** the bodies of every rule naming exactly this selector that applies to `who`, in source order */
const rulesFor = (sel, who) =>
  RULES.filter((r) => r.sels.includes(sel) && applies(r.around, who)).map((r) => r.body)

/** the last value a set of rule bodies gives a property, as the cascade would for one selector */
const decl = (bodies, prop) => {
  let found = null
  for (const b of bodies)
    for (const m of b.matchAll(new RegExp(`(?:^|[\\s;])${prop}\\s*:\\s*([^;]+)`, 'g')))
      found = m[1].trim()
  return found
}

const VARS = Object.fromEntries(
  RULES.filter((r) => r.around.length === 0 && r.sels.includes(':root')).flatMap((r) =>
    [...r.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map((m) => [m[1], m[2].trim()]),
  ),
)

/** a length in px at this root size: px, rem, calc(), min(), max(), and the root's own var()s */
const px = (v, root) => {
  let s = v.trim()
  for (let n = 0; s.includes('var('); n++) {
    if (n > 9) throw new Error(`var() nested too deep in ${v}`)
    s = s.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*?))?\s*\)/g, (_, name, fallback) => {
      const got = VARS[name] ?? fallback
      if (got == null) throw new Error(`${name} is not set`)
      return `(${got})`
    })
  }
  const toks = s.match(/\d*\.?\d+(?:px|rem)?|[a-z]+\(|[-+*/(),]|\S/g) ?? []
  let i = 0
  const take = (want) => {
    const t = toks[i++]
    if (want && t !== want) throw new Error(`cannot read ${v}`)
    return t
  }
  const atom = () => {
    const t = take()
    if (t === '-') return -atom()
    if (t === '(' || t === 'calc(') {
      const x = sum()
      take(')')
      return x
    }
    if (t === 'min(' || t === 'max(') {
      const xs = [sum()]
      while (toks[i] === ',') {
        i++
        xs.push(sum())
      }
      take(')')
      return t === 'min(' ? Math.min(...xs) : Math.max(...xs)
    }
    const m = /^(\d*\.?\d+)(px|rem)?$/.exec(t ?? '')
    if (!m) throw new Error(`cannot read ${v}`)
    return Number(m[1]) * (m[2] === 'rem' ? root : 1)
  }
  const product = () => {
    let x = atom()
    while (toks[i] === '*' || toks[i] === '/') x = take() === '*' ? x * atom() : x / atom()
    return x
  }
  const sum = () => {
    let x = product()
    while (toks[i] === '+' || toks[i] === '-') x = take() === '+' ? x + product() : x - product()
    return x
  }
  const x = sum()
  if (i !== toks.length) throw new Error(`cannot read ${v}`)
  return x
}

/** a shorthand's values, with calc() and friends kept whole */
const words = (v) => {
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of v.trim()) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur) out.push(cur)
  return out
}
/* which of a shorthand's values each side takes — top, right, bottom, left — given one to four */
const PICK = [
  [0, 0, 0, 0],
  [0, 1, 0, 1],
  [0, 1, 2, 1],
  [0, 1, 2, 3],
]
const SIDE = { top: 0, right: 1, bottom: 2, left: 3 }
const sideOf = (v, side) => {
  const w = words(v)
  return w[PICK[w.length - 1][SIDE[side]]]
}
/** a border shorthand's width — `none` is none */
const edgeOf = (v) => (v ? (words(v).find((w) => /^\d/.test(w)) ?? '0') : '0')

const ROOTS = [16 * 0.85, 20 * 1.3]
const DESK = WHO['a mouse, wide']

/**
 * The grip's box. Its floor is 26px, but it holds one ⠿ at the inherited size with
 * `line-height: normal`, so at a large root the glyph sets its height instead — taken here,
 * generously, as 1.5 of the root size.
 */
const grip = (who, root) => {
  const g = rulesFor('.profile-canvas-grip', who)
  return {
    top: px(decl(g, 'top'), root),
    right: px(decl(g, 'right'), root),
    wide: px(decl(g, 'min-width'), root),
    tall: Math.max(
      px(decl(g, 'min-height'), root),
      1.5 * root + 2 * px(edgeOf(decl(g, 'border')), root),
    ),
  }
}

/** the tools in Arrange mode: where they are, and how tall the row is */
const tools = (who, root) => {
  const base = rulesFor('.profile-canvas-tools', who)
  const own = rulesFor('.profile-canvas.is-arranging .profile-canvas-tools', who)
  const btn = rulesFor('.profile-canvas-tools .btn', who)
  /* a row of buttons is as tall as its tallest, and ✕ is the one with a border */
  const edge = px(edgeOf(decl(rulesFor('.btn.btn-ghost', who), 'border')), root)
  const pad = decl(btn, 'padding')
  const text =
    px(decl(btn, 'font-size'), root) * Number(decl(btn, 'line-height')) +
    px(sideOf(pad, 'top'), root) +
    px(sideOf(pad, 'bottom'), root) +
    2 * edge
  const button = Math.max(text, px(decl(btn, 'min-height') ?? '0', root))
  const row = decl(base, 'padding')
  return {
    top: px(decl(own, 'top') ?? decl(base, 'top'), root),
    right: px(decl(own, 'right') ?? decl(base, 'right'), root),
    tall: button + px(sideOf(row, 'top'), root) + px(sideOf(row, 'bottom'), root),
  }
}

/** the selected tile in Arrange mode */
const tile = (who, root) => {
  const base = rulesFor('.profile-canvas-tile', who)
  const sel = rulesFor(
    '.profile-canvas.is-arranging .profile-canvas-cell.is-selected .profile-canvas-tile',
    who,
  )
  const pad = (side) =>
    decl(sel, `padding-${side}`) ??
    (decl(sel, 'padding') && sideOf(decl(sel, 'padding'), side)) ??
    decl(base, `padding-${side}`) ??
    sideOf(decl(base, 'padding'), side)
  return {
    tall: px(decl(sel, 'min-height') ?? decl(base, 'min-height'), root),
    padLeft: px(pad('left'), root),
    padRight: px(pad('right'), root),
    edge: px(edgeOf(decl(base, 'border')), root),
    em: px(decl(base, 'font-size'), root),
  }
}

/**
 * The narrowest third-width cell the page can have, for each gap it can have: the column width
 * (PAGE_WIDTHS), less the canvas's padding and border, cut into the grid's tracks. Below 700px the
 * grid is one column, a third is the whole width, and there is no cap to ask.
 */
const thirds = (who, root) => {
  const cap = decl(rulesFor(".profile-blocks-grid[data-page-w='column']", who), 'max-width')
  if (!cap) return []
  const canvas = rulesFor('.profile-canvas', who)
  const cpad = decl(canvas, 'padding')
  const inner =
    px(cap, root) -
    px(sideOf(cpad, 'left'), root) -
    px(sideOf(cpad, 'right'), root) -
    2 * px(edgeOf(decl(canvas, 'border')), root)
  const cols = Number(
    /^repeat\((\d+),\s*1fr\)$/.exec(
      decl(rulesFor('.profile-blocks-grid', who), 'grid-template-columns'),
    )[1],
  )
  const span = Number(
    /^span (\d+)$/.exec(decl(rulesFor('.profile-canvas-cell.is-small', who), 'grid-column'))[1],
  )
  const gaps = {
    'the Arrange gap': decl(rulesFor('.profile-canvas.is-arranging', who), 'gap'),
    'the tight gap': decl(rulesFor(".profile-blocks-grid[data-page-g='tight']", who), 'gap'),
    'the airy gap': decl(rulesFor(".profile-blocks-grid[data-page-g='airy']", who), 'gap'),
  }
  return Object.entries(gaps).map(([gap, g]) => {
    const between = px(g, root)
    const track = (inner - (cols - 1) * between) / cols
    return { gap, wide: span * track + (span - 1) * between }
  })
}

describe('the selected block’s tools and the grip', () => {
  it('the grip is where this test thinks it is: absolute, in the corner, above the tools', () => {
    const g = rulesFor('.profile-canvas-grip', DESK)
    expect(decl(g, 'position')).toBe('absolute')
    expect(Number(decl(g, 'z-index'))).toBeGreaterThan(
      Number(decl(rulesFor('.profile-canvas-tools', DESK), 'z-index')),
    )
    expect(px(decl(g, 'min-width'), 16)).toBeGreaterThan(0)
  })

  it('in the full editor, the tools end left of the grip', () => {
    const full = rulesFor('.profile-canvas:not(.is-arranging) .profile-canvas-tools', DESK)
    expect(full.length).toBeGreaterThan(0)
    expect(decl(full, 'right')).toBe('auto')
    for (const root of ROOTS) {
      const g = grip(DESK, root)
      const gap = px(sideOf(decl(full, 'margin'), 'right'), root) - g.right - g.wide
      expect(+gap.toFixed(2), `at a ${root}px root`).toBeGreaterThan(0)
    }
  })

  for (const [name, who] of Object.entries(WHO))
    it(`in Arrange mode, with ${name}: the tools clear the grip, and stay in the tile under it`, () => {
      for (const root of ROOTS) {
        const g = grip(who, root)
        const t = tools(who, root)
        /* a column of their own, beside the grip's: nothing above or below them to meet */
        if (t.right - g.right - g.wide > 0) continue
        const under = +(t.top - g.top - g.tall).toFixed(2)
        expect(under, `px below the grip at a ${root}px root`).toBeGreaterThan(0)
        /* ⚠️ and no lower than the tile goes: the next row's grip hangs into the gap below it */
        const inside = +(tile(who, root).tall - t.top - t.tall).toFixed(2)
        expect(inside, `px inside the tile at a ${root}px root`).toBeGreaterThanOrEqual(0)
      }
    })

  /**
   * ⚠️ NOT AGAINST ZERO. A padding that exactly fills its cell leaves a box with nothing in it,
   * which is the bug rather than a pass — so the floor is the tile's own em, about one character
   * of a name.
   */
  it('in Arrange mode, the selected tile leaves its name room in the narrowest third-width cell', () => {
    let asked = 0
    for (const [name, who] of Object.entries(WHO))
      for (const root of ROOTS)
        for (const cell of thirds(who, root)) {
          const k = tile(who, root)
          const room = cell.wide - k.padLeft - k.padRight - 2 * k.edge
          asked++
          expect(
            +(room - k.em).toFixed(2),
            `${name}, ${cell.gap}, a ${root}px root: ${room.toFixed(1)}px for the name in a ` +
              `${cell.wide.toFixed(1)}px cell`,
          ).toBeGreaterThan(0)
        }
    /* both wide pointers, three gaps, two roots — none of it may quietly drop out */
    expect(asked).toBe(12)
  })
})
