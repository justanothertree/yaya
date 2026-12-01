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
      text: sel,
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
