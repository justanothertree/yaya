import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * What a pressed `.btn` and an unpressed one look like, asked of the stylesheets.
 *
 * ⚠️ THEY LOOKED THE SAME, ALL OVER THE SITE. `.btn` is a solid accent fill, and the only thing
 * that ever told a selected one from its neighbours was `.btn.is-on`'s 2px inset ring — on the
 * default theme, #052e16 at 55% inside a #22c55e button. Reported by the owner as "selected and
 * unselected buttons look the same", with one exception he pointed at: the profile's "Who can see
 * your activity?" popover, whose `.vis-opt` is hollow when off and accent-filled when on, in the
 * same box both ways. That is the pattern this asks for, keyed on the ARIA state so a button
 * cannot look selected without saying so, nor the other way round.
 *
 * And a disabled `.btn` still lifted and brightened under the mouse exactly like a live one,
 * because the hover rules were written before anybody thought about `:disabled`.
 *
 * Vitest has no layout and returns a CSS import empty, so this reads the files as text, like
 * settings-touch and motion-sweep do. It is a claim about the RULES; whether they win in a real
 * room is a Browser-pane question (computed `backgroundColor` of a pressed button against its
 * siblings), and nothing here can answer it.
 */

const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const INDEX = strip(readFileSync(join('src', 'index.css'), 'utf8'))

const walk = (dir) =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) return walk(full)
    return /\.css$/.test(full) ? [full] : []
  })
const SHEETS = walk('src').map((file) => ({ file, css: strip(readFileSync(file, 'utf8')) }))

/** split at a character, but never inside (…) or […] — `:is(a, b)` is one selector, not two */
function splitTop(text, at) {
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (depth === 0 && at.test(ch)) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((s) => s.trim()).filter(Boolean)
}

/**
 * Every innermost rule, with its selector list split and each selector split into compounds.
 * `[^{}]` cannot cross a brace, so a rule inside `@media` is found the same as one outside it.
 */
function rulesOf(css) {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: splitTop(m[1], /,/).map((sel) => ({
      /* one space wherever the source broke the line, so a long selector reads as one */
      text: sel.replace(/\s+/g, ' '),
      compounds: splitTop(sel.replace(/\s*([>+~])\s*/g, ' '), /\s/),
    })),
    body: m[2],
  }))
}
const decl = (body, prop) => {
  const m = new RegExp(`(^|[\\s;])${prop}\\s*:\\s*([^;]+)`).exec(body)
  return m ? m[2].trim() : null
}

const BTN = /\.btn(?![\w-])/
/** `.btn-ghost` as the element's own class — not inside `:not(…)`, where it means the opposite */
const isGhost = (compound) => /\.btn-ghost(?![\w-])/.test(compound.replace(/:not\([^()]*\)/g, ''))
const STATE = '(?:aria-pressed|aria-checked|aria-selected)'
const ON = new RegExp(`\\.is-on(?![\\w-])|\\[${STATE}=['"]?true['"]?\\]`)
/** the accent itself, not `--accent-2` or `--accent-soft` */
const ACCENT = /var\(--accent\s*[,)]/
const ATTRS = ['aria-pressed', 'aria-checked', 'aria-selected']
const isState = (attr, value) => new RegExp(`\\[${attr}=['"]?${value}['"]?\\]`)

/** every selector of every rule in every sheet, flat, with the file it came from */
const ALL = SHEETS.flatMap(({ file, css }) =>
  rulesOf(css).flatMap(({ selectors, body }) => selectors.map((s) => ({ file, ...s, body }))),
)
const scopeOf = (s) => s.compounds.slice(0, -1).join(' ')
const subjectOf = (s) => s.compounds[s.compounds.length - 1]

/**
 * A selector's weight as the cascade counts it — ids, then classes / attributes / pseudo-classes,
 * then elements — with `:where()` weighing nothing and `:is()` / `:not()` / `:has()` weighing
 * their heaviest argument. Needed because the shared look is held DOWN at two classes on
 * purpose, and "does a room's rule beat it" is a question about exactly this number.
 */
