/**
 * Life-area branches: the member is the trunk, and a branch is a life area things can be filed in
 * (OPEN-DECISIONS §34, §43). This module is the tree and its rules, with no browser and no server,
 * so every rule can be asked a question directly.
 *
 * ⚠️ EVERY RULE HERE IS A COPY OF ONE THE SERVER KEEPS, IN THE SERVER'S OWN WORDS. The writers
 * (docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql) are the lock; this is what lets the room
 * grey out a move it already knows will be refused and say why without a round trip. So each
 * `whyNot…` returns the sentence the function would raise, checked in the same order, and
 * branches.test.ts reads the sentences back out of the draft. A rule that drifted would be a
 * button that promises something the server then refuses, or one that hides something it allows.
 *
 * ⚠️ AND IT NEVER DECIDES PRIVACY. Whether a branch is hidden is `hidden` from
 * chronicle_branches_mine, the same walk the readers use, so the badge cannot disagree with what a
 * friend is actually shown. The local walk (`hiddenHere`) exists only for a row that arrived without
 * the field, and it fails closed.
 */

/** Every number is a CHECK on chronicle_branches or a guard in the writers; branches.test.ts reads each back. */
export const BRANCH_LIMIT = {
  /** characters in a name, the same as an activity's */
  name: 60,
  /** characters in a description, the same as a plan's note */
  description: 500,
  /** words in one list: keywords, synonyms or root words */
  terms: 20,
  /** characters in one word or short phrase */
  term: 32,
  /** branches a member may have, archived ones counted */
  perMember: 100,
  /** a top-level branch is 1 */
  depth: 4,
  /** the highest place in a list */
  sort: 100_000,
} as const

export type Filed = { activities: number; goals: number; routines: number; notes: number }

/** One branch as chronicle_branches_mine returns it: a flat row; the room builds the tree. */
export type ChronicleBranch = {
  id: string
  /** null = on the trunk */
  parent: string | null
  name: string
  description: string
  keywords: string[]
  synonyms: string[]
  rootWords: string[]
  /**
   * ⚠️ A CEILING, NOT A TIER. true = nothing filed here reaches anybody, whatever its own level says.
   * false = the thing's own level decides, as if unfiled. A branch never makes anything MORE visible.
   */
  private: boolean
  /** this branch or one above it is private: the readers' own answer */
  hidden: boolean
  sort: number
  colour: string | null
  archived: boolean
  /** live things filed directly here, not under the branches inside */
  filed: Filed
}

/** What the tree's rules need of a branch: enough to walk it, name it and ask if it is open or shut. */
export type BranchShape = Pick<ChronicleBranch, 'id' | 'parent' | 'name' | 'private' | 'archived'>

export type BranchNode = ChronicleBranch & {
  /** 1 = on the trunk */
  depth: number
  /** names from the top down, e.g. ['Family', 'Kids'] */
  path: string[]
  /** this branch or one above it is archived: nothing new goes in (OPEN-DECISIONS §43a) */
  shut: boolean
  children: BranchNode[]
}

/** The four things that can be filed. A sitting goes where its activity goes, so it is not one. */
export type FileKind = 'activity' | 'goal' | 'routine' | 'note'
export type Filing = { kind: FileKind; id: string; branch: string | null }

/** chronicle_file's answer. ok false means NOTHING changed and the room must ask first. */
export type FileResult = { ok: boolean; branch: string | null; narrowed: boolean; widens: number }
/** chronicle_branch_set_private's answer: the same ask-first shape. */
export type PrivateResult = { ok: boolean; private: boolean; widens: number }
/** chronicle_branch_drop's answer. */
export type DropResult = { ok: boolean; widens: number }

/* ── the server's sentences ──────────────────────────────────────────────────────────────── */

export const SAYS = {
  noName: 'a branch needs a name',
  nameLong: 'a branch name is at most 60 characters',
  descriptionLong: 'a description is at most 500 characters',
  colour: 'a colour is six hex digits, like #3a7d44',
  sort: 'that is not a place in the list',
  tooManyWords: 'that is more than 20 words in one list',
  wordLong: 'a word or phrase here is at most 32 characters',
  full: 'that is 100 branches, counting archived ones — drop one to make another',
  noParent: 'no such branch to put it in',
  tooDeep: 'branches nest at most 4 deep',
  archived: 'that branch is archived — bring it back first',
  sibling: (name: string) => `you already have a branch called ${name} there`,
  noSuch: 'no such branch',
  moveInstead: 'that would move the branch — move it instead',
  insideItself: 'a branch cannot go inside itself',
  noTarget: 'no such branch to move it into',
  tooDeepMove: 'that would nest branches more than 4 deep',
  hasChildren: 'it has branches inside it — move or drop them first',
} as const

