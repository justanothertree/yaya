import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Whether a button that LOOKS selected also SAYS so, asked of every component.
 *
 * pressed-state.test.mjs keys the site's selected look on the ARIA state — `aria-pressed="false"`
 * is hollow, `true` is filled — so that the two can never drift apart again. This is the other
 * half: the markup has to carry the attribute, or the rule has nothing to read.
 *
 * ⚠️ TWO WAYS THE SELECTION LIVED NOWHERE BUT THE PAINT.
 *
 * `is-on` is a styling hook with no meaning, so `'btn' + (on ? ' is-on' : '')` with no aria state
 * marked a selection that a screen reader could not hear and the shared rule could not see — the
 * Ratings library's kind taps, Paint's "None" paper, the profile's Looks, the Circuit's filter
 * chips, four buttons on every recorded take.
 *
 * And six choices in the Circuit and the admin panel painted their selected member with an inline
 * `{ background: 'var(--accent)', color: 'var(--btn-text)' }` on a `.btn` — which is what `.btn`
 * already is, so the selected one looked exactly like the rest. Written for a neutral `.btn` that
 * this site has never had; two of the six had no aria state either, so the choice existed nowhere.
 *
 * It lives in scripts/ and is .mjs for the reason motion-sweep.test.mjs does: it walks the tree.
 */

const walk = (dir) =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) return walk(full)
    return /\.tsx$/.test(full) ? [full] : []
  })

/**
 * The text of a `<button …>` opening tag, from `<button` to the `>` that closes it — which is not
 * the first `>`: an arrow function inside `{…}` has one, so does a comparison, and so does a
 * string. Braces, quotes, template literals and comments are followed so the `>` found is the
 * tag's own.
 */
function openingTag(src, at) {
  const stack = []
  let quote = null
  for (let i = at + '<button'.length; i < src.length; i++) {
    const c = src[i]
    if (quote) {
      if (c === '\\') i++
      else if (quote === '`' && c === '$' && src[i + 1] === '{') {
        stack.push('`')
        quote = null
        i++
      } else if (c === quote) quote = null
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      i = src.indexOf('*/', i + 2) + 1
      continue
    }
    if (stack.length === 0) {
      if (c === '"' || c === "'") quote = c
      else if (c === '{') stack.push('{')
      else if (c === '>') return src.slice(at, i + 1)
      continue
    }
    if (c === '/' && src[i + 1] === '/') i = src.indexOf('\n', i)
    else if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '{') stack.push('{')
    else if (c === '}' && stack.pop() === '`') quote = '`'
  }
  return null
}

/** an attribute's value as written: `"…"`, or `{…}` with its braces balanced */
function attr(tag, name) {
  const m = new RegExp(`\\s${name}=`).exec(tag)
  if (!m) return null
  const start = m.index + m[0].length
  if (tag[start] === '"') return tag.slice(start, tag.indexOf('"', start + 1) + 1)
  let depth = 0
  for (let i = start; i < tag.length; i++) {
    if (tag[i] === '{') depth++
    else if (tag[i] === '}' && --depth === 0) return tag.slice(start, i + 1)
  }
  return null
}

const BUTTONS = walk('src').flatMap((file) => {
  const src = readFileSync(file, 'utf8')
  const found = []
  for (let at = src.indexOf('<button'); at >= 0; at = src.indexOf('<button', at + 1)) {
    if (!/[\s>]/.test(src[at + '<button'.length])) continue
    const tag = openingTag(src, at)
    if (tag === null) throw new Error(`${file}: a <button> tag that never closes`)
    found.push({
      where: `${file}:${src.slice(0, at).split('\n').length}`,
      tag,
      className: attr(tag, 'className') ?? '',
      style: attr(tag, 'style') ?? '',
    })
  }
  return found
})

/** the `btn` class itself, as a word in a string — never `btn-ghost`, never `--btn-text` */
const hasBtn = (className) => /(^|[\s'"`])btn(?=[\s'"`]|$)/.test(className)

describe('a selected button says so in the DOM', () => {
  it('finds the buttons it is about', () => {
    /* a floor, so a scanner that silently stops matching cannot pass by finding nothing */
    expect(BUTTONS.length).toBeGreaterThan(1500)
    expect(BUTTONS.filter((b) => hasBtn(b.className)).length).toBeGreaterThan(800)
  })

  it('never paints a .btn accent to mark it chosen — a .btn is accent already', () => {
    const offenders = BUTTONS.filter(
      (b) =>
        hasBtn(b.className) &&
        /\?\s*\{[^{}]*\bbackground\s*:\s*['"]var\(--accent\s*[,)]/.test(b.style),
    ).map((b) => b.where)
    expect(
      offenders,
      'the selected one looks exactly like the others: give it aria-pressed instead',
    ).toEqual([])
  })

  it('carries an aria state wherever is-on or cz-on is switched', () => {
    /**
     * A switched class is one written behind a condition. A static `is-on` is a button that is
     * always the "on" one — the ring as emphasis — and says nothing about a choice. Where the
     * LABEL already names the state (▶ Play / ⏹ Stop, Record / Stop — 0:05), the button is not a
     * choice either: it drops `is-on` rather than earning an exemption here.
     */
    const offenders = BUTTONS.filter(
      (b) =>
        /['"` ](is-on|cz-on)['"`]/.test(b.className) &&
        /\?|&&/.test(b.className) &&
        !/\saria-(pressed|checked|selected|expanded|current)=/.test(b.tag),
    ).map((b) => b.where)
    expect(offenders, 'selected to the eye, silent to a screen reader and to the CSS').toEqual([])
  })
})
