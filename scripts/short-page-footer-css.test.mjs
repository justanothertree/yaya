import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/* ⚠️ IN scripts/ AND .mjs FOR THE SAME REASON AS motion-sweep.test.mjs: it reads files with
   node:fs, and src's tsconfig has no node types. */

/**
 * The footer of a short page is at the bottom of the window, on every page.
 *
 * Vitest has no layout, so this holds the three things that make it true and one that a tidy-up
 * would break: the page is as tall as what is left under the nav, the footer goes to the end of it,
 * a call takes its dock's strip out of that height, and the footer is still a direct child of the
 * element the rules are written about.
 */
const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const app = readFileSync('src/App.tsx', 'utf8')

/** what one selector sets inside `@media screen`, by property */
const onScreen = (sel) => {
  const block = css.match(/@media screen \{([\s\S]*?)\n\}/)?.[1] ?? ''
  const at = block.split(/\n {2}(?=\S)/).find((r) => r.startsWith(`${sel} {`))
  return Object.fromEntries(
    [...(at ?? '').matchAll(/([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].replace(/\s+/g, ' ')]),
  )
}

describe('the end of a short page', () => {
  it('is the bottom of the window, whichever page it is', () => {
    expect(onScreen('[data-page]')).toEqual({
      'min-height': 'calc(100dvh - var(--nav-h, 60px))',
    })
    expect(onScreen('[data-page] > footer')).toEqual({ position: 'sticky', top: '100dvh' })
  })

  it('is above the dock in a call, or every short page would scroll by the height of it', () => {
    /* what the body keeps clear below the page, which has to come off the page again */
    const kept = css.match(/:root\[data-in-call='1'\] body \{\s*padding-bottom: calc\(([^;]+)\);/)
    expect(kept?.[1]).toBe('var(--dock-h) + var(--pin-gap)')
    expect(onScreen(":root[data-in-call='1'] [data-page]")).toEqual({
      'min-height': 'calc(100dvh - var(--nav-h, 60px) - var(--dock-h) - var(--pin-gap))',
    })
  })

  it('is written about the element App puts the footer in', () => {
    /* the root is indented four spaces, so its own children are the ones indented six */
    expect(app).toMatch(/\n {4}<div data-theme=\{[^}]*\} data-page=\{active\}>/)
    expect(app).toMatch(/\n {6}<footer\n/)
  })
})
