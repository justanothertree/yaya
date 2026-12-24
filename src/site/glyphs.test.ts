import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * ⚠️ WINDOWS 10 HAS NO GLYPH FOR ANY EMOJI NEWER THAN 12.0, AND IT DRAWS A BOX INSTEAD.
 *
 * Segoe UI Emoji 1.29, the version Windows 10 22H2 ships and is not updated past, covers Emoji
 * 12.0 and stops there: 🪐 and 🩰 (12.0) are in its character map, while the identification card
 * (14.0), the magic wand (13.0) and bubbles (14.0) are in neither it nor Segoe UI Symbol, so the
 * browser has nothing to draw. Read from seguiemj.ttf's own cmap on 1 Dec 2026 and compared with
 * the table below, every emoji code point from U+1F000 up (as Unicode 16.0 has them, flag letters
 * and skin tones aside) agreed: missing from the font exactly when the table calls it later than
 * 12.0, 1,218 of 1,218. So the table is the font's answer as well as Unicode's.
 *
 * It had been found once already. The home tile moved off the identification card for exactly
 * this reason (see `profile` in tryThese.ts), and the same character went on being drawn as a box
 * at seven other places — the account menu's "My profile", the profile's two trophy pills, its
 * window title — because a rule written in one comment is a rule nobody else is asked about.
 *
 * So this asks the whole of `src`, and asks it about what is DRAWN: string literals, template
 * text and JSX text, read with TypeScript's own parser, and a stylesheet's strings. A comment
 * draws nothing — tryThese.ts names the character it refused, which is the right place for it.
 */

/**
 * Later than Emoji 12.0, from the version tags (`E13.0`, `E14.0`, …) in Unicode's emoji-data.
 * Since 13.0 nearly every new emoji lands in Symbols and Pictographs Extended-A, so that block is
 * taken whole with its 12.0 members put back; the rest are the few later additions elsewhere.
 * ⚧ U+26A7 became an emoji in 13.0 but is a Unicode 4.1 character Segoe UI Symbol draws, so it
 * is not here: the question is "is there a glyph", not "when was it called an emoji".
 */
const LATER: ReadonlyArray<readonly [number, number]> = [
  [0x1fa70, 0x1faff], // Symbols and Pictographs Extended-A, 13.0 onwards
  [0x1f6d6, 0x1f6df], // hut, elevator (13.0); slide, wheel, ring buoy (14.0); wireless (15.0); later
  [0x1f6fb, 0x1f6fc], // pickup truck, roller skate (13.0)
  [0x1f7f0, 0x1f7f0], // heavy equals sign (14.0)
  [0x1f90c, 0x1f90c], // pinched fingers (13.0)
  [0x1f972, 0x1f972], // smiling face with tear (13.0)
  [0x1f977, 0x1f979], // ninja, disguised face (13.0); face holding back tears (14.0)
  [0x1f9a3, 0x1f9a4], // mammoth, dodo (13.0)
  [0x1f9ab, 0x1f9ad], // beaver, bison, seal (13.0)
  [0x1f9cb, 0x1f9cc], // bubble tea (13.0), troll (14.0)
]
/** Extended-A's 12.0 members, which Windows 10 does draw */
const EMOJI_12: ReadonlyArray<readonly [number, number]> = [
  [0x1fa70, 0x1fa73], // ballet shoes to shorts
  [0x1fa78, 0x1fa7a], // drop of blood to stethoscope
  [0x1fa80, 0x1fa82], // yo-yo to parachute
  [0x1fa90, 0x1fa95], // ringed planet to banjo
]

const within = (cp: number, ranges: ReadonlyArray<readonly [number, number]>) =>
  ranges.some(([from, to]) => cp >= from && cp <= to)
const later = (cp: number) => within(cp, LATER) && !within(cp, EMOJI_12)

/**
 * A cheap first pass over the raw text, so only a file that might draw something astral is
 * parsed. Both questions below are about characters from U+1F000 up, so one pass serves both.
 *
 * ⚠️ AND AN ESCAPE IS THE SAME CHARACTER. `'\u{1FAAA}'` draws the identification card exactly as
 * the card typed in does, but its source is plain ASCII — so a pass that looked only for the
 * characters themselves skipped the file before the parser could read the string's real value.
 * Found by writing one in; anything astral spelled as an escape gets parsed too.
 *
 * ⚠️ AND SO IS A CHARACTER REFERENCE IN JSX, WHICH THE PARSER DOES NOT DECODE. `&#x1FAAA;` or
 * `&#129706;` in JSX text or a quoted JSX attribute is the card on screen, because the build
 * decodes it. TypeScript's parser keeps it as written and decodes only when it emits, so a
 * reference got past this pass AND the parser. Both are asked now: a file holding one is parsed,
 * and `drawnIn` decodes JSX's own text the way the build does. In a JS string it stays nine
 * characters on screen, so it is left alone there. Named references are all below U+1F000.
 */
