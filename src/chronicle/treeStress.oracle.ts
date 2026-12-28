import { SUGGEST, words, type BranchSuggestion } from './branchSuggest'
import {
  BRANCH_LIMIT,
  SAYS,
  branchTree,
  btrim,
  flatten,
  type BranchShape,
  type ChronicleBranch,
} from './branches'
import { SEASON, daysFrom, type Mark, type Pulse } from './vitality'

/**
 * The tree's walks, its suggestions and its seasons AS THEY WERE before the stress pass (Wave 2,
 * Part 1), frozen here word for word as the oracle the faster versions are held to.
 *
 * ⚠️ NOTHING IN THE APP IMPORTS THIS. It exists so treeStress.test.ts can ask both versions the same
 * thousands of questions and require the same answers, in the same order. Each was written over the
 * flat list and indexed the whole tree every time it was asked, which is what made it slow and is
 * also what makes it easy to trust: there is nothing cached in it to go stale.
 */

const index = <T extends BranchShape>(rows: readonly T[]) => new Map(rows.map((r) => [r.id, r]))
const nameKey = (s: string): string => btrim(s).toLowerCase()

export function ancestorsRef<T extends BranchShape>(rows: readonly T[], id: string): T[] {
  const by = index(rows)
  const out: T[] = []
  const seen = new Set([id])
  let at = by.get(id)?.parent ?? null
  while (at != null && !seen.has(at) && by.has(at)) {
    seen.add(at)
    out.push(by.get(at)!)
    at = by.get(at)!.parent
  }
  return out
}

export function descendantsRef(rows: readonly BranchShape[], id: string): Set<string> {
  const out = new Set<string>()
  let frontier = [id]
  while (frontier.length) {
    const next: string[] = []
    for (const r of rows)
      if (r.parent != null && frontier.includes(r.parent) && !out.has(r.id) && r.id !== id) {
        out.add(r.id)
        next.push(r.id)
      }
    frontier = next
  }
  return out
}

export function depthOfRef(rows: readonly BranchShape[], id: string): number {
  return Math.min(1 + ancestorsRef(rows, id).length, 8)
}

export function heightOfRef(rows: readonly BranchShape[], id: string): number {
  const kidsOf = (p: string) => rows.filter((r) => r.parent === p)
  const seen = new Set<string>()
  const h = (at: string, lvl: number): number => {
    if (seen.has(at) || lvl >= 8) return lvl
    seen.add(at)
    return Math.max(lvl, ...kidsOf(at).map((k) => h(k.id, lvl + 1)))
  }
  return h(id, 1)
}

export function shutHereRef(rows: readonly BranchShape[], id: string | null): boolean {
  if (id == null) return false
  const me = index(rows).get(id)
  if (!me) return true
  return me.archived || ancestorsRef(rows, id).some((a) => a.archived)
}

export function hiddenHereRef(rows: readonly BranchShape[], id: string | null): boolean {
  if (id == null) return false
  const me = index(rows).get(id)
  if (!me) return true
  return me.private || ancestorsRef(rows, id).some((a) => a.private)
}

const siblingTaken = (
  rows: readonly BranchShape[],
  parent: string | null,
  name: string,
  except?: string,
) => rows.some((r) => r.parent === parent && r.id !== except && nameKey(r.name) === nameKey(name))

export function whyNotMoveRef(
  rows: readonly BranchShape[],
  id: string,
  parent: string | null,
): string | null {
  const me = rows.find((r) => r.id === id)
  if (!me) return SAYS.noSuch
  if (parent != null && (parent === id || descendantsRef(rows, id).has(parent)))
    return SAYS.insideItself
  let above = 0
  if (parent != null) {
    if (!rows.some((r) => r.id === parent)) return SAYS.noTarget
    if (shutHereRef(rows, parent)) return SAYS.archived
    above = depthOfRef(rows, parent)
  }
  if (above + heightOfRef(rows, id) > BRANCH_LIMIT.depth) return SAYS.tooDeepMove
  if (siblingTaken(rows, parent, me.name, id)) return SAYS.sibling(me.name)
  return null
}

export function moveTargetsRef(rows: readonly ChronicleBranch[], id: string): (string | null)[] {
  const out: (string | null)[] = []
  if (whyNotMoveRef(rows, id, null) == null && rows.find((r) => r.id === id)?.parent != null)
    out.push(null)
  for (const n of flatten(branchTree(rows)))
    if (n.id !== rows.find((r) => r.id === id)?.parent && whyNotMoveRef(rows, id, n.id) == null)
      out.push(n.id)
  return out
}

export function suggestBranchesRef(
  text: string,
  rows: readonly ChronicleBranch[],
  current: string | null = null,
): BranchSuggestion[] {
  const ws = words(text)
  if (ws.length === 0) return []
  const padded = ` ${ws.join(' ')} `
  const has = (phrase: string) => {
    const p = words(phrase)
    return p.length > 0 && padded.includes(` ${p.join(' ')} `)
  }
  const out: (BranchSuggestion & { depth: number; order: number })[] = []
  flatten(branchTree(rows)).forEach((b, order) => {
    if (b.shut || b.id === current) return
    const got = new Map<string, number>()
    const hit = (term: string, pts: number) => got.set(term, Math.max(got.get(term) ?? 0, pts))
    for (const w of words(b.name)) if (w.length >= 2 && ws.includes(w)) hit(w, SUGGEST.name)
    for (const k of b.keywords) if (has(k)) hit(words(k).join(' '), SUGGEST.keyword)
    for (const s of b.synonyms) if (has(s)) hit(words(s).join(' '), SUGGEST.synonym)
    for (const r of b.rootWords) {
      const root = words(r).join('')
      if (root.length >= SUGGEST.rootLetters && ws.some((w) => w.startsWith(root)))
        hit(root, SUGGEST.rootWord)
    }
    const score = [...got.values()].reduce((a, n) => a + n, 0)
    if (score >= SUGGEST.needs)
      out.push({ branch: b.id, score, matched: [...got.keys()], depth: b.depth, order })
  })
  return out
    .sort((a, b) => b.score - a.score || b.depth - a.depth || a.order - b.order)
    .slice(0, SUGGEST.most)
    .map(({ branch, score, matched }) => ({ branch, score, matched }))
}

export function vitalityByBranchRef(
  rows: readonly ChronicleBranch[],
  marks: readonly Mark[],
  today: string,
): Map<string, Pulse> {
  const days = new Map<string, Set<string>>(rows.map((r) => [r.id, new Set<string>()]))
  for (const m of marks) {
    if (!days.has(m.branch)) continue
    const day = daysFrom(m.day, today) < 0 ? today : m.day
    for (const at of [m.branch, ...ancestorsRef(rows, m.branch).map((a) => a.id)])
      days.get(at)!.add(day)
  }
  const out = new Map<string, Pulse>()
  for (const [id, set] of days) {
    const sorted = [...set].sort()
    const lastDay = sorted.length ? sorted[sorted.length - 1] : null
    const activeDays = sorted.filter((d) => daysFrom(d, today) < SEASON.windowDays).length
    out.set(id, { lastDay, activeDays })
  }
  return out
}
