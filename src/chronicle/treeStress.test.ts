import { describe, expect, it, vi } from 'vitest'
import { toBranches } from './branchCloud'
import { branchMatcher, suggestBranches } from './branchSuggest'
import {
  BRANCH_LIMIT,
  ancestors,
  branchTree,
  descendants,
  depthOf,
  fileTargets,
  flatten,
  heightOf,
  hiddenHere,
  moveTargets,
  shutHere,
  whyNotMove,
  type ChronicleBranch,
} from './branches'
import { CANOPY, canopy } from './canopy'
import { CANOPY_LEAVES, leavesOn } from './canopyArt'
import {
  ancestorsRef,
  depthOfRef,
  descendantsRef,
  heightOfRef,
  hiddenHereRef,
  moveTargetsRef,
  shutHereRef,
  suggestBranchesRef,
  vitalityByBranchRef,
  whyNotMoveRef,
} from './treeStress.oracle'
import { seeded, stressTree, type StressTree } from './treeStress.fixture'
import { vitalityByBranch, type Mark } from './vitality'

/**
 * The Tree of Life at its ceilings: 100 branches nested 4 deep, every word list full, 1,250 things
 * filed and 2,000 waiting in the Root Bed (treeStress.fixture.ts).
 *
 * Three kinds of question, and each one is asked of the WHOLE tree rather than a sample:
 *
 *   the fixture is what it says          every number in its header is read back here
 *   faster is not different              the sped-up walks, matcher and seasons give the answers
 *                                        the earlier code gave (treeStress.oracle.ts), on the full
 *                                        tree and on hundreds of malformed ones
 *   privacy holds at scale               nothing put away or hidden is offered, suggested or shown
 *                                        as open, whatever arrives
 *
 * The room's half (the canopy, the list, the Root Bed, and that nothing is written anywhere while
 * a hundred branches are looked at) is TreeOfLife.stress.test.tsx.
 */

const S = stressTree()

const marksOf = (s: StressTree): Mark[] => {
  const where = new Map(s.filings.map((f) => [`${f.kind}:${f.id}`, f.branch]))
  const out: Mark[] = []
  for (const e of s.entries) {
    const b = where.get(`activity:${e.activity}`)
    if (b) out.push({ branch: b, day: e.start.slice(0, 10) })
  }
  for (const n of s.notes) {
    const b = where.get(`note:${n.id}`)
    if (b) out.push({ branch: b, day: n.on })
  }
  return out
}

/**
 * A tree nobody should be able to make, and the reader must survive anyway: parents that loop,
 * point at themselves or at nothing, a repeated id, a parent left undefined, names that differ only
 * in case and spaces. Small enough that every pair of branches can be asked about.
 */
function malformed(seed: number): ChronicleBranch[] {
  const rnd = seeded(seed)
  const n = 3 + Math.floor(rnd() * 14)
  const ids = Array.from({ length: n }, (_, i) => `b${i}`)
  const names = ['Work', 'work ', 'Family', 'Kids', 'kids', 'Gym', 'Garden', 'Café']
  return Array.from({ length: n + (rnd() < 0.2 ? 1 : 0) }, (_, i) => {
    const id = i < n ? ids[i] : ids[Math.floor(rnd() * n)]
    const roll = rnd()
    const parent =
      roll < 0.25
        ? null
        : roll < 0.3
          ? id
          : roll < 0.35
            ? 'missing'
            : roll < 0.38
              ? (undefined as unknown as null)
              : ids[Math.floor(rnd() * n)]
    return {
      id,
      parent,
      name: names[Math.floor(rnd() * names.length)],
      description: '',
      keywords: ['gym', 'family dinner', 'café'].slice(0, Math.floor(rnd() * 4)),
      synonyms: ['workout', 'kids'].slice(0, Math.floor(rnd() * 3)),
      rootWords: ['gard', 'run', 'ki'].slice(0, Math.floor(rnd() * 4)),
      private: rnd() < 0.5,
      hidden: true,
      sort: Math.floor(rnd() * 3),
      colour: null,
      archived: rnd() < 0.25,
      filed: { activities: 0, goals: 0, routines: 0, notes: 0 },
    }
  })
}

