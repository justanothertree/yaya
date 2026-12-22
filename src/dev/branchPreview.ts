import {
  BRANCH_LIMIT,
  SAYS,
  branchTree,
  btrim,
  cleanTerms,
  descendants,
  flatten,
  hiddenHere,
  shutHere,
  whyNotCreate,
  whyNotDrop,
  whyNotMove,
  whyNotWords,
  type ChronicleBranch,
  type DropResult,
  type FileKind,
  type FileResult,
  type Filing,
  type PrivateResult,
} from '../chronicle/branches'
import { pvActivities, pvDayNotes, pvEntries, pvGoals, pvRoutines } from './chroniclePreview'

/**
 * The branch RPCs for the dev member preview, which has no session (see chroniclePreview.ts, whose
 * rules this follows). Only `branchCloud.ts` reaches it, behind `previewMember`, which is false in a
 * production build.
 *
 * ⚠️ EVERY GUARD IS THE SERVER'S, IN THE SERVER'S WORDS AND ORDER. The validators in branches.ts are
 * copies of the writers' checks and are tested against the draft's own sentences, so this double
 * refuses exactly what chronicle_branch_save, _move, _archive, _drop, chronicle_file and
 * chronicle_branch_set_private refuse. A double that allowed more would hide a bug the live site
 * shows; one that allowed less would invent one (CLAUDE.md §2, "a faithful double").
 *
 * ⚠️ NOTHING AT MODULE SCOPE BUT DECLARATIONS. The store is built the first time it is asked for,
 * so a production bundle that keeps this file keeps no fixture (CLAUDE.md §2, the bundle notes).
 */

type Row = Omit<ChronicleBranch, 'hidden' | 'filed'>
type Store = { rows: Row[]; filed: Map<string, string>; next: number }

let S: Store | undefined

/** A small tree, all private, as somebody might start: nothing filed yet. */
const seed = (): Row[] => {
  const r = (
    id: string,
    parent: string | null,
    name: string,
    keywords: string[],
    sort: number,
  ): Row => ({
    id,
    parent,
    name,
    description: '',
    keywords,
    synonyms: [],
    rootWords: [],
    private: true,
    sort,
    colour: null,
    archived: false,
  })
  return [
    r('pv-b-family', null, 'Family', ['mum', 'dad'], 1),
    r('pv-b-kids', 'pv-b-family', 'Kids', ['school', 'nap'], 1),
    r('pv-b-health', null, 'Health', ['doctor'], 2),
    r('pv-b-fitness', 'pv-b-health', 'Fitness', ['gym', 'run', 'walk'], 1),
    r('pv-b-work', null, 'Work', ['meeting'], 3),
    r('pv-b-music', null, 'Music', ['piano', 'guitar'], 4),
  ]
}

const db = (): Store =>
  (S ??= { rows: pvActivities().length ? seed() : [], filed: new Map(), next: 1 })
const mint = (): string => `pv-b-new-${db().next++}`
const key = (kind: FileKind, id: string) => `${kind}:${id}`

/** the rows with `hidden` and `filed` as the reader computes them */
const read = (): ChronicleBranch[] => {
  const s = db()
  const bare = s.rows.map((r) => ({
    ...r,
    hidden: true,
    filed: { activities: 0, goals: 0, routines: 0, notes: 0 },
  }))
  const live = {
    activity: new Set(
      pvActivities()
        .filter((a) => !a.archived)
        .map((a) => a.id),
    ),
    goal: new Set(
      pvGoals()
        .filter((g) => !g.done)
        .map((g) => g.id),
    ),
  }
  return bare.map((r) => {
    const filed = { activities: 0, goals: 0, routines: 0, notes: 0 }
    for (const [k, branch] of s.filed) {
      if (branch !== r.id) continue
      const [kind, id] = k.split(':') as [FileKind, string]
      if (kind === 'activity' && live.activity.has(id)) filed.activities++
      else if (kind === 'goal' && live.goal.has(id)) filed.goals++
      else if (kind === 'routine') filed.routines++
      else if (kind === 'note') filed.notes++
    }
    return { ...r, hidden: hiddenHere(bare, r.id), filed }
  })
}

