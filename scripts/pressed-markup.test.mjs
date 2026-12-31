import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Whether a button that LOOKS selected also SAYS so, asked of every component — and whether a
 * button that says so is a choice at all.
 *
 * pressed-state.test.mjs keys the site's selected look on the ARIA state — `aria-pressed="false"`
 * is hollow, `true` is filled — so that the two can never drift apart again. This is the markup's
 * half, in both directions: a button switching a "chosen" class has to carry the attribute, or
 * the rule has nothing to read; and a button carrying the attribute has to be a CHOICE, or the
 * rule paints the wrong thing.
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
 * ⚠️ AND ONE WAY THE ATTRIBUTE SAID THE WRONG THING, WHICH THE PAINT THEN REPEATED. Thirty-three
 * Lab demos carried `aria-pressed={running}` on a button labelled `running ? '⏸ Pause' : '▶ Run'`.
 * "Pause, pressed" while nothing is paused was always a contradiction to a screen reader; once
 * `false` drew a `.btn` hollow it was one on screen too — a paused demo's ▶ Run went grey like the
 * ghosts beside it, and a reduced-motion visitor, whose demos start paused, got it on every load.
 * The same shape was the profile song's ▶, the snake's Play, Pin / Unpin, Show / Hide the ring
 * and sixty-odd more — ninety-six buttons lost the attribute on 2 Dec 2026, three of them to
 * `aria-expanded` because they open a panel. A label that says what pressing WILL DO is an
 * ACTION, so it carries no pressed state and stays filled like every other action. One that only
 * says what is true now is not: thirty-three of the ninety-six were that and have the attribute
 * back under one name — eighteen of them the Lab's sound toggles — and the park host's got words
 * that say what it does (the end of this file). An icon-only switch (the call dock's 🎙, 🖥️, 🤝)
 * keeps its pressed state under a fixed `aria-label` instead, so the glyph is a picture of the
 * state rather than its name.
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
 * The text with every comment — and, asked for, every string's contents — replaced by spaces.
 * Same length, so an index into one is an index into the other. A template literal's `${…}` is
 * code and is kept.
 */
function blank(text, { strings = false } = {}) {
  let out = ''
  const stack = []
  let quote = null
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === '\\') {
        out += strings ? '  ' : c + (text[i + 1] ?? '')
        i++
      } else if (quote === '`' && c === '$' && text[i + 1] === '{') {
        stack.push('`')
        quote = null
        out += strings ? ' {' : '${'
        i++
      } else if (c === quote) {
        quote = null
        out += c
      } else out += strings && c !== '\n' ? ' ' : c
      continue
    }
    if (c === '/' && (text[i + 1] === '*' || text[i + 1] === '/')) {
      const close = text[i + 1] === '*' ? text.indexOf('*/', i + 2) : text.indexOf('\n', i)
      const end = close < 0 ? text.length : text[i + 1] === '*' ? close + 2 : close
      out += text.slice(i, end).replace(/[^\n]/g, ' ')
      i = end - 1
      continue
    }
    if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '{') stack.push('{')
    else if (c === '}' && stack.pop() === '`') quote = '`'
    out += c
  }
  return out
}

/**
 * The text of a `<button …>` opening tag, from `<button` to the `>` that closes it — which is not
 * the first `>`: an arrow function inside `{…}` has one, so does a comparison, and so does a
 * string. Braces, quotes, template literals and comments are followed so the `>` found is the
 * tag's own.
 *
 * ⚠️ COMMENTS OF BOTH KINDS, AT EVERY DEPTH. JSX allows a `// …` comment between attributes, and
 * this scan first followed `//` only inside braces. LogSheet.tsx has
 * `onMouseDown={…} // don't blur the input before the click` at the top level of a tag: the
 * apostrophe opened a quote, and the "tag" ran 2,281 characters into the next button, carrying
 * that button's attributes as its own — which fails towards a PASS, since an `is-on` here would
 * have found its neighbour's aria state.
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
    if (c === '/' && (src[i + 1] === '*' || src[i + 1] === '/')) {
      const end = src[i + 1] === '*' ? src.indexOf('*/', i + 2) + 1 : src.indexOf('\n', i)
      if (end <= 0) return null
      i = end
      continue
    }
    if (stack.length === 0) {
      if (c === '"' || c === "'") quote = c
      else if (c === '{') stack.push('{')
      else if (c === '>') return src.slice(at, i + 1)
      continue
    }
    if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '{') stack.push('{')
    else if (c === '}' && stack.pop() === '`') quote = '`'
  }
  return null
}

/**
 * An attribute's value as written — `"…"`, `'…'` (JSX allows both), `{…}` with its braces
 * balanced, or `{true}` for the bare `name` JSX reads as true. Comments in the tag are blanked
 * first, so a note that MENTIONS an attribute (the snake's "NO aria-pressed") is not one.
 */
function attr(tag, name) {
  /* strings blanked as well, so `title="… aria-pressed …"` is not the attribute either */
  const code = blank(tag, { strings: true })
  const m = new RegExp(`\\s${name}(?=[\\s=/>])`).exec(code)
  if (!m) return null
  let i = m.index + m[0].length
  while (/\s/.test(code[i])) i++
  if (code[i] !== '=') return '{true}'
  i++
  while (/\s/.test(code[i])) i++
  const q = code[i]
  if (q === '"' || q === "'") return tag.slice(i, code.indexOf(q, i + 1) + 1)
  if (q !== '{') return null
  let depth = 0
  for (let j = i; j < code.length; j++) {
    if (code[j] === '{') depth++
    else if (code[j] === '}' && --depth === 0) return tag.slice(i, j + 1)
  }
  return null
}

const STATES = ['aria-pressed', 'aria-checked', 'aria-selected']
const KEYWORDS = new Set(['true', 'false', 'null', 'undefined', 'typeof', 'void', 'new', 'in'])

