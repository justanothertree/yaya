/**
 * Which side of the line a page's ground is on, asked of colours where the answer is not obvious.
 *
 * ⚠️ WHY THIS IS NOT LEFT TO THE THEMES. The three built-in grounds are near enough black and
 * white: #08080f, #0a0a12 and #ffffff. Any sum at all gets those right, with the channels in the
 * wrong order or weighed the same, so a test that only asks about the themes
 * (landing.contrast.test.tsx does that) is a fixture sitting on its defaults. A palette somebody
 * made can have any ground, and that is who this sum is for.
 *
 * The expectations are WCAG's own figures for each colour, not this file's arithmetic: a pure
 * green is 0.7152 of white's brightness, a pure red 0.2126 and a pure blue 0.0722, which is the
 * definition of relative luminance. The line is 0.45, the one src/theme/customTheme.ts draws
 * when it tells the browser which way round a palette is.
 */
import { describe, expect, it } from 'vitest'
import { isLight, padInk, SNAKE_ON_DARK, SNAKE_ON_LIGHT, snakePaint } from './toyInk'

describe('whether a ground is a light one', () => {
  it('calls white light and black dark, written long or short', () => {
    expect(isLight('#ffffff')).toBe(true)
    expect(isLight('#fff')).toBe(true)
    expect(isLight('#000000')).toBe(false)
    expect(isLight('#000')).toBe(false)
    expect(isLight('  #FFFFFF ')).toBe(true)
  })

  it('weighs green far above red, and red above blue, as an eye does', () => {
    /* 0.7152, 0.2126 and 0.0722 of white: only the green is over the line */
    expect(isLight('#00ff00')).toBe(true)
    expect(isLight('#ff0000')).toBe(false)
    expect(isLight('#0000ff')).toBe(false)
    /* red and blue together are 0.2848, and with green instead of either they are over it */
    expect(isLight('#ff00ff')).toBe(false)
    expect(isLight('#ffff00')).toBe(true)
    expect(isLight('#00ffff')).toBe(true)
  })

  it('draws the line at 0.45, where the palette maker draws it', () => {
    /* a grey of 180 in each channel is 0.456 of white, and one of 178 is 0.445 */
    expect(isLight('#b4b4b4')).toBe(true)
    expect(isLight('#b2b2b2')).toBe(false)
    /* a mid grey looks half way and is nowhere near: 128 is 0.216 */
    expect(isLight('#808080')).toBe(false)
  })

  it('takes anything it cannot read for a dark page, which is the page the toys were drawn for', () => {
    for (const unread of ['', 'white', 'rgb(255, 255, 255)', '#ffff', '#gggggg', 'var(--bg)'])
      expect(isLight(unread), unread).toBe(false)
    /* eight letters is a colour with a see-through part, and its first six are not the answer */
    expect(isLight('#ffffff00')).toBe(false)
  })
})

describe('the two sets of paint', () => {
  it('are handed out by the side asked for', () => {
    expect(snakePaint(true)).toBe(SNAKE_ON_LIGHT)
    expect(snakePaint(false)).toBe(SNAKE_ON_DARK)
  })

  it('ink the pad in the hue it is given, on either side', () => {
    for (const hue of [0, 47, 359]) {
      expect(padInk(hue, true)).toMatch(new RegExp(`^hsl\\(${hue} \\d+% \\d+%\\)$`))
      expect(padInk(hue, false)).toMatch(new RegExp(`^hsl\\(${hue} \\d+% \\d+%\\)$`))
    }
    /* the dark page's is the ink the pad always had */
    expect(padInk(47, false)).toBe('hsl(47 85% 62%)')
  })
})
