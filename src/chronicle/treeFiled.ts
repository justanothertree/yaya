import type { FileKind, Filing } from './branches'
import { repeats, type Goal } from './goal'
import type { Activity } from './record'
import { UNREAD_SAYS, type Leaf } from './treeWords'

/**
 * What is filed on one branch, as its panel lists it: everything, whatever state it is in.
 *
 * ⚠️ THE LIST IS THE FILINGS, AND NOTHING ABOUT A THING TAKES IT OUT. It used to leave out archived
 * activities and finished goals, because a branch's COUNT leaves them out, and drop anything it had
 * no name for. So a branch holding only those said "Filed here: Nothing yet." while Open it asked
 * about "2 things filed here", which is the server counting them: chronicle_branch_set_private and
 * chronicle_branch_drop ask about every activity and goal in the branch, put away or not
 * (docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql). The two can only agree if the list
 * leaves nothing out, so a thing's state is said beside it (`away`) and never decides whether it
 * is there.
 */
export type FiledLeaf = Leaf & {
  /** its own level reaches somebody, which is what a private branch is holding back */
  wide: boolean
  /** finished or put away: still filed, and still counted when a branch is opened or dropped */
  away: '' | 'Finished' | 'Archived'
  /** taken out of the branch, it is listed in the Root Bed: live, yours, and read */
  waits: boolean
  /** false when the read that names it did not answer, so its name and its level are not known */
  known: boolean
}

/** the order the Root Bed lists the kinds in */
const KIND_ORDER: readonly FileKind[] = ['note', 'goal', 'routine', 'activity']

export type FiledFrom = {
  filings: readonly Filing[]
  goals: readonly Goal[]
  acts: readonly Activity[]
}

/**
 * Everything filed directly on `branch`: what is live first, then what is put away, each kind
 * together and in the order its own list has.
 *
 * ⚠️ A REPEATING GOAL IS NOT FINISHED, WHATEVER ITS ROW SAYS. Every repeating goal ticked before
 * marks existed still carries `done` from that night (chroniclePreview.ts, "Floss"), and calling a
 * thing somebody does every day "Finished" would be wrong on the one screen that lists it.
 */
export function filedHere(
  d: FiledFrom,
  names: ReadonlyMap<string, string>,
  branch: string,
): FiledLeaf[] {
  const goals = new Map(d.goals.map((g) => [g.id, g]))
  const acts = new Map(d.acts.map((a) => [a.id, a]))
  const place = new Map([...names.keys()].map((k, i) => [k, i]))
  const at = (l: FiledLeaf) => place.get(`${l.kind}:${l.id}`) ?? Infinity

  const leaf = (f: Filing): FiledLeaf => {
    const name = names.get(`${f.kind}:${f.id}`)
    const known = name != null
    const base = { kind: f.kind, id: f.id, name: name ?? UNREAD_SAYS[f.kind], known }
    if (f.kind === 'goal') {
      const g = goals.get(f.id)
      return {
        ...base,
        wide: g != null && g.visibility !== 'private',
        away: g?.done && !repeats(g) ? 'Finished' : '',
        waits: g != null && !g.done,
      }
    }
    if (f.kind === 'activity') {
      const a = acts.get(f.id)
      return {
        ...base,
        wide: a != null && a.visibility !== 'private',
        away: a?.archived ? 'Archived' : '',
        waits: a != null && !a.archived && !a.auto,
      }
    }
    return { ...base, wide: false, away: '', waits: known }
  }

  return d.filings
    .filter((f) => f.branch === branch)
    .map(leaf)
    .sort(
      (a, b) =>
        Number(a.away !== '') - Number(b.away !== '') ||
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        /* two unread things have no place: Infinity - Infinity is NaN, which sorts at random */
        (at(a) === at(b) ? 0 : at(a) - at(b)),
    )
}

/**
 * Which things a "n things would start showing" is about, in words, or '' when it cannot be said.
 *
 * ⚠️ ONLY WHEN THE SERVER'S COUNT AND THIS LIST AGREE. The number is the server's, taken with the
 * rows locked; the names are from the last read. A level changed in another tab makes them
 * disagree, and naming two of three things would be a confident answer to the wrong question.
 */
export function whichShow(leaves: readonly FiledLeaf[], n: number): string {
  const wide = leaves.filter((l) => l.wide).map((l) => l.name)
  return wide.length === n ? inWords(wide) : ''
}

/** "A", "A and B", "A, B and C", and past `most` of them "A, B, C and 4 more" */
export function inWords(names: readonly string[], most = 3): string {
  const over = names.length - most
  const said = over > 0 ? [...names.slice(0, most), `${over} more`] : [...names]
  if (said.length < 2) return said.join('')
  return `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`
}