export const pvBranchesMine = (): ChronicleBranch[] => {
  const all = read()
  const by = new Map(all.map((r) => [r.id, r]))
  return flatten(branchTree(all)).map((n) => by.get(n.id)!)
}

export const pvFiledMine = (): Filing[] =>
  [...db().filed]
    .map(([k, branch]) => {
      const [kind, id] = k.split(':') as [FileKind, string]
      return { kind, id, branch }
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))

/** The downhill trigger: a private branch makes everything inside it private. */
const closeDown = (id: string) => {
  const rows = db().rows
  for (const d of descendants(rows, id)) rows.find((r) => r.id === d)!.private = true
}

export const pvBranchSave = (f: {
  id?: string
  parent?: string | null
  name?: string
  description?: string
  keywords?: string[]
  synonyms?: string[]
  rootWords?: string[]
  colour?: string
  sort?: number
}): { id: string } | { why: string } => {
  const rows = db().rows
  const words = whyNotWords({ ...f, creating: !f.id })
  if (words) return { why: words }
  if (!f.id) {
    const parent = f.parent ?? null
    const no = whyNotCreate(rows, parent, f.name ?? '')
    if (no) return { why: no }
    const id = mint()
    db().rows.push({
      id,
      parent,
      name: btrim(f.name!),
      description: btrim(f.description ?? ''),
      keywords: cleanTerms(f.keywords ?? []),
      synonyms: cleanTerms(f.synonyms ?? []),
      rootWords: cleanTerms(f.rootWords ?? []),
      private: true,
      sort: f.sort ?? 0,
      colour: f.colour ? btrim(f.colour) : null,
      archived: false,
    })
    return { id }
  }
  const me = db().rows.find((r) => r.id === f.id)
  if (!me) return { why: SAYS.noSuch }
  if (f.parent != null && f.parent !== me.parent) return { why: SAYS.moveInstead }
  const name = f.name == null ? me.name : btrim(f.name)
  if (
    rows.some(
      (r) =>
        r.parent === me.parent &&
        r.id !== me.id &&
        btrim(r.name).toLowerCase() === name.toLowerCase(),
    )
  )
    return { why: SAYS.sibling(name) }
  me.name = name
  if (f.description != null) me.description = btrim(f.description)
  if (f.keywords != null) me.keywords = cleanTerms(f.keywords)
  if (f.synonyms != null) me.synonyms = cleanTerms(f.synonyms)
  if (f.rootWords != null) me.rootWords = cleanTerms(f.rootWords)
  if (f.colour != null) me.colour = btrim(f.colour) || null
  if (f.sort != null) me.sort = f.sort
  return { id: me.id }
}

export const pvBranchMove = (
  id: string,
  parent: string | null,
  sort?: number,
): { private: boolean } | { why: string } => {
  if (sort != null && (sort < 0 || sort > BRANCH_LIMIT.sort)) return { why: SAYS.sort }
  const rows = db().rows
  const no = whyNotMove(rows, id, parent)
  if (no) return { why: no }
  const me = db().rows.find((r) => r.id === id)!
  me.parent = parent
  if (sort != null) me.sort = sort
  if (hiddenHere(rows, parent) && !me.private) {
    me.private = true
    closeDown(id)
  }
  return { private: me.private }
}

export const pvBranchArchive = (id: string, archived: boolean): { why: string } | null => {
  const me = db().rows.find((r) => r.id === id)
  if (!me) return { why: SAYS.noSuch }
  me.archived = archived
  return null
}