function weight(sel) {
  const w = [0, 0, 0]
  for (let i = 0; i < sel.length; ) {
    const ch = sel[i]
    const word = () => {
      let s = ''
      while (i < sel.length && /[\w-]/.test(sel[i])) s += sel[i++]
      return s
    }
    if (ch === '#' || ch === '.') {
      i++
      word()
      w[ch === '#' ? 0 : 1]++
    } else if (ch === '[') {
      i = sel.indexOf(']', i) + 1
      w[1]++
    } else if (ch === ':' && sel[i + 1] === ':') {
      i += 2
      word()
      w[2]++
    } else if (ch === ':') {
      i++
      const name = word()
      if (sel[i] !== '(') {
        w[1]++
        continue
      }
      let depth = 0
      let j = i
      for (; j < sel.length; j++) {
        if (sel[j] === '(') depth++
        else if (sel[j] === ')' && --depth === 0) break
      }
      const inner = sel.slice(i + 1, j)
      i = j + 1
      if (name === 'where') continue
      if (['is', 'not', 'has', 'matches'].includes(name)) {
        const best = splitTop(inner, /,/).map(weight).sort(heavier).pop()
        for (const k of [0, 1, 2]) w[k] += best[k]
      } else w[1]++
    } else if (/[a-zA-Z]/.test(ch)) {
      word()
      w[2]++
    } else i++
  }
  return w
}
const heavier = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
/** the thickness of an inset box-shadow's edge — its spread, the fourth length */
const insetPx = (shadow) => {
  const m = /inset\s+\S+\s+\S+\s+\S+\s+([\d.]+)px/.exec(shadow ?? '')
  return m ? Number(m[1]) : 0
}
/** the shared hollow rule's own selectors, unscoped and ghost-excluding, at rest */
const HOLLOW = rulesOf(INDEX).flatMap(({ selectors, body }) =>
  selectors
    .filter(
      ({ compounds }) =>
        compounds.length === 1 &&
        BTN.test(compounds[0]) &&
        isState('aria-pressed', 'false').test(compounds[0]) &&
        compounds[0].includes(':not(.btn-ghost)') &&
        !compounds[0].includes(':hover'),
    )
    .map((s) => ({ ...s, body })),
)

