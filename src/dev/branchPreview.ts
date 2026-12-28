import {
  BRANCH_LIMIT,
  SAYS,
  branchTree,
  btrim,
  cleanTerms,
  depthOf,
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
import type { Putback } from '../chronicle/cloud'
import {
  pvActivities,
  pvDayNotes,
  pvEntries,
  pvGoals,
  pvHasDayNote,
  pvRoutines,
} from './chroniclePreview'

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

/**
 * A thing that is gone is filed nowhere. On the server that needs no rule: where a thing is filed is
 * a column on its own row, so dropping the row drops the filing. Here the two are apart, so a goal
 * dropped in the Goals tab stayed filed and the tree went on counting it and listing it.
 */
const forget = () => {
  const there = new Set([
    ...pvActivities().map((a) => key('activity', a.id)),
    ...pvGoals().map((g) => key('goal', g.id)),
    ...pvRoutines().map((r) => key('routine', r.id)),
  ])
  for (const k of [...db().filed.keys()])
    if (!there.has(k) && !(k.startsWith('note:') && pvHasDayNote(k.slice(5)))) db().filed.delete(k)
}

/** the rows with `hidden` and `filed` as the reader computes them */
const read = (): ChronicleBranch[] => {
  forget()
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

export const pvFiledMine = (): Filing[] => {
  forget()
  return [...db().filed]
    .map(([k, branch]) => {
      const [kind, id] = k.split(':') as [FileKind, string]
      return { kind, id, branch }
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))
}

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
  /* any day note of yours, however old: chronicle_file looks one up by its id and nothing else */
  if (pvHasDayNote(id)) return { tier: 'private' }
  const now = Date.now()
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

/* ── the copy (Part 4E) ───────────────────────────────────────────────────────────────────────
   chronicle_export and chronicle_import as docs/applied/2026-12-22-chronicle-branches-travel.DRAFT.sql
   patches them, laid over the Chronicle double's own export and import rather than written into
   them, because that file is the one this file reads (cloud.ts composes the two). */

const EPOCH = '1970-01-01T00:00:00.000Z'
const isObj = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === 'object' && !Array.isArray(v)
const nextDay = (on: string): string => {
  const d = new Date(`${on}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}
/** a day note has no id in a file, so it is found by its day, its moment and its words */
const noteIdFor = (on: unknown, at: unknown, body: unknown): string | null => {
  if (typeof on !== 'string' || typeof body !== 'string') return null
  const when = typeof at === 'string' ? Date.parse(at) : NaN
  const hit = pvDayNotes(on, nextDay(on)).find(
    (n) => n.body === body.trim() && Date.parse(n.at) === when,
  )
  return hit?.id ?? null
}

/** The export's branch half: `branches`, parents first, and a `branch` on every thing. */
export const pvBranchExport = (doc: Record<string, unknown>): Record<string, unknown> => {
  const rows = db().rows
  const filedAs = (kind: FileKind, id: unknown) =>
    typeof id === 'string' ? (db().filed.get(key(kind, id)) ?? null) : null
  const each = (k: string, kind: FileKind) =>
    Array.isArray(doc[k])
      ? (doc[k] as unknown[]).map((x) =>
          isObj(x)
            ? {
                ...x,
                branch: filedAs(kind, kind === 'note' ? noteIdFor(x.on_day, x.at, x.body) : x.id),
              }
            : x,
        )
      : doc[k]
  return {
    ...doc,
    branches: [...rows]
      .sort(
        (a, b) =>
          depthOf(rows, a.id) - depthOf(rows, b.id) || a.sort - b.sort || (a.id < b.id ? -1 : 1),
      )
      .map((r) => ({
        id: r.id,
        parent: r.parent,
        name: r.name,
        description: r.description,
        keywords: r.keywords,
        synonyms: r.synonyms,
        root_words: r.rootWords,
        private: r.private,
        sort: r.sort,
        colour: r.colour,
        archived_at: r.archived ? EPOCH : null,
        created_at: EPOCH,
        updated_at: EPOCH,
      })),
    activities: each('activities', 'activity'),
    goals: each('goals', 'goal'),
    routines: each('routines', 'routine'),
    day_notes: each('day_notes', 'note'),
  }
}

/**
 * The import's branch half, around the Chronicle double's import (`items`). In the draft's order:
 * branches first, in the file's own tree order and only the first 200 entries, under the writer's
 * rules except the archived-parent one; then each new thing filed in its branch if that branch is
 * now yours; and a thing the FILE had hidden that its branch does not hide here, now (it did not
 * come back, or it is yours and has been opened since), restored Only me and counted in `held`.
 */
export const pvBranchImport = (
  doc: unknown,
  items: (doc: unknown) => Putback | { why: string },
): Putback | { why: string } => {
  if (!isObj(doc) || doc.kind !== 'chronicle' || Number(doc.version ?? 0) > 1) return items(doc)
  const list = (k: string): unknown[] => (Array.isArray(doc[k]) ? (doc[k] as unknown[]) : [])
  const fileBranches = list('branches')
  const inside = (k: string) =>
    list('goals').reduce<number>(
      (n, g) => n + (isObj(g) && Array.isArray(g[k]) ? g[k].length : 0),
      0,
    )
  const total =
    ['activities', 'entries', 'sets', 'goals', 'routines', 'plans', 'day_notes', 'branches'].reduce(
      (n, k) => n + list(k).length,
      0,
    ) +
    inside('marks') +
    inside('days')
  if (total > 50_000) return items(doc)

  /* the file's own tree, as the draft's recursive query reads it */
  const seen = fileBranches
    .slice(0, 200)
    .map((v, i) => ({ v, ord: i + 1 }))
    .filter((x): x is { v: Record<string, unknown>; ord: number } => isObj(x.v))
  const fileIds = new Set(seen.map((x) => String(x.v.id)))
  const lvl = new Map<number, number>()
  const hid = new Map<number, boolean>()
  let wave = seen.filter((x) => x.v.parent == null || !fileIds.has(String(x.v.parent)))
  for (const x of wave) {
    lvl.set(x.ord, 1)
    hid.set(x.ord, x.v.private !== false || x.v.parent != null)
  }
  for (let depth = 2; depth <= 5 && wave.length; depth++) {
    const next: typeof wave = []
    for (const c of seen) {
      const parents = wave.filter((p) => String(p.v.id) === String(c.v.parent))
      if (!parents.length) continue
      const h = parents.some((p) => hid.get(p.ord)) || c.v.private !== false
      if (!lvl.has(c.ord)) {
        lvl.set(c.ord, depth)
        next.push(c)
      }
      hid.set(c.ord, (hid.get(c.ord) ?? false) || h)
    }
    wave = next
  }
  const order = fileBranches
    .map((v, i) => ({ v, ord: i + 1 }))
    .sort((a, b) => (lvl.get(a.ord) ?? 99) - (lvl.get(b.ord) ?? 99) || a.ord - b.ord)

  const before = db().rows.map((r) => ({ ...r }))
  const hiddenInFile = new Map<string, boolean>()
  let added = 0
  let refused = 0
  for (const { v, ord } of order) {
    if (ord > 200 || !isObj(v)) {
      refused++
      continue
    }
    if (v.id != null)
      hiddenInFile.set(
        String(v.id),
        (hid.get(ord) ?? true) || (hiddenInFile.get(String(v.id)) ?? false),
      )
    const rows = db().rows
    if (rows.length >= BRANCH_LIMIT.perMember) {
      refused++
      continue
    }
    /* the draft's own cap: a list past 50 refuses its branch before anything is tidied */
    if (
      ['keywords', 'synonyms', 'root_words'].some((k) => Array.isArray(v[k]) && v[k].length > 50)
    ) {
      refused++
      continue
    }
    const parent = v.parent == null ? null : String(v.parent)
    const terms = (x: unknown) => (Array.isArray(x) ? x.map(String) : [])
    const sort = v.sort == null ? 0 : typeof v.sort === 'number' ? v.sort : NaN
    const name = typeof v.name === 'string' ? v.name : ''
    if (
      typeof v.id !== 'string' ||
      rows.some((r) => r.id === v.id) ||
      (parent != null &&
        (!rows.some((r) => r.id === parent) || depthOf(rows, parent) >= BRANCH_LIMIT.depth)) ||
      !Number.isInteger(sort) ||
      whyNotWords({
        name,
        description: typeof v.description === 'string' ? v.description : null,
        colour: typeof v.colour === 'string' ? v.colour : null,
        sort,
        keywords: terms(v.keywords),
        synonyms: terms(v.synonyms),
        rootWords: terms(v.root_words),
        creating: true,
      }) ||
      rows.some(
        (r) => r.parent === parent && btrim(r.name).toLowerCase() === btrim(name).toLowerCase(),
      )
    ) {
      refused++
      continue
    }
    rows.push({
      id: v.id,
      parent,
      name: btrim(name),
      description: typeof v.description === 'string' ? btrim(v.description) : '',
      keywords: cleanTerms(terms(v.keywords)),
      synonyms: cleanTerms(terms(v.synonyms)),
      rootWords: cleanTerms(terms(v.root_words)),
      /* anything but an explicit false is private, and the trigger keeps a child of a private one so */
      private:
        v.private !== false || (parent != null && rows.find((r) => r.id === parent)!.private),
      sort,
      colour: typeof v.colour === 'string' && btrim(v.colour) ? btrim(v.colour) : null,
      archived: v.archived_at != null,
    })
    added++
  }

  const mine = (b: unknown): b is string =>
    typeof b === 'string' && db().rows.some((r) => r.id === b)
  /* hidden in the file and not hidden HERE, now: a branch of yours opened since the copy was made
     is not trusted to hide it (the draft's own words: chronicle_branch_is_hidden on yours, or held) */
  const held = (x: Record<string, unknown>) =>
    x.branch != null &&
    (hiddenInFile.get(String(x.branch)) ?? true) &&
    !(mine(x.branch) && hiddenHere(db().rows, x.branch))
  const hold = (k: string) =>
    list(k).map((x) =>
      isObj(x) && held(x) ? { ...x, visibility: 'private', shared: false, certain: [] } : x,
    )
  const had = {
    activity: new Set(pvActivities().map((a) => a.id)),
    goal: new Set(pvGoals().map((g) => g.id)),
    routine: new Set(pvRoutines().map((r) => r.id)),
  }
  const notesHad = new Set(
    list('day_notes')
      .map((n) => (isObj(n) ? noteIdFor(n.on_day, n.at, n.body) : null))
      .filter((id): id is string => id != null),
  )
  const got = items({ ...doc, activities: hold('activities'), goals: hold('goals') })
  if ('why' in got) {
    S = { ...db(), rows: before }
    return got
  }

  let heldNow = 0
  const now = {
    activity: new Set(pvActivities().map((a) => a.id)),
    goal: new Set(pvGoals().map((g) => g.id)),
    routine: new Set(pvRoutines().map((r) => r.id)),
  }
  for (const [k, kind] of [
    ['activities', 'activity'],
    ['goals', 'goal'],
    ['routines', 'routine'],
  ] as const) {
    for (const x of list(k)) {
      if (!isObj(x) || typeof x.id !== 'string' || had[kind].has(x.id) || !now[kind].has(x.id))
        continue
      if (mine(x.branch)) db().filed.set(key(kind, x.id), x.branch)
      if (kind !== 'routine' && held(x)) heldNow++
    }
  }
  for (const n of list('day_notes')) {
    if (!isObj(n) || !mine(n.branch)) continue
    const id = noteIdFor(n.on_day, n.at, n.body)
    if (id && !notesHad.has(id)) db().filed.set(key('note', id), n.branch)
  }
  return { ...got, branches: added, held: heldNow, skipped: got.skipped + refused }
}