const ASTRAL = /[\u{10000}-\u{10ffff}]/u
const ESCAPED = /\\u\{0*1[0-9a-f]{4}\}|\\ud[89ab][0-9a-f]{2}/i
const REFERENCE = /&#(?:x[\da-fA-F]+|\d+);/
const might = (text: string) => ASTRAL.test(text) || ESCAPED.test(text) || REFERENCE.test(text)

/** JSX's numeric character references, as the build decodes them */
const decoded = (text: string) =>
  text.replace(/&#(?:x([\da-fA-F]+)|(\d+));/g, (as: string, hex?: string, dec?: string) => {
    const cp = hex ? parseInt(hex, 16) : parseInt(dec!, 10)
    return cp <= 0x10ffff ? String.fromCodePoint(cp) : as
  })

/**
 * ⚠️ WAITING ON EVAN'S CALL, AND IT MAY ONLY SHRINK. Every one of these draws as a box on Windows 10
 * today, measured the same way. They are not swapped here because each is a pick of its own — an
 * instrument's name, a trail or a cursor, a game's button, 🫱 in the call bar — and choosing all
 * of them is a design pass for the owner, not a side effect of a fix. 🫠 is also in statuses
 * people have already saved, which no change to this list reaches.
 *
 * The characters each file draws, in any order. A new one anywhere fails the scan; one that has
 * gone fails the second test until its entry is taken off, so the list cannot sit stale and
 * cannot quietly grow. Take entries off as they are swapped; never add one.
 */
const WAITING: Readonly<Record<string, string>> = {
  '/src/audio/synth.ts': '🪗🪘🪵🪶🪷',
  '/src/components/AppearanceDialog.tsx': '🪄',
  '/src/draw/strokes.ts': '🪣',
  '/src/gpu/ArcheryDemo.tsx': '🫁',
  '/src/gpu/BridgeDemo.tsx': '🪵',
  '/src/gpu/ClayDemo.tsx': '🪞🪞',
  '/src/gpu/JigsawDemo.tsx': '🪄🪄',
  '/src/gpu/LavaDemo.tsx': '🫨',
  '/src/gpu/printshop.ts': '🪣',
  '/src/gpu/RpsDemo.tsx': '🪙🪙🪙',
  '/src/gpu/SeedlingDemo.tsx': '🪨',
  '/src/gpu/SkipDemo.tsx': '🪨',
  '/src/lab/social/TourStrip.tsx': '🫱',
  '/src/lab/social/tour.ts': '🫱',
  '/src/profile/backdrops.ts': '🫧',
  '/src/sections/ProfileBlocks.tsx': '🫠',
  '/src/ui/cursorSkin.ts': '🪶',
  '/src/ui/fxStyles.ts': '🫧🪙',
  '/src/ui/mouseTrail.ts': '🫧',
  '/src/voice/CallDock.tsx': '🫱',
}

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx,css}', '!/src/**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

const parse = (path: string, text = sources[path]) =>
  ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true /* parents, so a JSX attribute's value knows it is one */,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )

type Piece = { path: string; line: number; text: string }

/**
 * ⚠️ AND A STYLESHEET DRAWS TOO. `content: '🗣 '` on `.voice-row-label.is-talking::before` is the
 * speaking head in "How loud each person is", one line under the call's "🗣️ Bob", and while only
 * modules were read it was the one bare copy of a coloured pictograph nothing could see. A
 * stylesheet's strings are what it can put on a screen (`content`, a `list-style-type`, `quotes`),
 * so every quoted string outside a comment is read, as every string literal in a module is, with
 * CSS's own escapes decoded: `\1F5E3` is the speaking head, and one whitespace after a hex escape
 * ends it and is not drawn. It is one pass with no parser, so it needs no first pass either.
 */
const SHEET = /\/\*[\s\S]*?(?:\*\/|$)|'((?:[^'\\\n]|\\[\s\S])*)'|"((?:[^"\\\n]|\\[\s\S])*)"/g

