import { describe, expect, it } from 'vitest'
import { branchTree, flatten, type BranchNode, type ChronicleBranch } from './branches'
import { ringAround } from './canopy'
import { findBranches, shutAbove, treeKey, typeAhead, visibleOrder } from './treeNav'
import { stressTree } from './treeStress.fixture'

/**
 * The list's keyboard and search, asked without a browser. The tree here is written out by hand so
 * every expectation can be read off its shape:
 *
 *   Family ─ Kids ─ School
 *          └ Café
 *   Health ─ Fitness
 *   Work
 */
const row = (
  id: string,
  parent: string | null,
  name: string,
  keywords: string[] = [],
  synonyms: string[] = [],
): ChronicleBranch => ({
  id,
  parent,
  name,
  description: '',
  keywords,
  synonyms,
  rootWords: [],
  private: true,
  hidden: true,
  sort: 0,
  colour: null,
  archived: false,
  filed: { activities: 0, goals: 0, routines: 0, notes: 0 },
})
const ROWS = [
  row('fam', null, 'Family', ['mum', 'schooling']),
  row('kids', 'fam', 'Kids', ['nap'], ['children']),
  row('school', 'kids', 'School', ['homework']),
  /* after Kids: siblings go by sort, then by name, and Café would otherwise come first */
  { ...row('cafe', 'fam', 'Café'), sort: 1 },
  row('health', null, 'Health', ['doctor']),
  row('fit', 'health', 'Fitness', ['gym', 'café run']),
  row('work', null, 'Work'),
]
const tree = branchTree(ROWS)
const nodes = flatten(tree)
const none = new Set<string>()
const ids = (list: readonly BranchNode[]) => list.map((n) => n.id)

describe('findBranches', () => {
  it('is no search until a word is typed', () => {
    for (const q of ['', '   ', '—', '!?']) expect(findBranches(nodes, q)).toBeNull()
  })

  it('finds a name from any part of a word, with accents and case not counting', () => {
    expect([...findBranches(nodes, 'ids')!.hits]).toEqual(['kids'])
    expect([...findBranches(nodes, 'CAFE')!.hits].sort()).toEqual(['cafe', 'fit'])
    expect([...findBranches(nodes, 'café')!.hits].sort()).toEqual(['cafe', 'fit'])
  })

  it('reads keywords and synonyms as well as the name, and needs every word typed', () => {
    expect([...findBranches(nodes, 'children')!.hits]).toEqual(['kids'])
    expect([...findBranches(nodes, 'gym')!.hits]).toEqual(['fit'])
    expect([...findBranches(nodes, 'gym run')!.hits]).toEqual(['fit'])
    expect([...findBranches(nodes, 'gym nap')!.hits]).toEqual([])
  })

  it('keeps the branches above a match, so the list keeps its shape, without counting them', () => {
    const f = findBranches(nodes, 'homework')!
    expect([...f.hits]).toEqual(['school'])
    expect([...f.shown].sort()).toEqual(['fam', 'kids', 'school'])
    expect(ids(visibleOrder(tree, none, f))).toEqual(['fam', 'kids', 'school'])
  })

  it('jumps to a branch named for the search before one that only has it as a word', () => {
    /*
     * ⚠️ THE KEYWORD MATCH COMES FIRST IN THE TREE HERE, ON PURPOSE: Family holds "schooling" and
     * comes before School. "cafe" alone could not tell the rule from tree order, because Café is
     * listed before Fitness anyway, and a jump that ignored names passed on it.
     */
    expect([...findBranches(nodes, 'school')!.hits]).toEqual(['fam', 'school'])
    expect(findBranches(nodes, 'school')!.first).toBe('school')
    expect(findBranches(nodes, 'cafe')!.first).toBe('cafe')
    /* a keyword match is still a place to jump when no name answers */
    expect(findBranches(nodes, 'doctor')!.first).toBe('health')
    expect(findBranches(nodes, 'nothing like it')!.first).toBeNull()
  })

  it('finds what a full tree holds, every match shown with its way up', () => {
    const S = flatten(branchTree(stressTree().rows))
    for (const q of ['family', 'kids', 'café', 'x']) {
      const f = findBranches(S, q)
      if (!f) continue
      const by = new Map(S.map((n) => [n.id, n]))
      for (const h of f.hits)
        for (let at = by.get(h); at; at = at.parent ? by.get(at.parent) : undefined)
          expect(f.shown.has(at.id)).toBe(true)
      for (const s of f.shown)
        expect(
          f.hits.has(s) ||
            [...f.hits].some((h) => {
              for (let at = by.get(h); at; at = at.parent ? by.get(at.parent) : undefined)
                if (at.id === s) return true
              return false
            }),
        ).toBe(true)
    }
  })
})