describe('the stress tree is the tree its header promises', () => {
  const tree = branchTree(S.rows)
  const nodes = flatten(tree)

  it('100 branches, nested 6, 18, 36 and 40 at the four depths, every one placed once', () => {
    expect(S.rows).toHaveLength(BRANCH_LIMIT.perMember)
    expect(nodes).toHaveLength(BRANCH_LIMIT.perMember)
    expect(new Set(nodes.map((n) => n.id)).size).toBe(BRANCH_LIMIT.perMember)
    expect([1, 2, 3, 4].map((d) => nodes.filter((n) => n.depth === d).length)).toEqual([
      6, 18, 36, 40,
    ])
    expect(Math.max(...nodes.map((n) => n.depth))).toBe(BRANCH_LIMIT.depth)
  })

  it('archived branches among them, one on the trunk, so a whole limb is put away', () => {
    const archived = S.rows.filter((r) => r.archived)
    expect(archived.length).toBe(8)
    expect(archived.some((r) => r.parent == null)).toBe(true)
    /* the trunk one shuts everything below it */
    const shut = nodes.filter((n) => n.shut)
    expect(shut.length).toBeGreaterThan(archived.length)
  })

  it('every word list is full, and the longest words and names sit on the ceilings', () => {
    for (const r of S.rows) {
      expect(r.keywords).toHaveLength(BRANCH_LIMIT.terms)
      expect(r.synonyms).toHaveLength(BRANCH_LIMIT.terms)
      expect(r.rootWords).toHaveLength(BRANCH_LIMIT.terms)
      for (const t of [...r.keywords, ...r.synonyms, ...r.rootWords])
        expect([...t].length).toBeLessThanOrEqual(BRANCH_LIMIT.term)
      expect([...r.name].length).toBeLessThanOrEqual(BRANCH_LIMIT.name)
      expect(r.description.length).toBe(BRANCH_LIMIT.description)
      expect(r.colour).toMatch(/^#[0-9]{6}$/)
    }
    const all = S.rows.flatMap((r) => [...r.keywords, ...r.synonyms])
    expect(Math.max(...all.map((t) => [...t].length))).toBe(BRANCH_LIMIT.term)
    expect(Math.max(...S.rows.map((r) => [...r.name].length))).toBe(BRANCH_LIMIT.name)
    expect(all.some((t) => t.includes(' '))).toBe(true)
    expect(all.some((t) => /[çé]/.test(t))).toBe(true)
  })

  it('privacy is mixed the way the server allows: under a private branch, private', () => {
    const by = new Map(S.rows.map((r) => [r.id, r]))
    expect(S.rows.some((r) => !r.private)).toBe(true)
    expect(S.rows.some((r) => r.private)).toBe(true)
    for (const r of S.rows) if (r.parent && by.get(r.parent)!.private) expect(r.private).toBe(true)
    expect(new Set(S.rows.map((r) => r.sort)).size).toBeGreaterThan(1)
  })

  it('1,250 things filed across all four kinds, archived branches included; 2,000 in the Root Bed', () => {
    expect(S.filings).toHaveLength(1250)
    const kinds = new Map<string, number>()
    for (const f of S.filings) kinds.set(f.kind, (kinds.get(f.kind) ?? 0) + 1)
    expect(Object.fromEntries(kinds)).toEqual({ activity: 350, goal: 350, routine: 150, note: 400 })
    const shut = new Set(nodes.filter((n) => n.shut).map((n) => n.id))
    expect(S.filings.some((f) => shut.has(f.branch!))).toBe(true)
    const filed = new Set(S.filings.map((f) => `${f.kind}:${f.id}`))
    expect(S.things.filter((t) => !filed.has(`${t.kind}:${t.id}`))).toHaveLength(2000)
    /* each branch's own count is what is filed in it */
    for (const r of S.rows)
      expect(r.filed.activities + r.filed.goals + r.filed.routines + r.filed.notes).toBe(
        S.filings.filter((f) => f.branch === r.id).length,
      )
    expect(S.entries).toHaveLength(1500)
  })

  it('is the same tree every time', () => {
    expect(stressTree()).toEqual(S)
    expect(stressTree(1).rows.map((r) => r.private)).not.toEqual(S.rows.map((r) => r.private))
  })
})

describe('faster is not different: the walks', () => {
  /** every question the walks answer, about every branch and every place, against the oracle */
  const sweep = (rows: ChronicleBranch[]) => {
    const ids = [...new Set(rows.map((r) => r.id)), 'missing']
    const places = [null, ...ids]
    for (const id of ids) {
      expect(ancestors(rows, id)).toEqual(ancestorsRef(rows, id))
      expect(descendants(rows, id)).toEqual(descendantsRef(rows, id))
      expect(depthOf(rows, id)).toBe(depthOfRef(rows, id))
      expect(heightOf(rows, id)).toBe(heightOfRef(rows, id))
      expect(shutHere(rows, id)).toBe(shutHereRef(rows, id))
      expect(hiddenHere(rows, id)).toBe(hiddenHereRef(rows, id))
      expect(moveTargets(rows, id)).toEqual(moveTargetsRef(rows, id))
      for (const to of places) expect(whyNotMove(rows, id, to)).toBe(whyNotMoveRef(rows, id, to))
    }
    expect(shutHere(rows, null)).toBe(shutHereRef(rows, null))
    expect(hiddenHere(rows, null)).toBe(hiddenHereRef(rows, null))
  }

  it('on the full tree: every branch, every place it could go', () => sweep(S.rows))

  it('on 300 malformed trees: loops, self-parents, missing parents, a repeated id', () => {
    let loops = 0
    let repeats = 0
    for (let seed = 1; seed <= 300; seed++) {
      const rows = malformed(seed)
      if (rows.some((r) => r.parent === r.id)) loops++
      if (new Set(rows.map((r) => r.id)).size < rows.length) repeats++
      sweep(rows)
    }
    /* the sweep reached the shapes it is for, rather than 300 tidy trees */
    expect(loops).toBeGreaterThan(20)
    expect(repeats).toBeGreaterThan(20)
  })
})

describe('faster is not different: suggestions and seasons', () => {
  /**
   * every branch's own words, and every 26th thing (all four kinds): the oracle reads the whole tree
   * for each question (6ms on this one), so all 3,250 things would be twenty seconds proving the
   * same thing 3,250 times. The privacy sweep below asks the fast matcher about every one of them.
   */
  const texts = [
    ...S.things.filter((_, i) => i % 26 === 0).map((t) => t.text),
    ...S.rows.map((r) => `${r.name} ${r.keywords[0]} ${r.synonyms[7]} ${r.rootWords[3]}x`),
    '',
    '   ',
    '!!!',
    'CAFÉ Run, café-run; Family dinner?',
    'gymnastics gardening kidsclub',
  ]

  it('every thing on the tree, asked with and without a branch it is already in', () => {
    const match = branchMatcher(S.rows)
    const rnd = seeded(7)
    let suggested = 0
    for (const t of texts) {
      const current = rnd() < 0.5 ? null : S.rows[Math.floor(rnd() * S.rows.length)].id
      const want = suggestBranchesRef(t, S.rows, current)
      expect(match(t, current)).toEqual(want)
      if (want.length) suggested++
    }
    /* most texts are about something, so the comparison is about answers and not about empties */
    expect(suggested).toBeGreaterThan(texts.length / 2)
    /* the one-call form is the same matcher */
    expect(suggestBranches(texts[0], S.rows)).toEqual(suggestBranchesRef(texts[0], S.rows))
  })

  it('on 300 malformed trees', () => {
    const asks = ['gym', 'family dinner at the café', 'gardening with kids', 'work work', 'Kids']
    for (let seed = 1; seed <= 300; seed++) {
      const rows = malformed(seed)
      const match = branchMatcher(rows)
      for (const t of asks)
        for (const current of [null, rows[0].id])
          expect(match(t, current)).toEqual(suggestBranchesRef(t, rows, current))
    }
  })

  it('the seasons of every branch, from 60 days of sittings and 400 of notes', () => {
    const marks = marksOf(S)
    expect(marks.length).toBeGreaterThan(1000)
    expect(vitalityByBranch(S.rows, marks, S.today)).toEqual(
      vitalityByBranchRef(S.rows, marks, S.today),
    )
  })

  it('and from marks a wrong clock or a stale row could send: the future, nowhere, a loop', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rows = malformed(seed)
      const rnd = seeded(seed)
      const marks: Mark[] = Array.from({ length: 40 }, () => ({
        branch: rnd() < 0.1 ? 'missing' : rows[Math.floor(rnd() * rows.length)].id,
        day: `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`,
      }))
      expect(vitalityByBranch(rows, marks, '2026-06-15')).toEqual(
        vitalityByBranchRef(rows, marks, '2026-06-15'),
      )
    }
  })
})