/** CSS's escapes, as the browser decodes them */
const unescaped = (text: string) =>
  text.replace(
    /\\(?:([\da-fA-F]{1,6})(?:\r\n|[ \t\r\n\f])?|(\r\n|[\r\n\f])|([\s\S]))/g,
    (_, hex?: string, newline?: string, ch?: string) => {
      if (newline !== undefined) return '' /* a string carried onto the next line */
      if (hex === undefined) return ch!
      const cp = parseInt(hex, 16)
      /* one CSS cannot draw becomes U+FFFD, the replacement character */
      const drawable = cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
      return String.fromCodePoint(drawable ? cp : 0xfffd)
    },
  )

function drawnInSheet(path: string, source: string): Piece[] {
  const out: Piece[] = []
  let line = 1
  let at = 0
  for (const m of source.matchAll(SHEET)) {
    for (; at < m.index; at++) if (source[at] === '\n') line++
    const text = m[1] ?? m[2]
    if (text !== undefined) out.push({ path, line, text: unescaped(text) })
  }
  return out
}

/** every piece of text a file can put on a screen, with the line it starts on */
function drawnIn(path: string, source: string): Piece[] {
  if (path.endsWith('.css')) return drawnInSheet(path, source)
  if (!might(source)) return []
  const sf = parse(path, source)
  const out: Piece[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    )
      out.push({
        path,
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        text: ts.isJsxText(node) || ts.isJsxAttribute(node.parent) ? decoded(node.text) : node.text,
      })
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

/** the later-than-12.0 characters in some drawn text, where each is */
const laterIn = (pieces: Piece[]) =>
  pieces.flatMap(({ path, line, text }) =>
    [...text].filter((ch) => later(ch.codePointAt(0)!)).map((ch) => ({ path, line, ch })),
  )

/** everything drawn anywhere in src, read once for every test that asks */
let parsed: Piece[] | undefined
const everywhere = () =>
  (parsed ??= Object.keys(sources).flatMap((path) => drawnIn(path, sources[path])))

/** every later-than-12.0 character drawn anywhere in src, where it is */
const scan = () => laterIn(everywhere())

const named = (ch: string) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase()} ${ch}`

describe('a character newer than Emoji 12.0', () => {
  it.each([
    ['1FA84', 'magic wand (13.0)', true],
    ['1FAAA', 'identification card (14.0)', true],
    ['1FAE0', 'melting face (14.0)', true],
    ['1FAE8', 'shaking face (15.0)', true],
    ['1F972', 'smiling face with tear (13.0)', true],
    ['1FA90', 'ringed planet (12.0)', false],
    ['1FA70', 'ballet shoes (12.0)', false],
    ['1F971', 'yawning face (12.0)', false],
    ['1F9D1', 'person (5.0): what the profile shows instead', false],
    ['1F308', 'rainbow (1.0): the Visualiser', false],
    ['1F39A', 'level slider (1.0): a real glyph, drawn grey', false],
    ['1F5BC', 'frame with picture (1.0)', false],
    ['29C9', 'two joined squares: a symbol, two squares on purpose', false],
  ])('U+%s %s: later? %s', (hex, _name, expected) => {
    expect(later(parseInt(hex, 16))).toBe(expected)
  })

  /* the identification card, in every spelling the build turns into it, and three it does not */
  it.each([
    ['typed', 1, '/x.tsx', `const a = <span>🪪 Profile</span>`],
    ['a code point escape', 1, '/x.ts', String.raw`const a = '\u{1FAAA}'`],
    ['a surrogate pair escape', 1, '/x.ts', String.raw`const a = '\uD83E\uDEAA'`],
    ['a hex reference in JSX text', 1, '/x.tsx', `const a = <span>&#x1FAAA; Profile</span>`],
    ['a decimal reference in a JSX attribute', 1, '/x.tsx', `const a = <b title="&#129706;" />`],
    ['a comment', 0, '/x.tsx', `// 🪪 &#x1FAAA; \\u{1FAAA}\nconst a = 1`],
    ['a reference in a plain string, kept as written', 0, '/x.tsx', `const a = '&#x1FAAA;'`],
    ['an escape in JSX text, kept as written', 0, '/x.tsx', String.raw`const a = <i>\u{1FAAA}</i>`],
    ['typed in a stylesheet', 1, '/x.css', `.a::before { content: '🪪 '; }`],
    ['a CSS escape', 1, '/x.css', String.raw`.a::before { content: "\1FAAA  Profile"; }`],
    ['a stylesheet comment', 0, '/x.css', String.raw`/* '🪪' "\1FAAA" */ .a { color: red; }`],
  ])('%s: found %i time(s)', (_how, n, path, source) => {
    expect(laterIn(drawnIn(path, source)).map(({ ch }) => named(ch))).toEqual(
      Array(n).fill('U+1FAAA 🪪'),
    )
  })

  it('is drawn nowhere in src but the list waiting on a decision', () => {
    /* each listed character covers ONE use in its file, so a second copy of a waiting one fails too */
    const room = new Map(Object.entries(WAITING).map(([path, chars]) => [path, [...chars]]))
    const unwaited = scan().flatMap(({ path, line, ch }) => {
      const left = room.get(path) ?? []
      const i = left.indexOf(ch)
      if (i < 0) return [`${path}:${line} ${named(ch)}`]
      left.splice(i, 1)
      return []
    })
    expect(unwaited).toEqual([])
  })

  it('leaves nothing on that list that has already gone, so it can only shrink', () => {
    const drawnNow = new Map<string, string[]>()
    for (const { path, ch } of scan()) drawnNow.set(path, [...(drawnNow.get(path) ?? []), ch])
    const gone = Object.entries(WAITING).flatMap(([path, chars]) => {
      const left = [...(drawnNow.get(path) ?? [])]
      return [...chars].flatMap((ch) => {
        const i = left.indexOf(ch)
        if (i < 0) return [`${path} ${named(ch)}`]
        left.splice(i, 1)
        return []
      })
    })
    expect(gone).toEqual([])
  })
})

