import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The park on a phone (the walking pad, the corner map, the stage), asked of the stylesheet.
 *
 * ⚠️ NOTHING ELSE CAN SEE ANY OF THIS. happy-dom applies no stylesheet and matches no media
 * query, so ParkRoom.phone.test.tsx can say the pad's keys are there and in what order, and not
 * one thing about where they sit or how big they are. Vitest returns a CSS import empty, so this
 * reads the file, like park-belt-css and map-maker-css do.
 *
 * ⚠️ AND THE SUMS BELOW ARE ABOUT A PHONE, NOT ABOUT THE RULES. The first cut of the pad sized
 * its keys with `(100vw - 56px) / 6`, which is right for a pad as wide as the screen; the pad is
 * as wide as the stage, and the right-hand cluster sat 7px past the stage's edge at 360 with
 * every number that was being watched reading clean (22 Dec 2026). So the question here is never
 * "does the rule say 44": it is whether six keys at their smallest, with the gaps the rules give
 * them, are narrower than the stage of a phone that wide. STAGE_INSET is measured, not derived:
 * the stage was 297, 317, 318 and 337 at 320, 340, 341 and 360.
 */
const css = readFileSync(join('src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** every style rule as its selector, its body and the @-rules around it ('' at the top level) */
function rulesOf(text) {
  const out = []
  const inside = []
  let stray = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '}') {
      /* a rule's own brace is consumed below, so this one closes an @-rule or closes nothing */
      if (!inside.pop()) stray++
      from = i + 1
    } else if (text[i] === '{') {
      const head = text.slice(from, i).trim()
      if (head.startsWith('@')) inside.push(head)
      else {
        const end = text.indexOf('}', i)
        out.push({ sel: head, body: text.slice(i + 1, end), at: inside.join(' '), n: out.length })
        i = end
      }
      from = i + 1
    }
  }
  return { rules: out, open: inside.length, stray }
}

