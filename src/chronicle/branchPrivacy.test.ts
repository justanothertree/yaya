import { describe, expect, it } from 'vitest'
import { TREE_HREF, treeAsked } from './treeLink'
import { dayAsked } from './dayLink'

/**
 * A branch's name is as private as the branch. These are the places a name could leak without any
 * reader being involved: the address bar, the browser's storage, the console, and the visit record.
 *
 * ⚠️ THE SOURCE IS ASKED, NOT A LIST OF FILES. Every module whose name says it belongs to the tree
 * (branch*, canopy, vitality, treeLink, Tree*) is read as text, so a new one is covered the day it
 * is written. A check that named its files would pass a file it had never heard of.
 */
const sources = import.meta.glob(
  [
    './branch*.{ts,tsx}',
    './canopy*.{ts,tsx}',
    './vitality*.{ts,tsx}',
    './treeLink.ts',
    './Tree*.{ts,tsx}',
    '../dev/branchPreview.ts',
  ],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
) as Record<string, string>

const code = Object.entries(sources).filter(([path]) => !/\.test\.tsx?$/.test(path))

/** comments and strings would trip the scan on its own explanation, so they are stripped first */
const bare = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ')
    .replace(/`(?:\\.|[^`\\])*`/g, '``')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")

describe('the scan is looking at something', () => {
  it('found the tree modules, and the scan can see a leak', () => {
    const names = code.map(([p]) => p)
    for (const want of [
      './branches.ts',
      './branchCloud.ts',
      './branchSuggest.ts',
      './canopy.ts',
      './vitality.ts',
      './treeLink.ts',
      '../dev/branchPreview.ts',
    ])
      expect(names).toContain(want)
    expect(
      bare("const x = 1 /* localStorage */ // location.hash\nlocalStorage.setItem('a', b)"),
    ).toMatch(/localStorage\.setItem/)
    expect(bare('// localStorage.setItem')).not.toMatch(/localStorage/)
  })
})

describe('no tree module writes a branch anywhere but the account', () => {
  const banned: [RegExp, string][] = [
    [/\blocation\s*\.\s*(hash|href|search|assign|replace)\b/, 'writes the address bar'],
    [/\bhistory\s*\.\s*(pushState|replaceState)\b/, 'writes history'],
    [/\b(localStorage|sessionStorage|indexedDB)\b/, 'keeps it in the browser'],
    [/\bdocument\s*\.\s*cookie\b/, 'keeps it in a cookie'],
    [/\brecordVisit\b|\buseVisits\b/, 'records a visit'],
    [/\bconsole\s*\.\s*(log|info|warn|error|debug)\b/, 'writes it to the console'],
    [/\bfetch\s*\(|\bXMLHttpRequest\b|\bsendBeacon\b/, 'sends it somewhere other than the RPCs'],
  ]
  for (const [path, src] of code)
    it(path, () => {
      const plain = bare(src)
      for (const [re, what] of banned) expect(plain, `${path} ${what}`).not.toMatch(re)
    })
})

describe('the tree’s one address', () => {
  it('names no branch', () => {
    expect(TREE_HREF).toBe('#chronicle?view=tree')
    expect([...new URLSearchParams(TREE_HREF.split('?')[1]).keys()]).toEqual(['view'])
  })

  it('opens the tree whatever else a link carries, and reads nothing else', () => {
    expect(treeAsked(TREE_HREF)).toBe(true)
    expect(treeAsked('#chronicle?view=tree&branch=Divorce')).toBe(true)
    expect(treeAsked('#chronicle')).toBe(false)
    expect(treeAsked('#chronicle?view=week')).toBe(false)
    expect(treeAsked('#paint?view=tree')).toBe(false)
    expect(treeAsked('')).toBe(false)
  })

  it('and the day link still reads its own address and not the tree’s', () => {
    expect(dayAsked(TREE_HREF)).toBeNull()
    expect(dayAsked('#chronicle?day=2026-12-21')).toBe('2026-12-21')
  })
})