/**
 * ⚠️ A PICTOGRAPH WITHOUT U+FE0F IS DRAWN AS TEXT, which on Windows is a thin grey outline.
 * 🖼 and 🗓 have glyphs everywhere, but their default presentation is TEXT, so without the emoji
 * variation selector Chromium reaches for Segoe UI Symbol's monochrome outline — and a framed
 * picture drawn as an outline is a box. "🖼️ Banner" carried the selector and "🖼 Art" two lines
 * below it did not, so two labels for the same picture looked different.
 *
 * Only from U+1F000 up. Below that the site's own marks (◉ ★ ✎ ⧉ ▶) are text on purpose: ▶ is
 * text on well over a hundred buttons, and asking for one look there would cry wolf on all of them.
 */
const textDefault = (ch: string) =>
  ch.codePointAt(0)! >= 0x1f000 && /\p{Emoji}/u.test(ch) && !/\p{Emoji_Presentation}/u.test(ch)
/** U+FE0F, the emoji variation selector: "draw the one before me in colour" */
const VS16 = String.fromCodePoint(0xfe0f)

function opensAsText(label: string): boolean {
  const ch = String.fromCodePoint(label.codePointAt(0) ?? 0)
  return textDefault(ch) && label[ch.length] !== VS16
}

/**
 * ⚠️ ONE PICTOGRAPH, ONE LOOK. The two maps below are checked by name, and that is how the fix
 * that put them in colour missed the same picture an inch away: BLOCK_LABEL's "🗓️ Chronicle" went
 * into colour while the Chronicle block's own heading under it stayed "🗓 Chronicle" in outline,
 * and the nav kept 🗓, 🖼 and 🛠 as outlines beside window titles that asked for colour. A list of
 * names can only ever be the names somebody thought of.
 *
 * So this asks a rule instead, and it asks nothing the site has not already decided. A pictograph
 * drawn bare everywhere is left alone, because nobody has chosen colour for it. One that asks for
 * colour ANYWHERE has been chosen, and from then on a bare copy is the same picture drawn twice,
 * one of them as an outline. Which way to settle it is a question for each glyph rather than for
 * this test: 🎚 went the other way, because the one that asked for colour was the grey box.
 */
function looks(pieces: Piece[]) {
  const seen = new Map<string, { colour: string[]; text: string[] }>()
  for (const { path, line, text } of pieces) {
    const chars = [...text]
    chars.forEach((ch, i) => {
      if (!textDefault(ch)) return
      const at = seen.get(ch) ?? { colour: [], text: [] }
      ;(chars[i + 1] === VS16 ? at.colour : at.text).push(`${path}:${line}`)
      seen.set(ch, at)
    })
  }
  return seen
}

/** each bare copy of a pictograph that asks for colour somewhere else */
const twoWays = (seen: ReturnType<typeof looks>) =>
  [...seen].flatMap(([ch, at]) =>
    at.colour.length
      ? at.text.map((where) => `${where} ${named(ch)}, colour at ${at.colour[0]}`)
      : [],
  )