/** the names an expression reads — a member chain whole (`party.on`), strings ignored */
const idents = (expr) =>
  new Set(
    [
      ...blank(expr, { strings: true }).matchAll(
        /(?<![\w$.])[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*/g,
      ),
    ]
      .map((m) => m[0].replace(/\?\./g, '.'))
      .filter((w) => !KEYWORDS.has(w)),
  )
const same = (a, b) => a.size > 0 && a.size === b.size && [...a].every((x) => b.has(x))

/**
 * What every `? :` and `&&` in an expression switches on: walked back from the operator to the
 * start of its operand — an unmatched `(` `{` `[`, an arrow's `=>`, or a `?` `:` `,` `;` at the
 * same depth. `a && b ? …` gives `a && b` for the `?` and `a` for the `&&`, so a label that
 * switches on `running && !done` is still one that switches on `running`.
 */
function operators(expr) {
  const code = blank(expr, { strings: true })
  const out = []
  for (let i = 0; i < code.length; i++) {
    const and = code[i] === '&' && code[i + 1] === '&'
    const ternary =
      code[i] === '?' && code[i + 1] !== '.' && code[i + 1] !== '?' && code[i - 1] !== '?'
    if (!and && !ternary) continue
    let depth = 0
    let j = i - 1
    for (; j >= 0; j--) {
      const ch = code[j]
      if (ch === ')' || ch === ']' || ch === '}') depth++
      else if (ch === '(' || ch === '[' || ch === '{') {
        if (depth-- === 0) break
      } else if (depth === 0 && (ch === '?' || ch === ':' || ch === ',' || ch === ';')) break
      else if (depth === 0 && ch === '>' && code[j - 1] === '=') break
    }
    out.push({ cond: expr.slice(j + 1, i), at: i, ternary })
    if (and) i++
  }
  return out
}
const conditions = (expr) => operators(expr).map((o) => o.cond)

/**
 * Every `cond ? 'a' : 'b'` in an expression, with the words of each branch — a template's
 * `${…}` dropped, so `${glyph} Marking` gives " Marking". A branch that is not a literal (a
 * nested ternary, a variable) gives null, which is a reading nobody may pass on.
 */
function ternaries(expr) {
  const code = blank(expr, { strings: true })
  const literal = (i) => {
    while (/\s/.test(code[i] ?? '')) i++
    const q = code[i]
    if (q !== "'" && q !== '"' && q !== '`') return null
    let depth = 0
    for (let j = i + 1; j < code.length; j++) {
      if (code[j] === '{') depth++
      else if (code[j] === '}') depth--
      else if (code[j] === q && depth === 0)
        return { text: expr.slice(i + 1, j).replace(/\$\{[^}]*\}/g, ' '), end: j + 1 }
    }
    return null
  }
  return operators(expr)
    .filter((o) => o.ternary)
    .map(({ cond, at }) => {
      const yes = literal(at + 1)
      let k = yes ? yes.end : -1
      while (k >= 0 && /\s/.test(code[k] ?? '')) k++
      const no = yes && code[k] === ':' ? literal(k + 1) : null
      return { cond, yes: yes?.text ?? null, no: no?.text ?? null }
    })
}

/**
 * The one boolean a press flips, where flipping it is the whole press: `setSound((v) => !v)`
 * gives `sound`; `setWear(!wearTheirLook)` and `jam.setOn(!jamming.on)` give what they negate.
 * A block, a second call or a choice between two functions is not a bare flip, and gives null.
 */
function flipOf(onClick) {
  const code = blank(onClick ?? '', { strings: true })
    .replace(/\s+/g, ' ')
    .trim()
  const own = /^\{ ?\(\) => (?:void )?set([A-Z][\w$]*)\( ?\(?([\w$]+)\)? => !\2 ?\) ?\}$/.exec(code)
  if (own) return own[1][0].toLowerCase() + own[1].slice(1)
  const told = /^\{ ?\(\) => (?:void )?(?:[\w$]+\.)?set[A-Z][\w$]*\( ?!([\w$.]+) ?\) ?\}$/.exec(
    code,
  )
  return told ? told[1] : null
}

/** the first word of a label, past any glyphs before it — null for a label that is all glyph */
const firstWord = (text) => /^[^\p{L}]*(\p{L}+)/u.exec(text ?? '')?.[1].toLowerCase() ?? null

/**
 * What a screen reader calls the button: its `aria-label` if it has one, otherwise the
 * expressions in its content. Two things in the content are not the name, by what they are for:
 * - anything `aria-hidden` — a ● or 🔇 beside a word that does not change is a marker, not a
 *   different label, and hiding it is how a toggle keeps one name;
 * - `<Why>`, the instrument's line under a toggle that says what pressing it does or why it is
 *   off (see rowParts.tsx). It changes with the state ON PURPOSE, and it is a description, not
 *   the name the state belongs to.
 */
const spoken = (content) =>
  content
    .replace(/<Why\b[\s\S]*?<\/Why>/g, ' ')
    .replace(/<(\w+)\b[^>]*\saria-hidden(?:=(?:\{true\}|"true"))?(?=[\s/>])[^>]*\/>/g, ' ')
    .replace(
      /<(\w+)\b[^>]*\saria-hidden(?:=(?:\{true\}|"true"))?(?=[\s/>])[^>]*>[\s\S]*?<\/\1>/g,
      ' ',
    )
function nameOf(tag, content) {
  const label = attr(tag, 'aria-label')
  if (label !== null) return label
  const said = spoken(content)
  const exprs = []
  for (let i = said.indexOf('{'); i >= 0; i = said.indexOf('{', i + 1)) {
    const inner = blank(said.slice(i), { strings: true })
    let depth = 0
    for (let j = 0; j < inner.length; j++) {
      if (inner[j] === '{') depth++
      else if (inner[j] === '}' && --depth === 0) {
        exprs.push(said.slice(i, i + j + 1))
        i += j
        break
      }
    }
  }
  return exprs.join(' , ')
}

/**
 * The name as one fixed string, or null where it switches or reads a value: an `aria-label`
 * written as a plain string, else the content with its hidden markers out and its tags dropped.
 */
