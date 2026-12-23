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

const walk = (dir, ext = /\.css$/) =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) return walk(full, ext)
    return ext.test(full) ? [full] : []
  })
const SHEETS = walk('src').map((file) => ({ file, css: strip(readFileSync(file, 'utf8')) }))

/**
 * Every class the markup writes beside `btn` in one `className`, read from the strings in it —
 * `"btn iv-answer"`, `{'btn' + (on ? ' is-on' : '')}`, a template's literal parts. A rule for
 * `.iv-answer:disabled` names no `.btn`, and is one all the same: this is how a stylesheet test
 * knows which of its rules land on a `.btn`.
 */
const BESIDE_BTN = new Set()
for (const file of walk('src', /\.tsx$/)) {
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(/className=/g)) {
    let i = m.index + m[0].length
    let value = ''
    if (src[i] === '"' || src[i] === "'") value = src.slice(i, src.indexOf(src[i], i + 1) + 1)
    else if (src[i] === '{')
      for (let depth = 0; i < src.length; i++) {
        value += src[i]
        if (src[i] === '{') depth++
        else if (src[i] === '}' && --depth === 0) break
      }
    const words = [...value.matchAll(/(['"`])((?:(?!\1)[^\\])*)\1/g)].flatMap((q) =>
      q[2].replace(/\$\{[^}]*\}/g, ' ').split(/\s+/),
    )
    if (words.includes('btn')) for (const w of words) if (w) BESIDE_BTN.add(w)
  }
}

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

  /**
   * Where a rule gives a non-ghost `.btn` a border, and nothing in the same scope that beats the
   * shared hollow rule clears the shadow for the off state, by `file: selector`. Asked of a list
   * of rules so it can be asked of a fixture as well as of the tree.
   */
  const doubledEdges = (rules) => {
    const shared = HOLLOW.map((s) => weight(s.text))
      .sort(heavier)
      .pop()
    const bordered = rules.filter((s) => {
      const subject = subjectOf(s)
      if (!BTN.test(subject) || isGhost(subject) || /:(hover|focus|active)/.test(subject))
        return false
      /* the element's own state, not a negation of it — `:not(.is-on)` is the OFF look */
      const own = subject.replace(/:not\([^()]*\)/g, '')
      if (ON.test(own) || /\[data-active\]/.test(own)) return false
      const border = decl(s.body, 'border')
      return !!border && !/^(none|0)\b/.test(border)
    })
    const cleared = (b) =>
      rules.some(
        (r) =>
          scopeOf(r) === scopeOf(b) &&
          BTN.test(subjectOf(r)) &&
          (subjectOf(r) === subjectOf(b) ||
            ATTRS.every((a) => isState(a, 'false').test(subjectOf(r)))) &&
          /^(none|0)$/.test(decl(r.body, 'box-shadow') ?? '') &&
          heavier(weight(r.text), shared) > 0,
      )
    return {
      bordered,
      offenders: bordered.filter((b) => !cleared(b)).map((b) => `${b.file}: ${b.text}`),
    }
  }
  const fixture = (css) =>
    rulesOf(strip(css)).flatMap(({ selectors, body }) =>
      selectors.map((s) => ({ file: 'fixture', ...s, body })),
    )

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
    expect(HOLLOW.length, 'the shared hollow rule').toBeGreaterThan(0)
    const { bordered, offenders } = doubledEdges(ALL)
    /* the two rooms this is about, at least — a parser that found none would pass */
    expect(bordered.length).toBeGreaterThanOrEqual(3)
    expect(offenders, 'a border plus the inset edge draws the unchosen ones twice').toEqual([])
  })

  it('reads an off look in every spelling a room writes it in', () => {
    /**
     * ⚠️ `:not(.is-on)` IS THE HOUSE SPELLING OF "OFF", and the chosen-look exclusion read it as
     * "on". `ON` matches inside a negation, so `.foo .btn:not(.is-on) { border: … }` was dropped
     * as a chosen look before anything asked whether it was cleared — the most natural way to
     * write an off look, passed for being one. `[data-active]` and `isGhost` already stripped
     * `:not(…)` first; `ON` was the one test that did not.
     */
    for (const off of [
      '.btn:not(.is-on)',
      ".btn:not([aria-pressed='true'])",
      '.btn:not([data-active])',
      '.btn',
    ])
      expect(
        doubledEdges(fixture(`.foo-row ${off} { border: 1px solid var(--border); }`)).offenders,
        off,
      ).toEqual([`fixture: .foo-row ${off}`])
    /* cleared, it is quiet; and the chosen look, with its ring inside the border, is left alone */
    expect(
      doubledEdges(
        fixture(`.foo-row .btn:not(.is-on) { border: 1px solid var(--border); box-shadow: none; }`),
      ).offenders,
    ).toEqual([])
    expect(
      doubledEdges(fixture(`.foo-row .btn.is-on { border: 1px solid var(--accent); }`)).offenders,
    ).toEqual([])
  })

  it('keeps its words readable on a solid profile panel, whatever the theme', () => {
    /**
     * `[data-finish='solid']` paints a block a fixed dark gradient with white text in BOTH themes,
     * so its contrast does not drift with the viewer's palette. The hollow look takes the THEME's
     * `--text` — #0f172a in light — so a hollow `.btn` there was dark on dark: the song block's ▶,
     * on arrival, for every light-theme visitor (about 1.9:1 on a blue tint, 1.2:1 at the bottom).
     * A ghost is hollow the same way, and the Retry a failed block offers is one.
     *
     * ⚠️ AND THE TOKENS COME FROM OUTSIDE THE PANEL, SO ASKING ONLY INSIDE IT CANNOT SEE THEM
     * COME BACK. This used to check that nothing in the panel's own scope wrote `var(--…)` — which
     * a DELETED override satisfies perfectly: take out the panel's inset edge, or its fill and
     * border colour, and the shared rules underneath lay `--control-bg` and `--border` back on
     * (rgba(15,23,42,.06) and .12 in light — no button shape at all on the dark gradient), and
     * the test stayed green. Tidying away what looks like a duplicate rule is the likelier
     * regression than writing a token in. So it asks the other way round: every property a
     * shared hollow or ghost look sets from a theme token, the panel sets from its own colours,
     * in a rule that outweighs it — for a ghost and for all three ARIA states.
     */
    const panels = ALL.filter(
      (s) =>
        /\[data-finish=['"]?solid['"]?\]/.test(s.text) &&
        /\.profile-block$/.test(subjectOf(s)) &&
        /^(#fff|#ffffff|white)$/i.test(decl(s.body, 'color') ?? ''),
    )
    expect(panels.length).toBeGreaterThan(0)
    const own = (subject) => subject.replace(/:not\([^()]*\)/g, '')
    const LOOKS = [
      { look: '.btn-ghost', covers: (subject) => isGhost(subject) },
      ...ATTRS.map((a) => ({
        look: `[${a}='false']`,
        covers: (subject) => isState(a, 'false').test(own(subject)),
      })),
    ]
    /* which properties are the same paint, so an override of one is an override of the other */
    const SAME = {
      background: ['background', 'background-color'],
      'background-color': ['background', 'background-color'],
      'box-shadow': ['box-shadow'],
      border: ['border', 'border-color'],
      'border-color': ['border', 'border-color'],
      color: ['color'],
    }
    for (const { look, covers } of LOOKS) {
      /* the shared looks: unscoped, nothing but `.btn` / `.btn-ghost` and the state itself */
      const shared = ALL.filter(
        (s) =>
          s.file.endsWith('index.css') &&
          s.compounds.length === 1 &&
          covers(subjectOf(s)) &&
          !ON.test(own(subjectOf(s))) &&
          !/\.(?!btn(?:-ghost)?(?![\w-]))[\w-]+/.test(
            own(subjectOf(s)).replace(/:where\((?:[^()]|\([^()]*\))*\)/g, ''),
          ),
      )
      const tokens = shared.flatMap((s) =>
        Object.keys(SAME)
          .filter((prop) => /var\(--/.test(decl(s.body, prop) ?? ''))
          .map((prop) => ({ s, prop })),
      )
      /* a ghost's fill, text and border, and the hollow look's fill, text and inset edge */
      expect(tokens.length, `${look}: the shared look's theme tokens`).toBeGreaterThanOrEqual(3)
      for (const panel of panels) {
        const inside = ALL.filter(
          (s) =>
            s.text.startsWith(panel.text + ' ') && BTN.test(subjectOf(s)) && covers(subjectOf(s)),
        )
        for (const { s, prop } of tokens) {
          const hovered = s.text.includes(':hover')
          const beaten = inside.some(
            (r) =>
              (hovered || !r.text.includes(':hover')) &&
              heavier(weight(r.text), weight(s.text)) > 0 &&
              SAME[prop].some((p) => {
                const v = decl(r.body, p)
                return v !== null && !/var\(--/.test(v)
              }),
          )
          expect(beaten, `${panel.text}: a ${look} takes ${prop} from \`${s.text}\``).toBe(true)
        }
        /* and the colour it takes is the panel's white */
        for (const { text, body } of inside.filter((s) => decl(s.body, 'color') !== null))
          expect(decl(body, 'color'), text).toMatch(/^(inherit|#fff|#ffffff|white)$/i)
        /* nothing inside lays a theme token back underneath it, in fill or edge */
        for (const { text, body } of inside)
          for (const prop of ['background', 'background-color', 'box-shadow', 'border-color'])
            expect(decl(body, prop) ?? '', `${text} ${prop}`).not.toMatch(/var\(--/)
      }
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

  it('keeps its colour where a room has said how its own disabled buttons look', () => {
    /**
     * ⚠️ A ROOM'S DISABLED LOOK WAS WRITTEN AGAINST AN OPACITY, AND CANNOT SEE A FILTER ARRIVE.
     * Intervals disables every answer once you pick, and the verdict is the colour: a 3px accent
     * outline on the right one and accent-2 on your wrong pick. `.iv-answer:disabled
     * { opacity: 1 }` was written to keep that grid at full strength — and when `.btn:disabled`
     * gained `saturate(0.35)` it drained the outlines to a grey-green beside a dusty pink anyway,
     * because the room only ever answered the question it was asked. The Mix room's paint pots
     * are coloured inline and disabled once the colour is matched; theirs tuned the fade the same
     * way. Where a room takes its own position on how faded, it takes one on how grey: a
     * `:disabled` rule that sets `opacity` on a `.btn` sets `filter` too, beside it, so it wins
     * wherever the opacity does.
     */
    expect(BESIDE_BTN.size, 'the markup reader found the classes beside btn').toBeGreaterThan(100)
    const own = (subject) => subject.replace(/:not\([^()]*\)/g, '')
    const onBtn = (subject) =>
      BTN.test(own(subject)) ||
      [...own(subject).matchAll(/\.([\w-]+)/g)].some(([, c]) => BESIDE_BTN.has(c))
    const scoped = ALL.filter(
      (s) =>
        s.text !== '.btn:disabled' &&
        /:disabled/.test(own(subjectOf(s))) &&
        onBtn(subjectOf(s)) &&
        decl(s.body, 'opacity') !== null,
    )
    /* Intervals and Mix, at least — a reader that found neither would pass on nothing */
    expect(scoped.length).toBeGreaterThanOrEqual(2)
    const offenders = scoped
      .filter((s) => !ALL.some((r) => r.text === s.text && decl(r.body, 'filter') !== null))
      .map((s) => `${s.file}: ${s.text}`)
    expect(offenders, "a room's own disabled look, greyed by a filter it never set").toEqual([])
  })

  it('fades in the snake panel too, where every button has a rest opacity of its own', () => {
    /**
     * ⚠️ AN OPACITY THAT OUTWEIGHS `.btn:disabled` AND NEVER NAMES IT TAKES THE FADE AWAY. The
     * snake panel draws an unchosen option at 0.7 and a chosen one at 1, three classes deep —
     * heavier than the shared two — so a guest in a versus room saw Force start and every
     * host-only Speed, Map, Apples and Edges at the same 0.7 as when they worked, and the host's
     * choice at full strength. The filter still arrived, and on a neutral hollow button
     * `saturate` changes nothing you can see. A rest opacity in that panel says
     * `:not(:disabled)`, so the shared fade is the one a dead button gets.
     */
    const floor = weight('.btn:disabled')
    const panel = ALL.filter(
      (s) =>
        /\.snake-(toolbar|side-settings)(?![\w-])/.test(scopeOf(s)) &&
        BTN.test(subjectOf(s)) &&
        decl(s.body, 'opacity') !== null,
    )
    /* the unchosen look at least, in both places — a reader that found none would pass on nothing */
    expect(panel.length, 'the snake panel sets a rest opacity').toBeGreaterThanOrEqual(2)
    const offenders = panel
      .filter((s) => heavier(weight(s.text), floor) >= 0 && !/:disabled/.test(subjectOf(s)))
      .map((s) => `${s.file}: ${s.text} { opacity: ${decl(s.body, 'opacity')} }`)
    expect(
      offenders,
      'these outweigh the shared fade on a button that will not do anything',
    ).toEqual([])
  })

  it('draws the snake’s Play / Pause and Restart filled, as the actions they are', () => {
    /**
     * ⚠️ AN ACTION IS NOT AN OPTION NOBODY CHOSE (decided 4 Dec 2026). The toolbar draws every
     * `.btn` without `[data-active]` hollow at 0.7, which is right for an unpicked Mode and was
     * wrong for the two buttons you press to play: they sat in the row looking like the Mode you
     * had not chosen. They carry `snake-act`, and no toolbar rule drawing the unchosen look may
     * land on one. The buttons are found by what pressing them does, not by their class, so a
     * third that starts a game and lacks the class is named rather than missed.
     */
    const src = readFileSync(join('src', 'game', 'manager.tsx'), 'utf8')
    const starts = src
      .split('<button')
      .slice(1)
      .map((b) => b.slice(0, b.indexOf('</button>')))
      .filter((b) => /\bdoRestart\(\)/.test(b))
    expect(starts.length, 'Play / Pause and Restart').toBe(2)
    for (const b of starts)
      expect(/className="([^"]*)"/.exec(b)?.[1], b.slice(0, 80)).toMatch(/(^|\s)snake-act(\s|$)/)
    /* the unchosen look: a fill from --control-bg, or a rest opacity, on a toolbar `.btn` that is
       not the chosen one — the `:not(…)` stripped first, where `[data-active]` means the opposite */
    const unchosen = ALL.filter(
      (s) =>
        /\.snake-toolbar(?![\w-])/.test(scopeOf(s)) &&
        BTN.test(subjectOf(s)) &&
        !/\[data-active\]/.test(subjectOf(s).replace(/:not\([^()]*\)/g, '')) &&
        (decl(s.body, 'opacity') !== null ||
          /var\(--control-bg/.test(decl(s.body, 'background') ?? '')),
    )
    /* the fill and the fade at least — a reader that found neither would pass on nothing */
    expect(unchosen.length).toBeGreaterThanOrEqual(2)
    expect(
      unchosen.filter((s) => !subjectOf(s).includes(':not(.snake-act)')).map((s) => s.text),
      'these draw Play and Restart as an option nobody chose',
    ).toEqual([])
    /* and its own rule paints nothing over `.btn`'s accent, nor fades it at rest */
    const own = ALL.filter((s) =>
      /\.snake-act(?![\w-])/.test(subjectOf(s).replace(/:not\([^()]*\)/g, '')),
    )
    expect(own.length).toBeGreaterThan(0)
    for (const s of own) {
      expect([s.text, decl(s.body, 'background')]).toEqual([s.text, null])
      expect([s.text, decl(s.body, 'opacity')]).toEqual([s.text, null])
    }
  })

  it('draws the chosen Mode in the snake toolbar unlike the actions beside it', () => {
    /**
     * ⚠️ A CHOSEN OPTION IS NOT AN ACTION EITHER (OPEN-DECISIONS §33, item 5, from #531). The
     * chosen Mode was the same solid accent as Play and Restart in the same row, so the row read
     * as three things to press. A toolbar rule for a chosen `.btn` that is not `snake-act` must
     * outweigh the shared `[data-active]` fill and paint something other than that fill.
     */
    const shared = ALL.filter(
      (s) =>
        /\.snake-toolbar(?![\w-])/.test(scopeOf(s)) &&
        /\[data-active\]/.test(subjectOf(s)) &&
        !subjectOf(s).includes(':not(.snake-act)') &&
        decl(s.body, 'background') !== null,
    )
    expect(shared.length, 'the shared chosen fill').toBeGreaterThan(0)
    const chosen = ALL.filter(
      (s) =>
        /\.snake-toolbar(?![\w-])/.test(scopeOf(s)) &&
        /\[data-active\]/.test(subjectOf(s).replace(/:not\([^()]*\)/g, '')) &&
        subjectOf(s).includes(':not(.snake-act)') &&
        decl(s.body, 'background') !== null,
    )
    expect(chosen.length, 'a chosen look of its own in the toolbar').toBeGreaterThan(0)
    for (const c of chosen) {
      for (const s of shared) {
        expect([c.text, heavier(weight(c.text), weight(s.text)) > 0]).toEqual([c.text, true])
        expect(decl(c.body, 'background')).not.toBe(decl(s.body, 'background'))
      }
      expect(decl(c.body, 'color')).not.toBe('var(--btn-text)')
    }
  })
})
