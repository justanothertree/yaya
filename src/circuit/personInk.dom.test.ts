// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { contrastRatio, personInk } from './personInk'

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
    expect(contrastRatio(ink, '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(ink, '#eef1f6')).toBeGreaterThanOrEqual(4.5)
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
    expect(contrastRatio(ink, '#f4f1ea')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(ink, '#ebe6dc')).toBeGreaterThanOrEqual(4.5)
  })
})