describe('visibleOrder', () => {
  it('is the tree from the top down, and a closed branch hides what is inside it only', () => {
    expect(ids(visibleOrder(tree, none, null))).toEqual([
      'fam',
      'kids',
      'school',
      'cafe',
      'health',
      'fit',
      'work',
    ])
    expect(ids(visibleOrder(tree, new Set(['fam']), null))).toEqual([
      'fam',
      'health',
      'fit',
      'work',
    ])
    expect(ids(visibleOrder(tree, new Set(['kids']), null))).toEqual([
      'fam',
      'kids',
      'cafe',
      'health',
      'fit',
      'work',
    ])
  })

  it('opens every closed branch while searching, or a match inside one could not be seen', () => {
    const f = findBranches(nodes, 'school')!
    expect(ids(visibleOrder(tree, new Set(['fam', 'kids']), f))).toEqual(['fam', 'kids', 'school'])
  })
})

describe('treeKey', () => {
  const order = visibleOrder(tree, none, null)
  const at = (id: string, key: string, shut = none, list = order, searching = false) =>
    treeKey(key, id, list, shut, searching)

  it('Up and Down walk the list as it is shown, and stop at the ends without scrolling the page', () => {
    expect(at('fam', 'ArrowDown')).toEqual({ focus: 'kids' })
    expect(at('school', 'ArrowDown')).toEqual({ focus: 'cafe' })
    expect(at('health', 'ArrowUp')).toEqual({ focus: 'cafe' })
    expect(at('work', 'ArrowDown')).toEqual({})
    expect(at('fam', 'ArrowUp')).toEqual({})
    const closed = new Set(['fam'])
    expect(at('fam', 'ArrowDown', closed, visibleOrder(tree, closed, null))).toEqual({
      focus: 'health',
    })
  })

  it('Home and End go to the ends', () => {
    expect(at('fit', 'Home')).toEqual({ focus: 'fam' })
    expect(at('kids', 'End')).toEqual({ focus: 'work' })
  })

  it('Right opens a closed branch, then steps into it; on a branch with nothing inside it, nothing', () => {
    const closed = new Set(['kids'])
    const list = visibleOrder(tree, closed, null)
    expect(at('kids', 'ArrowRight', closed, list)).toEqual({ open: 'kids' })
    expect(at('kids', 'ArrowRight')).toEqual({ focus: 'school' })
    expect(at('school', 'ArrowRight')).toEqual({})
    expect(at('work', 'ArrowRight')).toEqual({})
  })

  it('Left closes an open branch, then steps out to the one above; at the top, nothing', () => {
    expect(at('kids', 'ArrowLeft')).toEqual({ close: 'kids' })
    const closed = new Set(['kids'])
    expect(at('kids', 'ArrowLeft', closed, visibleOrder(tree, closed, null))).toEqual({
      focus: 'fam',
    })
    expect(at('school', 'ArrowLeft')).toEqual({ focus: 'kids' })
    expect(at('work', 'ArrowLeft')).toEqual({})
    const top = new Set(['fam'])
    expect(at('fam', 'ArrowLeft', top, visibleOrder(tree, top, null))).toEqual({})
  })

  it('Enter and Space open the branch in the inspector; any other key is left to the browser', () => {
    expect(at('cafe', 'Enter')).toEqual({ pick: 'cafe' })
    expect(at('cafe', ' ')).toEqual({ pick: 'cafe' })
    for (const key of ['a', 'Tab', 'Escape', 'PageDown']) expect(at('cafe', key)).toBeNull()
  })

  it('while searching, Right and Left move through what was found and never open or close', () => {
    const f = findBranches(nodes, 'school')!
    const list = visibleOrder(tree, none, f)
    expect(at('fam', 'ArrowRight', none, list, true)).toEqual({ focus: 'kids' })
    expect(at('kids', 'ArrowLeft', none, list, true)).toEqual({ focus: 'fam' })
    expect(at('school', 'ArrowRight', none, list, true)).toEqual({})
    expect(at('school', 'ArrowDown', none, list, true)).toEqual({})
  })

  it('from a branch no longer listed, an arrow lands on the first one listed', () => {
    expect(at('gone', 'ArrowDown')).toEqual({ focus: 'fam' })
    expect(at('gone', 'Enter')).toBeNull()
  })
})

