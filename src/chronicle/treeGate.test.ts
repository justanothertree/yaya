import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The tree is offered to everybody (OPEN-DECISIONS §72b, Evan, 30 Dec 2026). This is the half of
 * that a unit can ask: that the switch is on, that the room obeys it, and that the tree is fetched
 * when it is opened and not before. The other half, that a production build holds the tree in
 * files of its own, is a grep of `dist/` (the release checklist, "The deploy check").
 *
 * ⚠️ THE SHAPE OF THAT FETCH IS ALSO THE WAY BACK. Until 24 Dec 2026 the room imported the tree
 * outright and hid it behind the gate. A bundler folds the page out of that and keeps what it
 * cannot prove does nothing: TreeCanopy's `memo(...)` at module scope, and `tree.css`, an import
 * made for its effect. So "off" still shipped the picture and all of tree.css to everybody. The
 * last case here keeps the tree behind an import that is itself inside the gate, which is the only
 * form that leaves nothing behind when it is off and makes nobody wait for it when it is on.
 */

/** every source file the site is built from, as text */
const SOURCES = import.meta.glob(
  ['../**/*.{ts,tsx}', '!../**/*.test.*', '!../**/*.fixture.*', '!../**/*.oracle.*'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

/** the modules nothing but the tree uses: its page, its picture, its words and its calls */
const TREE_ONLY = [
  'TreeOfLife',
  'TreeCanopy',
  'TreeBranches',
  'TreeComposer',
  'TreeInspector',
  'TreeTerms',
  'TreeTriage',
  'canopy',
  'canopyArt',
  'treeNav',
  'treeWords',
  'branchCloud',
  'branchSuggest',
  'vitality',
  'tree.css',
]
const nameOf = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.(ts|tsx)$/, '')
const uncommented = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1')
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

/* and every other module here named for it, so one added later is covered without being listed: a
   list kept by hand is the kind that goes stale. treeLink is the gate itself. */
for (const path of Object.keys(SOURCES))
  if (
    /^\.\/[Tt]ree[A-Z]/.test(path) &&
    nameOf(path) !== 'treeLink' &&
    !TREE_ONLY.includes(nameOf(path))
  )
    TREE_ONLY.push(nameOf(path))
TREE_ONLY.push('treePanel.css')

describe('the tree’s gate', () => {
  it('covers the modules named for the tree that nobody listed', () => {
    expect(TREE_ONLY).toEqual(expect.arrayContaining(['TreeLeaves', 'treeFiled', 'treePanel.css']))
    expect(TREE_ONLY).not.toContain('treeLink')
  })

  it('is open in a production build', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('PROD', true)
    vi.resetModules()
    expect((await import('./treeLink')).TREE_OPEN).toBe(true)
  })

  it('is open in the development build', async () => {
    vi.stubEnv('DEV', true)
    vi.resetModules()
    expect((await import('./treeLink')).TREE_OPEN).toBe(true)
  })

  it('the room filters the Tree half by it, and asks it before reading the address', async () => {
    const room = (await import('../sections/Chronicle.tsx?raw')).default as string
    expect(room).toMatch(
      /const SHOWN = TREE_OPEN \? HALVES : HALVES\.filter\(\(\[id\]\) => id !== 'tree'\)/,
    )
    expect(room).toMatch(/TREE_OPEN && treeAsked\(window\.location\.hash\)/)
    expect(room).toMatch(/\{SHOWN\.map\(/)
  })

  it('the room fetches the tree from inside the gate, and nothing else reaches a tree module', () => {
    const outright: string[] = []
    const fetched: string[] = []
    let inside = 0
    for (const [path, text] of Object.entries(SOURCES)) {
      const code = uncommented(text)
      /* `import ... from 'x'`, `import 'x'` and `export ... from 'x'`; a type-only import is erased */
      for (const m of code.matchAll(
        /(?:^|\n)\s*(?:import|export)\s(?!type\b)[^;'"]*?['"]([^'"]+)['"]/g,
      )) {
        if (!TREE_ONLY.includes(nameOf(m[1]))) continue
        if (TREE_ONLY.includes(nameOf(path))) inside++
        else outright.push(`${path} imports ${m[1]}`)
      }
      for (const m of code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g))
        if (TREE_ONLY.includes(nameOf(m[1]))) fetched.push(`${path} fetches ${m[1]}`)
    }
    /* the sweep read the site and saw the tree's own modules importing one another */
    expect(Object.keys(SOURCES).length).toBeGreaterThan(300)
    expect(inside).toBeGreaterThan(20)
    expect(outright).toEqual([])
    expect(fetched).toEqual(['../sections/Chronicle.tsx fetches ../chronicle/TreeOfLife'])

    /* and that one fetch waits for the half to be opened, from inside the gate's own true branch,
       so with the gate shut a build has no path to it */
    const room = uncommented(SOURCES['../sections/Chronicle.tsx'])
    expect(room).toMatch(
      /const TreeOfLife = TREE_OPEN\s*\?\s*lazy\(\(\) => import\('\.\.\/chronicle\/TreeOfLife'\)[\s\S]{0,80}?\)\s*:\s*null\n/,
    )
    expect(room).toMatch(/\{TreeOfLife && half === 'tree' && \(/)
    expect(room.match(/<TreeOfLife\b/g)).toHaveLength(1)
  })
})
