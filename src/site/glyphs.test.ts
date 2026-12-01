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
 * text and JSX text, read with TypeScript's own parser. A comment draws nothing — tryThese.ts
 * names the character it refused, which is the right place for it.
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
 * A cheap first pass over the raw text, so only a file that might hold one is parsed.
 *
 * ⚠️ AND AN ESCAPE IS THE SAME CHARACTER. `'\u{1FAAA}'` draws the identification card exactly as
 * the card typed in does, but its source is plain ASCII — so a pass that looked only for the
 * characters themselves skipped the file before the parser could read the string's real value.
 * Found by writing one in; anything astral spelled as an escape gets parsed too.
 */
const MIGHT = new RegExp(
  `[${LATER.map(([a, b]) => `\\u{${a.toString(16)}}-\\u{${b.toString(16)}}`).join('')}]`,
  'u',
)
const ESCAPED = /\\u\{0*1[0-9a-f]{4}\}|\\ud[89ab][0-9a-f]{2}/i
const might = (text: string) => MIGHT.test(text) || ESCAPED.test(text)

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

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

const parse = (path: string) =>
  ts.createSourceFile(
    path,
    sources[path],
    ts.ScriptTarget.Latest,
    false,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )

/** every piece of text a file can put on a screen, with the line it starts on */
function drawn(path: string) {
  const sf = parse(path)
  const out: Array<{ line: number; text: string }> = []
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
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        text: node.text,
      })
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

/** every later-than-12.0 character drawn anywhere in src, where it is */
function scan() {
  const sites: Array<{ path: string; line: number; ch: string }> = []
  for (const path of Object.keys(sources)) {
    if (!might(sources[path])) continue
    for (const { line, text } of drawn(path))
      for (const ch of text) if (later(ch.codePointAt(0)!)) sites.push({ path, line, ch })
  }
  return sites
}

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
 * Only from U+1F000 up. Below that the site's own marks (◉ ★ ✎ ⧉) are text on purpose.
 */
function opensAsText(label: string): boolean {
  const cp = label.codePointAt(0) ?? 0
  if (cp < 0x1f000) return false
  const ch = String.fromCodePoint(cp)
  return (
    /\p{Extended_Pictographic}/u.test(ch) &&
    !/\p{Emoji_Presentation}/u.test(ch) &&
    label[ch.length] !== '️'
  )
}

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