/** a `const NAME = { key: 'label', … }` anywhere in a file, read from its source */
function labels(path: string, name: string): Record<string, string> {
  const sf = parse(path)
  const found: Record<string, string> = {}
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(sf) === name &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    )
      for (const p of node.initializer.properties)
        if (ts.isPropertyAssignment(p) && ts.isStringLiteralLike(p.initializer))
          found[p.name.getText(sf).replace(/^'|'$/g, '')] = p.initializer.text
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

describe('a label that opens on a pictograph', () => {
  it.each([
    ['🖼 Art', true],
    ['🖼️ Art', false],
    ['🗓 Chronicle', true],
    ['🛠 Admin', true],
    ['📝 Bio', false],
    ['◉ Visualiser', false],
    ['Plain', false],
  ])('%j is drawn as text: %s', (label, expected) => {
    expect(opensAsText(label)).toBe(expected)
  })

  it.each([
    ['/src/sections/ProfileBlocks.tsx', 'BLOCK_LABEL', ['art', 'banner', 'chronicle']],
    ['/src/App.tsx', 'canvasTitleFor', ['admin', 'profile', 'visualizer']],
  ])('%s %s asks for colour every time', (path, name, keys) => {
    const map = labels(path, name)
    /* found, so this is not passing by reading nothing */
    expect(Object.keys(map)).toEqual(expect.arrayContaining(keys))
    expect(Object.entries(map).filter(([, label]) => opensAsText(label))).toEqual([])
  })
})

describe('a pictograph asked for in colour anywhere', () => {
  it.each([
    [
      'names a bare copy of it',
      `const a = '🗓️ Chronicle'\nconst b = <h3>🗓 Chronicle</h3>`,
      ['/x.tsx:2 U+1F5D3 🗓, colour at /x.tsx:1'],
    ],
    [
      'names it as an escape and a JSX reference too',
      `const a = '🗓\\uFE0F Chronicle'\nconst b = <h3>&#x1F5D3; Chronicle</h3>`,
      ['/x.tsx:2 U+1F5D3 🗓, colour at /x.tsx:1'],
    ],
    [
      'names nothing when it is bare everywhere',
      `const a = '🗓 Chronicle'\nconst b = <i>🗓</i>`,
      [],
    ],
    [
      'names nothing that is in colour unasked',
      `const a = '🌈 Visualiser'\nconst b = <i>🌈️</i>`,
      [],
    ],
  ])('%s', (_how, source, expected) => {
    expect(twoWays(looks(drawnIn('/x.tsx', source)))).toEqual(expected)
  })

  /* the call's talking line in a module, and a row's ::before in a stylesheet beside it */
  it.each([
    [
      'names a bare copy in a stylesheet',
      `.t::before {\n  content: '🗣 ';\n}`,
      ['/x.css:2 U+1F5E3 🗣, colour at /x.tsx:1'],
    ],
    ['takes the selector as a CSS escape', String.raw`.t::before { content: '🗣\FE0F  '; }`, []],
    [
      'takes the one space after a hex escape as part of it',
      String.raw`.t::before { content: '\1F5E3 \FE0F  '; }`,
      [],
    ],
    [
      'names it when a second space comes between',
      String.raw`.t::before { content: '\1F5E3  \FE0F'; }`,
      ['/x.css:1 U+1F5E3 🗣, colour at /x.tsx:1'],
    ],
    ['names nothing in a comment', `/* "🗣 Alice, Bob" */\n.t { color: red; }`, []],
  ])('%s', (_how, sheet, expected) => {
    const call = drawnIn('/x.tsx', `const a = <span>🗣️ Bob</span>`)
    expect(twoWays(looks([...call, ...drawnIn('/x.css', sheet)]))).toEqual(expected)
  })

  it('reads the stylesheets, not an empty stand-in for them', () => {
    const sheets = Object.keys(sources).filter((path) => path.endsWith('.css'))
    expect(sheets).toEqual(expect.arrayContaining(['/src/index.css']))
    /* vitest hands a test an empty module for a stylesheet unless it is told otherwise */
    expect(sheets.filter((path) => !sources[path])).toEqual([])
  })

  it('is asked for in colour everywhere in src, stylesheets included', () => {
    const seen = looks(everywhere())
    /* found, so this is not passing by reading nothing */
    const coloured = [...seen].filter(([, at]) => at.colour.length).map(([ch]) => ch)
    expect(coloured).toEqual(expect.arrayContaining(['🗓', '🖼', '🛠']))
    expect(twoWays(seen)).toEqual([])
  })
})
