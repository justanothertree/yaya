import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * Paint, and the map maker that opens inside it, ask their questions with the site's own dialog
 * (src/ui/ask.tsx) and never with the browser's.
 *
 * ⚠️ BECAUSE ONE OF THE TEN WAS NEARLY MISSED. The rename question was written `window` on one line
 * and `.prompt(` on the next, which no search for `window.prompt` finds — and a browser that has
 * stopped showing prompts answers it with nothing, so the button simply does not work. TypeScript's
 * own parser reads the files, so a call is a call however it is laid out.
 *
 * ⚠️ PAINT ONLY, ON PURPOSE. Other rooms still ask with the browser's; each can be added here as it
 * moves over.
 */

const NATIVE = new Set(['prompt', 'confirm', 'alert'])
const PAGE = new Set(['window', 'globalThis', 'self'])

const FILES = [
  join('src', 'sections', 'PaintRoom.tsx'),
  join('src', 'park', 'MapMaker.tsx'),
  join('src', 'drafts', 'DraftOffer.tsx'),
  ...readdirSync(join('src', 'draw'))
    .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
    .map((f) => join('src', 'draw', f)),
]

/** every place in this source that reaches for one of the browser's dialogs, as `file:line` */
function nativeIn(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found = []
  const say = (node, name) =>
    found.push(
      `${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1} ${name}`,
    )
  ;(function visit(node) {
    /* window.confirm, called or handed on, over as many lines as it likes */
    if (
      ts.isPropertyAccessExpression(node) &&
      NATIVE.has(node.name.text) &&
      ts.isIdentifier(node.expression) &&
      PAGE.has(node.expression.text)
    )
      say(node, node.name.text)
    /* window['confirm'] */
    if (
      ts.isElementAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      PAGE.has(node.expression.text) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      NATIVE.has(node.argumentExpression.text)
    )
      say(node, node.argumentExpression.text)
    /* and a bare confirm(…), which is the same function */
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      NATIVE.has(node.expression.text)
    )
      say(node, node.expression.text)
    ts.forEachChild(node, visit)
  })(tree)
  return found
}

describe('the browser’s own dialogs in Paint', () => {
  it('sees one however it is written, and leaves the site’s own alone', () => {
    const sample = [
      'const a = window',
      '  .prompt("Name this layer")',
      '  ?.trim()',
      'if (confirm("Sure?")) go()',
      'const b = globalThis["alert"]',
      'const c = window.confirm',
      'await ask.confirm({ title: "Sure?", yes: "Yes" })',
      'const { confirm: sure } = ask',
    ].join('\n')
    expect(nativeIn('sample.tsx', sample)).toEqual([
      'sample.tsx:1 prompt',
      'sample.tsx:4 confirm',
      'sample.tsx:5 alert',
      'sample.tsx:6 confirm',
    ])
  })

  it('are not used, in the room or anywhere it opens', () => {
    /* the room, the maker, the card, and the room's own panels */
    expect(FILES.length).toBeGreaterThan(5)
    expect(FILES.flatMap((f) => nativeIn(f, readFileSync(f, 'utf8')))).toEqual([])
  })
})
