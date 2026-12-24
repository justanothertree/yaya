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

/**
 * The leaves stir (tree.css's tree-sway). Three things keep that from costing anybody anything:
 * it is only ever `transform` and `opacity`, which a browser can move without laying the page out
 * again; it is the leaves that turn and never the wood, since a branch growing from a limb's tip is
 * drawn outside that limb's group and would be left behind; and every loop begins and ends at rest,
 * so a tree whose motion is switched off is the same picture as one caught between two sways.
 */
describe('the sway', () => {
  const plain = tree.replace(/\/\*[\s\S]*?\*\//g, '')
  const frames = [...plain.matchAll(/@keyframes (tree-[\w-]+) \{([\s\S]*?)\n\}/g)].map(
    ([, name, body]) => ({
      name,
      steps: [...body.matchAll(/([\d%,\s]+|from|to)\s*\{([^}]*)\}/g)].map(([, at, said]) => ({
        at: at.split(',').map((x) => x.trim()),
        said: declarations(`{${said}}`),
      })),
    }),
  )
  /** every rule that starts an animation, with the selector it is on */
  const starts = [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, sel, body]) => ({ sel: sel.trim(), said: declarations(`{${body}}`) }))
    .filter((r) => r.said.some((d) => d.prop === 'animation'))

  it('every keyframe in the sheet moves only transform or opacity', () => {
    expect(frames.length).toBeGreaterThanOrEqual(4)
    for (const f of frames)
      for (const step of f.steps)
        for (const d of step.said)
          expect(['transform', 'opacity'], `${f.name}: ${d.prop}`).toContain(d.prop)
  })

  it('a loop begins and ends at rest, so stillness is not a different picture', () => {
    const loops = starts.filter((r) =>
      r.said.some((d) => d.prop === 'animation' && /infinite/.test(d.value)),
    )
    expect(loops.length).toBeGreaterThanOrEqual(3)
    for (const r of loops) {
      const name = r.said.find((d) => d.prop === 'animation')!.value.split(/\s+/)[0]
      const f = frames.find((x) => x.name === name)
      expect(f, name).toBeTruthy()
      const ends = f!.steps.find((st) => st.at.includes('0%') && st.at.includes('100%'))
      expect(ends, `${name} has no step that is both its start and its end`).toBeTruthy()
      expect(ends!.said).toEqual([{ prop: 'transform', value: 'rotate(0deg)' }])
      /* and it is small: a leaf stirs, it does not wave */
      for (const st of f!.steps)
        for (const d of st.said) {
          const deg = Number(d.value.match(/rotate\((-?[\d.]+)deg\)/)?.[1])
          expect(Math.abs(deg)).toBeLessThanOrEqual(2)
        }
    }
  })

  it('turns the leaves and never the limb, and leaves a bare branch still', () => {
    const loops = starts.filter((r) =>
      r.said.some((d) => d.prop === 'animation' && /infinite/.test(d.value)),
    )
    for (const r of loops) expect(r.sel, r.sel).toMatch(/\.tree-foliage$/)
    expect(loops.map((r) => r.sel.match(/is-(\w+)/)?.[1]).sort()).toEqual([
      'autumn',
      'spring',
      'summer',
    ])
    expect(loops.some((r) => /is-winter/.test(r.sel))).toBe(false)
  })
})
