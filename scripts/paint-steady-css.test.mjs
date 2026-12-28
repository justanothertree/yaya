import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Window } from 'happy-dom'
import { describe, expect, it } from 'vitest'

/**
 * Paint's paper keeps its size and its place whatever opens around it, asked of the stylesheet.
 *
 * ⚠️ VITEST HAS NO LAYOUT, SO THIS WORKS OUT THE CASCADE AND NOT THE PAGE. It puts the room's boxes
 * in a document, finds the declaration that wins for each of them at a screen width (media query,
 * then weight, then place in the file) and compares. That is the half of this that has gone wrong
 * before: a rule added for one layout beating another by a class, or by being further down. Where
 * a length matters it does the stylesheet's own `min()` and `calc()` with a width and a root size.
 * What it cannot see is a box, so the same questions are asked again in a browser.
 */

const CSS = readFileSync(join('src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** split on the commas that are not inside brackets */
function listed(text) {
  const out = ['']
  let deep = 0
  for (const ch of text) {
    if (ch === '(') deep++
    if (ch === ')') deep--
    if (ch === ',' && !deep) out.push('')
    else out[out.length - 1] += ch
  }
  return out.map((s) => s.trim())
}

/** ids, then classes with pseudo-classes and attributes, then elements; `:not()` is its argument */
function weight(selector) {
  const s = selector.replace(/:not\(([^)]*)\)/g, ' $1 ')
  const n = (re) => (s.match(re) ?? []).length
  return n(/#[\w-]+/g) * 10000 + n(/\.[\w-]+|\[[^\]]*\]|:[\w-]+/g) * 100 + n(/(?:^|[\s>+~])[a-z]+/g)
}

/** every rule about Paint, in file order, with the at-rules it sits inside */
const RULES = []
{
  const stack = []
  let from = 0
  for (let i = 0; i < CSS.length; i++) {
    const ch = CSS[i]
    if (ch === '{') {
      stack.push({ prelude: CSS.slice(from, i).trim(), at: i + 1, nested: false })
      from = i + 1
    } else if (ch === '}') {
      const top = stack.pop()
      if (top && !top.nested && /paint/.test(top.prelude)) {
        const decls = CSS.slice(top.at, i)
          .split(';')
          .map((d) => d.trim().replace(/\s+/g, ' '))
          .filter(Boolean)
          .map((d) => [d.slice(0, d.indexOf(':')), d.slice(d.indexOf(':') + 1).trim()])
        RULES.push({
          selectors: listed(top.prelude.replace(/\s+/g, ' ')),
          inside: stack.map((s) => s.prelude.replace(/\s+/g, ' ')),
          decls,
        })
      }
      if (stack.length) stack[stack.length - 1].nested = true
      from = i + 1
    } else if (ch === ';') {
      from = i + 1
    }
  }
}

function screenIs(prelude, { w, touch, tall }) {
  if (!prelude.startsWith('@media')) return prelude.startsWith('@supports')
  return listed(prelude.slice(6)).some((q) =>
    q.split(' and ').every((part) => {
      const size = /\((min|max)-(width|height): ([\d.]+)(px|rem)\)/.exec(part)
      if (size) {
        /* a rem in a media query is always 16px, whatever the root has been set to */
        const at = Number(size[3]) * (size[4] === 'rem' ? 16 : 1)
        const is = size[2] === 'width' ? w : tall
        return size[1] === 'min' ? is >= at : is <= at
      }
      if (part.includes('pointer: coarse')) return touch
      if (part.includes('pointer: fine') || part.includes('hover: hover')) return !touch
      return false
    }),
  )
}

/** the room's boxes, as PaintRoom draws them: `on` is what the wrap wears, `shape` the board */
const { document } = new Window()
const ROOM = `
  <div class="cz-body"><section class="paint-wrap">
    <div class="paint-tools-panel">
      <div class="paint-bar"><div class="paint-tools is-open"></div></div>
      <div class="paint-row paint-draw"></div>
      <div class="paint-row paint-frames"></div>
      <div class="paint-row paint-picture">
        <span class="paint-zoom"><button class="btn"></button></span>
      </div>
    </div>
    <div class="paint-shape-row"><div class="paint-gallery"></div></div>
    <div class="paint-row paint-save"></div>
    <div class="paint-board"><canvas class="paint-canvas"></canvas></div>
  </section></div>`

/**
 * What the cascade gives one box, by property. Remembered, because the sums below ask for the
 * same handful of boxes at every text size and window width.
 */
const asked = new Map()
function css(part, { w, on = '', shape = '', touch = false, tall = 800 }) {
  const key = [part, w, on, shape, touch, tall].join('|')
  if (asked.has(key)) return asked.get(key)
  document.body.innerHTML = ROOM
  document.querySelector('.paint-wrap').className = `paint-wrap ${on}`
  document.querySelector('.paint-board').className = `paint-board ${shape}`
  const el = document.querySelector(part)
  const best = new Map()
  RULES.forEach((rule, order) => {
    if (!rule.inside.every((p) => screenIs(p, { w, touch, tall }))) return
    for (const sel of rule.selectors) {
      /* `.is-full` is the class the room wears in fullscreen, written beside every one of these */
      if (sel.includes(':fullscreen') || sel.includes('::')) continue
      if (!el.matches(sel)) continue
      for (const [name, value] of rule.decls) {
        const had = best.get(name)
        const heavy = weight(sel)
        if (!had || heavy > had.heavy || (heavy === had.heavy && order >= had.order))
          best.set(name, { heavy, order, value })
      }
    }
  })
  const won = Object.fromEntries([...best].map(([name, b]) => [name, b.value]))
  asked.set(key, won)
  return won
}

const WRAP = '.paint-wrap'
const BOARD = '.paint-board'
const PANEL = '.paint-tools-panel'
const BAR = '.paint-bar'
const SAVE = '.paint-save'
const TOOL_ROWS = ['.paint-draw', '.paint-frames', '.paint-picture']

/** every place the room can be. A canvas window needs a screen of 820 or more. */
const WHERE = []
for (const w of [360, 640, 700, 780, 781, 820, 900, 1023, 1024, 1280, 1440, 1920])
  for (const on of ['', 'is-full', ...(w >= 820 ? ['is-inwindow', 'is-inwindow is-full'] : [])])
    WHERE.push({ w, on })
/* and a phone held sideways, which is as wide as a tablet and half as tall */
for (const on of ['', 'is-full']) WHERE.push({ w: 844, tall: 390, on })
const said = ({ w, on, shape, tall }) =>
  `${on || 'the page'} at ${w}${tall ? ` by ${tall}` : ''}${shape ? ', with a shape' : ''}`
const FULL = WHERE.filter((p) => p.on.includes('is-full'))

/**
 * A CSS length worked out to pixels.
 * `pct` is what 100% means, `rem` the root size, `vh` a hundredth of the screen's height.
 */
function px(text, env) {
  const tokens = text.match(/--[\w-]+|[a-z]+(?=\()|-?\d*\.?\d+(?:px|rem|vh|%)?|[(),+*/-]/g)
  let at = 0
  const take = () => tokens[at++]
  const list = () => {
    const out = [sum()]
    while (tokens[at] === ',') {
      take()
      out.push(sum())
    }
    return out
  }
  const sum = () => {
    let v = product()
    while (tokens[at] === '+' || tokens[at] === '-') v += take() === '+' ? product() : -product()
    return v
  }
  const product = () => {
    let v = atom()
    while (tokens[at] === '*' || tokens[at] === '/') v = take() === '*' ? v * atom() : v / atom()
    return v
  }
  const atom = () => {
    const t = take()
    if (t === '(' || t === 'calc' || t === 'min' || t === 'max' || t === 'clamp') {
      if (t !== '(') take()
      const all = list()
      take()
      if (t === 'min') return Math.min(...all)
      if (t === 'max') return Math.max(...all)
      if (t === 'clamp') return Math.max(all[0], Math.min(all[1], all[2]))
      return all[0]
    }
    if (t === 'var') {
      take()
      const name = take()
      let spare = null
      if (tokens[at] === ',') {
        take()
        spare = sum()
      }
      take()
      const held = env.vars?.[name]
      if (held === undefined && spare === null) throw new Error(`no value for ${name} in ${text}`)
      return held === undefined ? spare : typeof held === 'number' ? held : px(held, env)
    }
    const m = /^(-?\d*\.?\d+)(px|rem|vh|%)?$/.exec(t)
    if (!m) throw new Error(`cannot read ${t} in ${text}`)
    const unit = { px: 1, rem: env.rem, vh: env.vh, '%': env.pct / 100 }[m[2]] ?? 1
    return Number(m[1]) * unit
  }
  const v = sum()
  if (at !== tokens.length) throw new Error(`left over in ${text}`)
  return v
}

/** the custom properties the wrap hands down */
const handed = (where) =>
  Object.fromEntries(Object.entries(css(WRAP, where)).filter(([name]) => name.startsWith('--')))

/** the root size is fluid here, and A- and A+ multiply it */
const ROOTS = [13.6, 16, 17.6, 18, 23]

/**
 * How tall a shaped page is when it is `across` wide.
 *
 * ⚠️ READ FROM THE STYLESHEET'S `aspect-ratio`, because that line is the only thing that says. The
 * height is `auto` and the canvas is out of the flow, so without it the paper is its two borders and
 * nothing between them. This was once worked out from the proportions the test had set a line
 * earlier, which is the width asked for twice: the line could be deleted and nothing went red.
 */
const tallAt = (shaped, across, env) => across / px(shaped['aspect-ratio'], env)

describe('the sums and the cascade this file does', () => {
  it('agree with ones worked by hand', () => {
    const vars = { '--h': 'clamp(18rem, calc(100vh - 160px), 60rem)' }
    const env = { pct: 500, rem: 10, vh: 8, vars }
    expect(px('var(--h)', env)).toBe(600)
    expect(px('min(100%, calc(var(--h) * 0.5), calc(100% - 22rem))', env)).toBe(280)
    expect(px('max(calc(100% - 22rem), var(--none, 100%))', env)).toBe(500)
    expect(weight('.paint-wrap.is-full:not(.tools-hidden) .paint-board.has-shape')).toBe(500)
    expect(weight('.paint-wrap.is-inwindow:not(.tools-hidden) > .paint-board')).toBe(400)
  })

  it('see a different room on a different screen', () => {
    expect(css(BOARD, { w: 360 }).order).toBe('-2')
    expect(css(BOARD, { w: 1280 }).order).toBe('1')
    expect(css(WRAP, { w: 1280 }).display).toBe('flex')
    expect(css(WRAP, { w: 1280, on: 'is-full' }).display).toBe('grid')
  })

  it('fullscreen is always written twice, so the class can stand in for it here', () => {
    const alone = RULES.flatMap((r) =>
      r.selectors.filter(
        (s) =>
          /^\.paint-wrap/.test(s) &&
          s.includes(':fullscreen') &&
          !r.selectors.includes(s.replace(':fullscreen', '.is-full')),
      ),
    )
    expect(alone).toEqual([])
  })
})

describe('hiding the tools', () => {
  it('changes nothing about the paper, its canvas, the row under it or the room itself', () => {
    for (const place of WHERE)
      for (const shape of ['', 'has-shape'])
        for (const part of [BOARD, '.paint-canvas', '.paint-shape-row', WRAP]) {
          const shown = css(part, { ...place, shape })
          const hidden = css(part, { ...place, shape, on: `${place.on} tools-away` })
          expect(Object.keys(shown).length, `${part} is laid out, ${said(place)}`).toBeGreaterThan(
            2,
          )
          expect(hidden, `${part}, ${said({ ...place, shape })}`).toEqual(shown)
        }
  })

  it('does take the tools away, the brushes with them, everywhere', () => {
    const gone = (part, where) => {
      const won = css(part, where)
      return won.display === 'none' || won.visibility === 'hidden'
    }
    for (const place of WHERE) {
      const away = { ...place, on: `${place.on} tools-away` }
      expect(gone(PANEL, place), `the panel is there to begin with, ${said(place)}`).toBe(false)
      for (const part of [BAR, ...TOOL_ROWS]) {
        expect(gone(part, place), `${part} is there to begin with, ${said(place)}`).toBe(false)
        expect(gone(PANEL, away) || gone(part, away), `${part}, ${said(place)}`).toBe(true)
      }
    }
  })

  it('keeps the line the brushes had, where they stand above the paper', () => {
    const above = WHERE.filter((place) => css(PANEL, place).display === 'contents')
    expect(above.length).toBeGreaterThan(5)
    for (const place of above) {
      const away = { ...place, on: `${place.on} tools-away` }
      expect(Number(css(BAR, away).order)).toBeLessThan(Number(css(BOARD, away).order))
      expect(css(BAR, away).display, said(place)).not.toBe('none')
      expect(css(BAR, away).visibility, said(place)).toBe('hidden')
    }
  })

  it('keeps the column the rail had, where it stands beside the paper', () => {
    for (const on of ['', 'is-full', 'is-inwindow']) {
      const shown = css(PANEL, { w: 1280, on })
      const hidden = css(PANEL, { w: 1280, on: `${on} tools-away` })
      for (const name of ['display', 'flex', 'width', 'order', 'position', 'grid-column'])
        expect(hidden[name], `${name}, ${on || 'the page'}`).toBe(shown[name])
    }
  })

  it('nothing asks for the old class any more, only for its absence', () => {
    const asking = RULES.flatMap((r) => r.selectors).filter((s) =>
      s.replace(/:not\(\.tools-hidden\)/g, '').includes('tools-hidden'),
    )
    expect(asking).toEqual([])
  })
})

describe('Download', () => {
  it('is never in the flow above the paper', () => {
    for (const place of WHERE) {
      const save = css(SAVE, place)
      const after = Number(save.order ?? 0) > Number(css(BOARD, place).order ?? 0)
      expect(/^(absolute|fixed)$/.test(save.position) || after, said(place)).toBe(true)
    }
  })

  /* ⚠️ `fixed`, NOT `absolute`. The room itself scrolls in fullscreen from 781 to 1023 wide, and
     the button is in its last row, so an absolute panel opened a whole screen above the person who
     pressed it. A transform or a filter on the room would bring that back, so it may have neither. */
  it('is pinned to the screen in fullscreen, at every width', () => {
    for (const place of FULL) {
      const save = css(SAVE, place)
      expect(save.position, said(place)).toBe('fixed')
      for (const trap of ['transform', 'filter', 'backdrop-filter', 'perspective', 'contain'])
        expect(css(WRAP, place)[trap] ?? 'none', `${trap}, ${said(place)}`).toBe('none')
      /* and it fits a phone at the largest text, with the gap it leaves on the right kept left */
      for (const rem of ROOTS)
        expect(
          px(save.width, { pct: place.w, rem }) + 2 * px(save.right, { rem }),
          said(place),
        ).toBeLessThanOrEqual(place.w + 1e-6)
    }
  })

  it('lies over an open brush grid and under the gallery menu', () => {
    const z = (part) => Number(css(part, { w: 1280 })['z-index'])
    expect(z(SAVE)).toBeGreaterThan(z('.paint-tools'))
    expect(z(SAVE)).toBeLessThan(z('.paint-gallery'))
  })
})

describe('the canvas', () => {
  it('fills the board and gives it no size of its own', () => {
    for (const place of WHERE) {
      expect(css('.paint-canvas', place).position, said(place)).toBe('absolute')
      expect(css('.paint-canvas', place).inset, said(place)).toBe('0')
      expect(css(BOARD, place).position, said(place)).toBe('relative')
    }
  })

  it('so a page with no shape yet always gets its height from somewhere', () => {
    for (const place of WHERE) {
      const board = css(BOARD, place)
      const stated = board.height !== 'auto' || /^\d/.test(board['aspect-ratio'] ?? '')
      /* or it is stretched: down a grid row, or down a column it grows in */
      const stretched =
        css(WRAP, place).display === 'grid' || (/^1 /.test(board.flex) && place.w <= 780)
      expect(stated || (FULL.includes(place) && stretched), said(place)).toBe(true)
    }
  })
})

/**
 * The first stroke pins the page's shape, so the board goes from the free page's rules to a
 * shaped one's in the middle of a line. Both are worked out here from whatever wins, and the
 * paper must not be a pixel wider, taller or further over afterwards.
 *
 * ⚠️ ONE PLACE IS LEFT OUT, BECAUSE THERE IT IS NOT TRUE YET: a canvas window on a screen of 1024 or
 * more. The width a shaped page gets there still sets a whole rail aside, so in a 406px window the
 * paper drops to about 18px at the first stroke. That was so before any of this, and it is
 * fix/paint-paper-floor's to put right. Ask it here once that has landed.
 */
describe('the first stroke', () => {
  it('beside the tools: the same width, in the same place', () => {
    const screen = { w: 1280 }
    const free = css(BOARD, screen)
    const shaped = css(BOARD, { ...screen, shape: 'has-shape' })
    expect(shaped.height).toBe('auto')
    expect(free.flex, 'a free page takes what the rail leaves').toMatch(/^1 /)
    expect(shaped.flex, 'and a shaped one holds its width').toMatch(/^0 /)
    /* auto margins put each in the middle of what the rail leaves */
    for (const board of [free, shaped]) expect(board['margin-inline']).toBe('auto')

    const gap = css(WRAP, screen).gap
    for (const rem of ROOTS)
      for (let row = 900; row <= 1900; row += 25)
        for (const tall of [700, 900, 1200]) {
          const env = { pct: row, rem, vh: tall / 100, vars: handed(screen) }
          const left = row - px(css(PANEL, screen).width, env) - px(gap, env)
          const w = Math.min(left, px(free['max-width'], env))
          const h = px(free.height, env)
          /* what the room measures and pins: whole pixels */
          env.vars['--paint-ar'] = Math.round(w) / Math.round(h)
          const after = px(shaped.width, env)

          const at = `row ${row}, root ${rem}, screen ${tall} tall`
          expect(Math.abs((left + w) / 2 - (left + after) / 2), `right edge, ${at}`).toBeLessThan(1)
          expect(Math.abs(w - after), `width, ${at}`).toBeLessThan(1)
          expect(Math.abs(h - tallAt(shaped, after, env)), `height, ${at}`).toBeLessThan(1)
        }
  })

  it('in one column: the same width and height', () => {
    /* The page and a window, under 64rem. `share` is how tall the window is beside the screen: its
       60% is of its own height, and on the canvas it can be pulled taller than the screen. The
       page has no percentage to ask. */
    for (const where of WHERE.filter((p) => p.w < 1024 && !FULL.includes(p)))
      for (const rem of ROOTS)
        for (const tall of [390, 640, 800, 1180])
          for (const share of [0.4, 0.7, 1, 1.6]) {
            const place = { ...where, tall }
            const free = css(BOARD, place)
            const shaped = css(BOARD, { ...place, shape: 'has-shape' })
            const env = { pct: tall * share, rem, vh: tall / 100, vars: handed(place) }
            const h = px(free.height, env)
            const across = place.w - 80
            env.pct = across
            env.vars['--paint-ar'] = Math.round(across) / Math.round(h)
            const at = `${said(place)}, window ${share} of it, root ${rem}`
            expect(shaped.height, at).toBe('auto')
            expect(Math.abs(px(shaped.width, env) - across), `width, ${at}`).toBeLessThan(1)
            expect(Math.abs(h - tallAt(shaped, across, env)), `height, ${at}`).toBeLessThan(1)
          }
  })

  it('in fullscreen: one height for both', () => {
    /* `left` is how much height the rows around the paper happen to leave it. 390 is a phone held
       sideways, so it is asked only as wide as one is: the shape is pinned from whole pixels, and
       on very wide, very short paper half a pixel of height is more than one of width. */
    for (const where of FULL)
      for (const rem of ROOTS)
        for (const tall of [...(where.w < 1024 ? [390] : []), 640, 800, 1180])
          for (const left of [tall * 0.62, tall - 170, tall - 60]) {
            const place = { ...where, tall }
            const free = css(BOARD, place)
            const shaped = css(BOARD, { ...place, shape: 'has-shape' })
            const env = { pct: 1, rem, vh: tall / 100, vars: handed(place) }
            const h =
              free.height === 'auto'
                ? Math.min(left, px(free['max-height'], env))
                : px(free.height, env)
            const across = place.w >= 1024 ? place.w - 21 * rem - 40 : place.w - 20
            env.pct = across
            env.vars['--paint-ar'] = Math.round(across) / Math.round(h)
            const at = `${said(place)}, ${left} left, root ${rem}`
            expect(shaped.height, at).toBe('auto')
            expect(Math.abs(px(shaped.width, env) - across), `width, ${at}`).toBeLessThan(1)
            expect(Math.abs(h - tallAt(shaped, across, env)), `height, ${at}`).toBeLessThan(1)
          }
  })

  it('and everywhere a shaped page has a shape to get its height from', () => {
    for (const place of WHERE) {
      const shaped = css(BOARD, { ...place, shape: 'has-shape' })
      expect(shaped.height, said(place)).toBe('auto')
      expect(shaped['aspect-ratio'], said(place)).toBe('var(--paint-ar)')
    }
  })

  it('in fullscreen the free page fills its cell, and no margin switches that off', () => {
    /* ⚠️ an auto margin stops a grid item stretching, and with no canvas in the flow to hold it
       open the paper would be its two borders wide */
    for (const place of FULL) {
      const board = css(BOARD, place)
      expect(board.width, said(place)).toBe('100%')
      expect(board['margin-inline'], said(place)).toBe('0')
      expect(board['align-self'], said(place)).toBe('stretch')
    }
  })
})

describe('a column with the tools in it', () => {
  it('never takes a row that opens out of the paper', () => {
    /* a window under 64rem, and fullscreen on an upright tablet: the tools are rows in the same
       column, and a paper that can shrink is the only thing there that will */
    const shared = WHERE.filter((p) => p.w >= 781 && p.w < 1024 && p.on)
    expect(shared.length).toBeGreaterThan(5)
    for (const place of shared)
      for (const shape of ['', 'has-shape'])
        expect(css(BOARD, { ...place, shape }).flex, said({ ...place, shape })).toBe('0 0 auto')
  })

  it('and in fullscreen it scrolls, so the way out can be reached', () => {
    for (const w of [781, 900, 1023])
      expect(css(WRAP, { w, on: 'is-full' })['overflow-y'], String(w)).toBe('auto')
  })

  it('and keeps the width of the scrollbar whether or not there is one', () => {
    /* putting the tools away can leave nothing to scroll, and a bar that goes hands its width to the
       paper. Any fullscreen that scrolls, so a range added later is asked as well. */
    const scrolls = FULL.filter((place) => {
      const wrap = css(WRAP, place)
      return /auto|scroll/.test(wrap['overflow-y'] ?? wrap.overflow)
    })
    expect(scrolls.length).toBeGreaterThan(3)
    for (const place of scrolls)
      expect(css(WRAP, place)['scrollbar-gutter'], said(place)).toBe('stable')
  })

  it('gives a phone held sideways more paper than the page did, and a strip to scroll by', () => {
    /* ⚠️ IT IS AS WIDE AS A TABLET AND WAS GIVEN A TABLET'S SHARE, 62% of 390px, where the page's own
       paper is 14rem: 242px for 234. The root is what the site works out to at these widths. */
    const height = (place, tall) =>
      px(css(BOARD, place).height, { rem: 16.7, vh: tall / 100, vars: handed(place) })
    for (const [w, tall] of [
      [844, 390],
      [915, 412],
      [932, 430],
    ]) {
      const page = height({ w, tall }, tall)
      const full = height({ w, tall, on: 'is-full' }, tall)
      expect(full / page, `${w} by ${tall}`).toBeGreaterThan(1.15)
      /* a finger on the paper draws, so this is all there is to scroll the tools up by */
      expect(tall - full, `${w} by ${tall}`).toBeGreaterThan(100)
    }
    /* an upright tablet has the height for its tools, and keeps the share it had */
    const tablet = { w: 820, tall: 1180, on: 'is-full' }
    expect(height(tablet, 1180) / 1180).toBeCloseTo(0.62, 6)
  })
})

describe('a wide-screen canvas window', () => {
  it('gives a free page the whole line until something says the tools can stand beside it', () => {
    const place = { w: 1280, on: 'is-inwindow' }
    const board = css(BOARD, place)
    const basis = /^1 1 (.+)$/.exec(board.flex)[1]
    for (const rem of ROOTS)
      for (const wide of [240, 406, 700]) {
        const env = { pct: wide, rem, vars: {} }
        expect(px(basis, env), `${wide} wide`).toBeCloseTo(wide, 6)
        expect(px(board['max-width'], env), `${wide} wide`).toBeCloseTo(wide, 6)
        /* told it can, in a wide one: it shares the line and stops short of a 21rem rail */
        const beside = { pct: 1500, rem, vars: { '--paint-stack': -100000 } }
        expect(px(basis, beside)).toBe(0)
        expect(px(board['max-width'], beside)).toBeLessThan(1500 - 21 * rem)
      }
  })
})

describe('the zoom buttons', () => {
  it('are 24px each way at the smallest text, and thumb-sized under a thumb', () => {
    for (const side of ['min-width', 'min-height']) {
      const mouse = css('.paint-zoom .btn', { w: 1280 })[side]
      expect(px(mouse, { rem: 13.6 }), side).toBeGreaterThanOrEqual(24)
      for (const screen of [{ w: 360 }, { w: 820, touch: true }])
        expect(css('.paint-zoom .btn', screen)[side], side).toBe('40px')
    }
  })
})
