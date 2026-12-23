import { branchTree, flatten, type ChronicleBranch } from './branches'

/**
 * Where a new note, activity or goal might go: at most two branches worth a tap.
 *
 * ⚠️ IT ONLY SUGGESTS. Nothing here files anything, and nothing calls chronicle_file on its
 * answer: a suggestion is a chip the person may tap or ignore. Filing something shared into a
 * private branch stops it reaching people, so the decision is always theirs.
 *
 * ⚠️ AND IT RUNS HERE, ON WHAT IS ALREADY HERE. The text and the branch words never leave the
 * browser for this: no request, no log, nothing kept. A note's words are as private as the note.
 *
 * Weights, from the approved design (a starting point to tune on real notes):
 *   a word of the branch's name 3 · a keyword 3 · a synonym 2 · a root word (the start of a word,
 *   3 letters or more) 1. Keywords and synonyms of several words match as a phrase. A suggestion
 *   needs 3 or more.
 *
 * Two departures, both so one word cannot be counted twice: a word or phrase scores once per
 * branch, at the highest weight it earns there, so "gym" as both a name word and a keyword is 3,
 * not 6. And a branch that is archived, or under an archived one, is never suggested: filing into
 * it is refused (OPEN-DECISIONS §43a).
 */

export const SUGGEST = {
  name: 3,
  keyword: 3,
  synonym: 2,
  rootWord: 1,
  /** the least a branch must score to be suggested */
  needs: 3,
  /** the most suggestions at once */
  most: 2,
  /** the shortest root word that counts */
  rootLetters: 3,
} as const

export type BranchSuggestion = { branch: string; score: number; matched: string[] }

/** Lower-case words, accents dropped: "Café run!" is ["cafe", "run"]. */
export const words = (s: string): string[] =>
  (s ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/**
 * The branches `text` is most likely about, best first: at most two, each scoring at least 3.
 * Ties go to the deeper branch (the more specific place), then to the tree's own order.
 * `current` is where the thing already is, which is never suggested back.
 *
 * One call reads the whole tree. A room that asks about many things against the same tree (the
 * Root Bed, a composer on every keystroke) should hold a `branchMatcher` instead.
 */
export function suggestBranches(
  text: string,
  rows: readonly ChronicleBranch[],
  current: string | null = null,
): BranchSuggestion[] {
  return branchMatcher(rows)(text, current)
}

/**
 * One branch, its words already read, in the order they score so `matched` keeps that order. A
 * keyword or synonym is held as the phrase and as the phrase with a space each side, which is how
 * it is looked for in the text: as whole words, never inside one.
 */
type Compiled = {
  id: string
  depth: number
  order: number
  name: string[]
  keywords: Array<[string, string]>
  synonyms: Array<[string, string]>
  roots: string[]
}

/**
 * `suggestBranches` for one tree, asked many times.
 *
 * ⚠️ IT READS EACH BRANCH'S WORDS ONCE, NOT ONCE PER QUESTION. Reading a word means normalising
 * it, and a full tree is 100 branches of three 20-word lists: 6,000 words read again for every
 * thing asked about. Measured on the stress tree (treeStress.fixture.ts): twenty Root Bed rows took
 * 117ms and a composer keystroke 6ms, nearly all of it re-reading words that had not changed. The
 * answers are the same, word for word and in the same order; treeStress.test.ts holds the earlier
 * code as the oracle and compares them across thousands of questions.
 *
 * A root word is checked against every start of every word in the text (three letters or more),
 * which is the same question as "does a word start with it" asked of a set instead of a list.
 */
export function branchMatcher(
  rows: readonly ChronicleBranch[],
): (text: string, current?: string | null) => BranchSuggestion[] {
  const phrases = (list: readonly string[]): Array<[string, string]> =>
    list
      .map((t) => words(t).join(' '))
      .flatMap((k) => (k ? [[k, ` ${k} `] as [string, string]] : []))
  const compiled: Compiled[] = []
  flatten(branchTree(rows)).forEach((b, order) => {
    if (b.shut) return
    compiled.push({
      id: b.id,
      depth: b.depth,
      order,
      name: words(b.name).filter((w) => w.length >= 2),
      keywords: phrases(b.keywords),
      synonyms: phrases(b.synonyms),
      roots: b.rootWords
        .map((r) => words(r).join(''))
        .filter((r) => r.length >= SUGGEST.rootLetters),
    })
  })
  return (text, current = null) => {
    const ws = words(text)
    if (ws.length === 0) return []
    const padded = ` ${ws.join(' ')} `
    const has = new Set(ws)
    const starts = new Set<string>()
    for (const w of ws)
      for (let n = SUGGEST.rootLetters; n <= w.length; n++) starts.add(w.slice(0, n))
    const out: (BranchSuggestion & { depth: number; order: number })[] = []
    /* one map, emptied for each branch: most branches match nothing */
    const got = new Map<string, number>()
    const hit = (term: string, pts: number) => got.set(term, Math.max(got.get(term) ?? 0, pts))
    for (const b of compiled) {
      if (b.id === current) continue
      got.clear()
      for (const w of b.name) if (has.has(w)) hit(w, SUGGEST.name)
      for (const [k, spaced] of b.keywords) if (padded.includes(spaced)) hit(k, SUGGEST.keyword)
      for (const [k, spaced] of b.synonyms) if (padded.includes(spaced)) hit(k, SUGGEST.synonym)
      for (const r of b.roots) if (starts.has(r)) hit(r, SUGGEST.rootWord)
      if (got.size === 0) continue
      let score = 0
      for (const n of got.values()) score += n
      if (score >= SUGGEST.needs)
        out.push({ branch: b.id, score, matched: [...got.keys()], depth: b.depth, order: b.order })
    }
    return out
      .sort((a, b) => b.score - a.score || b.depth - a.depth || a.order - b.order)
      .slice(0, SUGGEST.most)
      .map(({ branch, score, matched }) => ({ branch, score, matched }))
  }
}
