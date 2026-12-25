// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { branchTree, flatten, type BranchNode, type ChronicleBranch, type Filed } from './branches'
import { canopy } from './canopy'
import { leafKinds, lineageOf } from './canopyArt'
import { BED_LEAVES, TreeCanopy } from './TreeCanopy'
import { stressTree } from './treeStress.fixture'
import type { Season } from './vitality'

/**
 * The picture as it is drawn: which shapes a limb gets for its season and for what is filed in it,
 * what a big tree leaves out, and what the pot shows. canopyArt.test.ts holds the geometry; this
 * is the wiring between it and the page, where a shape that is asked for by a name nobody drew
 * draws nothing and says nothing.
 *
 * ⚠️ THE COLOURS ARE CHECKED HERE TOO, AGAINST THE STYLESHEET ITSELF. An SVG shape with no rule is
 * solid black, on a page that is nearly black: it would not look wrong, it would look absent. So
 * every shape this draws is asked which rule in tree.css paints it.
 */

const css = import.meta.glob(['./tree.css', '../index.css'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const sheet = css['./tree.css'].replace(/\/\*[\s\S]*?\*\//g, '')
const site = css['../index.css'].replace(/\/\*[\s\S]*?\*\//g, '')

afterEach(cleanup)

const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter']
const F = (activities: number, goals: number, routines: number, notes: number): Filed => ({
  activities,
  goals,
  routines,
  notes,
})
const row = (id: string, parent: string | null, sort: number, filed: Filed): ChronicleBranch => ({
  id,
  parent,
  name: `Name of ${id}`,
  description: `About ${id}`,
  keywords: [`${id}-word`],
  synonyms: [`${id}-also`],
  rootWords: [`${id}-root`],
  private: sort % 2 === 0,
  hidden: sort % 2 === 0,
  sort,
  colour: '#3a7d44',
  archived: false,
  filed,
})
/** twelve branches, three deep, holding every kind of thing in different numbers */
const GARDEN = [
  row('family', null, 1, F(6, 2, 2, 9)),
  row('kids', 'family', 1, F(2, 1, 1, 4)),
  row('school', 'kids', 1, F(1, 0, 0, 2)),
  row('health', null, 2, F(9, 3, 4, 2)),
  row('fitness', 'health', 1, F(5, 2, 2, 0)),
  row('sleep', 'health', 2, F(0, 1, 1, 1)),
  row('work', null, 3, F(12, 4, 3, 14)),
  row('meetings', 'work', 1, F(1, 0, 2, 3)),
  row('craft', 'work', 2, F(3, 2, 0, 6)),
  row('music', null, 4, F(3, 1, 0, 1)),
  row('guitar', 'music', 1, F(0, 0, 1, 0)),
  row('garden', null, 5, F(0, 0, 0, 0)),
]

type Drawn = {
  svg: SVGSVGElement
  nodes: BranchNode[]
  limb: (id: string) => Element
  picked: ReturnType<typeof vi.fn>
}
const draw = (
  rows: ChronicleBranch[],
  season: Season | ((n: BranchNode, i: number) => Season),
  over: Partial<Parameters<typeof TreeCanopy>[0]> = {},
  only: keyof Filed | null = null,
): Drawn => {
  const tree = branchTree(rows)
  const nodes = flatten(tree)
  const picked = vi.fn()
  const { container } = render(
    <TreeCanopy
      shape={canopy(tree)}
      kinds={new Map(nodes.map((n) => [n.id, leafKinds(n.filed, only)]))}
      seasons={
        new Map(nodes.map((n, i) => [n.id, typeof season === 'string' ? season : season(n, i)]))
      }
      selected={null}
      cursor={null}
      lit={null}
      bed={7}
      bedKinds="ngrang"
      onPick={picked}
      {...over}
    />,
  )
  const svg = container.querySelector('svg')! as unknown as SVGSVGElement
  /* the limbs are drawn in the list's order, which is how the room finds one */
  const limbs = [...svg.querySelectorAll('.tree-limb')]
  return { svg, nodes, picked, limb: (id) => limbs[nodes.findIndex((n) => n.id === id)] }
}
const hrefs = (el: Element, sel: string) =>
  [...el.querySelectorAll(sel)].map((u) => u.getAttribute('href'))

describe('a limb in each season', () => {
  it('summer: a leaf for each thing, in its own kind’s shape, up to nine, and a crown at the tip', () => {
    const d = draw(GARDEN, 'summer')
    for (const n of d.nodes) {
      const kinds = leafKinds(n.filed, null)
      expect(hrefs(d.limb(n.id), '.tree-leaf'), n.id).toEqual(
        [...kinds].map((k) => `#tol-leaf-${k}`),
      )
      expect(kinds.length).toBeLessThanOrEqual(9)
      expect(d.limb(n.id).querySelectorAll('.tree-crown')).toHaveLength(1)
      expect(d.limb(n.id).querySelectorAll('.tree-bud, .tree-fallen')).toHaveLength(0)
    }
    /* and the four kinds really are four shapes */
    expect(new Set(hrefs(d.limb('family'), '.tree-leaf')).size).toBe(4)
  })

  it('spring: the same shapes, six at most, and no crown yet', () => {
    const d = draw(GARDEN, 'spring')
    for (const n of d.nodes) {
      const kinds = leafKinds(n.filed, null).slice(0, 6)
      expect(hrefs(d.limb(n.id), '.tree-leaf'), n.id).toEqual(
        [...kinds].map((k) => `#tol-leaf-${k}`),
      )
      expect(d.limb(n.id).querySelectorAll('.tree-crown, .tree-fallen')).toHaveLength(0)
      /* winter's buds are winter's; the only bud a spring limb may carry is an empty one's */
      expect(d.limb(n.id).querySelectorAll('.tree-bud:not(.is-new)')).toHaveLength(0)
      expect(d.limb(n.id).querySelectorAll('.tree-bud.is-new'), n.id).toHaveLength(kinds ? 0 : 1)
    }
    expect(d.limb('work').querySelectorAll('.tree-leaf')).toHaveLength(6)
  })

  it('autumn: four narrow leaves at most, whatever was filed, and one or two let go', () => {
    const d = draw(GARDEN, 'autumn')
    for (const n of d.nodes) {
      const leaves = hrefs(d.limb(n.id), '.tree-leaf')
      const things = leafKinds(n.filed, null).length
      expect(leaves).toHaveLength(Math.min(4, things))
      expect(new Set(leaves).size).toBeLessThanOrEqual(1)
      for (const h of leaves) expect(h).toBe('#tol-leaf-autumn')
      const down = d.limb(n.id).querySelectorAll('.tree-fallen')
      if (things >= 2) expect(down.length === 1 || down.length === 2, n.id).toBe(true)
      else expect(down, n.id).toHaveLength(0)
      expect(d.limb(n.id).querySelectorAll('.tree-crown, .tree-bud:not(.is-new)')).toHaveLength(0)
      expect(d.limb(n.id).querySelectorAll('.tree-bud.is-new'), n.id).toHaveLength(things ? 0 : 1)
    }
    /* a branch with one thing in it has not shed anything */
    expect(d.limb('guitar').querySelectorAll('.tree-leaf')).toHaveLength(1)
    expect(d.limb('guitar').querySelectorAll('.tree-fallen')).toHaveLength(0)
  })

  it('winter: bare, but not empty: three to five buds, and two leaves left as outlines', () => {
    const d = draw(GARDEN, 'winter')
    for (const n of d.nodes) {
      const leaves = hrefs(d.limb(n.id), '.tree-leaf')
      expect(leaves).toHaveLength(Math.min(2, leafKinds(n.filed, null).length))
      for (const h of leaves) expect(h).toBe('#tol-leaf-bare')
      const buds = d.limb(n.id).querySelectorAll('.tree-bud').length
      expect(buds).toBeGreaterThanOrEqual(3)
      expect(buds).toBeLessThanOrEqual(5)
      expect(d.limb(n.id).querySelectorAll('.tree-crown, .tree-fallen')).toHaveLength(0)
    }
    /* a branch with nothing in it still has its buds */
    expect(d.limb('garden').querySelectorAll('.tree-leaf')).toHaveLength(0)
    expect(d.limb('garden').querySelectorAll('.tree-bud').length).toBeGreaterThanOrEqual(3)
  })

  it('a branch with nothing filed shows one bud at its tip, so a new tree is not bare wood', () => {
    const tipOf = (limb: Element) => {
      const n = limb
        .querySelector('.tree-hit')!
        .getAttribute('d')!
        .match(/-?[\d.]+/g)!
        .map(Number)
      return { x: n[4], y: n[5] }
    }
    for (const season of ['spring', 'autumn'] as const) {
      const d = draw(GARDEN, season)
      const empty = d.limb('garden')
      const buds = [...empty.querySelectorAll('.tree-bud.is-new')]
      expect(buds, season).toHaveLength(1)
      expect(empty.querySelectorAll('use'), season).toHaveLength(0)
      /* at the tip of the limb it is on, not somewhere in the picture */
      const [tip, at] = [
        tipOf(empty),
        { x: +buds[0].getAttribute('cx')!, y: +buds[0].getAttribute('cy')! },
      ]
      expect(Math.hypot(at.x - tip.x, at.y - tip.y), season).toBeLessThan(4)
      /* and only there: a branch with anything in it has leaves to say so */
      expect(d.svg.querySelectorAll('.tree-bud.is-new'), season).toHaveLength(1)
      cleanup()
    }
    /* summer has its crown at the tip and winter its own buds: neither gets a second thing there */
    for (const season of ['summer', 'winter'] as const) {
      expect(draw(GARDEN, season).svg.querySelectorAll('.tree-bud.is-new'), season).toHaveLength(0)
      cleanup()
    }
    /* a whole new tree: every branch empty, every branch with its bud */
    const sapling = draw(
      GARDEN.map((r) => ({ ...r, filed: F(0, 0, 0, 0) })),
      'spring',
    )
    expect(sapling.svg.querySelectorAll('.tree-bud.is-new')).toHaveLength(GARDEN.length)
  })

  it('says its season without colour: the wood bends differently in each of the four', () => {
    const wood = (s: Season) => draw(GARDEN, s).limb('work').querySelector('.tree-wood')!
    const shapes = SEASONS.map((s) => wood(s).getAttribute('d'))
    expect(new Set(shapes).size).toBe(4)
    for (const d of shapes) expect(d).toMatch(/^M [\d. -]+ L /)
  })

  it('the filter strip’s kind is the only shape on the tree', () => {
    const d = draw(GARDEN, 'summer', {}, 'goals')
    const all = hrefs(d.svg as unknown as Element, '.tree-limb .tree-leaf')
    expect(all.length).toBe(GARDEN.reduce((n, r) => n + Math.min(9, r.filed.goals), 0))
    for (const h of all) expect(h).toBe('#tol-leaf-g')
  })
})

describe('the shapes', () => {
  it('every shape a leaf asks for is drawn in the picture’s own defs, and none is left over', () => {
    const asked = new Set<string>()
    let defs: Element | null = null
    for (const s of SEASONS) {
      const d = draw(GARDEN, s)
      defs = d.svg.querySelector('defs')
      for (const u of d.svg.querySelectorAll('use')) {
        const href = u.getAttribute('href')!
        expect(href.startsWith('#tol-')).toBe(true)
        expect(defs!.querySelector(`[id="${href.slice(1)}"]`), `${s} ${href}`).toBeTruthy()
        asked.add(href.slice(1))
      }
      /* the glow behind the tree is filled from a gradient that is there too */
      const fill = d.svg.querySelector('.tree-hearth')!.getAttribute('fill')!
      expect(defs!.querySelector(`[id="${fill.slice(5, -1)}"]`)).toBeTruthy()
      cleanup()
    }
    const drawn = [...defs!.querySelectorAll('g[id]')].map((g) => g.id)
    expect(drawn.sort()).toEqual([...asked].sort())
    expect(drawn).toHaveLength(7)
  })

  it('every shape has a rule in tree.css that paints it, so none is the browser’s black', () => {
    /* every selector in tree.css whose rule sets a paint, asked of the shape itself: a rule for
       `.is-winter .tree-wood` paints a bare limb's wood and says nothing about a summer one */
    const paints = [...sheet.matchAll(/([^{}@]+)\{([^{}]*)\}/g)]
      .filter((m) => /(^|[\s;])(fill|stroke|stop-color)\s*:/.test(m[2]))
      .flatMap((m) => m[1].split(',').map((sel) => sel.trim()))
      .filter((sel) => /\.tree-/.test(sel))
    expect(paints.length).toBeGreaterThan(30)
    const painted = (el: Element) =>
      paints.some((sel) => {
        try {
          return el.matches(sel)
        } catch {
          return false
        }
      })
    const seen = new Set<string>()
    for (const s of SEASONS) {
      const d = draw(GARDEN, s, { selected: 'work', cursor: 'kids' })
      for (const el of d.svg.querySelectorAll('path, circle, rect, text, stop')) {
        if (el.getAttribute('fill')) continue
        /* a round in a cloud has no class of its own: its group is what is painted */
        const owner = el.getAttribute('class') ? el : el.closest('[class]')!
        const classes = owner.getAttribute('class')!.split(/\s+/)
        const own = classes.filter((c) => c.startsWith('tree-'))
        expect(own.length, el.outerHTML.slice(0, 80)).toBeGreaterThan(0)
        expect(painted(owner), `${s}: no rule paints .${classes.join('.')}`).toBe(true)
        for (const c of own) seen.add(c)
      }
      cleanup()
    }
    /* and the sweep saw the whole picture, not an empty one */
    for (const c of [
      'tree-wood',
      'tree-trunk',
      'tree-grain',
      'tree-leaf-fill',
      'tree-leaf-hi',
      'tree-leaf-vein',
      'tree-leaf-eye',
      'tree-leaf-line',
      'tree-bud',
      'tree-cloud',
      'tree-bowl',
      'tree-soil',
      'tree-moss',
      'tree-rim',
      'tree-shelf',
      'tree-bed-dot',
      'tree-bed-count',
      'tree-hit',
      'tree-limb-halo',
      'tree-limb-ring',
      'tree-hearth-in',
    ])
      expect(seen.has(c), c).toBe(true)
  })

  it('a new branch’s bud and a sprig’s are the season’s leaf colour, never winter’s grey', () => {
    /* the plain bud is winter's, and both of these are buds: without a rule of their own they
       would be painted, and painted as the one season they are not */
    const rules = [...sheet.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({
      selectors: m[1].split(',').map((x) => x.trim()),
      body: m[2],
    }))
    const fillOf = (sel: string) =>
      rules
        .filter((r) => r.selectors.includes(sel))
        .map((r) => /fill:\s*([^;]+);/.exec(r.body)?.[1])
    expect(fillOf('.tree-bud')).toEqual(['var(--tree-bud)'])
    expect(fillOf('.tree-bud.is-new')).toEqual(['var(--leaf)'])
    expect(fillOf('.tree-bud.is-sprig')).toEqual(['var(--leaf)'])
    /* and the rule that outranks is the later one, since both are one class deep or two */
    const order = rules.map((r) => r.selectors.join(','))
    expect(order.findIndex((x) => x.includes('.tree-bud.is-new'))).toBeGreaterThan(
      order.findIndex((x) => x === '.tree-bud'),
    )
  })

  it('every colour is mixed from the theme: no paint in tree.css is a hex on its own', () => {
    const said = [...sheet.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)].map(([, prop, value]) => ({
      prop,
      value: value.trim(),
    }))
    const paint = said.filter((d) =>
      /^(fill|stroke|stop-color|color|background(-color)?)$/.test(d.prop),
    )
    expect(paint.length).toBeGreaterThan(30)
    for (const d of paint) expect(d.value, `${d.prop}: ${d.value}`).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    /* the tree's own tokens may hold a brown or an amber, but only mixed into a theme colour */
    const tokens = said.filter((d) => d.prop.startsWith('--tree-'))
    expect(tokens.length).toBeGreaterThanOrEqual(12)
    for (const t of tokens) {
      expect(t.value, t.prop).toMatch(/^color-mix\(in srgb, /)
      expect(t.value, t.prop).toMatch(/var\(--/)
    }
  })

  it('and none of the picture’s paint is left in the site’s stylesheet, which ships without the tree', () => {
    for (const c of [
      'tree-wood',
      'tree-trunk',
      'tree-leaf',
      'tree-bowl',
      'tree-rim',
      'tree-bed-dot',
    ])
      expect(new RegExp(`\\.${c}(?![\\w-])`).test(site), c).toBe(false)
  })
})

describe('a picture, not the control', () => {
  it('nothing in it takes focus, and the only words are the Root Bed’s count', () => {
    const d = draw(GARDEN, (_, i) => SEASONS[i % 4], { selected: 'work', cursor: 'kids' })
    expect(d.svg.getAttribute('role')).toBe('img')
    expect(d.svg.getAttribute('aria-label')).toBe(
      'Your tree: 12 branches, 7 things in the Root Bed',
    )
    expect(d.svg.querySelectorAll('[tabindex], a, button, title, desc, [role]')).toHaveLength(0)
    expect(d.svg.querySelectorAll('text')).toHaveLength(1)
    expect(d.svg.textContent).toBe('7')
    /* no branch's name, description, words or id is anywhere in it */
    for (const r of GARDEN)
      for (const word of [r.id, r.name, r.description, ...r.keywords, ...r.synonyms])
        expect(d.svg.outerHTML.includes(word), word).toBe(false)
  })

  it('a click on a limb picks its branch, and a click on the pot picks the Root Bed', () => {
    const d = draw(GARDEN, 'summer')
    for (const id of ['family', 'school', 'garden']) {
      fireEvent.click(d.limb(id).querySelector('.tree-hit')!)
      expect(d.picked).toHaveBeenLastCalledWith(id)
    }
    fireEvent.click(d.limb('work').querySelector('.tree-leaf')!)
    expect(d.picked).toHaveBeenLastCalledWith('work')
    fireEvent.click(d.svg.querySelector('.tree-pot .tree-bowl')!)
    expect(d.picked).toHaveBeenLastCalledWith('')
    expect(d.picked).toHaveBeenCalledTimes(5)
    /* the trunk and the shelf pick nothing */
    fireEvent.click(d.svg.querySelector('.tree-trunk')!)
    fireEvent.click(d.svg.querySelector('.tree-shelf')!)
    expect(d.picked).toHaveBeenCalledTimes(5)
  })

  /** a point three fifths of the way along a limb, read from the bend it is drawn with */
  const onBend = (limbEl: Element) => {
    const [x1, y1, cx, cy, x2, y2] = limbEl
      .querySelector('.tree-hit')!
      .getAttribute('d')!
      .match(/-?[\d.]+/g)!
      .map(Number)
    const t = 0.6
    return {
      x: (1 - t) ** 2 * x1 + 2 * (1 - t) * t * cx + t * t * x2,
      y: (1 - t) ** 2 * y1 + 2 * (1 - t) * t * cy + t * t * y2,
    }
  }
  /** the picture shown at half size, 10 across and 20 down the page: what a phone does to it */
  const onAPhone = (svg: SVGSVGElement) =>
    Object.defineProperty(svg, 'getScreenCTM', {
      value: () => ({
        a: 0.5,
        b: 0,
        c: 0,
        d: 0.5,
        e: 10,
        f: 20,
        inverse: () => ({ a: 2, b: 0, c: 0, d: 2, e: -20, f: -40 }),
      }),
    })
  const pressAt = (target: Element, p: { x: number; y: number }, detail = 1) =>
    fireEvent.click(target, { detail, clientX: (p.x + 20) / 2, clientY: (p.y + 40) / 2 })

  it('a real press picks the limb nearest the finger, not whichever shape is on top', () => {
    const d = draw(GARDEN, 'summer')
    onAPhone(d.svg)
    /* every limb is reached by a press on its own bend, even when the browser says the press
       landed on the last limb drawn, which is what an overlapping band reports */
    const top = d.limb('garden').querySelector('.tree-hit')!
    for (const n of d.nodes) {
      pressAt(top, onBend(d.limb(n.id)))
      expect(d.picked, n.id).toHaveBeenLastCalledWith(n.id)
    }
    expect(d.picked).toHaveBeenCalledTimes(GARDEN.length)
  })

  it('a finger’s reach is 15 pixels of screen, however small the picture is drawn', () => {
    const d = draw(GARDEN.slice(0, 1), 'spring')
    onAPhone(d.svg)
    const p = onBend(d.limb('family'))
    /* at half size 15 pixels is 30 of the picture's units: 26 off the bend is a hit, 34 is not */
    pressAt(d.svg as unknown as Element, { x: p.x + 26, y: p.y })
    expect(d.picked).toHaveBeenLastCalledWith('family')
    pressAt(d.svg as unknown as Element, { x: p.x + 34, y: p.y })
    expect(d.picked).toHaveBeenCalledTimes(1)
    /* but a press on the limb's own leaf counts for it, however far the leaf reaches */
    pressAt(d.limb('family').querySelector('.tree-leaf')!, { x: p.x + 60, y: p.y })
    expect(d.picked).toHaveBeenCalledTimes(2)
  })

  it('the pot is the Root Bed wherever on it the press lands, and a click with no place is its target’s', () => {
    const d = draw(GARDEN, 'summer')
    onAPhone(d.svg)
    /* a press on the pot's rim, at a spot that is also within reach of a limb's foot */
    pressAt(d.svg.querySelector('.tree-pot .tree-rim')!, onBend(d.limb('family')))
    expect(d.picked).toHaveBeenLastCalledWith('')
    /* a script's click (detail 0) says nothing about where: it is taken from what it was sent to */
    pressAt(d.limb('music').querySelector('.tree-hit')!, onBend(d.limb('family')), 0)
    expect(d.picked).toHaveBeenLastCalledWith('music')
  })

  it('what a finger hits is every limb’s own bend, sized by the stylesheet in screen pixels', () => {
    const d = draw(GARDEN, 'winter')
    for (const n of d.nodes) {
      const hit = d.limb(n.id).querySelector('.tree-hit')!
      expect(hit.getAttribute('d')).toMatch(/^M [\d.]+ [\d.]+ Q /)
      /* no width of its own in the picture's units: 34 of those was 10 pixels on a phone */
      expect(hit.getAttribute('stroke-width')).toBeNull()
    }
    const rule = sheet.match(/\.tree-hit\s*\{([^{}]*)\}/)![1]
    expect(rule).toMatch(/vector-effect:\s*non-scaling-stroke/)
    const px = Number(rule.match(/stroke-width:\s*(\d+)px/)![1])
    /* WCAG 2.5.8's floor is 24; a fingertip wants a little more */
    expect(px).toBeGreaterThanOrEqual(24)
  })
})

describe('picking a branch', () => {
  it('keeps it, the ones above it and everything inside it; the rest are simply not kept', () => {
    const d = draw(GARDEN, 'summer', { selected: 'kids' })
    expect(d.svg.classList.contains('has-pick')).toBe(true)
    const kept = [...d.svg.querySelectorAll('.tree-limb.is-kept')]
    expect(kept).toEqual(['family', 'kids', 'school'].map(d.limb))
    expect(d.limb('kids').classList.contains('is-on')).toBe(true)
    expect(d.limb('kids').querySelectorAll('.tree-limb-halo')).toHaveLength(1)
    /* the soft shapes behind the boughs follow: family and kids have them, school is a twig */
    expect(d.svg.querySelectorAll('.tree-cloud.is-kept')).toHaveLength(2)
    /* and a pick is not a search: nothing is marked as not found */
    expect(d.svg.querySelectorAll('.is-faint')).toHaveLength(0)
    /* and tree.css is what steps the others back, off that one class on the picture */
    expect(sheet).toMatch(
      /\.tree-canopy\.has-pick \.tree-limb:not\(\.is-kept\)\s*\{\s*opacity: 0\.\d+;/,
    )
  })

  it('nothing is stepped back for the Root Bed, or when nothing is picked', () => {
    for (const selected of [null, '']) {
      const d = draw(GARDEN, 'summer', { selected })
      expect(d.svg.classList.contains('has-pick')).toBe(false)
      expect(d.svg.querySelectorAll('.is-kept')).toHaveLength(0)
      expect(d.svg.querySelector('.tree-pot')!.classList.contains('is-on')).toBe(selected === '')
      cleanup()
    }
  })

  it('a search dims what it did not find, and that is a different thing from a pick', () => {
    const d = draw(GARDEN, 'summer', { lit: new Set(['health', 'fitness']) })
    const faint = d.svg.querySelectorAll('.tree-limb.is-faint')
    expect(faint).toHaveLength(GARDEN.length - 2)
    expect(d.limb('fitness').classList.contains('is-faint')).toBe(false)
    expect(d.svg.classList.contains('has-pick')).toBe(false)
    expect(d.svg.querySelectorAll('.tree-cloud.is-faint').length).toBeGreaterThan(0)
    expect(d.svg.querySelectorAll('.tree-cloud:not(.is-faint)')).toHaveLength(2)
  })

  it('touches only the limbs on the old line and the new one: a pick is not a redraw of the tree', async () => {
    const tree = branchTree(stressTree().rows)
    const nodes = flatten(tree)
    const shape = canopy(tree)
    const props = {
      shape,
      kinds: new Map(nodes.map((n) => [n.id, leafKinds(n.filed, null)])),
      seasons: new Map(nodes.map((n, i) => [n.id, SEASONS[i % 4]])),
      cursor: null,
      lit: null,
      bed: 3,
      bedKinds: 'nga',
      onPick: () => {},
    }
    const [first, second] = [
      nodes.find((n) => n.depth === 4)!,
      [...nodes].reverse().find((n) => n.depth === 3)!,
    ]
    const { container, rerender } = render(<TreeCanopy {...props} selected={null} />)
    const limbs = [...container.querySelectorAll('.tree-limb')]
    const touched = new Set<Element>()
    const seen = new MutationObserver((list) => {
      for (const m of list) {
        const el = m.target instanceof Element ? m.target : m.target.parentElement!
        const limb = el.closest('.tree-limb')
        if (limb) touched.add(limb)
      }
    })
    seen.observe(container, { attributes: true, childList: true, subtree: true })
    /* from nothing picked to one branch, which is when every other limb steps back */
    rerender(<TreeCanopy {...props} selected={first.id} />)
    await Promise.resolve()
    const line = lineageOf(shape.limbs, first.id)!
    expect(touched.size).toBeGreaterThan(0)
    expect(touched.size).toBeLessThanOrEqual(line.size)
    for (const el of touched) expect(line.has(nodes[limbs.indexOf(el)].id)).toBe(true)
    /* and from that branch to another */
    rerender(<TreeCanopy {...props} selected={second.id} />)
    await Promise.resolve()
    seen.disconnect()
    const lines = new Set([...line, ...lineageOf(shape.limbs, second.id)!])
    expect(touched.size).toBeGreaterThan(line.size)
    expect(touched.size).toBeLessThanOrEqual(lines.size)
    for (const el of touched) expect(lines.has(nodes[limbs.indexOf(el)].id)).toBe(true)
    expect(container.querySelectorAll('.tree-limb')).toHaveLength(100)
  })
})

describe('a big tree', () => {
  const S = stressTree()

  it('twelve branches are drawn leaf by leaf: no sprigs', () => {
    const d = draw(GARDEN, 'summer')
    expect(d.svg.querySelectorAll('.is-sprig')).toHaveLength(0)
  })

  it('a hundred keep their leaves on the first two levels and show a bud or two on every twig', () => {
    const d = draw(S.rows, (_, i) => SEASONS[i % 4])
    expect(d.nodes).toHaveLength(100)
    let twigs = 0
    for (const n of d.nodes) {
      const el = d.limb(n.id)
      const sprig = el.querySelectorAll('.tree-bud.is-sprig').length
      if (n.depth > 2) {
        expect(el.querySelectorAll('use'), n.id).toHaveLength(0)
        expect(sprig === 1 || sprig === 2, n.id).toBe(true)
        expect(el.querySelectorAll('.tree-bud:not(.is-sprig)')).toHaveLength(0)
        twigs++
      } else expect(sprig, n.id).toBe(0)
      /* every limb is still there, still wood, still something to hit */
      expect(el.querySelectorAll('.tree-wood, .tree-hit')).toHaveLength(2)
    }
    expect(twigs).toBeGreaterThan(50)
    /* fewer than 450 leaves and buds, where leaf by leaf was 900 */
    const small = d.svg.querySelectorAll('.tree-limb use, .tree-limb .tree-bud').length
    expect(small).toBeLessThan(450)
    expect(small).toBeGreaterThan(150)
  })

  it('only a limb with leaves on it is in the group that sways: buds alone are still', () => {
    const d = draw(S.rows, (_n, i) => SEASONS[i % 4])
    const limbs = [...d.svg.querySelectorAll('.tree-limb')]
    let swaying = 0
    for (const l of limbs) {
      const [sway, tips] = [l.querySelector('.tree-foliage'), l.querySelector('.tree-tips')]
      /* one group or the other, never both and never neither */
      expect(Boolean(sway) !== Boolean(tips)).toBe(true)
      if (tips) {
        expect(tips.querySelectorAll('use')).toHaveLength(0)
        expect(tips.getAttribute('style')).toBeNull()
      } else {
        swaying++
        /* it turns about its own limb's foot, and starts at its own point in the sway */
        expect(sway!.getAttribute('style')).toMatch(/transform-origin:.*px.*px/)
        expect(sway!.getAttribute('style')).toMatch(/animation-delay: -\d/)
      }
      if (l.querySelector('.tree-bud.is-sprig, .tree-bud.is-new')) expect(tips).not.toBeNull()
      if (l.querySelector('.tree-leaf, .tree-crown')) expect(sway).not.toBeNull()
    }
    /* a hundred limbs, and well under half of them are worth animating */
    expect(limbs).toHaveLength(100)
    expect(swaying).toBeGreaterThan(5)
    expect(swaying).toBeLessThan(45)
    /* the stress tree has no empty branch near the trunk, so ask a tree that has one: its bud
       is still, and its neighbours with leaves are not */
    cleanup()
    const g = draw(GARDEN, 'spring')
    expect(g.limb('garden').querySelector('.tree-bud.is-new')).not.toBeNull()
    expect(g.limb('garden').querySelector('.tree-tips')).not.toBeNull()
    expect(g.limb('garden').querySelector('.tree-foliage')).toBeNull()
    expect(g.limb('music').querySelector('.tree-foliage')).not.toBeNull()
    /* and the stylesheet sways the one group only (treeMotion.test.ts pins the selectors) */
    expect(sheet).not.toMatch(/\.tree-tips\s*[,{]/)
  })

  it('a picked twig gets its leaves back, and so does everything on its line', () => {
    const tree = branchTree(S.rows)
    const deep = flatten(tree).find((n) => n.depth === 4 && leafKinds(n.filed, null).length > 2)!
    const d = draw(S.rows, 'summer', { selected: deep.id })
    const line = lineageOf(canopy(tree).limbs, deep.id)!
    expect(line.size).toBe(4)
    for (const id of line) {
      expect(d.limb(id).querySelectorAll('.is-sprig'), id).toHaveLength(0)
      expect(d.limb(id).querySelectorAll('.tree-leaf').length, id).toBe(
        leafKinds(d.nodes.find((n) => n.id === id)!.filed, null).length,
      )
    }
    /* its neighbours at the same depth are still sprigs */
    const other = d.nodes.find((n) => n.depth === 4 && !line.has(n.id))!
    expect(d.limb(other.id).querySelectorAll('.is-sprig').length).toBeGreaterThan(0)
  })
})

describe('the pot', () => {
  it('lays the first six waiting things on its soil, each in its own kind’s shape', () => {
    expect(BED_LEAVES).toBe(6)
    const d = draw(GARDEN, 'summer', { bed: 23, bedKinds: 'ngranagrn' })
    expect(hrefs(d.svg.querySelector('.tree-pot')!, '.tree-rest')).toEqual(
      [...'ngrana'].map((k) => `#tol-leaf-${k}`),
    )
    expect(d.svg.querySelector('.tree-bed-count')!.textContent).toBe('23')
    /* each lies in a different place, on the soil and inside the rim */
    const at = [...d.svg.querySelectorAll('.tree-rest')].map((u) =>
      u
        .getAttribute('transform')!
        .match(/translate\(([\d.]+) ([\d.]+)\)/)!
        .slice(1)
        .map(Number),
    )
    expect(new Set(at.map(([x]) => x)).size).toBe(6)
    const rim = d.svg.querySelector('.tree-rim')!
    const [left, width, top] = ['x', 'width', 'y'].map((a) => Number(rim.getAttribute(a)))
    for (const [x, y] of at) {
      expect(x).toBeGreaterThan(left)
      expect(x).toBeLessThan(left + width)
      expect(y).toBeLessThanOrEqual(top + 6)
      expect(y).toBeGreaterThan(top - 30)
    }
  })

  it('an empty bed is bare soil with no count, and a full one says 99+', () => {
    const none = draw(GARDEN, 'summer', { bed: 0, bedKinds: '' })
    expect(none.svg.querySelectorAll('.tree-rest, .tree-bed-dot, text')).toHaveLength(0)
    expect(none.svg.getAttribute('aria-label')).toBe(
      'Your tree: 12 branches, 0 things in the Root Bed',
    )
    cleanup()
    const one = draw(GARDEN.slice(0, 1), 'summer', { bed: 1, bedKinds: 'g' })
    expect(one.svg.getAttribute('aria-label')).toBe('Your tree: 1 branch, 1 thing in the Root Bed')
    expect(hrefs(one.svg.querySelector('.tree-pot')!, '.tree-rest')).toEqual(['#tol-leaf-g'])
    cleanup()
    const many = draw(GARDEN, 'summer', { bed: 2000, bedKinds: 'ngrang' })
    expect(many.svg.querySelector('.tree-bed-count')!.textContent).toBe('99+')
  })

  it('is ringed when the keyboard is on the Root Bed, and lit when it is picked', () => {
    const d = draw(GARDEN, 'summer', { cursor: '', selected: '' })
    const pot = d.svg.querySelector('.tree-pot')!
    expect(pot.classList.contains('is-ring')).toBe(true)
    expect(pot.classList.contains('is-on')).toBe(true)
    expect(d.svg.querySelectorAll('.tree-limb.is-ring, .tree-limb-ring')).toHaveLength(0)
  })
})
