import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The park's three cast chips (1 bolt / 2 swell / 3 fissure), asked of the stylesheet.
 *
 * ⚠️ THE WHOLE OF "A MOUSE CAN PRESS A CHIP" IS TWO DECLARATIONS, AND NO OTHER TEST CAN SEE THEM.
 * The chips took the pointer only inside `@media (pointer: coarse)`. With a mouse a click on a
 * chip went through it to the grass, up to the field, and the field throws slot one on a left
 * click: "2 swell" and "3 fissure" both threw the bolt (live playtest on build 177d306, 22 Dec
 * 2026, at 1280 wide, where `elementFromPoint` at each chip was the ground). happy-dom applies no
 * stylesheet, so ParkRoom.play.test.tsx presses the chips by their handlers and stays green with
 * `pointer-events` moved back into the phone block. Vitest returns a CSS import empty, so this
 * reads the file, like settings-touch and long-names-css do.
 *
 * ⚠️ WHERE A RULE SITS IS THE QUESTION, so this does not search for a rule and read its body: it
 * walks the braces and keeps, for every rule, the @-rule it is inside. "Top level" below means
 * inside none, which is what applies at every width and to every pointer.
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
        out.push({ sel: head, body: text.slice(i + 1, end), at: inside.join(' ') })
        i = end
      }
      from = i + 1
    }
  }
  return { rules: out, open: inside.length, stray }
}

const sheet = rulesOf(css)
const rulesFor = (sel) => sheet.rules.filter((r) => r.sel === sel)
const says = (body, prop) =>
  new RegExp(`(?:^|[\\s;])${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1].trim() ?? null
const px = (body, prop) => {
  const m = /^(\d+(?:\.\d+)?)px$/.exec(says(body, prop) ?? '')
  return m ? Number(m[1]) : null
}

/** the chip itself, in any state: not the number, the bars or anything else inside it */
const isChip = (sel) =>
  sel.split(',').every((s) => /^\.park-belt-one(?:[.:][\w-]+)*$/.test(s.trim()))

describe('reading the stylesheet', () => {
  /* the control for everything below: if the braces are miscounted, "top level" means nothing.
     The chip has one plain rule and a thumb-sized one inside a touch query: both must be found,
     and told apart */
  it('ends with every block closed, and tells the chip’s plain rule from its phone one', () => {
    expect(sheet.open).toBe(0)
    expect(sheet.stray).toBe(0)
    const at = rulesFor('.park-belt-one').map((r) => r.at)
    expect(at.filter((a) => a === '')).toHaveLength(1)
    expect(at.some((a) => /^@media[^{]*pointer:\s*coarse/.test(a))).toBe(true)
    expect(rulesFor('.park-belt').filter((r) => r.at === '')).toHaveLength(1)
  })
})

describe('a cast chip', () => {
  const [base] = rulesFor('.park-belt-one').filter((r) => r.at === '')
  const touch = rulesFor('.park-belt-one').filter((r) => /pointer:\s*coarse/.test(r.at))

  it('takes the pointer at every width, mouse or thumb', () => {
    expect(says(base.body, 'pointer-events')).toBe('auto')
  })

  it('and looks like something to press', () => {
    expect(says(base.body, 'cursor')).toBe('pointer')
  })

  it('and nothing narrower takes the pointer away again', () => {
    const chips = sheet.rules.filter((r) => isChip(r.sel))
    /* the plain rule, its states (waiting, ready, out) and the phone's, or this looked at
       nothing */
    expect(chips.length).toBeGreaterThanOrEqual(5)
    for (const r of chips)
      expect(says(r.body, 'pointer-events') ?? 'auto', `${r.at} ${r.sel}`).toBe('auto')
  })

  it('is 24px tall or more for a mouse, in pixels', () => {
    /* it was 23: the height came from the text and the root size is fluid, so only px is a
       length here */
    expect(px(base.body, 'min-height')).toBeGreaterThanOrEqual(24)
  })

  it('and thumb-sized wherever there is a thumb', () => {
    expect(touch.length).toBeGreaterThan(0)
    for (const r of touch) expect(px(r.body, 'min-height')).toBeGreaterThanOrEqual(44)
  })
})

describe('the strip the chips sit in', () => {
  /* the gaps between the chips are grass, and a click on grass is an aim, on a desk and on a
     phone alike */
  it('lets the pointer through to the grass, everywhere', () => {
    const strips = rulesFor('.park-belt')
    expect(strips.length).toBeGreaterThan(0)
    expect(says(strips.find((r) => r.at === '').body, 'pointer-events')).toBe('none')
    for (const r of strips) expect(says(r.body, 'pointer-events') ?? 'none', r.at).toBe('none')
  })
})