/** what one thing is, as chronicle_file reads it: its level, or why it cannot be filed */
const thing = (kind: FileKind, id: string): { tier: string } | { why: string } => {
  if (kind === 'activity') {
    const a = pvActivities().find((x) => x.id === id)
    return a ? { tier: a.visibility } : { why: `no such ${kind} to file` }
  }
  if (kind === 'goal') {
    const g = pvGoals().find((x) => x.id === id)
    return g ? { tier: g.visibility } : { why: `no such ${kind} to file` }
  }
  if (kind === 'routine')
    return pvRoutines().some((r) => r.id === id)
      ? { tier: 'private' }
      : { why: `no such ${kind} to file` }
  const now = Date.now()
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  if (pvDayNotes(day(now - 399 * 86_400_000), day(now + 86_400_000)).some((n) => n.id === id))
    return { tier: 'private' }
  const sittings = pvEntries(
    new Date(now - 399 * 86_400_000).toISOString(),
    new Date(now + 86_400_000).toISOString(),
  )
  if (sittings.some((e) => e.notes.some((n) => n.id === id)))
    return { why: 'a note on a session goes where its activity goes' }
  return { why: `no such ${kind} to file` }
}

export const pvFile = (
  kind: FileKind,
  id: string,
  branch: string | null,
  confirm: boolean,
): FileResult | { why: string } => {
  if (!['activity', 'goal', 'routine', 'note'].includes(kind))
    return { why: 'only an activity, a goal, a routine or a day note can be filed' }
  const rows = db().rows
  if (branch != null) {
    if (!rows.some((r) => r.id === branch)) return { why: SAYS.noSuch }
    if (shutHere(rows, branch)) return { why: SAYS.archived }
  }
  const t = thing(kind, id)
  if ('why' in t) return t
  const old = db().filed.get(key(kind, id)) ?? null
  if (old === branch) return { ok: true, branch, narrowed: false, widens: 0 }
  const shared = t.tier !== 'private'
  const was = hiddenHere(rows, old)
  const now = hiddenHere(rows, branch)
  const widens = shared && was && !now
  if (widens && !confirm) return { ok: false, branch: old, narrowed: false, widens: 1 }
  if (branch == null) db().filed.delete(key(kind, id))
  else db().filed.set(key(kind, id), branch)
  return { ok: true, branch, narrowed: shared && now && !was, widens: widens ? 1 : 0 }
}

/** activities and goals filed directly in `id` whose own level is wider than Only me */
const reaching = (id: string): number => {
  const tier = new Map<string, string>([
    ...pvActivities().map((a) => [key('activity', a.id), a.visibility] as [string, string]),
    ...pvGoals().map((g) => [key('goal', g.id), g.visibility] as [string, string]),
  ])
  let n = 0
  for (const [k, b] of db().filed) if (b === id && tier.has(k) && tier.get(k) !== 'private') n++
  return n
}

export const pvBranchDrop = (id: string, confirm: boolean): DropResult | { why: string } => {
  const rows = db().rows
  const no = whyNotDrop(rows, id)
  if (no) return { why: no }
  let widens = 0
  if (hiddenHere(rows, id)) {
    widens = reaching(id)
    if (widens > 0 && !confirm) return { ok: false, widens }
  }
  for (const [k, b] of [...db().filed]) if (b === id) db().filed.delete(k)
  db().rows = db().rows.filter((r) => r.id !== id)
  return { ok: true, widens }
}

export const pvBranchSetPrivate = (
  id: string,
  priv: boolean,
  confirm: boolean,
): PrivateResult | { why: string } => {
  const rows = db().rows
  const me = db().rows.find((r) => r.id === id)
  if (!me) return { why: SAYS.noSuch }
  if (me.private === priv) return { ok: true, private: me.private, widens: 0 }
  if (priv) {
    me.private = true
    closeDown(id)
    return { ok: true, private: true, widens: 0 }
  }
  if (hiddenHere(rows, me.parent)) return { ok: true, private: true, widens: 0 }
  const widens = reaching(id)
  if (widens > 0 && !confirm) return { ok: false, private: true, widens }
  me.private = false
  return { ok: true, private: false, widens }
}

/** for the preview's own tests: start again from the seed */
export const pvBranchReset = (): void => {
  S = undefined
}