describe('the speed is real (measured against the oracle, back to back)', () => {
  /**
   * ⚠️ A RATIO, NEVER A NUMBER OF MILLISECONDS. A budget in ms is a claim about the machine, and a
   * busy one fails it for no reason; both versions run interleaved on the same machine, so load
   * slows both and the ratio stands. Each side is timed as a batch long enough to be above the
   * clock's noise (a single move list is a tenth of a millisecond, and timing one of those failed a
   * 20x bar for no reason). Measured on 22 Dec 2026 over three runs: the seasons 6.6 to 10.6 times
   * quicker, the move lists 14 to 19. The bars are about a third of the slowest of those, and a
   * return to reading the tree on every question is about 1, so only that fails them. Suggestions
   * are counted rather than timed (the first test here), because they can be.
   */
  const median = (f: () => unknown, n = 5) => {
    const t: number[] = []
    for (let i = 0; i < n; i++) {
      const a = performance.now()
      f()
      t.push(performance.now() - a)
    }
    return t.sort((a, b) => a - b)[n >> 1]
  }
  const ratio = (slow: () => unknown, fast: () => unknown) => {
    slow()
    fast()
    return median(slow) / Math.max(median(fast), 0.01)
  }
  const filed = new Set(S.filings.map((f) => `${f.kind}:${f.id}`))
  const page = S.things.filter((t) => !filed.has(`${t.kind}:${t.id}`)).slice(0, 20)

  it('a held matcher reads each question once and the tree never again (counted, not timed)', () => {
    /**
     * Reading a word is `normalize` (branchSuggest's `words`), so this counts reads exactly. The
     * earlier code read the tree's words again for every question, a name and 60 list words for each
     * branch that can be suggested, over 4,000 on this tree; a held matcher reads the twenty texts.
     */
    const match = branchMatcher(S.rows)
    const reads = vi.spyOn(String.prototype, 'normalize')
    try {
      page.forEach((l) => match(l.text))
      expect(reads).toHaveBeenCalledTimes(page.length)
      reads.mockClear()
      suggestBranchesRef(page[0].text, S.rows)
      /* a name and three lists of 20 for every branch that can be suggested, read again */
      expect(reads.mock.calls.length).toBeGreaterThanOrEqual(61 * fileTargets(S.rows).length)
    } finally {
      reads.mockRestore()
    }
  })

  it('the seasons: at least twice as quick', () => {
    const marks = marksOf(S)
    expect(
      ratio(
        () => vitalityByBranchRef(S.rows, marks, S.today),
        () => vitalityByBranch(S.rows, marks, S.today),
      ),
    ).toBeGreaterThan(2)
  })

  it('where each of the 100 branches can move: at least 4 times quicker', () => {
    expect(
      ratio(
        () => S.rows.forEach((r) => moveTargetsRef(S.rows, r.id)),
        () => S.rows.forEach((r) => moveTargets(S.rows, r.id)),
      ),
    ).toBeGreaterThan(4)
  })
})

