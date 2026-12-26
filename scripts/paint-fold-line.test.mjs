import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * An open box in Paint's toolbar gets a line of its own wherever it opens in the page.
 *
 * ⚠️ `position: static` WAS ONLY HALF OF "OPEN UNDER THE ROW". On a phone and in fullscreen the box
 * stops floating and joins the page, but the button and its box share one flex row, so it joined
 * BESIDE the button. Seen at 360px: Any colour squeezed onto two lines, and its colours in 210 of
 * the 312 pixels there were. Vitest has no layout, so this holds the pairing and not the pixels:
 * every place that puts the box in the page also gives the group the whole width and lets it wrap.
 */

const CSS = readFileSync(join('src', 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** every innermost rule: its selectors one at a time, what it sets, and the media rule round it */
const RULES = []
for (const m of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const before = CSS.slice(0, m.index)
  const depth = before.split('{').length - before.split('}').length
  const media = depth ? before.slice(before.lastIndexOf('@media')).split('{')[0].trim() : ''
  const sets = Object.fromEntries(
    m[2]
      .split(';')
      .map((d) => d.split(/:(.*)/s).map((s) => s.trim()))
      .filter(([k, v]) => k && v),
  )
  for (const s of m[1].split(',')) RULES.push({ media, sets, sel: s.trim().replace(/\s+/g, ' ') })
}

const inline = RULES.filter(
  (r) => /(^| )\.paint-fold-pop$/.test(r.sel) && r.sets.position === 'static',
)

describe('a box that opens in the page', () => {
  it('does so on a phone and in fullscreen', () => {
    expect(inline.map((r) => [r.media, r.sel])).toEqual([
      ['@media (max-width: 40rem)', '.paint-fold-pop'],
      ['', '.paint-wrap:fullscreen .paint-fold-pop'],
      ['', '.paint-wrap.is-full .paint-fold-pop'],
    ])
  })

  it.each(inline.map((r) => [`${r.media} ${r.sel}`.trim(), r]))(
    'opens under its button, across the row: %s',
    (_, r) => {
      const group = r.sel.replace(/\.paint-fold-pop$/, '.paint-fold:has(> .paint-fold-pop)')
      const twin = RULES.find((o) => o.media === r.media && o.sel === group)
      expect(twin?.sets, `${group} has no rule to match`).toMatchObject({
        display: 'flex',
        flex: '1 1 100%',
        'flex-wrap': 'wrap',
      })
    },
  )
})