describe('typeAhead', () => {
  const order = visibleOrder(tree, none, null)

  it('one letter steps to the next name starting with it, round to the top', () => {
    expect(typeAhead(order, 'fam', 'f')).toBe('fit')
    expect(typeAhead(order, 'fit', 'f')).toBe('fam')
    expect(typeAhead(order, 'work', 'k')).toBe('kids')
  })

  it('more letters stay on the branch while it still matches, with accents not counting', () => {
    expect(typeAhead(order, 'fit', 'fi')).toBe('fit')
    expect(typeAhead(order, 'fam', 'fi')).toBe('fit')
    expect(typeAhead(order, 'fam', 'caf')).toBe('cafe')
    expect(typeAhead(order, 'fam', 'CAFÉ')).toBe('cafe')
  })

  it('finds nothing for a name nobody has, or a space', () => {
    expect(typeAhead(order, 'fam', 'q')).toBeNull()
    expect(typeAhead(order, 'fam', ' ')).toBeNull()
  })
})

describe('shutAbove', () => {
  it('names the closed branches between the trunk and a branch, and nothing else', () => {
    expect(shutAbove(nodes, new Set(['fam', 'kids', 'health']), 'school').sort()).toEqual([
      'fam',
      'kids',
    ])
    expect(shutAbove(nodes, new Set(['school']), 'school')).toEqual([])
    expect(shutAbove(nodes, new Set(['fam']), null)).toEqual([])
  })

  it('stops on a tree that loops, rather than walking for ever', () => {
    const loop = [
      { ...nodes[0], id: 'a', parent: 'b' },
      { ...nodes[0], id: 'b', parent: 'a' },
    ] as BranchNode[]
    expect(shutAbove(loop, new Set(['a', 'b']), 'a').sort()).toEqual(['a', 'b'])
  })
})

describe('ringAround', () => {
  /**
   * Measured through a path that shares no arithmetic with it (CLAUDE.md §2): each corner's
   * distance from the limb's own line, by the cross product, and where it falls along it, by the
   * dot product, rather than the normal and offset the ring is built from.
   */
  const corners = (d: string) =>
    [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])

  it('stands the same distance off the wood on every side, whatever way the limb leans', () => {
    for (const l of [
      { x1: 400, y1: 600, x2: 400, y2: 300, width: 20 },
      { x1: 400, y1: 600, x2: 700, y2: 450, width: 12 },
      { x1: 100, y1: 100, x2: 40, y2: 260, width: 34 },
    ]) {
      const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1)
      const ux = (l.x2 - l.x1) / len
      const uy = (l.y2 - l.y1) / len
      const c = corners(ringAround(l))
      expect(c).toHaveLength(4)
      for (const [x, y] of c) {
        const across = Math.abs((x - l.x1) * uy - (y - l.y1) * ux)
        const along = (x - l.x1) * ux + (y - l.y1) * uy
        expect(across).toBeCloseTo(l.width / 2 + 10, 0)
        /* past each end by the same margin, so the ring closes round the tips too */
        expect(
          Math.min(Math.abs(along + l.width / 2 + 10), Math.abs(along - len - l.width / 2 - 10)),
        ).toBeLessThan(0.2)
      }
    }
  })
})
