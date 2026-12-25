// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ControlsHint } from './ControlsHint'
import gameCss from './game.css?raw'

/**
 * The chip that says the game has the keyboard says so only while it does.
 *
 * ⚠️ THE TEXT WAS ALWAYS IN THE PAGE (measured 24 Dec 2026, board not focused, `data-captured`
 * absent). Only its opacity changed, so a screen reader browsing the page, or anything else that
 * reads rather than looks, was told the controls were active when they were not — and a live
 * region whose text never changes never announces anything.
 */
const WORDS = 'Game controls active — Esc to release'
afterEach(cleanup)

const chip = (c: HTMLElement) => c.querySelector('.snake-hint') as HTMLElement

describe('ControlsHint', () => {
  it('has no words in it while the board does not hold the keys', () => {
    const { container } = render(<ControlsHint captured={false} show={false} />)
    expect(chip(container)).not.toBe(null)
    expect(container.textContent).toBe('')
    /* nothing at all, not an empty string: `.snake-hint:empty` has to match */
    expect(chip(container).childNodes.length).toBe(0)
  })

  it('says it while the board holds them', () => {
    const { container } = render(<ControlsHint captured show={false} />)
    expect(chip(container).textContent).toBe(WORDS)
  })

  it('is one polite region the whole time, so the words arriving are announced', () => {
    const { container, rerender } = render(<ControlsHint captured={false} show={false} />)
    const before = chip(container)
    expect(before.getAttribute('aria-live')).toBe('polite')

    rerender(<ControlsHint captured show={false} />)
    expect(chip(container)).toBe(before)
    expect(before.textContent).toBe(WORDS)

    rerender(<ControlsHint captured={false} show={false} />)
    expect(chip(container)).toBe(before)
    expect(before.textContent).toBe('')
  })

  it('is drawn for its two seconds only while it has words to draw', () => {
    const { container, rerender } = render(<ControlsHint captured show />)
    expect(chip(container).hasAttribute('data-show')).toBe(true)

    /* the look runs out, the keys are still held: the words stay for a screen reader */
    rerender(<ControlsHint captured show={false} />)
    expect(chip(container).hasAttribute('data-show')).toBe(false)
    expect(chip(container).textContent).toBe(WORDS)

    /* Esc inside the two seconds: no empty chip left on the board */
    rerender(<ControlsHint captured={false} show />)
    expect(chip(container).hasAttribute('data-show')).toBe(false)
    expect(chip(container).textContent).toBe('')
  })
})

describe('the chip’s rules in game.css', () => {
  const css = gameCss.replace(/\/\*[\s\S]*?\*\//g, '')
  /** the body of every rule whose selector is exactly `sel` */
  const rulesFor = (sel: string) => {
    const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return [...css.matchAll(new RegExp(`(?:^|[}{;\\n])\\s*${esc}\\s*\\{([^}]*)\\}`, 'g'))].map(
      (m) => m[1],
    )
  }

  it('is invisible unless shown', () => {
    expect(rulesFor('.snake-hint').some((b) => /opacity:\s*0\s*;/.test(b))).toBe(true)
    expect(rulesFor('.snake-hint[data-show]').some((b) => /opacity:\s*1\s*;/.test(b))).toBe(true)
  })

  it('goes at once when it empties, rather than fading out as an empty pill', () => {
    expect(rulesFor('.snake-hint:empty').some((b) => /transition:\s*none\s*;/.test(b))).toBe(true)
  })
})