/** a row as a reply that left some fields out would carry it */
const without = (r: ChronicleBranch, ...keys: string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)))

describe('privacy holds at the ceiling', () => {
  const nodes = flatten(branchTree(S.rows))
  const shut = new Set(nodes.filter((n) => n.shut).map((n) => n.id))

  it('nothing put away is ever suggested, for any of the 3,250 things', () => {
    const match = branchMatcher(S.rows)
    const named = new Set(S.things.flatMap((t) => match(t.text).map((s) => s.branch)))
    /* the sweep reached most of the tree, so "none put away" is about something */
    expect(named.size).toBeGreaterThan(50)
    expect([...named].filter((id) => shut.has(id))).toEqual([])
  })

  it('nothing put away is offered to file into or move under', () => {
    expect(fileTargets(S.rows).some((n) => shut.has(n.id))).toBe(false)
    for (const r of S.rows)
      for (const to of moveTargets(S.rows, r.id)) if (to) expect(shut.has(to)).toBe(false)
  })

  it('a reply without `hidden` reads hidden for every branch at or below a private one, archived or not', () => {
    /**
     * ⚠️ ONLY THE TOPMOST PRIVATE BRANCH ON EACH WAY UP SAYS PRIVATE HERE, ON PURPOSE. In a tree the
     * server made, everything under a private branch is private already, so a reader that looked
     * only at a branch's own flag would pass on it: that fixture holds still the very thing this
     * asks about (CLAUDE.md §2), and did, until it was made to fail once. A reply caught between a
     * close and its cascade, or a stale one, can say open below private; it must still read hidden.
     */
    const own = new Map(S.rows.map((r) => [r.id, r]))
    const topmost = S.rows.map((r) => ({
      ...r,
      private: r.private && !(r.parent && own.get(r.parent)!.private),
    }))
    const read = toBranches(topmost.map((r) => without(r, 'hidden')))!
    const by = new Map(topmost.map((r) => [r.id, r]))
    const below = (id: string): boolean => {
      for (let at: string | null = id; at; at = by.get(at)!.parent)
        if (by.get(at)!.private) return true
      return false
    }
    let openUnderPrivate = 0
    let archivedUnderPrivate = 0
    for (const r of read) {
      expect(r.hidden, r.name).toBe(below(r.id))
      if (!r.private && r.hidden) openUnderPrivate++
      if (r.archived && r.hidden) archivedUnderPrivate++
    }
    expect(openUnderPrivate).toBeGreaterThan(30)
    expect(archivedUnderPrivate).toBeGreaterThan(0)
  })

  it('and a reply missing `private` as well fails closed: every branch reads private and hidden', () => {
    const raw = S.rows.map((r) => without(r, 'hidden', 'private'))
    for (const r of toBranches(raw)!) {
      expect(r.private).toBe(true)
      expect(r.hidden).toBe(true)
    }
  })
})

describe('the picture at the ceiling', () => {
  const shape = canopy(branchTree(S.rows))

  it('100 limbs, every one inside the picture and climbing', () => {
    expect(shape.limbs).toHaveLength(100)
    for (const l of shape.limbs) {
      for (const x of [l.x1, l.x2]) {
        expect(x).toBeGreaterThanOrEqual(0)
        expect(x).toBeLessThanOrEqual(CANOPY.width)
      }
      for (const y of [l.y1, l.y2]) {
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y).toBeLessThanOrEqual(CANOPY.height)
      }
      expect(l.y2).toBeLessThan(l.y1)
    }
  })

  it('a branch holding hundreds of things is still at most nine leaves', () => {
    for (const l of shape.limbs) expect(leavesOn(l, 400, 'summer').length).toBe(CANOPY_LEAVES)
  })
})
