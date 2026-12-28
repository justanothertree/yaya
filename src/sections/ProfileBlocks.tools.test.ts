// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import siteCss from '../index.css?raw'

/**
 * The profile editor's buttons, asked of the stylesheet's own rules.
 *
 * ⚠️ THEY TOUCHED. They were inline buttons straight after one another in a block, with no space
 * between any of them — a border hid it between two buttons, and nothing hid it before the Page
 * label, so "🎲 Surprise me" ran into "Page" as one control (Gemini, in edit mode). Measured in the
 * pane: Surprise me's right edge and the label's left edge both at 480.625px. They are one
 * wrapping row with a gap now, and the page's own shape is set off as a cluster of its own.
 *
 * Happy-dom lays nothing out, so this asks the rules that a browser lays out from; the pane
 * measured the result (6px between the two at 1440, a wrapping row with no sideways scroll at 375).
 */
const sheet = Object.assign(document.createElement('style'), {
  textContent: siteCss.replace(/\s+/g, ' '),
})
document.head.appendChild(sheet)
document.documentElement.style.fontSize = '16px'

const make = (className: string, parent: Element = document.body) => {
  const e = document.createElement('div')
  e.className = className
  parent.appendChild(e)
  return e
}
const length = (v: string) => (v.endsWith('rem') ? parseFloat(v) * 16 : parseFloat(v))
/* ⚠️ happy-dom keeps a shorthand as written and leaves its longhands empty, so `gap` and
   `margin-inline` are read as themselves: one value means both sides */
const sides = (v: string) => v.trim().split(/\s+/).map(length)

describe('the profile editor toolbar', () => {
  it('is one row that wraps, with a real gap between every control', () => {
    const tools = make('profile-editor-tools')
    const s = getComputedStyle(tools)
    expect(s.display).toBe('flex')
    expect(s.flexWrap).toBe('wrap')
    for (const g of sides(s.gap)) expect(g).toBeGreaterThanOrEqual(4)
  })

  it('sets the page shape off from the buttons either side of it', () => {
    const tools = make('profile-editor-tools')
    const shape = make('profile-pageshape', tools)
    const margin = sides(getComputedStyle(shape).getPropertyValue('margin-inline'))
    expect(margin.length).toBeGreaterThan(0)
    for (const m of margin) expect(m).toBeGreaterThan(0)
  })
})
