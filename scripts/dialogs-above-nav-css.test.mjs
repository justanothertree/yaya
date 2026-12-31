import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/* ⚠️ IN scripts/ AND .mjs FOR THE SAME REASON AS motion-sweep.test.mjs: it reads files with
   node:fs, and src's tsconfig has no node types. */

/**
 * A window that covers the page covers the nav as well.
 *
 * Appearance was the one that did not. On a tab tall enough to fill the screen the nav was drawn
 * over its title and most of its ✕, and nothing about the window itself looked wrong: its header
 * was where it should be, underneath something else.
 */
const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

const layerInCss = (sel) => {
  const rule = css.match(new RegExp(`(?:^|\\n)\\${sel} \\{([^}]*z-index[^}]*)\\}`))?.[1]
  return Number(rule?.match(/z-index:\s*(\d+)/)?.[1])
}
/** the first zIndex after the words that name the dialog's own backdrop */
const layerInSource = (file) =>
  Number(
    readFileSync(file, 'utf8').match(/position: 'fixed',\s*inset: 0,[\s\S]*?zIndex: (\d+)/)?.[1],
  )

describe('the windows that cover the page', () => {
  const nav = layerInCss('.nav')

  it('knows where the nav is', () => {
    expect(nav).toBeGreaterThan(0)
  })

  it.each([
    ['Appearance', () => layerInCss('.pal-scrim')],
    ['every shared dialog', () => layerInSource('src/circuit/ui/Modal.tsx')],
    ["What's here", () => layerInSource('src/components/WhatsHere.tsx')],
    ['a photo', () => layerInSource('src/pictures/PhotoViewer.tsx')],
    ['Report a bug', () => layerInCss('.modal-back')],
  ])('%s is drawn over the nav', (_name, layer) => {
    expect(layer()).toBeGreaterThan(nav)
  })
})
