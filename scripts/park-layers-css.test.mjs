import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/* ⚠️ IN scripts/ AND .mjs FOR THE SAME REASON AS motion-sweep.test.mjs: it reads files with
   node:fs, and src's tsconfig has no node types. */

/**
 * A creature in the park is never drawn over the site around it.
 *
 * Its layer is how far down the field it stands, which is thousands; the top bar's is a hundred.
 * They are only the same scale if the field lets its layers out.
 */
const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const depth = readFileSync('src/park/walk.ts', 'utf8').match(/depthOf = .*\* (\d+)\)/)?.[1]
const rule = (sel) => css.match(new RegExp(`(?:^|\\n)\\${sel} \\{([^}]*)\\}`))?.[1] ?? ''

describe('the layers of the park', () => {
  it('would cover the top bar if they were let out', () => {
    expect(Number(depth)).toBeGreaterThan(Number(rule('.nav').match(/z-index: (\d+)/)?.[1]))
  })

  it('stay inside the field', () => {
    expect(rule('.park-field')).toMatch(/isolation: isolate/)
  })
})
