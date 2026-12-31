import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/* ⚠️ IN scripts/ AND .mjs FOR THE SAME REASON AS long-names-css.test.mjs: it reads a file with
   node:fs, and src's tsconfig has no node types. */

/**
 * The phone layout of the map maker and the minion guide, asked of the stylesheet.
 *
 * happy-dom does no layout and applies no media queries, so the component tests beside these
 * rooms (src/park/MapMaker.modes.test.tsx, src/sections/PaintRoom.guide.test.tsx) can say what is
 * on the page and not where, or over what. These are the relations the page depends on, written
 * as relations: this is under that, this stops above that, this comes before that. None of them
 * says a layout LOOKS right — that is the Browser pane's job, at 360x800 — only that the rule a
 * look was built on is still there.
 *
 * All from the live playtest on build 177d306 (22 Dec 2026).
 */
const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/**
 * Every style rule in the file, in order: its selectors, its declarations, and the @media it
 * sits in ('' when it sits in none). One level of nesting is all this stylesheet's phone rules
 * use; anything deeper is read as part of the block it is in and matches no selector asked here.
 */
function allRules() {
  const out = []
  let i = 0
  const block = (from) => {
    let depth = 1
    let j = from
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++
      else if (css[j] === '}') depth--
      j++
    }
    return j
  }
  const styleRules = (text, media) => {
    for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const decl = {}
      for (const d of m[2].split(';')) {
        const at = d.indexOf(':')
        if (at > 0)
          decl[d.slice(0, at).trim()] = d
            .slice(at + 1)
            .trim()
            .replace(/\s+/g, ' ')
      }
      const selectors = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '))
      out.push({ media, selectors, decl })
    }
  }
  while (i < css.length) {
    const open = css.indexOf('{', i)
    if (open < 0) break
    const head = css.slice(i, open).trim()
    const end = block(open + 1)
    if (head.startsWith('@media')) styleRules(css.slice(open + 1, end - 1), head)
    else if (!head.startsWith('@')) styleRules(css.slice(i, end), '')
    i = end
  }
  return out
}
const RULES = allRules()

/** the value that wins for `prop` on exactly `sel`: the last rule naming it, as the cascade has it
    for rules of one specificity — which every rule asked about here is */
function winning(sel, prop, media = () => true) {
  return RULES.filter((r) => r.selectors.includes(sel) && prop in r.decl && media(r.media))
    .map((r) => r.decl[prop])
    .at(-1)
}
const PHONE = (m) => /max-width:\s*699\.98px/.test(m)
const ANYWHERE_ELSE = (m) => !PHONE(m)
const px = (v) => Number(/(-?\d+(?:\.\d+)?)px/.exec(v ?? '')?.[1])
const vars = (v) => [...(v ?? '').matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]).sort()

describe('the parser this file stands on', () => {
  /* a rule known to be in the file and known to be in no media query, and one known to be in
     the phone block: if these read wrong, every answer below is about nothing */
  it('reads a plain rule and a phone rule', () => {
    expect(winning('.map-maker', 'display', (m) => m === '')).toBe('grid')
    expect(winning('.paint-savebar', 'position', PHONE)).toBe('fixed')
    expect(winning('.paint-savebar', 'position', ANYWHERE_ELSE)).toBeUndefined()
  })
})

describe('the no-walk zone and the signs, inside the field', () => {
  /* one stacking context: all four are children of .map-stage, which is positioned with a
     z-index of its own */
  const z = (sel) => Number(winning(sel, 'z-index'))

  it('is under a door and the start while they are placed', () => {
    expect(z('.map-fence.is-under')).toBeLessThan(z('.map-door'))
    expect(z('.map-fence.is-under')).toBeLessThan(z('.map-spawn'))
  })

  it('and over both while it is the thing being painted', () => {
    expect(z('.map-fence')).toBeGreaterThan(z('.map-door'))
    expect(z('.map-fence')).toBeGreaterThan(z('.map-spawn'))
  })
})

