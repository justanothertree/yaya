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
 * it is refused (OPEN-DECISIONS §35a).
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
 */
export function suggestBranches(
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