describe('a pressed .btn and an unpressed one', () => {
  for (const attr of ['aria-pressed', 'aria-checked', 'aria-selected']) {
    it(`are told apart by ${attr}: false is hollow, in the same box`, () => {
      /* about `.btn` itself, never one room's — a scoped rule is a look for that room, and the
         complaint was that there was no look at all */
      const off = (hovered) =>
        rulesOf(INDEX).filter(({ selectors }) =>
          selectors.some(
            ({ compounds }) =>
              compounds.length === 1 &&
              BTN.test(compounds[0]) &&
              new RegExp(`\\[${attr}=['"]?false['"]?\\]`).test(compounds[0]) &&
              /* a ghost is already hollow, and it has a real border — a second, inset one would
                 draw it twice */
              compounds[0].includes(':not(.btn-ghost)') &&
              compounds[0].includes(':hover') === hovered,
          ),
        )
      const resting = off(false)
      expect(resting.length, `no rule makes a .btn with ${attr}="false" look off`).toBeGreaterThan(
        0,
      )
      for (const { body } of resting) {
        const bg = decl(body, 'background') ?? decl(body, 'background-color')
        expect(bg, 'off must say so with its fill').not.toBeNull()
        expect(bg).not.toMatch(ACCENT)
        expect(decl(body, 'color')).toMatch(/var\(--text\b/)
        /* the edge is drawn INSIDE: `.btn` has `border: none`, so a border here would make the
           button 2px bigger every time it was switched off, and the row would jump */
        expect(decl(body, 'box-shadow')).toMatch(/inset/)
      }
      /* and pointing at it, hollow or not, never changes its size either */
      for (const { body } of [...resting, ...off(true)]) {
        expect(decl(body, 'background') ?? '').not.toMatch(ACCENT)
        for (const prop of ['border', 'border-width', 'padding', 'margin', 'width', 'height'])
          expect(decl(body, prop), `${prop} changes the box`).toBeNull()
      }
    })
  }

  for (const attr of ATTRS) {
    it(`are told apart by ${attr}: true keeps the fill and wears the ring`, () => {
      /**
       * ⚠️ THE OTHER HALF OF "TOLD APART", WHICH NOTHING ASKED. Every assertion above is about the
       * `false` body, so adding `[aria-pressed='true']` to the hollow rule's own `:is()` — pressed
       * drawn hollow too, the original complaint turned round — kept them all green, and so did
       * deleting the ring outright. A pair of looks is a claim about BOTH of them.
       */
      const base = rulesOf(INDEX).filter(({ selectors }) =>
        selectors.some(({ compounds }) => compounds.length === 1 && compounds[0] === '.btn'),
      )
      expect(
        base.some(({ body }) => ACCENT.test(decl(body, 'background') ?? '')),
        'a .btn is filled with the accent, and pressed is that fill',
      ).toBe(true)

      const on = rulesOf(INDEX).filter(({ selectors }) =>
        selectors.some(
          ({ compounds }) =>
            compounds.length === 1 &&
            BTN.test(compounds[0]) &&
            isState(attr, 'true').test(compounds[0]) &&
            !isGhost(compounds[0]),
        ),
      )
      expect(on.length, `no rule says what a .btn with ${attr}="true" looks like`).toBeGreaterThan(
        0,
      )
      /* nothing that reaches a pressed .btn takes its fill away */
      for (const { body } of on) {
        const bg = decl(body, 'background') ?? decl(body, 'background-color')
        if (bg) expect(bg, 'pressed drawn hollow').toMatch(ACCENT)
      }
      /* and the ring is there, thicker than off's edge, as the second signal in SHAPE */
      const offEdge = Math.max(...HOLLOW.map(({ body }) => insetPx(decl(body, 'box-shadow'))))
      expect(
        on.some(({ body }) => insetPx(decl(body, 'box-shadow')) > offEdge),
        'pressed has no ring of its own',
      ).toBe(true)
      expect(
        on.some(({ selectors }) => selectors.some(({ text }) => text === '.btn.is-on')),
        '`.btn.is-on` wears the same ring',
      ).toBe(true)
    })
  }

  it('draws ONE edge where a room has already given a .btn a border', () => {
    /**
     * The off look's edge is an inset shadow because `.btn` has `border: none`. Two rooms give a
     * solid `.btn` a real 1px border of their own — the settings menu's steps and the snake's
     * settings — and set no shadow, so every unchosen Status, Theme, Apples, Edges and Mode
     * button drew a border AND the inset band in the same colour: a 2px edge beside the 1px
     * −, %, + and Restart in the same rows. The ghost exclusion was written for exactly this and
     * could not see a border a room adds.
     *
     * So: where a rule gives a non-ghost `.btn` a border, a rule in the same scope that beats the
     * shared one clears the shadow for the off state — the room's rule itself, or one scoped to
     * `='false'`. A chosen look (`.is-on`, `='true'`, the snake's `[data-active]`) is left alone:
     * the ring inside its border is the point of it.
     */
    const shared = HOLLOW.map((s) => weight(s.text))
      .sort(heavier)
      .pop()
    expect(shared, 'the shared hollow rule').toBeTruthy()
    const bordered = ALL.filter((s) => {
      const subject = subjectOf(s)
      if (!BTN.test(subject) || isGhost(subject) || /:(hover|focus|active)/.test(subject))
        return false
      if (ON.test(subject) || /\[data-active\]/.test(subject.replace(/:not\([^()]*\)/g, '')))
        return false
      const border = decl(s.body, 'border')
      return !!border && !/^(none|0)\b/.test(border)
    })
    /* the two rooms this is about, at least — a parser that found none would pass */
    expect(bordered.length).toBeGreaterThanOrEqual(3)
    const cleared = (b) =>
      ALL.some(
        (r) =>
          scopeOf(r) === scopeOf(b) &&
          BTN.test(subjectOf(r)) &&
          (subjectOf(r) === subjectOf(b) ||
            ATTRS.every((a) => isState(a, 'false').test(subjectOf(r)))) &&
          /^(none|0)$/.test(decl(r.body, 'box-shadow') ?? '') &&
          heavier(weight(r.text), shared) > 0,
      )
    const offenders = bordered.filter((b) => !cleared(b)).map((b) => `${b.file}: ${b.text}`)
    expect(offenders, 'a border plus the inset edge draws the unchosen ones twice').toEqual([])
  })

  it('keeps its words readable on a solid profile panel, whatever the theme', () => {
    /**
     * `[data-finish='solid']` paints a block a fixed dark gradient with white text in BOTH themes,
     * so its contrast does not drift with the viewer's palette. The hollow look takes the THEME's
     * `--text` — #0f172a in light — so a hollow `.btn` there was dark on dark: the song block's ▶,
     * on arrival, for every light-theme visitor (about 1.9:1 on a blue tint, 1.2:1 at the bottom).
     * A ghost is hollow the same way, and the Retry a failed block offers is one.
     */
    const panels = ALL.filter(
      (s) =>
        /\[data-finish=['"]?solid['"]?\]/.test(s.text) &&
        /\.profile-block$/.test(subjectOf(s)) &&
        /^(#fff|#ffffff|white)$/i.test(decl(s.body, 'color') ?? ''),
    )
    expect(panels.length).toBeGreaterThan(0)
    for (const panel of panels)
      for (const hollow of ['.btn-ghost', `[aria-pressed='false']`]) {
        const inside = ALL.filter(
          (s) =>
            s.text.startsWith(panel.text + ' ') &&
            BTN.test(subjectOf(s)) &&
            subjectOf(s).includes(hollow) &&
            !subjectOf(s).includes(':hover'),
        )
        /* the rule that gives it a colour — an edge-only rule beside it says nothing either way */
        const coloured = inside.filter(({ body }) => decl(body, 'color') !== null)
        expect(
          coloured.length,
          `${panel.text}: nothing says how a ${hollow} reads on it`,
        ).toBeGreaterThan(0)
        for (const { text, body } of coloured)
          expect(decl(body, 'color'), text).toMatch(/^(inherit|#fff|#ffffff|white)$/i)
        /* and nothing inside lays a theme token back underneath it, in fill or edge */
        for (const { text, body } of inside)
          for (const prop of ['background', 'background-color', 'box-shadow', 'border-color'])
            expect(decl(body, prop) ?? '', `${text} ${prop}`).not.toMatch(/var\(--/)
      }
  })

  it('still looks armed where a scope repaints its buttons in its own colours', () => {
    /**
     * Your own chat bubble is the accent, so `.cz-msg.is-mine .cz-song .btn` draws its buttons in
     * the bubble's text colour — four classes, which beats `.btn.is-danger`'s red at two. The armed
     * press of a chat song's Remove used to wear `is-on`'s ring, a property the bubble never set;
     * moved to `is-danger`, it looked exactly like the unarmed one, in the only place it is ever
     * drawn. Wherever a scope repaints a `.btn` with `color: inherit`, an armed one needs a look
     * of that scope's own — or the repaint has to leave it out with `:not(.is-danger)`.
     */
    const repainting = ALL.filter(
      (s) =>
        s.compounds.length > 1 &&
        BTN.test(subjectOf(s)) &&
        !subjectOf(s).includes('.is-danger') &&
        decl(s.body, 'color') === 'inherit',
    )
    expect(repainting.length).toBeGreaterThan(0)
    const offenders = repainting
      .filter(
        (p) =>
          !ALL.some(
            (r) =>
              scopeOf(r) === scopeOf(p) &&
              BTN.test(subjectOf(r)) &&
              subjectOf(r).includes('.is-danger') &&
              heavier(weight(r.text), weight(p.text)) > 0 &&
              (/inset/.test(decl(r.body, 'box-shadow') ?? '') ||
                !/^(transparent|none)?$/.test(decl(r.body, 'background') ?? '')),
          ),
      )
      .map((p) => `${p.file}: ${p.text}`)
    expect(offenders, 'armed and unarmed are the same button here').toEqual([])
  })

  it('never paints the accent onto a pressed button that is already filled with it', () => {
    /**
     * `.profile-canvas-tools .btn[aria-pressed='true']` set `color: var(--accent)` — written for a
     * bordered button — on a `.btn` filled with exactly that colour, so the pressed ▮/▮▮/▮▮▮/⇔
     * glyph vanished into its own background. `.viz-sway-keys .btn.is-on::before` did the same to
     * the dot that was meant to be the colour-blind second signal.
     */
    const offenders = []
    for (const { file, css } of SHEETS)
      for (const { selectors, body } of rulesOf(css)) {
        const color = decl(body, 'color')
        if (!color || !ACCENT.test(color)) continue
        const bg = decl(body, 'background') ?? decl(body, 'background-color')
        if (bg && !ACCENT.test(bg)) continue /* it brings its own ground */
        for (const { text, compounds } of selectors) {
          const subject = compounds[compounds.length - 1]
          if (BTN.test(subject) && ON.test(subject) && !isGhost(subject))
            offenders.push(`${file}: ${text}`)
        }
      }
    expect(offenders, 'accent text on an accent fill reads as nothing').toEqual([])
  })
})

describe('a disabled .btn', () => {
  it('does not lift or light up under the mouse', () => {
    const offenders = []
    for (const { selectors, body } of rulesOf(INDEX)) {
      if (!decl(body, 'transform') && !decl(body, 'background') && !decl(body, 'border-color'))
        continue
      for (const { text, compounds } of selectors) {
        if (compounds.length !== 1) continue
        const [c] = compounds
        if (!/^\.btn(-ghost)?(?![\w-])/.test(c) || !c.includes(':hover')) continue
        if (!c.includes(':not(:disabled)')) offenders.push(text)
      }
    }
    expect(offenders, 'these answer the mouse on a button that will not do anything').toEqual([])
  })

  it('reads as unavailable — faded and greyed — and never as off', () => {
    const own = rulesOf(INDEX).filter(({ selectors }) =>
      selectors.some(({ compounds }) => compounds.length === 1 && compounds[0] === '.btn:disabled'),
    )
    expect(own.length).toBeGreaterThan(0)
    const body = own.map((r) => r.body).join(';')
    const opacity = Number(decl(body, 'opacity'))
    expect(opacity).toBeGreaterThan(0)
    expect(opacity).toBeLessThan(1)
    /* fading alone leaves a bright fill bright: the colour has to go too */
    const filter = decl(body, 'filter') ?? ''
    const sat = /saturate\(\s*([\d.]+)\s*\)/.exec(filter)
    const grey = /grayscale\(\s*([\d.]+)\s*\)/.exec(filter)
    expect(
      (sat && Number(sat[1]) < 1) || (grey && Number(grey[1]) > 0),
      `filter "${filter}" does not take the colour out`,
    ).toBeTruthy()
    /* hollow now means OFF; a disabled control keeps its fill, so it reads as "not now"
       rather than "not chosen" */
    for (const prop of ['background', 'background-color', 'box-shadow', 'border'])
      expect(decl(body, prop), `${prop} would change what it says, not just how loudly`).toBeNull()
  })
})