describe("a door's sign and the start's, in the maker", () => {
  for (const sel of ['.map-door b', '.map-spawn b']) {
    it(`${sel} has letters with a floor in pixels, at a size somebody can read`, () => {
      const size = winning(sel, 'font-size')
      /* max(): the rem term may grow it, and only a px term can hold it on a fluid root */
      expect(size).toMatch(/^max\(/)
      expect(px(size)).toBeGreaterThanOrEqual(12)
    })

    it(`${sel} ends a long name in an ellipsis instead of running off the field`, () => {
      expect(winning(sel, 'white-space')).toBe('nowrap')
      expect(winning(sel, 'overflow')).toBe('hidden')
      expect(winning(sel, 'text-overflow')).toBe('ellipsis')
      /* in pixels: a width in rem is a different width on every screen */
      expect(winning(sel, 'max-width')).toMatch(/^\d+px$/)
    })
  }

  /* a signpost there, sized in letters and put in place by signpost.ts, not a label in the maker */
  it("leaves the park's own door as it is in the park", () => {
    expect(winning('.park-door b', 'font-size')).toBe('max(0.75rem, 12px)')
    expect(winning('.park-door b', 'max-width')).toBe('26ch')
  })
})

describe('the minion guide, brought into view on a phone', () => {
  const stop = winning('.paint-pet-guide', 'scroll-margin-bottom', PHONE)
  const barBottom = winning('.paint-savebar', 'bottom', PHONE)

  it('stops above the pinned Save bar: everything that lifts the bar lifts that line', () => {
    expect(vars(barBottom).length).toBeGreaterThan(0)
    /* every term of the bar's own offset, as often as the bar uses it */
    const left = [...vars(stop)]
    for (const v of vars(barBottom)) {
      const at = left.indexOf(v)
      expect(at, `${v} is in the bar's bottom and not in the guide's margin`).toBeGreaterThan(-1)
      left.splice(at, 1)
    }
  })

  it('and by the height of the bar itself, which is at least its own button', () => {
    const button = px(winning('.paint-savebar .btn', 'min-height', PHONE))
    expect(button).toBeGreaterThan(0)
    expect(px(stop)).toBeGreaterThanOrEqual(button)
  })

  it('and only on a phone: the rail beside the paper is not touched', () => {
    expect(winning('.paint-pet-guide', 'scroll-margin-bottom', ANYWHERE_ELSE)).toBeUndefined()
  })
})

/**
 * ⚠️ ONE SAVE WHILE THE GUIDE IS ON THE PAGE, AND NEVER NONE. On a phone the pinned bar stands in
 * for the guide's own button, and the bar steps aside while the minion is walked around — with
 * the guide still on the page. Hidden by the width alone, the guide's button stayed hidden then,
 * and there was no Save at all. `.has-savebar` is the class PaintRoom sets from the same condition
 * that renders the bar (asked in PaintRoom.guide.test.tsx), so hiding by it is hiding exactly
 * while the bar is there.
 */
describe("the guide's own Save button", () => {
  /* every rule in the file that takes it off the page, under whatever selector */
  const hidden = RULES.filter((r) => r.decl.display === 'none').flatMap((r) =>
    r.selectors.filter((s) => /\.paint-pet-done$/.test(s)).map((sel) => ({ sel, media: r.media })),
  )

  it('is hidden only in a room that has the pinned bar, and only on a phone', () => {
    expect(hidden.length).toBeGreaterThan(0)
    for (const { sel, media } of hidden) {
      expect(sel, sel).toMatch(/^\.paint-wrap\.has-savebar /)
      expect(PHONE(media), `${sel} in ${media || 'no media query'}`).toBe(true)
    }
  })
})

describe('the map maker on a phone', () => {
  const order = (sel, where = PHONE) => {
    const v = winning(`.map-maker > ${sel}`, 'order', where)
    return v === undefined ? undefined : Number(v)
  }
  /* the bar is given no order, so it has the initial one */
  const BAR = 0

  it('reads tabs, field, this tab’s tools, then the bar', () => {
    expect(order('.map-modes')).toBeLessThan(order('.map-field'))
    for (const tools of ['.map-row', '.map-palette', '.map-hint']) {
      expect(order('.map-field'), tools).toBeLessThan(order(tools))
      expect(order(tools), tools).toBeLessThan(BAR)
    }
    expect(order('.map-bar')).toBeUndefined()
  })

  it('says what a press did straight under the field', () => {
    expect(order('.map-field')).toBeDefined()
    expect(order("[role='status']")).toBe(order('.map-field'))
  })

  /* ⚠️ THE TOOLS AND THE BAR ARE UNDER THAT LINE ON A PHONE, so a line that came and went moved
     whatever had just been pressed. The element is always there (MapMaker.modes.test.tsx); this
     is that it keeps its room while it is empty, and brings no margins to come and go with. */
  it('keeps one line of room for that, so the rows under it hold still', () => {
    const line = ".map-maker > [role='status']"
    expect(winning(line, 'margin', PHONE)).toBe('0')
    /* a line of TEXT, whatever size the text is: not a number of pixels */
    expect(winning(line, 'min-height', PHONE)).toMatch(/^1(\.\d+)?(lh|em)$/)
    /* and nothing on a phone takes the empty line away again */
    expect(winning(`${line}:empty`, 'display', PHONE)).toBeUndefined()
  })

  it('and from 700px up an empty line takes no room, as when it was not on the page', () => {
    const line = ".map-maker > [role='status']"
    const WIDE = (m) => /min-width:\s*700px/.test(m)
    expect(winning(`${line}:empty`, 'display', WIDE)).toBe('none')
    for (const prop of ['margin', 'min-height', 'order'])
      expect(winning(line, prop, ANYWHERE_ELSE), prop).toBeUndefined()
  })

  it('has tabs no shorter than 40px', () => {
    expect(px(winning('.map-modes .btn', 'min-height', PHONE))).toBeGreaterThanOrEqual(40)
  })

  /* the swatches have nothing to do while Rub out is held; on a phone they are UNDER the map */
  it('takes the colours off the page while Rub out is held', () => {
    expect(winning('.map-row.is-idle', 'display', (m) => m === '')).toBe('none')
    expect(winning('.map-row.is-idle', 'display', PHONE)).toBeUndefined()
  })

  it('and moves nothing from 700px up', () => {
    /* under either name a rule could go by: as the maker's child, or on its own */
    for (const sel of ['.map-modes', '.map-field', '.map-row', '.map-palette', '.map-hint']) {
      expect(order(sel, ANYWHERE_ELSE), sel).toBeUndefined()
      expect(winning(sel, 'order', ANYWHERE_ELSE), sel).toBeUndefined()
    }
    expect(winning('.map-modes', 'display', ANYWHERE_ELSE)).toBe('flex')
  })
})

/**
 * ⚠️ FROM 700px UP THE TOOLS ARE ABOVE THE MAP, so whatever a press does to them it does to the map.
 * Measured in Chrome at 1440x900 on 30 Dec 2026: the map was 1150, 1265, 920, 784 and 784px wide in
 * the five tabs, it moved up beside the Close button in three of them, and it ended below the fold
 * in the two you draw in. These are the rules that made it 890px in all five and whole in the
 * window. The look is a browser's to check; this is only that the rules are still there.
 */
describe('the map maker on a wide screen', () => {
  const WIDE = (m) => /min-width:\s*700px/.test(m)
  const FIELD = '.map-maker > .map-field'

  it('is as wide as the room, and not as its longest sentence', () => {
    /* asked outside any media query: the row it has to fill is 64rem and up, and the same is right
       everywhere else */
    const line = winning('.paint-wrap > .map-maker', 'flex', (m) => m === '')
    expect(line).toMatch(/ 100%$/)
    expect(winning('.paint-wrap > .map-maker', 'width', (m) => m === '')).toBe('100%')
  })

  it('has a map that leaves room in the window for the tools above it', () => {
    const width = winning(FIELD, 'width', WIDE)
    expect(width).toMatch(/^min\(100%,/)
    /* from the window's height, with what stands above it taken off in px, and turned into a width by
       the park's own shape rather than by a number typed here */
    expect(width).toMatch(/100vh - \d+px/)
    expect(vars(width)).toEqual(['--map-ar'])
  })

  it('by narrowing it, because a height of its own would beat its shape', () => {
    for (const sel of [FIELD, '.map-field'])
      for (const prop of ['height', 'max-height'])
        expect(winning(sel, prop), `${sel} ${prop}`).toBeUndefined()
  })

  it('and leaves the map on a phone the width of its card', () => {
    expect(winning(FIELD, 'width', (m) => !WIDE(m))).toBeUndefined()
    expect(winning('.map-field', 'width')).toBe('100%')
  })

  it('keeps the colours their room while Rub out is held, and hides them from everybody', () => {
    expect(winning('.map-row.is-idle', 'visibility', WIDE)).toBe('hidden')
    expect(winning('.map-row.is-idle', 'display', WIDE)).toBe('flex')
  })

  it('scrolls a full gallery in a box of its own', () => {
    expect(winning('.map-maker > .map-palette', 'max-height', WIDE)).toMatch(/^\d+px$/)
    expect(winning('.map-maker > .map-palette', 'overflow-y', WIDE)).toBe('auto')
    expect(winning('.map-maker > .map-palette', 'max-height', PHONE)).toBeUndefined()
  })

  /* ⚠️ the maker is as tall as the screen in fullscreen, and a grid stretches its rows to fill that:
     at 820x1180 the tabs were 77 to 128px tall, a different height in each, and the map moved with
     them */
  it('has rows as tall as what is in them, whatever height the card is given', () => {
    expect(winning('.map-maker', 'align-content', (m) => m === '')).toBe('start')
  })

  /* one child after another, or the wide layout's own wrap stands the maker beside its Close */
  it('is one column that scrolls in fullscreen, as the morph studio is', () => {
    for (const full of ['.paint-wrap.is-mapping:fullscreen', '.paint-wrap.is-mapping.is-full']) {
      expect(winning(full, 'display'), full).toBe('flex')
      expect(winning(full, 'flex-flow'), full).toBe('column nowrap')
      expect(winning(full, 'overflow-y'), full).toBe('auto')
    }
  })
})

/**
 * ⚠️ THE SECOND DRAG IS THE ONE THIS IS ABOUT. The first left the field selected, so the browser took
 * the next press on it for picking that up and cancelled the pointer two moves in: measured in
 * Chrome, one brush line of five reached its end. happy-dom selects nothing, so no component test
 * can see it.
 */
describe('a drag on the map', () => {
  /* ⚠️ two fingers are the map's in every tab: `none` where a drag draws, and where one finger may
     still scroll the page past the map, everything but the pinch. With `manipulation` there, two
     fingers in Doors made the whole page 1.7 times bigger. */
  it('leaves two fingers to the map, and one to the page only in Doors and Where you start', () => {
    expect(winning('.map-field.is-drawing', 'touch-action')).toBe('none')
    expect(winning('.map-field.is-placing', 'touch-action')).toBe('pan-x pan-y')
  })

  it('selects nothing, in Safari as well', () => {
    expect(winning('.map-field', 'user-select')).toBe('none')
    expect(winning('.map-field', '-webkit-user-select')).toBe('none')
  })
})

/**
 * ⚠️ MEASURED AT 360 WIDE ON 23 Dec 2026, in the Browser pane, with the card 284px inside: the
 * maker's one column was 303px in Stamp, 309 in Draw, 297 in No-walk zones and 331 in Doors once
 * a kept map had a long name, and in Doors the page scrolled sideways by 9px. These are the three
 * rules that brought every one of those back to 284 — the look was the pane's, this is only that
 * the rules are still there.
 */
describe('nothing in the map maker is wider than its card', () => {
  it('has one column that is the card, not the widest thing in it', () => {
    /* an `auto` column, which is what no template gives, is never narrower than its content */
    expect(winning('.map-maker', 'grid-template-columns')).toBe('minmax(0, 1fr)')
  })

  it('stops a slider row at the row it is in', () => {
    expect(winning('.map-size', 'max-width')).toBe('100%')
    expect(winning('.map-size', 'min-width')).toBe('0')
  })

  it('lets the slider give, down to something a thumb can still drag', () => {
    const range = ".map-size input[type='range']"
    /* shrinks: the middle number of the flex shorthand */
    expect(winning(range, 'flex')).toMatch(/^0 1 /)
    /* in pixels, because the root size is fluid; and not to nothing */
    expect(winning(range, 'min-width')).toMatch(/^\d+px$/)
    expect(px(winning(range, 'min-width'))).toBeGreaterThanOrEqual(44)
    expect(px(winning(range, 'min-width'))).toBeLessThanOrEqual(100)
  })

  it('and lets a long map name be cut short in the Leads-to list', () => {
    expect(winning('.map-size select', 'min-width')).toBe('0')
    expect(winning('.map-size select', 'flex')).toMatch(/^0 1 /)
  })
})

/* see src/park/signSide.ts, whose own test holds the sign inside the field; this is that the
   three classes it hands out mean what that test takes them to mean */
describe('a sign at the edge of the map leans back onto it', () => {
  for (const mark of ['.map-door', '.map-spawn']) {
    it(`${mark}: flush with the ring's left side in the left of the map`, () => {
      expect(winning(`${mark}.is-west b`, 'left')).toBe('0')
      expect(winning(`${mark}.is-west b`, 'transform')).toBe('none')
    })
    it(`${mark}: flush with its right side in the right`, () => {
      expect(winning(`${mark}.is-east b`, 'right')).toBe('0')
      expect(winning(`${mark}.is-east b`, 'left')).toBe('auto')
      expect(winning(`${mark}.is-east b`, 'transform')).toBe('none')
    })
    it(`${mark}: above the ring near the bottom`, () => {
      expect(winning(`${mark}.is-low b`, 'bottom')).toBe('100%')
      expect(winning(`${mark}.is-low b`, 'top')).toBe('auto')
    })
  }
})
