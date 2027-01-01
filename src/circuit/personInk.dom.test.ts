// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { contrast } from '../theme/customTheme'
import { over, personInk } from './personInk'

const LIGHT = {
  '--bg': '#ffffff',
  '--panel': '#f7fafc',
  '--card2': '#f3f6fb',
  '--b1': '#eef1f6',
  '--b2': '#dce1ea',
}

const DARK = {
  '--bg': '#08080f',
  '--panel': '#1a1a28',
  '--card2': '#20202e',
  '--b1': '#272738',
  '--b2': '#32324a',
}

function paint(tokens: Record<string, string>) {
  const root = document.documentElement
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v)
}

afterEach(() => {
  document.documentElement.removeAttribute('style')
  document.documentElement.removeAttribute('data-theme')
})

describe('personInk on a real theme', () => {
  it('darkens yellow on the light theme until it clears 4.5:1 on white and on the Feed card', () => {
    paint(LIGHT)
    document.documentElement.setAttribute('data-theme', 'light')
    const ink = personInk('#f5c842')
    expect(ink).not.toBe('#f5c842')
    expect(contrast(ink, '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(ink, '#eef1f6')).toBeGreaterThanOrEqual(4.5)
  })

  it('leaves the stored colour on the dark theme, where it already passes', () => {
    paint(DARK)
    document.documentElement.setAttribute('data-theme', 'dark')
    expect(personInk('#f5c842')).toBe('#f5c842')
    expect(personInk('#7c6af7')).toBe('#7c6af7')
  })

  it('treats a custom light palette by its --bg, not by a theme name', () => {
    paint({ ...LIGHT, '--bg': '#f4f1ea', '--b1': '#ebe6dc' })
    document.documentElement.setAttribute('data-theme', 'custom')
    const ink = personInk('#fb923c')
    expect(contrast(ink, '#f4f1ea')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(ink, '#ebe6dc')).toBeGreaterThanOrEqual(4.5)
  })

  it('asks again when the page changes, although the colour has not', () => {
    paint(LIGHT)
    const onWhite = personInk('#f5c842')
    /* a light page, and a duller one: the ink that read on white is not dark enough here */
    const dull = { '--bg': '#c9c9c9', '--panel': '#c4c4c4', '--card2': '#c0c0c0' }
    paint({ ...dull, '--b1': '#bcbcbc', '--b2': '#b8b8b8' })
    const onGrey = personInk('#f5c842')
    expect(contrast(onWhite, '#bcbcbc')).toBeLessThan(4.5)
    expect(contrast(onGrey, '#b8b8b8')).toBeGreaterThanOrEqual(4.5)
  })

  it('reads on every surface, washed or not, for a colour written any way the account allows', () => {
    paint(LIGHT)
    /* circuit_people_color_check: 3, 4, 6 or 8 digits. The letters take the colour, not the alpha */
    expect(personInk('#F5C842FF')).toBe(personInk('#f5c842'))
    expect(personInk('#fc4f')).toBe(personInk('#fc4'))
    for (const c of ['#f5c842', '#fc4', '#F5C842CC']) {
      const ink = personInk(c)
      const fill = c.length > 7 ? c.slice(0, 7) : c
      for (const ground of Object.values(LIGHT)) {
        expect(contrast(ink, ground), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(ink, over(fill, 0x22 / 255, ground)!)).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('gives back what it cannot read, and what reads already', () => {
    paint(LIGHT)
    expect(personInk('')).toBe('')
    expect(personInk('rebeccapurple')).toBe('rebeccapurple')
    expect(personInk('#0f172a')).toBe('#0f172a')
  })
})
