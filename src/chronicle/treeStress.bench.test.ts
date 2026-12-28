import { describe, expect, it } from 'vitest'
import { branchMatcher } from './branchSuggest'
import { branchTree, flatten, moveTargets } from './branches'
import { canopy } from './canopy'
import { moveTargetsRef, suggestBranchesRef, vitalityByBranchRef } from './treeStress.oracle'
import { stressTree } from './treeStress.fixture'
import { vitalityByBranch, type Mark } from './vitality'

/**
 * How long the Tree of Life's work takes on the biggest tree a member can have, before and after
 * the stress pass (Wave 2, Part 1). Skipped unless asked for:
 *
 *   TREE_BENCH=1 npx vitest run src/chronicle/treeStress.bench.test.ts --silent=false
 *
 * Not part of the gate, because a number of milliseconds is a claim about the machine and a busy
 * one fails it for no reason. treeStress.test.ts holds the same comparisons as ratios and counts,
 * which load cannot fail; this file is for reading the numbers themselves. Measured 22 Dec 2026
 * on the development machine (medians): a Root Bed page of twenty 117ms before, 5.5ms with a held
 * matcher; the seasons 28ms before, 3ms; where every branch can move 365ms before, 12ms; a single
 * inspector keystroke's move list 8.6ms before, 0.1ms.
 */

const S = stressTree()
const filed = new Set(S.filings.map((f) => `${f.kind}:${f.id}`))
const page = S.things.filter((t) => !filed.has(`${t.kind}:${t.id}`)).slice(0, 20)
const where = new Map(S.filings.map((f) => [`${f.kind}:${f.id}`, f.branch]))
const marks: Mark[] = [
  ...S.entries.flatMap((e) => {
    const b = where.get(`activity:${e.activity}`)
    return b ? [{ branch: b, day: e.start.slice(0, 10) }] : []
  }),
  ...S.notes.flatMap((n) => {
    const b = where.get(`note:${n.id}`)
    return b ? [{ branch: b, day: n.on }] : []
  }),
]
const match = branchMatcher(S.rows)

/** the median of `runs` timings, after one run to warm up, in milliseconds */
const median = (f: () => unknown, runs = 15) => {
  f()
  const t: number[] = []
  for (let i = 0; i < runs; i++) {
    const a = performance.now()
    f()
    t.push(performance.now() - a)
  }
  return t.sort((a, b) => a - b)[runs >> 1]
}
const rows: Array<[string, number]> = []
const time = (label: string, f: () => unknown, runs?: number) => {
  rows.push([label, median(f, runs)])
}

/* node's environment, read without node's types: the app's tsconfig has none */
const asked = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process
  ?.env.TREE_BENCH

describe.runIf(asked)('the Tree of Life at its ceiling, timed', () => {
  it('before and after', () => {
    time('Root Bed page of 20, before (tree read per thing)', () => {
      for (const l of page) suggestBranchesRef(l.text, S.rows)
    })
    time('Root Bed page of 20, after (held matcher)', () => {
      for (const l of page) match(l.text)
    })
    time('reading the tree into a matcher', () => branchMatcher(S.rows))
    time('seasons, before', () => vitalityByBranchRef(S.rows, marks, S.today))
    time('seasons, after', () => vitalityByBranch(S.rows, marks, S.today))
    time('every move list, before', () => S.rows.forEach((r) => moveTargetsRef(S.rows, r.id)), 5)
    time('every move list, after', () => S.rows.forEach((r) => moveTargets(S.rows, r.id)))
    time("one trunk branch's move list, before", () => moveTargetsRef(S.rows, S.rows[0].id))
    time("one trunk branch's move list, after", () => moveTargets(S.rows, S.rows[0].id))
    time('the tree, flattened and laid out', () => {
      const tree = branchTree(S.rows)
      flatten(tree)
      canopy(tree)
    })
    console.table(Object.fromEntries(rows.map(([k, ms]) => [k, { ms: Number(ms.toFixed(2)) }])))
    expect(rows).toHaveLength(10)
  })
})
