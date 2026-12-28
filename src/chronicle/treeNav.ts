import { words } from './branchSuggest'
import type { BranchNode } from './branches'

/**
 * Moving around the list of branches by keyboard, and finding one by name: pure, so it can be asked
 * a question without a browser (treeNav.test.ts). TreeBranches.tsx is the wiring.
 *
 * The keys are the WAI-ARIA tree view's: Up and Down walk the branches as listed, Right opens a
 * branch or steps into it, Left closes it or steps out to the one above, Home and End go to the
 * ends, Enter or Space opens the branch in the inspector, and typing a name's first letters moves
 * to it. Nothing here knows about the picture: the canopy draws where the keyboard is, and that is
 * the list's state, not a second one.
 */

/** What a search found: the branches that answer it, and those plus every branch above them. */
export type Found = {
  hits: ReadonlySet<string>
  /** hits and the branches above them, so the list keeps its shape */
  shown: ReadonlySet<string>
  /** where Enter jumps: the first branch whose own name answers, else the first hit */
  first: string | null
}

/** a name, as typing compares it: lower case, accents dropped, words kept apart by one space */
const fold = (s: string): string => words(s).join(' ')

/**
 * The branches that hold every word typed somewhere in their name, keywords or synonyms. Each word
 * may be the start or the middle of a word there ("kid" finds "Kids"), and accents do not count
 * ("cafe" finds "Café"). An empty search is no search: null, and the list is left alone.
 */
export function findBranches(nodes: readonly BranchNode[], query: string): Found | null {
  const want = words(query)
  if (want.length === 0) return null
  const by = new Map(nodes.map((n) => [n.id, n]))
  const hits = new Set<string>()
  const shown = new Set<string>()
  let first: string | null = null
  let firstAny: string | null = null
  for (const n of nodes) {
    const name = fold(n.name)
    const hay = [name, ...n.keywords.map(fold), ...n.synonyms.map(fold)]
    if (!want.every((w) => hay.some((h) => h.includes(w)))) continue
    hits.add(n.id)
    firstAny ??= n.id
    if (first == null && want.every((w) => name.includes(w))) first = n.id
    let at: BranchNode | undefined = n
    while (at && !shown.has(at.id)) {
      shown.add(at.id)
      at = at.parent ? by.get(at.parent) : undefined
    }
  }
  return { hits, shown, first: first ?? firstAny }
}

/**
 * The branches the list shows, top to bottom: everything under a closed branch is left out, and a
 * search shows only what it found and what is above it. While searching, closed branches are open,
 * because a match inside one would otherwise be found and not shown.
 */
export function visibleOrder(
  tree: readonly BranchNode[],
  shut: ReadonlySet<string>,
  found: Found | null,
): BranchNode[] {
  const out: BranchNode[] = []
  const walk = (list: readonly BranchNode[]) => {
    for (const n of list) {
      if (found && !found.shown.has(n.id)) continue
      out.push(n)
      if (found || !shut.has(n.id)) walk(n.children)
    }
  }
  walk(tree)
  return out
}

/**
 * What a key does, from the branch the keyboard is on. `{}` is a key the list owns that does
 * nothing here (Down on the last branch), so the page does not scroll; null is a key the list does
 * not own at all, left to the browser.
 */
export type TreeMove = { focus?: string; open?: string; close?: string; pick?: string }

export function treeKey(
  key: string,
  at: string,
  order: readonly BranchNode[],
  shut: ReadonlySet<string>,
  searching: boolean,
): TreeMove | null {
  const i = order.findIndex((n) => n.id === at)
  if (i < 0) return order.length && OWNED.has(key) ? { focus: order[0].id } : null
  const n = order[i]
  const next = order[i + 1]
  /* what is under it on screen: while searching, only what the search kept */
  const showsKids = next?.parent === n.id
  const hasKids = searching ? showsKids : n.children.length > 0
  switch (key) {
    case 'ArrowDown':
      return next ? { focus: next.id } : {}
    case 'ArrowUp':
      return i > 0 ? { focus: order[i - 1].id } : {}
    case 'Home':
      return { focus: order[0].id }
    case 'End':
      return { focus: order[order.length - 1].id }
    case 'ArrowRight':
      if (!hasKids) return {}
      if (!searching && shut.has(n.id)) return { open: n.id }
      return showsKids ? { focus: next.id } : {}
    case 'ArrowLeft':
      if (!searching && hasKids && !shut.has(n.id)) return { close: n.id }
      return n.parent && order.some((o) => o.id === n.parent) ? { focus: n.parent } : {}
    case 'Enter':
    case ' ':
      return { pick: n.id }
  }
  return null
}
const OWNED = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowRight', 'ArrowLeft'])

/**
 * Typing a name's first letters: the next branch, after the one the keyboard is on and round to
 * the top, whose name starts with what was typed. One letter steps on to the next match each time
 * it is pressed; more letters typed quickly stay on the current branch while it still matches.
 */
export function typeAhead(order: readonly BranchNode[], at: string, typed: string): string | null {
  const want = typed.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  if (!want.trim() || order.length === 0) return null
  const i = Math.max(
    0,
    order.findIndex((n) => n.id === at),
  )
  const start = want.length === 1 ? i + 1 : i
  for (let k = 0; k < order.length; k++) {
    const n = order[(start + k) % order.length]
    const name = n.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    if (name.startsWith(want)) return n.id
  }
  return null
}

/** The branches above `id` that are closed, which picking it from the picture has to open. */
export function shutAbove(
  nodes: readonly BranchNode[],
  shut: ReadonlySet<string>,
  id: string | null,
): string[] {
  if (!id || shut.size === 0) return []
  const by = new Map(nodes.map((n) => [n.id, n]))
  const out: string[] = []
  const seen = new Set<string>()
  for (let at = by.get(id)?.parent; at && !seen.has(at); at = by.get(at)?.parent ?? null) {
    seen.add(at)
    if (shut.has(at)) out.push(at)
  }
  return out
}
