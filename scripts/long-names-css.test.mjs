import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/* ⚠️ IN scripts/ AND .mjs FOR THE SAME REASON AS motion-sweep.test.mjs: it reads files with
   node:fs, and src's tsconfig has no node types. */

/**
 * A name somebody else chose, drawn on a phone.
 *
 * A circuit's name has no length limit, a Lounge name is any 40 characters, and neither needs a
 * space. happy-dom does no layout, so what can be asked here is whether the rules that let such a
 * name break are still in the stylesheet. Each was found missing in the 22 Dec audit, and each was
 * checked in the Browser pane at 320px: put the old rule back and the page runs off the screen.
 */
const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** the body of every rule whose selector is exactly `sel`, at any depth of @media or @container */
function rulesFor(sel) {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...css.matchAll(new RegExp(`(?:^|[}{;\\n])\\s*${esc}\\s*\\{([^}]*)\\}`, 'g'))].map(
    (m) => m[1],
  )
}

describe('the chat column', () => {
  const columns = rulesFor('.cz-chat')
    .map((body) => body.match(/grid-template-columns:\s*([^;]+);/)?.[1])
    .filter(Boolean)

  it('is found where it is declared', () => {
    /* the base rule, the phone block, its late copy and the container query */
    expect(columns.length).toBeGreaterThanOrEqual(4)
  })

  it('never has a flexible track with an automatic minimum', () => {
    /* a bare `1fr` is minmax(auto, 1fr): the thread could not be narrower than its widest
       unbreakable line, so one long name pushed Send off a 320px screen */
    const bare = columns.filter((v) => /\bfr\b|\dfr/.test(v.replace(/minmax\([^)]*\)/g, '')))
    expect(bare).toEqual([])
  })
})

describe('names that may break anywhere', () => {
  for (const sel of [
    '.cz-msg-author',
    '.cz-lounge-whos-here',
    '.feed-sub',
    /* the word on a tile in a picker. In the profile's those are the names of your own drawings, maps
       and pets, and one of 40 letters covered the tile beside it and took its presses */
    '.fx-style-label',
    /* and the same name under the picture on the page, which a visitor sees */
    '.profile-art-name',
  ]) {
    it(sel, () => {
      expect(rulesFor(sel).some((body) => /overflow-wrap:\s*anywhere/.test(body))).toBe(true)
    })
  }
})

describe("an exercise's name in the phone Log", () => {
  /* ⚠️ ORDER IS THE WHOLE RULE. Every `.cz-slot-name` rule has the same specificity, so the last
     one in the file wins, and the base rule says `nowrap`. A first attempt put the phone rule in
     the phone block above the base rule and changed nothing on screen. */
  const rules = rulesFor('.cz-slot-name').filter((body) => /white-space:/.test(body))

  it('takes two lines rather than an ellipsis, in the rule that wins', () => {
    const last = rules.at(-1)
    expect(last).toMatch(/white-space:\s*normal/)
    expect(last).toMatch(/-webkit-line-clamp:\s*2/)
  })
})

/** the body of the rule whose selector LIST names `cls`, wherever it is */
function sized(cls) {
  const esc = cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...css.matchAll(new RegExp(`(?:^|[}{;\\n])([^{};]*${esc}[^{};]*)\\{([^}]*)\\}`, 'g'))]
    .map((m) => m[2])
    .join(' ')
}

describe("a review's title on a phone", () => {
  /* it became a button so a keyboard can open it, and a button is a touch target: "Heat" was
     29×18 at 320px, under the 24px floor. Measured in the pane with this rule off and on. */
  it('is as tall and as wide as every other button in that table', () => {
    const body = sized('.cz-review-title')
    expect(body).toMatch(/min-height:\s*36px/)
    expect(body).toMatch(/min-width:\s*36px/)
  })

  it("and so is a rater's name in the review's own sheet", () => {
    /* 82×20 before; the sheet is drawn outside #ratings, so it has a class of its own */
    const body = sized('.cz-rater-name')
    expect(body).toMatch(/min-height:\s*36px/)
    expect(body).toMatch(/min-width:\s*36px/)
  })
})
