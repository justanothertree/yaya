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
 * corner, so this asks it of BOTH: the tools' right edge must sit left of the grip's left edge.
 *
 * Vitest has no layout, so it reads the rules, and every length is checked across the whole range
 * the root font size can take here — 16px × 0.85 at the smallest A− to 20px × 1.3 at the largest
 * A+ — because a sum of rem and px is only "clear" if it is clear at both ends.
 */

const css = readFileSync(join('src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/* the body of every rule whose selector list names exactly this selector, media queries included */
const rulesFor = (sel) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, sels]) => sels.split(',').some((s) => s.trim() === sel))
    .map(([, , body]) => body)

/** the last value a set of rule bodies gives a property, as the cascade would for one selector */
const decl = (bodies, prop) => {
  let found = null
  for (const b of bodies)
    for (const m of b.matchAll(new RegExp(`(?:^|[\\s;])${prop}\\s*:\\s*([^;]+)`, 'g')))
      found = m[1].trim()
  return found
}

/** a length as rem and px parts: `0`, `12px`, `0.5rem`, `calc(0.5rem + 40px)` */
const length = (v) => {
  const s = v.replace(/^calc\((.*)\)$/, '$1')
  const out = { rem: 0, px: 0 }
  for (const [, sign, n, unit] of s.matchAll(/([+-]?)\s*(\d*\.?\d+)(rem|px)?/g)) {
    const k = sign === '-' ? -1 : 1
    if (unit === 'rem') out.rem += k * Number(n)
    else if (unit === 'px' || Number(n) === 0) out.px += k * Number(n)
    else throw new Error(`no unit in ${v}`)
  }
  return out
}
const at = (l, root) => l.rem * root + l.px

/** the shorthand's right-hand value, with calc() kept whole */
const marginRight = (v) => {
  const parts = v.match(/calc\([^)]*\)|\S+/g)
  return parts.length === 1 ? parts[0] : parts[1]
}

const ROOTS = [16 * 0.85, 20 * 1.3]

const grip = rulesFor('.profile-canvas-grip')
const gripRight = length(decl(grip, 'right'))
const gripWide = length(decl(grip, 'min-width'))

const clears = (toolsRight) =>
  ROOTS.map((r) => ({
    root: r,
    /* px between the tools' right edge and the grip's left edge; under 0 is overlap */
    gap: +(at(toolsRight, r) - at(gripRight, r) - at(gripWide, r)).toFixed(2),
  }))

describe('the selected block’s tools and the grip', () => {
  it('the grip is where this test thinks it is: absolute, in the corner, above the tools', () => {
    expect(decl(grip, 'position')).toBe('absolute')
    expect(Number(decl(grip, 'z-index'))).toBeGreaterThan(
      Number(decl(rulesFor('.profile-canvas-tools'), 'z-index')),
    )
    expect(at(gripWide, 16)).toBeGreaterThan(0)
  })

  it('in the full editor, the tools end left of the grip', () => {
    const tools = rulesFor('.profile-canvas:not(.is-arranging) .profile-canvas-tools')
    expect(tools.length).toBeGreaterThan(0)
    expect(decl(tools, 'right')).toBe('auto')
    const right = length(marginRight(decl(tools, 'margin')))
    for (const c of clears(right)) expect(c.gap, `at a ${c.root}px root`).toBeGreaterThan(0)
  })

  it('and in Arrange mode too', () => {
    /* a rule of its own if Arrange has one, otherwise the tools' own corner */
    const own = decl(rulesFor('.profile-canvas.is-arranging .profile-canvas-tools'), 'right')
    const right = length(own ?? decl(rulesFor('.profile-canvas-tools'), 'right'))
    for (const c of clears(right)) expect(c.gap, `at a ${c.root}px root`).toBeGreaterThan(0)
  })
})