/** Postgres's one-argument btrim: spaces only, where String#trim also takes tabs and newlines. */
export const btrim = (s: string): string => s.replace(/^ +| +$/g, '')
/** Postgres's char_length: characters, where String#length counts UTF-16 units. */
export const chars = (s: string): number => [...s].length
/** lower(btrim(name)): how two sibling names are compared */
const nameKey = (s: string): string => btrim(s).toLowerCase()

/** chronicle_terms_clean: trim, lower-case, drop blanks, drop repeats keeping the first. */
export function cleanTerms(list: readonly string[]): string[] {
  const out: string[] = []
  for (const raw of list) {
    const t = btrim(raw ?? '').toLowerCase()
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

/* ── the tree ─────────────────────────────────────────────────────────────────────────────── */

/** The server's order: sort, then lower(name), then id. */
const bySort = (a: ChronicleBranch, b: ChronicleBranch): number =>
  a.sort - b.sort ||
  (nameKey(a.name) < nameKey(b.name) ? -1 : nameKey(a.name) > nameKey(b.name) ? 1 : 0) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * The flat list as a tree.
 *
 * ⚠️ IT CANNOT LOOP AND IT DROPS NOTHING, whatever arrives. The server makes a cycle impossible, but
 * a tree drawn from a reply is a loop waiting for one bad row. So each branch is placed once, and a
 * row whose parent is missing (or that sits in a loop) goes on the trunk rather than vanishing:
 * a branch nobody can see is a branch nobody can take things out of.
 */
export function branchTree(rows: readonly ChronicleBranch[]): BranchNode[] {
  const ids = new Set(rows.map((r) => r.id))
  const kids = new Map<string | null, ChronicleBranch[]>()
  for (const r of rows) {
    const p = r.parent != null && ids.has(r.parent) && r.parent !== r.id ? r.parent : null
    kids.set(p, [...(kids.get(p) ?? []), r])
  }
  const placed = new Set<string>()
  const grow = (
    parent: string | null,
    depth: number,
    path: string[],
    shut: boolean,
  ): BranchNode[] =>
    (kids.get(parent) ?? [])
      .filter((r) => !placed.has(r.id))
      .sort(bySort)
      .map((r) => {
        placed.add(r.id)
        const here = [...path, r.name]
        const s = shut || r.archived
        return { ...r, depth, path: here, shut: s, children: grow(r.id, depth + 1, here, s) }
      })
  const tree = grow(null, 1, [], false)
  /* whatever a loop kept out of reach goes on the trunk, in the same order */
  const stray = rows.filter((r) => !placed.has(r.id)).sort(bySort)
  for (const r of stray) {
    if (placed.has(r.id)) continue
    placed.add(r.id)
    tree.push({
      ...r,
      parent: null,
      depth: 1,
      path: [r.name],
      shut: r.archived,
      children: grow(r.id, 2, [r.name], r.archived),
    })
  }
  return tree
}

/** Every node, top down. */
export function flatten(tree: readonly BranchNode[]): BranchNode[] {
  const out: BranchNode[] = []
  const walk = (ns: readonly BranchNode[]) => {
    for (const n of ns) {
      out.push(n)
      walk(n.children)
    }
  }
  walk(tree)
  return out
}

const index = <T extends BranchShape>(rows: readonly T[]) => new Map(rows.map((r) => [r.id, r]))

/**
 * One read of the tree, for asking it many questions: who is where, and who is directly inside
 * whom, each found by a lookup instead of a pass over every row.
 *
 * ⚠️ EVERY ANSWER IS THE ONE THE ROW-BY-ROW WALK GAVE, MALFORMED ROWS INCLUDED. The walks below
 * were written over the flat list and a question such as "where can this branch move" asks them a
 * hundred times each: measured on the stress tree (treeStress.fixture.ts), that was up to 8.6ms on
 * every keystroke in the inspector. So the lists they scanned are read once, in the same order, and
 * where the walk took the FIRST row with an id (`rows.find`) this does too, where it took the last
 * (`index`) this does too. treeStress.test.ts holds the earlier walks as the oracle, over trees with
 * loops, missing parents and repeated ids as well as the full-size one.
 */
export type Walks<T extends BranchShape> = {
  ancestors: (id: string) => T[]
  descendants: (id: string) => Set<string>
  depthOf: (id: string) => number
  heightOf: (id: string) => number
  shutHere: (id: string | null) => boolean
  hiddenHere: (id: string | null) => boolean
  whyNotMove: (id: string, parent: string | null) => string | null
}

export function treeWalks<T extends BranchShape>(rows: readonly T[]): Walks<T> {
  const by = index(rows)
  const first = new Map<string, T>()
  /* each branch's rows directly inside it, and the trunk's, in the list's order */
  const kids = new Map<string, T[]>()
  const trunk: T[] = []
  for (const r of rows) {
    if (!first.has(r.id)) first.set(r.id, r)
    if (r.parent === null) trunk.push(r)
    else if (r.parent != null) {
      const k = kids.get(r.parent)
      if (k) k.push(r)
      else kids.set(r.parent, [r])
    }
  }
  const below = new Map<string, Set<string>>()
  const tall = new Map<string, number>()

  const ancestors = (id: string): T[] => {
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
  const descendants = (id: string): Set<string> => {
    let out = below.get(id)
    if (out) return out
    out = new Set<string>()
    let frontier = [id]
    while (frontier.length) {
      const next: string[] = []
      for (const f of frontier)
        for (const r of kids.get(f) ?? [])
          if (!out.has(r.id) && r.id !== id) {
            out.add(r.id)
            next.push(r.id)
          }
      frontier = next
    }
    below.set(id, out)
    return out
  }
  const depthOf = (id: string) => Math.min(1 + ancestors(id).length, 8)
  const heightOf = (id: string): number => {
    const known = tall.get(id)
    if (known != null) return known
    const seen = new Set<string>()
    const h = (at: string, lvl: number): number => {
      if (seen.has(at) || lvl >= 8) return lvl
      seen.add(at)
      return Math.max(lvl, ...(kids.get(at) ?? []).map((k) => h(k.id, lvl + 1)))
    }
    const out = h(id, 1)
    tall.set(id, out)
    return out
  }
  const shutHere = (id: string | null) => {
    if (id == null) return false
    const me = by.get(id)
    if (!me) return true
    return me.archived || ancestors(id).some((a) => a.archived)
  }
  const hiddenHere = (id: string | null) => {
    if (id == null) return false
    const me = by.get(id)
    if (!me) return true
    return me.private || ancestors(id).some((a) => a.private)
  }
  const siblingTaken = (parent: string | null, name: string, except?: string) =>
    (parent === null ? trunk : (kids.get(parent) ?? [])).some(
      (r) => r.id !== except && nameKey(r.name) === nameKey(name),
    )
  const whyNotMove = (id: string, parent: string | null): string | null => {
    const me = first.get(id)
    if (!me) return SAYS.noSuch
    if (parent != null && (parent === id || descendants(id).has(parent))) return SAYS.insideItself
    let above = 0
    if (parent != null) {
      if (!first.has(parent)) return SAYS.noTarget
      if (shutHere(parent)) return SAYS.archived
      above = depthOf(parent)
    }
    if (above + heightOf(id) > BRANCH_LIMIT.depth) return SAYS.tooDeepMove
    if (siblingTaken(parent, me.name, id)) return SAYS.sibling(me.name)
    return null
  }
  return { ancestors, descendants, depthOf, heightOf, shutHere, hiddenHere, whyNotMove }
}

/** The branches above this one, nearest first. Stops at a loop or a missing row. */
export function ancestors<T extends BranchShape>(rows: readonly T[], id: string): T[] {
  return treeWalks(rows).ancestors(id)
}

/** The ids of every branch below this one. */
export function descendants(rows: readonly BranchShape[], id: string): Set<string> {
  return treeWalks(rows).descendants(id)
}

/** How deep this branch sits: 1 on the trunk. The server's walk up, which stops at 8. */
export function depthOf(rows: readonly BranchShape[], id: string): number {
  return treeWalks(rows).depthOf(id)
}

/** How many levels this branch and everything below it take: 1 for a branch with nothing inside. */
export function heightOf(rows: readonly BranchShape[], id: string): number {
  return treeWalks(rows).heightOf(id)
}

/** chronicle_branch_is_archived: this branch or one above it. Null is false; a missing row is true. */
export function shutHere(rows: readonly BranchShape[], id: string | null): boolean {
  return treeWalks(rows).shutHere(id)
}

/**
 * chronicle_branch_is_hidden, for a row that arrived without `hidden`: this branch or one above it
 * is private. Null is false (unfiled); a missing row is TRUE, the same fail-closed answer as the
 * server's.
 */
export function hiddenHere(rows: readonly BranchShape[], id: string | null): boolean {
  return treeWalks(rows).hiddenHere(id)
}

/* ── the rules, in the order the server checks them ────────────────────────────────────────── */

/** chronicle_branch_save's checks on the words, before it looks at the tree. */
export function whyNotWords(f: {
  name?: string | null
  description?: string | null
  colour?: string | null
  sort?: number | null
  keywords?: readonly string[] | null
  synonyms?: readonly string[] | null
  rootWords?: readonly string[] | null
  creating: boolean
}): string | null {
  const name = f.name == null ? null : btrim(f.name)
  if (name === '' || (f.creating && name == null)) return SAYS.noName
  if (name != null && chars(name) > BRANCH_LIMIT.name) return SAYS.nameLong
  if (f.description != null && chars(btrim(f.description)) > BRANCH_LIMIT.description)
    return SAYS.descriptionLong
  if (f.colour != null && btrim(f.colour) !== '' && !/^#[0-9a-fA-F]{6}$/.test(btrim(f.colour)))
    return SAYS.colour
  if (f.sort != null && (f.sort < 0 || f.sort > BRANCH_LIMIT.sort)) return SAYS.sort
  const lists = [f.keywords, f.synonyms, f.rootWords].map((l) => (l == null ? null : cleanTerms(l)))
  if (lists.some((l) => l != null && l.length > BRANCH_LIMIT.terms)) return SAYS.tooManyWords
  if (lists.some((l) => l != null && l.some((w) => chars(w) > BRANCH_LIMIT.term)))
    return SAYS.wordLong
  return null
}

const siblingTaken = (
  rows: readonly BranchShape[],
  parent: string | null,
  name: string,
  except?: string,
) => rows.some((r) => r.parent === parent && r.id !== except && nameKey(r.name) === nameKey(name))

/** Can a new branch called `name` go in `parent` (null = on the trunk)? */
export function whyNotCreate(
  rows: readonly BranchShape[],
  parent: string | null,
  name: string,
): string | null {
  const words = whyNotWords({ name, creating: true })
  if (words) return words
  if (rows.length >= BRANCH_LIMIT.perMember) return SAYS.full
  if (parent != null) {
    if (!rows.some((r) => r.id === parent)) return SAYS.noParent
    if (depthOf(rows, parent) >= BRANCH_LIMIT.depth) return SAYS.tooDeep
    if (shutHere(rows, parent)) return SAYS.archived
  }
  if (siblingTaken(rows, parent, name)) return SAYS.sibling(btrim(name))
  return null
}

/** Can branch `id` be renamed to `name`? */
export function whyNotRename(
  rows: readonly BranchShape[],
  id: string,
  name: string,
): string | null {
  const words = whyNotWords({ name, creating: false })
  if (words) return words
  const me = rows.find((r) => r.id === id)
  if (!me) return SAYS.noSuch
  if (siblingTaken(rows, me.parent, name, id)) return SAYS.sibling(btrim(name))
  return null
}

/** Can branch `id`, and everything below it, move into `parent` (null = onto the trunk)? */
export function whyNotMove(
  rows: readonly BranchShape[],
  id: string,
  parent: string | null,
): string | null {
  return treeWalks(rows).whyNotMove(id, parent)
}

/** Can branch `id` be dropped? Only the structural refusal; what it would start showing is the server's answer. */
export function whyNotDrop(rows: readonly BranchShape[], id: string): string | null {
  if (!rows.some((r) => r.id === id)) return SAYS.noSuch
  if (rows.some((r) => r.parent === id)) return SAYS.hasChildren
  return null
}

/**
 * Where a branch could move to: every place `whyNotMove` allows, the trunk (null) first. The tree is
 * read once for all of them (see `treeWalks`), which is what keeps the inspector quick to type in.
 */
export function moveTargets(rows: readonly ChronicleBranch[], id: string): (string | null)[] {
  const w = treeWalks(rows)
  const now = rows.find((r) => r.id === id)?.parent
  const out: (string | null)[] = []
  if (w.whyNotMove(id, null) == null && now != null) out.push(null)
  for (const n of flatten(branchTree(rows)))
    if (n.id !== now && w.whyNotMove(id, n.id) == null) out.push(n.id)
  return out
}

/** Where something new could be filed: every branch that is not archived or under an archived one. */
export function fileTargets(rows: readonly ChronicleBranch[]): BranchNode[] {
  return flatten(branchTree(rows)).filter((n) => !n.shut)
}

/**
 * What a move would leave the branch as. The privacy trigger makes a branch private under a hidden
 * parent and leaves it alone otherwise: a move never opens anything.
 */
export function privateAfterMove(
  rows: readonly BranchShape[],
  id: string,
  parent: string | null,
): boolean {
  const me = rows.find((r) => r.id === id)
  if (!me) return true
  return me.private || hiddenHere(rows, parent)
}
