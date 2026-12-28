/**
 * Every toy in the Lab's stylesheet that is sized by the window goes through `--lab-vh`, the share
 * of the window the two bars leave on a phone (lab.css, above the stage).
 *
 * A plain `vh` is the old mistake and it reads like no mistake at all: `min(62vh, 560px)` is a
 * sensible-looking stage, and on a 360×800 phone it is 62% of a window whose top 48 px and bottom
 * 66 px are covered by bars, so the end of a toy's controls sat under the bottom one. Nothing on a
 * desktop would ever show it, which is why it is asked of the text rather than left to a
 * screenshot. `svh`, `dvh`, `vmin` and the rest are the same mistake.
 */
import { describe, expect, it } from 'vitest'
import labCss from './lab.css?raw'
import siteCss from '../index.css?raw'

/** the stylesheet with its comments taken out, so a sentence about vh is not a vh */
const code = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

describe('the lab measures a phone between its bars', () => {
  it('sizes nothing else in lab.css by the window, but for two that are not stages', () => {
    const bare = code(labCss)
      .split('\n')
      .filter((l) => !/^\s*--lab-vh\s*:/.test(l))
      .filter((l) =>
        /(?:^|[^\w-])[\d.]+[dsl]?v(?:h|b|min|max)\b/i.test(l.replace(/var\(--lab-vh, 1vh\)/g, '')),
      )
      .map((l) => l.trim())
    expect(bare).toEqual([
      '@supports (height: 1svh) {',
      // Echo's four pads, which leave 380 px of the window for everything round them
      'width: max(240px, min(100%, 400px, calc(100dvh - 380px)));',
      // the call's chat, open under a toy
      'max-height: max(40dvh, 240px);',
    ])
  })

  it('and there are shares of the window to send through it, so the check above is not vacuous', () => {
    expect(code(labCss).match(/\* var\(--lab-vh, 1vh\)/g)?.length).toBeGreaterThan(20)
  })

  /* ⚠️ A NUMBER ON PURPOSE. Some toys start again when their stage changes size (Life gets a new
     board), so a size may hang on nothing that moves while somebody is playing: the call dock did,
     and a friend pressing Share wiped the drawing */
  it('takes the two bars off as a number, not as the heights the site publishes', () => {
    const units = [...code(labCss).matchAll(/--lab-vh\s*:\s*([^;]+);/g)].map((m) => m[1])
    expect(units).toEqual(['1vh', 'calc((100svh - 114px) / 100)'])
  })
  /** a size that reads a bar, the call dock, the keyboard or the gap above them */
  const MOVES =
    /(?:^|[;{\s])(?:(?:min|max)-)?(?:width|height|(?:inline|block)-size)\s*:[^;}]*--(?:dock-h|nav-h|mnav-h|bottom-guard|kb|pin-gap)\b[^;}]*/g
  it('and no size in lab.css reads one, so nothing that moves in a call resizes a stage', () => {
    expect(code(labCss).match(MOVES)).toBeNull()
    for (const said of [
      '.lab-stage { height: min(62 * var(--lab-vh, 1vh) - var(--dock-h, 0px), 560px); }',
      ":root[data-in-call='1'] .lab-stage {\n  max-height: calc(100% - var(--dock-h, 0px));\n}",
    ])
      expect(said.match(MOVES), said).toHaveLength(1)
  })

  /* the 240px .lab-stage has as its min-height. These five take their height from their
     width, so a short window shrank them until a green was 56 px across */
  it.each([
    ['pt', 2 / 3],
    ['ld', 4 / 3],
    ['dt', 1],
    ['bw', 3 / 4],
    ['kp', 1 / 1.4],
  ])('gives .%s-wrap the floor .lab-stage has', (name, shape) => {
    const width = new RegExp(`\\.${name}-wrap \\{[^}]*width: min\\(100%, \\d+px, max\\((\\d+)px,`)
    expect(Number(width.exec(code(labCss))?.[1]) / shape).toBeCloseTo(240, -0.5)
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
