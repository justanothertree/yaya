import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/* ⚠️ IN scripts/ AND .mjs FOR THE SAME REASON AS motion-sweep.test.mjs: it reads files with
   node:fs, and src's tsconfig has no node types. */

/**
 * The stylesheet's half of two things that are decided in code: where a door's signpost sits in
 * the park, and where a save's door stops when it is brought into view.
 *
 * Both are worked out where they can be asked a question — signpost.ts, comeIntoView.ts — and then
 * handed to index.css as a class, two custom properties and a scroll margin. happy-dom does no
 * layout, so the component tests stop at the hand-over; a variable the stylesheet has stopped
 * reading, or a rule that lost to an older one, is a sign back off the edge of the field with
 * every one of those tests green. What can be asked here is whether the two halves still name the
 * same things (found in review, 23 Dec 2026; none of it has been looked at in a pane).
 */
const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const doorSign = readFileSync('src/park/DoorSign.tsx', 'utf8')

/** every rule whose selector is exactly `sel`, at any depth of @media: its body and where it is */
function rulesFor(sel) {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...css.matchAll(new RegExp(`(?:^|[}{;\\n])\\s*${esc}\\s*\\{([^}]*)\\}`, 'g'))].map(
    (m) => ({ body: m[1], at: m.index }),
  )
}
const bodies = (sel) => rulesFor(sel).map((r) => r.body)
/** one declaration's value, from the last rule for `sel` that makes it — the one that wins */
const valueOf = (sel, prop) =>
  bodies(sel)
    .map((b) => b.match(new RegExp(`(?:^|;|\\s)${prop}:\\s*([^;]+);`))?.[1])
    .filter(Boolean)
    .at(-1)
    ?.replace(/\s+/g, ' ')
const varsIn = (text) => [...(text ?? '').matchAll(/var\((--[a-z-]+)/g)].map((m) => m[1])

describe('a door’s signpost in the park, in the stylesheet', () => {
  const sign = [...bodies('.park-door b'), ...bodies('.park-door b.is-below')].join('\n')

  it('reads every variable the sign hands it', () => {
    /* the names as DoorSign writes them into its `style`, so a rename on either side is caught */
    const handed = [...doorSign.matchAll(/'(--[a-z-]+)'\s*:/g)].map((m) => m[1])
    expect(handed.length).toBeGreaterThanOrEqual(2)
    expect(handed.filter((name) => !sign.includes(`var(${name}`))).toEqual([])
  })

  it('moves sideways by the nudge, and up or down by the gap', () => {
    expect(varsIn(valueOf('.park-door b', 'transform'))).toContain('--sign-nudge')
    expect(varsIn(valueOf('.park-door b', 'bottom'))).toContain('--sign-gap')
  })

  it('goes below its door with the class the sign is given for that', () => {
    expect(doorSign).toContain("'is-below'")
    const below = bodies('.park-door b.is-below').join('\n')
    expect(below).toMatch(/top:\s*calc\(100%/)
    expect(below).toMatch(/bottom:\s*auto/)
  })

  it('is as wide as its own words, not as the half-door box it hangs off', () => {
    expect(valueOf('.park-door b', 'width')).toBe('max-content')
  })

  it('can be read on a phone, and never takes a press meant for the field', () => {
    /* twelve pixels at least, whatever the root size: the old label was 10.4px on a phone */
    expect(valueOf('.park-door b', 'font-size')).toBe('max(0.75rem, 12px)')
    expect(valueOf('.park-door b', 'pointer-events')).toBe('none')
  })

  it('does not move on its own', () => {
    expect(sign).not.toMatch(/animation|transition/)
  })
})

describe('a door after a save, in the stylesheet', () => {
  it('stops clear of everything pinned to the bottom of a phone', () => {
    /* ⚠️ the same things the minion's pinned Save bar clears — the bottom bar, the keyboard, a
       call's dock, and a gap — read from that rule rather than listed here, so a fifth pinned
       thing added to it is asked of the door as well */
    const pinned = varsIn(valueOf('.paint-savebar', 'bottom'))
    expect(pinned.length).toBeGreaterThanOrEqual(3)
    const clears = varsIn(valueOf('.next-door', 'scroll-margin-bottom'))
    expect(pinned.filter((v) => !clears.includes(v))).toEqual([])
  })

  it('stops clear of the nav at the top', () => {
    expect(varsIn(valueOf('.next-door', 'scroll-margin-top'))).toContain('--nav-h')
  })

  /* ⚠️ ORDER IS THE WHOLE RULE, as it is for `.cz-slot-name`: "Stamp it on a map" is drawn in the
     gallery menu, the menu hangs off `.paint-shape-row`, and that row's `.btn` rule sets a 2px
     padding at the same two-class weight — so the later of the two wins */
  it('keeps its own size in the gallery menu, where the row would squeeze it', () => {
    const squeezes = rulesFor('.paint-shape-row .btn').filter((r) => /padding:/.test(r.body))
    const answers = rulesFor('.paint-gallery .next-door')
    expect([squeezes.length > 0, answers.length]).toEqual([true, 1])
    expect(Math.max(...squeezes.map((r) => r.at))).toBeLessThan(answers[0].at)
    expect(valueOf('.paint-gallery .next-door', 'padding')).toBe(valueOf('.next-door', 'padding'))
  })

  it('does not move on its own', () => {
    expect(
      [...bodies('.next-door'), ...bodies('.paint-gallery .next-door')].join('\n'),
    ).not.toMatch(/animation|transition/)
  })
})
