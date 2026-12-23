import { describe, expect, it } from 'vitest'

/**
 * The tree's motion yields to "reduce motion", by the site's one rule rather than a copy of it.
 *
 * tree.css moves leaves, seasons and the keyboard's ring with plain transitions and keyframes, and
 * relies on index.css's `:root[data-motion='reduce']` rule to flatten them (motion.ts sets that
 * attribute from the system's prefers-reduced-motion and from the site's own switch). That only
 * holds while the site's rule is `!important` and tree.css's are not: an `!important` here would
 * win over it and keep the tree moving for somebody who asked it not to. The browser half is
 * checked in the Browser pane, which can set the attribute and read the computed durations; this
 * is the half that cannot drift unnoticed.
 */
const css = import.meta.glob(['./tree.css', '../index.css'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const tree = css['./tree.css']
const site = css['../index.css']

/** every `property: value` in a sheet, comments dropped */
const declarations = (sheet: string) =>
  [...sheet.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)].map(
    ([, prop, value]) => ({ prop, value: value.trim() }),
  )

describe('reduce motion reaches the tree', () => {
  it('the site’s rule flattens every animation and transition, and wins', () => {
    const block = site.match(/:root\[data-motion='reduce'\] \*,[\s\S]*?\{([\s\S]*?)\}/)
    expect(block, 'the blanket rule is gone from index.css').toBeTruthy()
    const said = declarations(`{${block![1]}}`)
    for (const prop of ['animation-duration', 'transition-duration'])
      expect(said.find((d) => d.prop === prop)?.value).toBe('1ms !important')
  })

  it('the tree moves, so there is something for it to flatten', () => {
    const moving = declarations(tree).filter((d) => /^(transition|animation)/.test(d.prop))
    expect(moving.length).toBeGreaterThanOrEqual(4)
  })

  it('and nothing the tree moves is !important, so nothing can outrank it', () => {
    for (const d of declarations(tree).filter((d) => /^(transition|animation)/.test(d.prop)))
      expect(d.value, `${d.prop}: ${d.value}`).not.toMatch(/!important/)
  })

  it('every animation it names has its keyframes in the same sheet', () => {
    const named = declarations(tree)
      .filter((d) => d.prop === 'animation' || d.prop === 'animation-name')
      .map((d) => d.value.split(/\s+/).find((w) => /^tree-/.test(w)))
    expect(named.length).toBeGreaterThan(0)
    for (const name of named) expect(tree).toContain(`@keyframes ${name} {`)
  })
})