const sheet = rulesOf(css)
const says = (body, prop) =>
  new RegExp(`(?:^|[\\s;])${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1].trim() ?? null
const px = (v) => {
  const m = /^(\d+(?:\.\d+)?)px$/.exec(v ?? '')
  return m ? Number(m[1]) : null
}
/** does a rule whose selector list holds `sel` exist under these @-rules */
const has = (r, sel) => r.sel.split(',').some((s) => s.trim() === sel)
const TOP = (r) => r.at === ''
const COARSE = (r) => /^@media \(pointer: coarse\)$/.test(r.at)
const PHONE = (r) => /^@media \(max-width: 640px\)$/.test(r.at)
const SMALL = (r) => /^@media \(pointer: coarse\) @media \(max-width: (\d+)px\)$/.test(r.at)
const one = (sel, where) => {
  const found = sheet.rules.filter((r) => has(r, sel) && where(r))
  expect(found, `${sel}: one rule expected there`).toHaveLength(1)
  return found[0]
}

/** the screen less this is the stage, on a phone: the card's gutter and its border, both sides */
const STAGE_INSET = 23

describe('reading the stylesheet', () => {
  /* the control for everything below: with the braces miscounted, "inside the touch query"
     means nothing. The pad has a plain rule and a touch one, and they must be told apart */
  it('ends with every block closed, and tells the pad’s plain rule from its touch one', () => {
    expect(sheet.open).toBe(0)
    expect(sheet.stray).toBe(0)
    expect(says(one('.park-pad', TOP).body, 'display')).toBe('none')
    expect(says(one('.park-pad', COARSE).body, 'display')).toBe('grid')
  })
})

describe('the walking pad', () => {
  const pad = one('.park-pad', COARSE)
  /* the rule both clusters share: each has a line of its own as well, for its corner */
  const cluster = one('.park-pad-walk', (r) => COARSE(r) && has(r, '.park-pad-do'))
  const key = one('.park-pad .pet-play-key', COARSE)
  const small = sheet.rules.filter(SMALL)
  /** the widest screen the small-phone rules apply to */
  const smallTo = Number(/max-width: (\d+)px\)$/.exec(small[0]?.at ?? '')?.[1])
  const track = /^repeat\(3, minmax\((\d+)px, (\d+)px\)\)$/.exec(
    says(cluster.body, 'grid-template-columns') ?? '',
  )
  const floor = Number(track?.[1])

  /** `padding: a b c` or `padding-inline: b`, as the pixels either side */
  const inline = (body) => {
    const own = px(says(body, 'padding-inline'))
    if (own !== null) return own
    return px((says(body, 'padding') ?? '').split(/\s+/)[1])
  }
  /** what the rules give a phone `wide` pixels across: the later rule wins where both speak */
  const at = (wide) => {
    const tight = wide <= smallTo
    const smallPad = small.find((r) => has(r, '.park-pad'))
    const smallCluster = small.find((r) => has(r, '.park-pad-walk') && has(r, '.park-pad-do'))
    return {
      side: (tight && inline(smallPad.body)) || inline(pad.body),
      between: px(says(pad.body, 'gap')),
      gap: (tight && px(says(smallCluster.body, 'gap'))) || px(says(cluster.body, 'gap')),
    }
  }
  /** six keys at their smallest, the gaps inside each cluster, the gap between, the sides */
  const needs = (wide) => {
    const g = at(wide)
    return 2 * (3 * floor + 2 * g.gap) + g.between + 2 * g.side
  }

  it('reads its own numbers, or the sums below are about nothing', () => {
    expect(track).not.toBeNull()
    expect(smallTo).toBeGreaterThan(300)
    expect(small.length).toBe(2)
    expect(at(360)).toEqual({ side: 12, between: 8, gap: 6 })
    expect(at(320)).toEqual({ side: 4, between: 8, gap: 4 })
  })

  it('is two halves, one per thumb, and neither can be wider than its half', () => {
    expect(says(pad.body, 'grid-template-columns')).toBe('minmax(0, 1fr) minmax(0, 1fr)')
  })

  it('gives both clusters the same three tracks', () => {
    expect(has(cluster, '.park-pad-do')).toBe(true)
    expect(says(cluster.body, 'display')).toBe('grid')
  })

  it('never makes a key smaller than a thumb, in pixels', () => {
    /* 44, and in px because the root size is fluid here: a rem is not a length */
    expect(floor).toBeGreaterThanOrEqual(44)
    expect(Number(track[2])).toBeGreaterThanOrEqual(floor)
  })

  it('fits the stage of every phone from 320 wide, at that smallest key', () => {
    /* every width, because the small-phone rules stop somewhere and the pixel after is the one
       that gets forgotten: 342 and 343 are both in here */
    for (let wide = 320; wide <= 430; wide++)
      expect(needs(wide), `${wide}px wide`).toBeLessThanOrEqual(wide - STAGE_INSET)
  })

  it('and would not fit a 320px phone without its small-phone rules', () => {
    /* the control for the sweep above: the gaps a 360px phone gets are too many for 320 */
    const g = at(360)
    expect(2 * (3 * floor + 2 * g.gap) + g.between + 2 * g.side).toBeGreaterThan(320 - STAGE_INSET)
  })

  it('makes a key the square of its track, sized by nothing else', () => {
    expect(says(key.body, 'aspect-ratio')).toBe('1')
    expect(says(key.body, 'width')).toBe('auto')
    expect(says(key.body, 'height')).toBe('auto')
    expect(says(key.body, 'min-width')).toBe('0')
    /* no sum about the screen anywhere in the pad: that sum is how it came to be 7px too wide */
    for (const r of sheet.rules.filter((r) => /\.park-pad/.test(r.sel)))
      expect(r.body, r.sel).not.toMatch(/\d(?:vw|vh)\b/)
  })

  it('except Jump, which is two tracks wide and as tall as its row', () => {
    const jump = one('.park-pad-do .pet-play-key.is-jump', COARSE)
    expect(says(jump.body, 'grid-area')).toBe('2 / 2 / auto / span 2')
    expect(says(jump.body, 'aspect-ratio')).toBe('auto')
    /* and it comes after the square it overrules: same weight but for one class, so say both */
    expect(jump.n).toBeGreaterThan(key.n)
  })

  it('keeps each cluster in its own corner', () => {
    expect(
      says(
        one('.park-pad-walk', (r) => COARSE(r) && r.sel === '.park-pad-walk').body,
        'justify-content',
      ),
    ).toBe('start')
    expect(
      says(
        one('.park-pad-do', (r) => COARSE(r) && r.sel === '.park-pad-do').body,
        'justify-content',
      ),
    ).toBe('end')
  })

  it('draws the arrows as a cross: up over down, left and right beside them', () => {
    /* the markup's order is left, up, down, right: ParkRoom.phone.test.tsx holds that half */
    const area = (n) =>
      says(one(`.park-pad-walk .pet-play-key:nth-child(${n})`, COARSE).body, 'grid-area')
    expect([1, 2, 3, 4].map(area)).toEqual(['2 / 1', '1 / 2', '2 / 2', '2 / 3'])
  })

  it('puts the three answers on top and the two you throw under them', () => {
    const area = (k) => says(one(`.park-pad-do .pet-play-key.is-${k}`, COARSE).body, 'grid-area')
    expect(['roll', 'guard', 'heavy'].map(area)).toEqual(['1 / 1', '1 / 2', '1 / 3'])
    expect(area('quick')).toBe('2 / 1')
  })

  it('stops above the nav, and whatever is pinned over it, when it is scrolled to', () => {
    const stop = says(pad.body, 'scroll-margin-bottom') ?? ''
    for (const term of ['--bottom-guard', '--kb', '--dock-h', '--pin-gap'])
      expect(stop, term).toContain(`var(${term})`)
  })

  it('lies over the field in fullscreen, and lets a press through between the thumbs', () => {
    const full = one('.park-stage:fullscreen .park-pad', COARSE)
    expect(says(full.body, 'position')).toBe('absolute')
    expect(says(full.body, 'pointer-events')).toBe('none')
    /* the keys themselves still take one: without this the pad above is a picture of a pad */
    /* (its own rule is the minions game's, under a query that also takes `hover: none`) */
    const plain = one(
      '.pet-play-key',
      (r) => /pointer: coarse/.test(r.at) && !/@media.*@media/.test(r.at),
    )
    expect(says(plain.body, 'pointer-events')).toBe('auto')
  })

  /* ⚠️ in landscape the field is the screen's height and the cross lies over its bottom-left
     corner, which is where the chips live: ▶ was under "1 bolt". Seen with these rules on a
     stand-in class at 740x360; the pane cannot go fullscreen */
  it('and moves the chips to the middle there, out from under the cross', () => {
    const belt = one('.park-stage:fullscreen .park-belt', COARSE)
    expect(says(belt.body, 'left')).toBe('50%')
    expect(says(belt.body, 'transform')).toBe('translateX(-50%)')
    /* the corner it leaves is the plain rule's, or there was nothing to move out of */
    expect(says(one('.park-belt', TOP).body, 'left')).toBe('8px')
  })
})

describe('the corner map on a phone', () => {
  const map = one('.park-map', PHONE)
  const tap = one('.park-map-tap', PHONE)
  const wide = px(says(map.body, 'width'))

  it('is a thumbnail: under a sixth of the field’s width at 360', () => {
    /* it was 81px of a 338px field, a quarter of it, over the corner a boss walks in from */
    expect(wide).not.toBeNull()
    expect(wide / (360 - STAGE_INSET)).toBeLessThan(1 / 6)
  })

  it('has a button exactly over it, big enough for a thumb', () => {
    for (const prop of ['right', 'top', 'width'])
      expect(says(tap.body, prop), prop).toBe(says(map.body, prop))
    expect(says(tap.body, 'aspect-ratio')).toBe('1')
    expect(says(tap.body, 'position')).toBe('absolute')
    expect(wide).toBeGreaterThanOrEqual(44)
  })

  it('which is not there at all above a phone’s width', () => {
    const base = one('.park-map-tap', TOP)
    expect(says(base.body, 'display')).toBe('none')
    expect(says(tap.body, 'display')).toBe('block')
    /* ⚠️ same weight, so ORDER decides: written after the phone rule, the plain one hides the
       button on a phone as well, and the map can never be made big again */
    expect(base.n).toBeLessThan(tap.n)
  })

  it('grows, button and all, when it is pressed', () => {
    const big = says(one('.park-map.is-big', PHONE).body, 'width')
    expect(big).toBe(says(one('.park-map.is-big + .park-map-tap', PHONE).body, 'width'))
    /* and bigger than the thumbnail at 360, or the press does nothing anybody can see */
    const m = /^min\((\d+)px, (\d+)%\)$/.exec(big)
    expect(m).not.toBeNull()
    expect(Math.min(Number(m[1]), ((360 - STAGE_INSET) * Number(m[2])) / 100)).toBeGreaterThan(
      wide * 2,
    )
  })

  it('and what is happening is said beside it, not over it', () => {
    const keepClear = px(says(one('.park-live', PHONE).body, 'padding-right'))
    expect(keepClear).toBeGreaterThanOrEqual(wide + 2 * px(says(map.body, 'right')))
  })
})

describe('the stage on a phone', () => {
  it('is the width of the card while you walk, and only straight inside one', () => {
    const stage = one('.card > .park.is-walking .park-stage', PHONE)
    expect(says(stage.body, 'margin-inline')).toBe('calc(-1 * var(--card-pad))')
    /* nowhere else: before Walk the stage is a notice and a button, and stays inside the card */
    expect(
      sheet.rules.filter((r) => /\.park-stage$/.test(r.sel) && /margin-inline/.test(r.body)),
    ).toHaveLength(1)
  })

  it('hides the line of five words the keys now carry, and only while walking', () => {
    expect(says(one('.park.is-walking > .park-touch', PHONE).body, 'display')).toBe('none')
    expect(says(one('.park-touch', COARSE).body, 'display')).toBe('block')
  })

  it('gives each key its word, small', () => {
    expect(px(says(one('.park-key-word', COARSE).body, 'font-size'))).toBeGreaterThanOrEqual(10)
  })
})
