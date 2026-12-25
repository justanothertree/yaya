/**
 * Every height and width in the Lab's stylesheet that is a share of the window goes through
 * `--lab-vh`, the share of the window the two bars leave on a phone (lab.css, above the stage).
 *
 * A plain `vh` is the old mistake and it reads like no mistake at all: `min(62vh, 560px)` is a
 * sensible-looking stage, and on a 360×800 phone it is 62% of a window whose top 48 px and bottom
 * 66 px are covered by bars, so the end of a toy's controls sat under the bottom one. Nothing on a desktop
 * would ever show it, which is why it is asked of the text rather than left to a screenshot.
 */
import { describe, expect, it } from 'vitest'
import labCss from './lab.css?raw'
import siteCss from '../index.css?raw'

/** the stylesheet with its comments taken out, so a sentence about vh is not a vh */
const code = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

describe('the lab measures a phone between its bars', () => {
  it('every vh in lab.css goes through --lab-vh, apart from its own definition', () => {
    const bare = code(labCss)
      .split('\n')
      .filter((l) => !/--lab-vh\s*:/.test(l))
      .filter((l) => /(?<![\w.-])\d+(?:\.\d+)?vh\b/.test(l.replace(/var\(--lab-vh, 1vh\)/g, '')))
      .map((l) => l.trim())
    expect(bare).toEqual([])
  })

  it('and there are shares of the window to send through it, so the check above is not vacuous', () => {
    expect(code(labCss).match(/\* var\(--lab-vh, 1vh\)/g)?.length).toBeGreaterThan(0)
  })

  it('takes both bars off, at the small viewport, and the dock too in a call', () => {
    const css = code(labCss)
    expect(css).toMatch(
      /\.lab\s*\{\s*--lab-vh:\s*calc\(\(100svh - var\(--nav-h, 0px\) - var\(--bottom-guard, 0px\)\) \/ 100\);/,
    )
    expect(css).toMatch(/:root\[data-in-call='1'\] \.lab\s*\{\s*--lab-vh:[^}]*var\(--dock-h, 0px\)/)
  })

  /* the bottom bar is drawn below one width and the Lab's unit changes below one width: if the two
     drift, a tablet gets a stage measured against a bar it does not have, or the other way round */
  it('switches at the width the bottom bar appears at', () => {
    const lab = /@media \(max-width: ([\d.]+px)\)\s*\{\s*\.lab\s*\{\s*--lab-vh/.exec(code(labCss))
    expect(lab?.[1]).toBeTruthy()
    const bar = new RegExp(
      `@media \\(max-width: ${lab![1].replace('.', '\\.')}\\)\\s*\\{[^@]*?\\.mnav\\s*\\{\\s*position: fixed`,
    )
    expect(code(siteCss)).toMatch(bar)
  })
})