function fixedName(b) {
  const label = attr(b.tag, 'aria-label')
  if (label !== null) return /^(["'])[^"'{}]*\1$/.test(label) ? label.slice(1, -1) : null
  // a `{/* … */}` note inside the content is not part of the name, nor a reason it switches
  const said = spoken(b.content).replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, ' ')
  if (said.includes('{')) return null
  return said
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function scan(src, file) {
  const found = []
  for (let at = src.indexOf('<button'); at >= 0; at = src.indexOf('<button', at + 1)) {
    if (!/[\s>]/.test(src[at + '<button'.length])) continue
    const tag = openingTag(src, at)
    if (tag === null) throw new Error(`${file}: a <button> tag that never closes`)
    const close = src.indexOf('</button>', at + tag.length)
    const content = tag.endsWith('/>') || close < 0 ? '' : src.slice(at + tag.length, close)
    found.push({
      where: `${file}:${src.slice(0, at).split('\n').length}`,
      tag,
      content,
      className: attr(tag, 'className') ?? '',
      style: attr(tag, 'style') ?? '',
    })
  }
  return found
}

const BUTTONS = walk('src').flatMap((file) => scan(readFileSync(file, 'utf8'), file))

/** the `btn` class itself, as a word in a string — never `btn-ghost`, never `--btn-text` */
const hasBtn = (className) => /(^|[\s'"`])btn(?=[\s'"`]|$)/.test(className)

/**
 * A choice painted with an inline accent whose OTHER branch paints nothing — so the unchosen
 * ones keep `.btn`'s own accent and the two are the same colour. Written as
 * `on ? { background: 'var(--accent)' } : undefined`, or as
 * `background: on ? 'var(--accent)' : undefined` (or `on && 'var(--accent)'`). An inline
 * `on ? 'var(--accent)' : 'transparent'` is a hollow-off of its own and is left alone.
 */
const ACCENT_LIT = `['"]var\\(--accent\\s*[,)][^'"]*['"]`
const paintsAccent = (style) =>
  /\?\s*\{[^{}]*\bbackground(?:Color)?\s*:\s*['"]var\(--accent\s*[,)]/.test(style) ||
  new RegExp(
    `\\bbackground(?:Color)?\\s*:[^,{}]*(?:\\?\\s*${ACCENT_LIT}\\s*:\\s*(?:undefined|null)\\b|\\?\\s*(?:undefined|null)\\s*:\\s*${ACCENT_LIT}|&&\\s*${ACCENT_LIT})`,
  ).test(style)

/** a class switched behind a condition, in any spelling: `' is-on'`, `'btn is-on cz-tap'` */
const switchesOn = (className) =>
  /(^|[\s'"`])(is-on|cz-on)(?=[\s'"`]|$)/.test(className) && /\?|&&/.test(className)

const saysState = (tag) =>
  [...STATES, 'aria-expanded', 'aria-current'].some((name) => attr(tag, name) !== null)

/**
 * The state attributes a `.btn` carries as an expression, each with the conditions its name
 * switches on — a literal `"true"` is not a state anybody toggles.
 */
function stated(b) {
  const name = nameOf(b.tag, b.content)
  return STATES.map((state) => ({ state, value: attr(b.tag, state) }))
    .filter(({ value }) => value !== null && value.startsWith('{') && value !== '{true}')
    .map(({ state, value }) => ({
      state,
      reads: idents(value.slice(1, -1)),
      switches: conditions(name),
    }))
}
const namesItsState = (b) =>
  hasBtn(b.className) &&
  stated(b).some(({ reads, switches }) => switches.some((c) => same(idents(c), reads)))

/**
 * The words that open a label saying what pressing WILL DO, on a press that only flips one
 * boolean. Short on purpose: it is every such word the tree uses, and a word joins it only by
 * naming the press in every label that starts with it — never "Sound", "Muted", "Opening", "Tap",
 * "Their" or a word ending in -ing, which say what is true now.
 */
const PRESS = new Set([
  'pause',
  'run',
  'play',
  'weave',
  'ride',
  'fly',
  'stop',
  'show',
  'hide',
  /* "Only what they hold" (ReconcilePanel): the view it names is the one pressing gives you */
  'only',
])

/**
 * A `.btn` with no aria state whose press flips one boolean and whose name switches on that same
 * boolean — the shape every one of the ninety-six had once it lost its pressed state. Each is
 * returned with the label branches whose first word is not a press word, or a branch that could
 * not be read at all. A branch that is all glyph (⏸ / ▶️) is not asked: naming an icon is a
 * different question from what its words say.
 */
function flipsLabelledByState(b) {
  if (!hasBtn(b.className) || saysState(b.tag)) return null
  const flip = flipOf(attr(b.tag, 'onClick'))
  if (!flip) return null
  const pairs = ternaries(nameOf(b.tag, b.content)).filter((t) =>
    same(idents(t.cond), new Set([flip])),
  )
  if (!pairs.length) return null
  const wrong = pairs.flatMap(({ yes, no }) =>
    yes === null || no === null
      ? ['(a branch that is not a literal)']
      : [yes, no].filter((text) => firstWord(text) !== null && !PRESS.has(firstWord(text))),
  )
  return { flip, wrong }
}

/**
 * One `{…}` of a button's content, as it reads: a literal is its text, `cond ? 'a' : 'b'` and
 * `cond && 'a'` are a choice on `cond`, and a value with no choice in it (`{name}`, or the
 * `${n}` in a template) is `…`. Anything else — a branch that is not a literal, two choices in
 * one, a choice inside a template's `${…}` — gives null.
 */
function readPart(expr) {
  const code = blank(expr, { strings: true })
  const lit = (a, b) => {
    const m = /^(['"`])([\s\S]*)\1$/.exec(expr.slice(a, b).trim())
    /* one literal, not two side by side: blanked, its quote is only at its two ends */
    const inner = code.slice(a, b).trim().slice(1, -1)
    if (!m || inner.includes(m[1])) return null
    /* ⚠️ and a template's `${…}` is CODE — blanked, it is the only thing left inside the quotes —
       so a choice in there is a choice, and gives null exactly as a bare one does below. Read as
       one value, `${dropper ? 'Choose a spot' : 'Copy a colour'}` was a single "…" state, and the
       dropper's two sets of words passed under one fixed label. */
    if (/\?|&&|\|\|/.test(inner)) return null
    return m[2].replace(/\$\{[^}]*\}/g, '…')
  }
  const whole = lit(0, expr.length)
  if (whole !== null) return whole
  const ops = operators(expr)
  if (ops.length === 1 && expr.slice(0, ops[0].at).trim() === ops[0].cond.trim()) {
    const { at, ternary } = ops[0]
    const cond = ops[0].cond.replace(/\s+/g, ' ').trim()
    if (!ternary) {
      const yes = lit(at + 2, expr.length)
      return yes === null ? null : { cond, yes, no: '' }
    }
    const colon = code.indexOf(':', at + 1)
    const yes = colon < 0 ? null : lit(at + 1, colon)
    const no = colon < 0 ? null : lit(colon + 1, expr.length)
    return yes === null || no === null ? null : { cond, yes, no }
  }
  return /\?|&&|\|\|/.test(code) ? null : '…'
}

/**
 * What a button SHOWS, state by state: its content with notes and tags dropped and every choice
 * in it read both ways — one reading per way its conditions can be set, a condition asked twice
 * counted once, each with the settings it was read under. Asked with `{ hidden: false }` it
 * leaves out what is aria-hidden, as the name does. Null where any part cannot be read.
 */
function shown(content, { hidden = true } = {}) {
  let text = content.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, ' ')
  if (!hidden) text = spoken(text)
  text = text.replace(/<\/?[A-Za-z][^<>{}]*(?:\{[^{}]*\}[^<>{}]*)*\/?>/g, ' ')
  const parts = []
  let from = 0
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i + 1)) {
    /* JSX text is not code, so only the expression is blanked — an apostrophe in "Don't" is not
       a quote — the same way nameOf reads it */
    const inner = blank(text.slice(i), { strings: true })
    let depth = 0
    let end = -1
    for (let j = 0; j < inner.length && end < 0; j++) {
      if (inner[j] === '{') depth++
      else if (inner[j] === '}' && --depth === 0) end = i + j
    }
    if (end < 0) return null
    parts.push(text.slice(from, i), readPart(text.slice(i + 1, end)))
    from = end + 1
    i = end
  }
  parts.push(text.slice(from))
  if (parts.includes(null)) return null
  const conds = [...new Set(parts.filter((p) => typeof p === 'object').map((p) => p.cond))]
  return Array.from({ length: 2 ** conds.length }, (_, k) => {
    const when = new Map(conds.map((c, n) => [c, Boolean(k & (1 << n))]))
    const said = parts.map((p) => (typeof p === 'string' ? p : when.get(p.cond) ? p.yes : p.no))
    return { when, text: said.join('').replace(/\s+/g, ' ').trim() }
  })
}

/** the words in a text and nothing else — no glyph, no punctuation, no case */
const wordsOf = (text) => (text.match(/\p{L}+/gu) ?? []).join(' ').toLowerCase()

describe('the scanner itself', () => {
  /* a checker that has not been made to fail is a checker reporting that it ran (CLAUDE.md §2):
     each of these is the shape of a defect, fed in, and named */
  const one = (src) => scan(src, 'fixture')[0]

  it('ends a tag at its own > past a line comment at the top level', () => {
    const b = one(
      `<button className="btn" onMouseDown={(e) => e.preventDefault()} // don't blur it\n` +
        `  onClick={go}>x</button><button aria-pressed={on}>y</button>`,
    )
    expect(b.tag.endsWith('onClick={go}>')).toBe(true)
    expect(saysState(b.tag)).toBe(false)
  })

  it('reads an attribute in every spelling JSX allows, and not in a comment', () => {
    for (const spelling of [
      `aria-pressed={on}`,
      `aria-pressed="true"`,
      `aria-pressed='true'`,
      `aria-pressed`,
    ])
      expect(saysState(one(`<button className='btn' ${spelling}>x</button>`).tag), spelling).toBe(
        true,
      )
    expect(hasBtn(one(`<button className='btn'>x</button>`).className)).toBe(true)
    expect(
      saysState(one(`<button className="btn" /* NO aria-pressed here */>x</button>`).tag),
    ).toBe(false)
  })

  it('finds a switched is-on however the class string is spelled', () => {
    expect(
      switchesOn(
        one(`<button className={on ? 'btn is-on cz-tap' : 'btn cz-tap'}>x</button>`).className,
      ),
    ).toBe(true)
    expect(
      switchesOn(one(`<button className={'btn' + (on ? ' is-on' : '')}>x</button>`).className),
    ).toBe(true)
    expect(switchesOn(one(`<button className="btn is-on">x</button>`).className)).toBe(false)
  })

  it('finds an inline accent fill written as an object or as a ternary of strings', () => {
    expect(
      paintsAccent(
        one(
          `<button className="btn" style={on ? { background: 'var(--accent)' } : undefined}>x</button>`,
        ).style,
      ),
    ).toBe(true)
    expect(
      paintsAccent(
        one(
          `<button className="btn" style={{ background: on ? 'var(--accent)' : undefined }}>x</button>`,
        ).style,
      ),
    ).toBe(true)
    expect(
      paintsAccent(
        one(
          `<button className="btn" style={{ background: on && 'var(--accent, #7c6af7)' }}>x</button>`,
        ).style,
      ),
    ).toBe(true)
    /* an inline hollow-off of its own, which does tell the two apart */
    expect(
      paintsAccent(
        one(
          `<button className="btn" style={{ background: on ? 'var(--accent)' : 'transparent' }}>x</button>`,
        ).style,
      ),
    ).toBe(false)
    expect(
      paintsAccent(
        one(`<button className="btn" style={{ background: 'var(--surface)' }}>x</button>`).style,
      ),
    ).toBe(false)
  })

  it('tells a label that names the state from a choice that keeps its name', () => {
    const named = (src) => namesItsState(one(src))
    /* the name switches on the state it reports: flagged, whichever fix its words then call for */
    expect(
      named(
        `<button className="btn" aria-pressed={running}>{running ? '⏸ Pause' : '▶ Run'}</button>`,
      ),
    ).toBe(true)
    expect(
      named(`<button className="btn" aria-pressed={!cpu}>{cpu ? 'vs 💻' : 'vs 👤'}</button>`),
    ).toBe(true)
    expect(
      named(
        `<button className="btn" aria-pressed={x !== null}>{x !== null ? '⏹' : '▶'}</button>`,
      ),
    ).toBe(true)
    expect(
      named(
        `<button className="btn" aria-pressed={on} aria-label={on ? 'Unpin' : 'Pin'}>📌</button>`,
      ),
    ).toBe(true)
    expect(
      named(`<button className="btn" aria-checked={on}>📍 {on ? 'Unpin' : 'Pin'}</button>`),
    ).toBe(true)
    /* a choice: the label is the option's own, or the switching part is not the name */
    expect(
      named(
        `<button className="btn" aria-pressed={mode === m}>{m === 'versus' ? 'Multiplayer' : 'Solo'}</button>`,
      ),
    ).toBe(false)
    expect(
      named(
        `<button className="btn" aria-pressed={on} aria-label="Mute">{on ? '🔇' : '🎙'}</button>`,
      ),
    ).toBe(false)
    expect(
      named(
        `<button className="btn" aria-pressed={on}><span aria-hidden="true">{on ? '●' : '○'}</span> In the loop</button>`,
      ),
    ).toBe(false)
    expect(
      named(
        `<button className="btn" aria-pressed={hold}>Hold <Why>{hold ? 'tap to let go' : 'lets notes ring'}</Why></button>`,
      ),
    ).toBe(false)
    expect(
      named(`<button className="vis-opt" aria-pressed={on}>{on ? '✓ ' : ''}{name}</button>`),
    ).toBe(false)
  })

  it('reads what a bare flip flips, in each spelling, and nothing that does more', () => {
    expect(flipOf(`{() => setSound((v) => !v)}`)).toBe('sound')
    expect(flipOf(`{() => setRunning(r => !r)}`)).toBe('running')
    expect(flipOf(`{() => setWear(!wearTheirLook)}`)).toBe('wearTheirLook')
    expect(flipOf(`{() => jam.setOn(!jamming.on)}`)).toBe('jamming.on')
    expect(flipOf(`{() => (on ? stop() : start())}`)).toBe(null)
    expect(flipOf(`{() => { setOpen((v) => !v); setLift(null) }}`)).toBe(null)
    expect(flipOf(`{() => setSound((v) => !w)}`)).toBe(null)
  })

  it('tells a label that says what pressing does from one that says what is true now', () => {
    const wrong = (src) => flipsLabelledByState(one(src))?.wrong ?? null
    /* the Lab's sound toggle as it was left: neither word is a press */
    expect(
      wrong(
        `<button className="btn btn-ghost" onClick={() => setSound((v) => !v)}>{sound ? '🔔 Sound' : '🔕 Muted'}</button>`,
      ),
    ).toEqual(['🔔 Sound', '🔕 Muted'])
    /* a state read through an object, a template branch and a told flip */
    expect(
      wrong(
        `<button className="btn" onClick={() => jam.setOn(!jamming.on)}>{jamming.on ? '🎶 Jamming' : '🎶 Jam together'}</button>`,
      ),
    ).toEqual(['🎶 Jamming', '🎶 Jam together'])
    expect(
      wrong(
        '<button className="btn" onClick={() => setFlagging((f) => !f)}>{flagging ? `${G} Marking` : \'⛏ Opening\'}</button>',
      ),
    ).toEqual(['  Marking', '⛏ Opening'])
    /* an action: both say what pressing does, so nothing is wrong */
    expect(
      wrong(
        `<button className="btn" onClick={() => setRunning((r) => !r)}>{running ? '⏸ Pause' : '▶ Run'}</button>`,
      ),
    ).toEqual([])
    /* a label it cannot read is not a pass */
    expect(
      wrong(
        `<button className="btn" onClick={() => setOn((v) => !v)}>{on ? words : '▶ Run'}</button>`,
      ),
    ).toEqual(['(a branch that is not a literal)'])
    /* not asked: a switch that says so, an opener, all-glyph icons, a press that does more */
    expect(
      wrong(
        `<button className="btn" aria-pressed={sound} onClick={() => setSound((v) => !v)}>{sound ? 'Sound on' : 'Muted'}</button>`,
      ),
    ).toBe(null)
    expect(
      wrong(
        `<button className="btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Tools open' : 'Tools'}</button>`,
      ),
    ).toBe(null)
    expect(
      wrong(`<button className="btn" onClick={() => setBig((b) => !b)}>{big ? '⤡' : '⤢'}</button>`),
    ).toEqual([])
    expect(
      wrong(
        `<button className="btn" onClick={() => (on ? stop() : start())}>{on ? 'Sharing' : 'Share'}</button>`,
      ),
    ).toBe(null)
  })

  it('reads what a button shows in each state, and refuses what it cannot read', () => {
    const texts = (src, o) => shown(one(src).content, o)?.map((s) => s.text) ?? null
    /* a note is not shown, and each branch is read under its own setting */
    expect(
      texts(
        `<button className="btn">{/* a note */}{on ? '📷 Stop my camera' : '📷 Use my camera'}</button>`,
      ),
    ).toEqual(['📷 Use my camera', '📷 Stop my camera'])
    /* a condition asked twice is one condition, and a tag is not a word */
    expect(
      texts(`<button><span aria-hidden>{on ? '◉' : '◎'}</span> Share{on ? ' on' : ''}</button>`),
    ).toEqual(['◎ Share', '◉ Share on'])
    /* two conditions, every way they can be set */
    expect(texts(`<button>{a ? 'A' : 'a'}{b && 'B'}</button>`)).toEqual(['a', 'A', 'aB', 'AB'])
    /* the hidden markers left out, as the name leaves them out */
    expect(
      texts(`<button><span aria-hidden>{on ? '◉' : '◎'}</span> Share</button>`, { hidden: false }),
    ).toEqual(['Share'])
    /* a value is shown as one, and an apostrophe in the text is not a quote */
    expect(texts(`<button>Don't stop {party.followingName}</button>`)).toEqual(["Don't stop …"])
    /* what it cannot read is not a pass */
    expect(texts(`<button>{on ? words : 'Run'}</button>`)).toBe(null)
    /* ⚠️ AND A CHOICE INSIDE A TEMPLATE'S `${…}` IS STILL A CHOICE. Read as one value, the
       dropper's old words came back as one state, "💧 …" — and under its fixed `aria-label` that
       passed the words-in-every-state check, the label-in-name break put back with every test
       green. A plain value in a template is still a value. */
    expect(
      texts(
        '<button className="btn" aria-label="Copy a colour" aria-pressed={dropper}><span aria-hidden>💧</span> {`${dropper ? \'Choose a spot\' : \'Copy a colour\'}`}</button>',
      ),
    ).toBe(null)
    expect(texts("<button>{`${on ? 'Sharing' : 'Share'} this`}</button>")).toBe(null)
    expect(texts("<button>{on && `${who || 'someone'} is here`}</button>")).toBe(null)
    expect(texts('<button>{`${n} picked`}</button>')).toEqual(['… picked'])
    expect(texts(`<button>{a ? 'x' : b ? 'y' : 'z'}</button>`)).toBe(null)
  })
})

describe('a selected button says so in the DOM', () => {
  it('finds the buttons it is about', () => {
    /* a floor, so a scanner that silently stops matching cannot pass by finding nothing */
    expect(BUTTONS.length).toBeGreaterThan(1500)
    expect(BUTTONS.filter((b) => hasBtn(b.className)).length).toBeGreaterThan(800)
  })

  it('reads every tag to its own > — none swallows the button after it', () => {
    const swallowed = BUTTONS.filter((b) => b.tag.indexOf('<button', 1) >= 0).map((b) => b.where)
    expect(swallowed, 'a tag that ran into its neighbour reads the neighbour as its own').toEqual(
      [],
    )
  })

  it('never paints a .btn accent to mark it chosen — a .btn is accent already', () => {
    const offenders = BUTTONS.filter((b) => hasBtn(b.className) && paintsAccent(b.style)).map(
      (b) => b.where,
    )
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
     * choice either: it drops `is-on` rather than earning an exemption here (see below).
     */
    const switched = BUTTONS.filter((b) => switchesOn(b.className))
    /* a floor on the set this asks about, not only on the tree: a class regex that stopped
       matching would find no offenders among no buttons */
    expect(switched.length).toBeGreaterThan(120)
    const offenders = switched.filter((b) => !saysState(b.tag)).map((b) => b.where)
    expect(offenders, 'selected to the eye, silent to a screen reader and to the CSS').toEqual([])
  })
})

/**
 * ⚠️ AN INLINE FADE OUTRANKS `.btn:disabled`, so it must stand aside while the button does.
 * `opacity: 0.7` written into a `.btn`'s style is the quiet look for a secondary press — Remove
 * friend, Decline, Cancel request — and an inline style beats every rule in
 * index.css. While the press is out (`disabled={acting}`), `.btn:disabled` says 0.45 and the style
 * says 0.7: the button greys but barely fades, so the one moment it cannot be pressed it looks
 * nearly as live as it did a second before (found in review, 3 Dec 2026). The fade is written
 * behind the same condition the button is disabled by, so the shared rule is the only one
 * speaking then.
 */
function fadesWhileDisabled(b) {
  const off = attr(b.tag, 'disabled')
  const behind = /^\{\s*([\s\S]+?)\s*\?\s*(?:undefined|null)\s*:\s*\{[\s\S]*\}\s*\}$/.exec(b.style)
  /* the same EXPRESSION, not the same names: `!acting ? undefined : …` reads `acting` too, and
     fades the button only while it is out — the bug at its worst */
  const flat = (s) => s.replace(/\s+/g, ' ').trim()
  return !(behind && off.startsWith('{') && flat(behind[1]) === flat(off.slice(1, -1)))
}

describe('a .btn faded in its own style stands aside while it is disabled', () => {
  const faded = BUTTONS.filter(
    (b) =>
      hasBtn(b.className) &&
      ![null, '{false}'].includes(attr(b.tag, 'disabled')) &&
      /\bopacity\s*:/.test(b.style),
  )

  it('finds the buttons it is about', () => {
    /* a floor: what is left of the four this was written for, so a scanner that stopped reading
       `style` or `disabled` cannot pass by asking about nothing. The fourth was Delete this pool,
       which is a red ghost since 30 Dec 2026 and has no fade of its own */
    expect(faded.length).toBeGreaterThanOrEqual(3)
  })

  it('writes the fade behind the condition that disables the button', () => {
    expect(
      faded.filter(fadesWhileDisabled).map((b) => b.where),
      'an inline opacity holds a disabled .btn at its rest fade: write it as `{off ? undefined : { opacity }}`',
    ).toEqual([])
  })
})

describe('a .btn that says it is pressed is a choice', () => {
  const pressedBtns = BUTTONS.filter((b) => hasBtn(b.className) && stated(b).length)

  it('finds the toggles it is about, and can read their labels', () => {
    expect(pressedBtns.length).toBeGreaterThan(400)
    /* the condition reader works on the tree, not only on fixtures: a choice mapped over its
       options switches its label on the option (`m === 'versus' ? …`) — 25 of them on
       2 Dec 2026, once every action labelled by its state had lost its pressed state */
    expect(
      pressedBtns.filter((b) => stated(b).some((s) => s.switches.length)).length,
    ).toBeGreaterThanOrEqual(20)
  })

  it('carries no pressed state where its label switches on that same state', () => {
    /**
     * The rule in index.css above `.btn.is-on`: where the LABEL switches with the state — ▶ Run /
     * ⏸ Pause, ■ Stop / ▶ Play, Show / Hide, Pin / Unpin — `aria-pressed` beside it says the
     * state twice and contradicts its own words ("Pause, pressed" while nothing is paused), and
     * under the shared rule `false` also draws it hollow, so the one control you came to press
     * goes grey whenever its state is the resting one.
     *
     * Asked as a RULE rather than a list: the label's `? :` or `&&` and the attribute read the
     * same names. A choice mapped over its options reads the option (`m === 'versus'`) where its
     * state reads the selection (`mode === m`), and is left alone. The fix is one of two, and
     * the WORDS decide which: where both say what pressing will do, it is an action — drop the
     * attribute (and a switched `is-on` with it). Where they say what is true now, it is a switch
     * — keep the attribute under ONE name: take the switching marker out of it with
     * `aria-hidden`, or name an icon-only one with a fixed `aria-label`. Which of the two the
     * words are is asked below — as a rule where the press is a bare flip, and button by button
     * where it is not. A panel opener says `aria-expanded`.
     */
    const offenders = pressedBtns.filter(namesItsState).map(
      (b) =>
        `${b.where} ${stated(b)
          .map((s) => s.state)
          .join(',')}`,
    )
    expect(offenders, 'an action labelled by its state, announced and drawn as a choice').toEqual(
      [],
    )
  })
})

describe('a .btn with no pressed state says what pressing does', () => {
  /**
   * ⚠️ THE OTHER HALF OF THE RULE ABOVE, AND THE HALF THAT WAS OVER-APPLIED. Dropping the
   * attribute is right only where the words say what pressing WILL DO. Eighteen Lab sound toggles
   * lost it while reading "🔔 Sound" / "🔕 Muted" or "Sound on" / "Sound off" — words that say
   * what is true now, so "Sound off, button" sounded like a command and pressing it turned the
   * sound ON — and with the attribute went the Lab's on-wash, so sound on and sound off differed
   * by a word. Mines' "⛏ Opening", Shadowbox's "➖ Tap takes a block", the map maker's "Taking
   * things off", Jamming, Drawing together, Their theme on / off: the same, one room at a time.
   *
   * In general a state word cannot be told from a verb. On a press that does nothing but flip one
   * boolean, labelled by that boolean, the words that occur are few — so this asks the first word
   * of each branch against a short vocabulary of words that name a press (PRESS, above). A word
   * outside it is a switch that lost its pressed state, or words to change until they say what
   * pressing does, as the park's "🌍 Close this park" did. A press that does more than flip is
   * not asked here; the switches and actions among those are held by name in the next block.
   */
  const asked = BUTTONS.map((b) => ({ b, found: flipsLabelledByState(b) })).filter((x) => x.found)

  it('finds the bare flips it is about', () => {
    /* a floor, so a flip or ternary reader that stopped matching cannot pass on nothing — the
       Lab's ▶ Run / ⏸ Pause alone were thirty-three on 2 Dec 2026 */
    expect(BUTTONS.filter((b) => flipOf(attr(b.tag, 'onClick'))).length).toBeGreaterThan(100)
    expect(asked.length).toBeGreaterThan(35)
  })

  it('names the press in every branch, or carries the state it names', () => {
    const offenders = asked
      .filter(({ found }) => found.wrong.length)
      .map(({ b, found }) => `${b.where} [${found.flip}] ${found.wrong.join(' / ')}`)
    expect(
      offenders,
      'a label that says what is true now, on a button that says nothing about being pressed',
    ).toEqual([])
  })
})

describe('a label that names a state, decided one button at a time', () => {
  /**
   * ⚠️ "THE LABEL NAMES THE STATE, SO IT IS AN ACTION" WAS HALF A RULE, AND THE RULE ABOVE CAN
   * ONLY ASK THE HALF IT ENFORCES. It holds where the words say what pressing will do — ▶ Run /
   * ⏸ Pause. It fails where they say what is true now in a word that also reads as a command:
   * the park host's button said "🌍 Open" while the park was open, so once it lost its pressed
   * state it was announced "Open, button" — and pressing it CLOSED the park for every guest.
   * Two more lost their state the same way and named nothing you could press: the Lab's mic was
   * "🎤 Mic" when off, neither a state nor an action, and the pets' "👤 vs 💻" was the match you
   * already had, which pressing switched away from.
   *
   * No rule here can tell a state word from a verb across every press, and the nearest try shows
   * why. Asked as "one branch's words are inside the other's", it does catch the mic, the park
   * and the pets — and beside them honest action pairs that say exactly what pressing does:
   * ▶ Play / ↻ Play again, Roll / Roll again, Fullscreen / Leave fullscreen, Remove / Remove….
   * A skip list of those would be a list of names, not a rule. The block above asks the one shape
   * where it can (a bare flip); the rest that were decided are written down here, each with why,
   * and the test holds them to it: a switch keeps `aria-pressed` under ONE name, never a label
   * held over words that change, an opener says `aria-expanded`, an action whose words were
   * once a state says what pressing does in each state, and the action that closes the park
   * says so in the branch that closes it.
   *
   * ⚠️ AND THIRTY MORE OF THE NINETY-SIX were switches the first two passes missed, back here:
   * every Lab sound toggle, Rain's mic, Shadowbox's take, Mines' marking, Paint's dropper and
   * Draw together, the map maker's eraser, the pets' corner, the visualiser's Share this, Jam
   * together, Their theme, the voice bar's mic and the snake's Spectate.
   */
  const SOUND =
    'said "🔔 Sound" / "🔕 Muted" or "Sound on" / "Sound off", what is true now: one name, the glyph pictures it, pressed lights the wash'
  const SWITCHES = [
    ...[
      'Beams',
      'Bridge',
      'Bubbles',
      'Crossing',
      'Gates',
      'Gust',
      'Harmonograph',
      'Jigsaw',
      'Loom',
      'Mix',
      'Mobius',
      'Nonogram',
      'Orbit',
      'PegDrop',
      'Pinball',
      'Skip',
      'Slide',
      'Squish',
      'Strut',
      'Topple',
    ].map((demo) => ({
      file: `src/gpu/${demo}Demo.tsx`,
      name: 'Sound',
      pressed: 'sound',
      why: SOUND,
    })),
    {
      file: 'src/gpu/LightningDemo.tsx',
      name: 'Thunder',
      pressed: 'sound',
      why: SOUND,
    },
    {
      file: 'src/gpu/RainDemo.tsx',
      name: '🎤 Blow into the mic',
      pressed: 'micOn',
      why: '"Blowing into the mic" said it was listening, and pressing stopped it; 📱 Tilt beside it was already a switch',
    },
    {
      file: 'src/gpu/ShadowboxDemo.tsx',
      name: '➖ Take away',
      pressed: 'taking',
      why: '"➖ Tap takes a block" / "➕ Tap adds a block" said what a tap on the box does now; taking is the thing you turn on',
    },
    {
      file: 'src/gpu/MinesDemo.tsx',
      name: 'Marking',
      pressed: 'flagging',
      why: '"⛏ Opening" / "Marking" named the mode you were in, and pressing left it; the hint says "switch to marking"',
    },
    {
      file: 'src/sections/PaintRoom.tsx',
      name: 'Copy a colour',
      pressed: 'dropper',
      why: '"Choose a spot" while armed is an instruction about the picture, not the press, which disarms; the room says it on a line at the end of the colour row, so the words on the button are its name in both states',
    },
    {
      file: 'src/sections/PaintRoom.tsx',
      name: 'Draw together',
      pressed: 'party.on',
      why: '"◉ Drawing together" said what was true; ◉ / ◎ is a hidden marker',
    },
    {
      file: 'src/sections/PaintRoom.tsx',
      name: 'Guide layer',
      pressed: 'guides.includes(layer)',
      why: 'it acts on the layer you are on and changes with it, so a name that followed the state would change under somebody who had only picked another layer; the word "guide" on the chip says which ones are',
    },
    {
      file: 'src/park/MapMaker.tsx',
      name: '✕ Take things off',
      pressed: 'erasing',
      why: '"✕ Taking things off" named the mode you were in',
    },
    {
      file: 'src/pets/PetsRoom.tsx',
      name: 'Keep me company',
      pressed: 'following',
      why: '"◉ In the corner" said what was true; ◉ / ◎ is a hidden marker',
    },
    {
      file: 'src/sections/AudioVisualizer.tsx',
      name: 'Share this',
      pressed: 'party.sharing',
      why: '"◉ Sharing" said what was true; ◉ / ◎ is a hidden marker',
    },
    {
      file: 'src/sections/InstrumentRoom.tsx',
      name: '🎶 Jam together',
      pressed: 'jamming.on',
      why: '"🎶 Jamming" said what was true; the Lounge help line tells you to press Jam together',
    },
    {
      file: 'src/sections/Profile.tsx',
      name: '🎨 Their theme',
      pressed: 'wearTheirLook',
      why: '"Their theme off, button" read as the command it undoes; "on" / "off" is a hidden marker',
    },
    {
      file: 'src/voice/VoiceBar.tsx',
      name: 'Mic',
      pressed: '!v.muted',
      why: '"🔇 Muted, button" read as a command; pressed while you can be heard, as the call dock\'s mic beside it is',
    },
    {
      file: 'src/game/manager.tsx',
      name: 'Spectate',
      pressed: 'spectate',
      why: '"Spectating" said what was true; the toolbar\'s data-active still fills it',
    },
    {
      file: 'src/pets/PetFight.tsx',
      name: 'Two players',
      pressed: '!cpu',
      why: '"👤 vs 💻" / "👤 vs 👤" named the match you had, and pressing left it; two people on one keyboard is the thing you turn on',
    },
    {
      file: 'src/gpu/FerroDemo.tsx',
      name: '🎤 Mic',
      pressed: 'micOn',
      why: '"Mic" named nothing when off; "on" is a hidden marker, and pressed lights the ghost wash',
    },
    {
      file: 'src/gpu/MusicDemo.tsx',
      name: '🎤 Mic',
      pressed: 'micOn',
      why: '"Mic" named nothing when off; "on" is a hidden marker, and pressed lights the ghost wash',
    },
    {
      file: 'src/voice/CallDock.tsx',
      name: 'Microphone',
      pressed: '!muted',
      why: 'pressed while you can be heard, as 🤝 and 🖥️ are while sharing — "Mute, pressed" lit the muted mic and drew the live one hollow',
    },
    {
      file: 'src/voice/CallDock.tsx',
      name: 'Share everything with the call',
      pressed: 'shareAll',
      why: 'icon-only: 🤝 / 🫱 pictures the state, the name stays',
    },
    {
      file: 'src/voice/CallDock.tsx',
      name: 'Share your screen',
      pressed: 'sharing',
      why: 'icon-only: 🖥️ / 🖵 pictures the state, the name stays',
    },
  ]
  const inFile = (file) => BUTTONS.filter((b) => b.where.replace(/\\/g, '/').startsWith(file + ':'))

  for (const { file, name, pressed, why } of SWITCHES)
    it(`${file}: "${name}" is a switch under one name`, () => {
      const found = inFile(file).filter((b) => fixedName(b) === name)
      expect(found.length, `one button named "${name}" — ${why}`).toBe(1)
      expect(attr(found[0].tag, 'aria-pressed'), why).toBe(`{${pressed}}`)
      /**
       * ⚠️ AND A NAME IN `aria-label` IS NOT A WAY TO CHANGE THE WORDS. A fixed name is there so
       * the words do not change with the state; an `aria-label` can hold one name over words that
       * do, and then what you read and what it is called part company. Paint's dropper read
       * "Choose a spot" while armed and was named "Copy a colour", so a voice-control user saying
       * the words on it found nothing (WCAG 2.5.3, label in name). Where the name is a label,
       * the words on screen — the hidden ones too, since you can see them — are the same in
       * every state; a glyph that changes is a picture of the state, and has no words to differ.
       */
      if (attr(found[0].tag, 'aria-label') !== null) {
        const states = shown(found[0].content)
        expect(states, 'a label this can read').not.toBeNull()
        expect(
          [...new Set(states.map((s) => wordsOf(s.text)))],
          `the words on "${name}" are the words in every state — ${why}`,
        ).toHaveLength(1)
      }
    })

  /**
   * Openers: the press shows or hides a panel, so the state is `aria-expanded`, and an opener is
   * an action — never drawn hollow at rest. Paint's "🐾 Make a minion" was the last of these on
   * `aria-pressed`, hollow between a filled Keep and a filled Download, on the button the Games
   * room's Minions page sends people to press.
   */
  const OPENERS = [
    {
      file: 'src/sections/PaintRoom.tsx',
      name: '🐾 Make a minion',
      /* `guideUp` is the guide or the question it asks first over a drawing (22 Dec 2026): both
         stand where the button opens them, and it was `!!petStep` while there was only the guide */
      expanded: 'guideUp',
      why: 'it opens the minion guide and closes it again, leaving the drawing as it is',
    },
    {
      file: 'src/sections/PaintRoom.tsx',
      name: '⤓ Download',
      expanded: '!!saving',
      why: 'it opens the save panel below it',
    },
    {
      file: 'src/pets/PetsRoom.tsx',
      name: '✚ Adopt a drawing',
      expanded: 'adopting',
      why: 'it opens the row of drawings below it',
    },
  ]
  for (const { file, name, expanded, why } of OPENERS)
    it(`${file}: "${name}" is an opener, never a pressed state`, () => {
      const found = inFile(file).filter((b) => fixedName(b) === name)
      expect(found.length, `one button named "${name}" — ${why}`).toBe(1)
      expect(attr(found[0].tag, 'aria-expanded'), why).toBe(`{${expanded}}`)
      expect(
        STATES.map((s) => attr(found[0].tag, s)).filter((v) => v !== null),
        why,
      ).toEqual([])
    })

  /**
   * Actions whose words were once a state, held by name: each press does more than flip one
   * boolean, so the rule above cannot ask it, and none carries a pressed state to be asked about
   * — so until this list, putting "📷 Camera off" back on Mirror's button left every test green.
   * The first word of each state's label is pinned against the condition the label is written
   * on, so a state word put back is red, and so are the two words swapped.
   *
   * ⚠️ A LIST BECAUSE THE RULE IT WOULD BE IS NOT ONE. Asked of every .btn with no aria state,
   * "a branch starting with an -ing word or ending in on / off" named 54 labels on 3 Dec 2026, and
   * nearly all of them were "Saving…", "Sending…", "Signing in…": a disabled button saying what it
   * is busy with, which is the right thing for it to say.
   */
  const ACTIONS = [
    {
      file: 'src/gpu/MirrorDemo.tsx',
      press: /\btoggleCamera\(/,
      cond: "camera === 'on'",
      first: ['stop', 'use'],
      why: '"📷 Camera off" while the camera was on read as the state it was not, and pressing it turned the camera off',
    },
    {
      file: 'src/sections/AudioVisualizer.tsx',
      press: /\bparty\.stopFollowing\b/,
      first: ['stop'],
      why: '"✓ Following Ann" said what was true, with no pressed state to say it as one, and pressing it stops following — Share this beside it is the switch',
    },
  ]
  for (const { file, press, cond, first, why } of ACTIONS)
    it(`${file}: "${first.join('" / "')}" is an action that says what pressing does`, () => {
      const found = inFile(file).filter((b) => press.test(attr(b.tag, 'onClick') ?? ''))
      expect(found.length, why).toBe(1)
      const [b] = found
      expect(
        [...STATES, 'aria-expanded'].map((s) => attr(b.tag, s)).filter((v) => v !== null),
        why,
      ).toEqual([])
      const states = shown(b.content)
      expect(states, 'a label this can read').not.toBeNull()
      if (cond !== undefined)
        for (const s of states)
          expect(s.when.has(cond), `the label is written on ${cond}`).toBe(true)
      expect(
        states.map((s) => firstWord(s.text)),
        why,
      ).toEqual(states.map((s) => (cond === undefined || s.when.get(cond) ? first[0] : first[1])))
    })

  it('src/park/ParkRoom.tsx: the button that closes the park says so', () => {
    const found = inFile('src/park/ParkRoom.tsx').filter((b) =>
      /\bclosePark\(/.test(attr(b.tag, 'onClick') ?? ''),
    )
    expect(found.length).toBe(1)
    const [b] = found
    /* an action: no pressed state */
    expect(STATES.map((s) => attr(b.tag, s)).filter((v) => v !== null)).toEqual([])
    /* and the label's branch that shows while pressing closes is the one that says close —
       read against the press itself, so swapping the two words cannot pass either */
    const label = /^\{\s*([^?{}]+?)\s*\?\s*(['"])(.*?)\2\s*:\s*(['"])(.*?)\4\s*\}$/.exec(
      nameOf(b.tag, b.content),
    )
    expect(label, 'the label is one `? :` of two strings').not.toBeNull()
    const [, cond, , whenTrue, , whenFalse] = label
    const press = attr(b.tag, 'onClick').replace(/\s+/g, ' ')
    const closesWhenTrue = press.includes(`${cond} ? closePark(`)
    expect(
      closesWhenTrue || press.includes(`${cond} ? openPark(`),
      'the label and the press switch on the same condition',
    ).toBe(true)
    const [closing, opening] = closesWhenTrue ? [whenTrue, whenFalse] : [whenFalse, whenTrue]
    expect(closing, 'the label on the button while pressing it closes the park').toMatch(
      /\bclose\b/i,
    )
    expect(closing).not.toMatch(/\bopen\b/i)
    expect(opening, 'the label while pressing it opens the park').toMatch(/\bopen\b/i)
  })

  it('src/sections/ProfileBlocks.tsx: 🎨 is a switch its own press lets go of', () => {
    const found = inFile('src/sections/ProfileBlocks.tsx').filter(
      (b) => attr(b.tag, 'aria-pressed') === '{!!heldLook}',
    )
    expect(found.length).toBe(1)
    /* a pressed state its own press cannot clear is a one-way action in a switch's look: the
       second press copied the same look again and stayed filled (found in review, 3 Dec 2026) */
    expect(attr(found[0].tag, 'onClick')).toMatch(/\bheldLook\s*\?\s*setHeldLook\(null\)/)
  })

  it('a press that ends a friendship or a request says so, not only in a title', () => {
    /* "✓ Friends", "Request sent" and "Requested" named a state, one tap ended it, and the only
       words that said so were a `title` — which a phone never shows */
    const onClick = (b) => attr(b.tag, 'onClick') ?? ''
    const ends = [
      ...inFile('src/sections/Profile.tsx').filter((b) =>
        /act\('remove_friend'\)/.test(onClick(b)),
      ),
      ...inFile('src/circuit/ui/ChatList.tsx').filter((b) =>
        /act\([^)]*'remove'\)/.test(onClick(b)),
      ),
    ]
    expect(ends.length).toBe(3)
    expect(
      ends.map((b) => `${b.where} "${fixedName(b)}"`).filter((s) => !/"(Remove|Cancel)\b/.test(s)),
    ).toEqual([])
  })
})
