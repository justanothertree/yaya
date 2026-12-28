import { describe, expect, it } from 'vitest'
import { CANOPY } from './canopy'
import { LEAF_REACH } from './canopyArt'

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
const roomSource = (
  import.meta.glob('./TreeOfLife.tsx', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >
)['./TreeOfLife.tsx']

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
      steps: [...body.matchAll(/([\d.%,\s]+|from|to)\s*\{([^}]*)\}/g)].map(([, at, said]) => ({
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

  /**
   * ⚠️ AN EASED SWAY IS A NEW PICTURE EVERY FRAME, AND THE BROWSER PAINTS EVERY ONE. So the swing
   * is cut into steps, and this holds the two ends that keep it both invisible and cheap. The
   * sizes come from the picture: the farthest thing a limb's leaves reach from the foot they turn
   * about, and the widest the picture is ever drawn (1007 pixels for its 1000 units at a 2560
   * window, measured 24 Dec 2026, so a unit is never more than about a pixel).
   */
  it('is cut into steps: none a jump anyone could see, and never so many it is every frame again', () => {
    const loops = starts.filter((r) =>
      r.said.some((d) => d.prop === 'animation' && /infinite/.test(d.value)),
    )
    expect(loops).toHaveLength(3)
    const farthest = CANOPY.reach[1] + LEAF_REACH
    const pixelsPerUnit = 1.01
    for (const r of loops) {
      const value = r.said.find((d) => d.prop === 'animation')!.value
      const [name, time] = value.split(/\s+/)
      expect(value, value).not.toMatch(/ease|linear|cubic-bezier/)
      const n = Number(value.match(/\bsteps\((\d+)\)/)?.[1])
      expect(n, value).toBeGreaterThanOrEqual(1)
      const f = frames.find((x) => x.name === name)!
      const points = f.steps
        .flatMap((st) =>
          st.at.map((at) => ({
            at: parseFloat(at),
            deg: Number(st.said[0].value.match(/rotate\((-?[\d.]+)deg\)/)![1]),
          })),
        )
        .sort((a, b) => a.at - b.at)
      expect(points[0].at).toBe(0)
      expect(points[points.length - 1].at).toBe(100)
      for (let i = 1; i < points.length; i++) {
        const turn = (Math.abs(points[i].deg - points[i - 1].deg) / n) * (Math.PI / 180)
        expect(turn * farthest * pixelsPerUnit, `${name} ${points[i].at}%`).toBeLessThan(0.5)
      }
      const perSecond = ((points.length - 1) * n) / parseFloat(time)
      expect(perSecond, value).toBeLessThanOrEqual(12)
      /* and it is still a swing that slows as it turns: the step by the peak is the smaller one */
      const peak = Math.max(...points.map((p) => p.deg))
      const [toPeak, fromRest] = [peak - points[1].deg, points[1].deg - points[0].deg]
      expect(points[2].deg).toBe(peak)
      expect(toPeak).toBeLessThan(fromRest)
    }
  })

  it('nothing fills forwards: a finished fade that holds its last frame keeps a layer for good', () => {
    for (const r of starts)
      for (const d of r.said.filter((x) => /^animation/.test(x.prop)))
        expect(d.value, `${r.sel}: ${d.value}`).not.toMatch(/\b(both|forwards)\b/)
    /* which is only safe because each fade ends where the shape rests: it names no end of its own */
    for (const f of frames.filter((x) => /-in$/.test(x.name))) {
      expect(f.steps.map((st) => st.at.join())).toEqual(['from'])
      expect(f.steps[0].said).toEqual([{ prop: 'opacity', value: '0' }])
    }
    expect(frames.filter((x) => /-in$/.test(x.name)).length).toBeGreaterThanOrEqual(2)
  })
})

/**
 * Two things are drawn for a moment: the line from the Root Bed to a limb, and the light on a limb
 * that has just taken something. The first must not move at all. The second is the one place where
 * somebody who asked for less motion is given something extra, because without it the site's rule
 * would leave them with less news than everybody else.
 */
describe('the line to a limb, and a limb just lit', () => {
  const plain = tree.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = [...plain.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].split(',').map((x) => x.trim()),
    said: declarations(`{${m[2]}}`),
  }))
  const saidBy = (sel: string) =>
    rules.filter((r) => r.selectors.includes(sel)).flatMap((r) => r.said)

  it('the line’s dots are still: nothing animates the dash, and it only fades in', () => {
    expect(saidBy('.tree-aim-line').filter((d) => /^(animation|transition)/.test(d.prop))).toEqual(
      [],
    )
    expect(saidBy('.tree-aim').filter((d) => /^animation/.test(d.prop))).toEqual([
      { prop: 'animation', value: 'tree-fade-in 0.2s ease-out' },
    ])
    expect(plain).not.toMatch(/stroke-dashoffset/)
  })

  it('the line is sized for the screen, and lets a press through to what is under it', () => {
    const line = saidBy('.tree-aim-line')
    expect(line.find((d) => d.prop === 'vector-effect')?.value).toBe('non-scaling-stroke')
    expect(line.find((d) => d.prop === 'stroke-width')?.value).toMatch(/^[\d.]+px$/)
    /* dots: a dash far shorter than the line is wide, which a round cap makes a circle */
    const [dash, gap] = line
      .find((d) => d.prop === 'stroke-dasharray')!
      .value.split(/\s+/)
      .map(Number)
    expect(dash).toBeLessThan(1)
    expect(gap).toBeGreaterThan(parseFloat(line.find((d) => d.prop === 'stroke-width')!.value) * 2)
    expect(line.find((d) => d.prop === 'stroke-linecap')?.value).toBe('round')
    expect(saidBy('.tree-aim').find((d) => d.prop === 'pointer-events')?.value).toBe('none')
  })

  it('the light rests at nothing and fades from lit, so no frame is held', () => {
    const glow = saidBy('.tree-limb-glow')
    expect(glow.find((d) => d.prop === 'opacity')?.value).toBe('0')
    const [name, time] = glow.find((d) => d.prop === 'animation')!.value.split(/\s+/)
    expect(name).toBe('tree-glow')
    const frames = plain.match(/@keyframes tree-glow \{([\s\S]*?\})\s*\}/)![1]
    expect(frames.replace(/\s+/g, ' ').trim()).toMatch(/^from \{ opacity: 0\.\d+; \}$/)
    /* and the room keeps it for longer than the fade lasts, or it would be cut off lit */
    const room = roomSource.match(/export const GLOW_MS = (\d+)/)
    expect(Number(room![1])).toBeGreaterThan(parseFloat(time) * 1000)
    expect(Number(room![1])).toBeLessThan(parseFloat(time) * 1000 + 600)
  })

  it('reduce motion is shown the same light, still: the one rule here that names the switch', () => {
    const named = rules.filter((r) => r.selectors.some((x) => /data-motion/.test(x)))
    expect(named.map((r) => r.selectors)).toEqual([[":root[data-motion='reduce'] .tree-limb-glow"]])
    /* it adds a still light and stops nothing: stopping is the site's rule's job, and a second
       copy of that here would be the one that drifts */
    expect(named[0].said.map((d) => d.prop)).toEqual(['opacity'])
    expect(Number(named[0].said[0].value)).toBeGreaterThan(0.3)
    expect(Number(named[0].said[0].value)).toBeLessThanOrEqual(0.6)
    /* the site's switch and the system's setting are one attribute, so one selector is both */
    expect(plain).not.toMatch(/prefers-reduced-motion/)
  })
})
