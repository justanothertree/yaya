import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { localISO } from '../circuit/dates'
import { CouldNotLoad } from '../ui/CouldNotLoad'
import {
  dayNotesBetween,
  entriesBetween,
  myActivities,
  myGoals,
  myRoutines,
  type Routine,
} from './cloud'
import { isWhy, myBranches, myFilings, saveBranch } from './branchCloud'
import {
  BRANCH_LIMIT,
  branchTree,
  btrim,
  flatten,
  whyNotCreate,
  type ChronicleBranch,
  type Filed,
  type Filing,
} from './branches'
import { canopy } from './canopy'
import { leafKinds } from './canopyArt'
import { seasonOf, vitalityByBranch, type Mark, type Season } from './vitality'
import { dayOfStart } from './sets'
import { latestOnly } from './latest'
import type { Activity, Entry } from './record'
import type { Goal } from './goal'
import type { DayNote } from './journal'
import { BED_LEAVES, TreeCanopy } from './TreeCanopy'
import { TreeInspector } from './TreeInspector'
import { filedHere } from './treeFiled'
import { type BedLeaf, type Leaf } from './treeWords'
import { TreeBranches } from './TreeBranches'
import { TreeComposer } from './TreeComposer'
import { TreeTriage } from './TreeTriage'
import { findBranches } from './treeNav'
import { useTreeReveal, type From } from './treeReveal'
import './tree.css'

/**
 * The Tree of Life: your branches as a tree in a pot, what is filed on each, and the Root Bed where
 * everything unfiled waits.
 *
 * ⚠️ WHICH BRANCH IS OPEN LIVES HERE, IN MEMORY, AND NOWHERE ELSE. Not the address, not storage,
 * not the title: a branch's name is as private as the branch (treeLink.ts, and the source scan in
 * branchPrivacy.test.ts that covers every Tree* file). So do the search, where the keyboard is, and
 * whether the picture or the outline is showing, which therefore starts as the picture every visit.
 *
 * ⚠️ A FAILED READ OF THE TREE IS SAID, NEVER DRAWN AS A BARE TRUNK. The other reads only name
 * things and colour the seasons, so one of those failing leaves a name or a season out; the branch
 * list and the filings failing would invite somebody to build a second tree over the first.
 */
type Filter = 'all' | 'notes' | 'goals' | 'routines' | 'activities'
const FILTERS: Array<[Filter, string, keyof Filed | null]> = [
  ['all', 'All', null],
  ['notes', 'Notes', 'notes'],
  ['goals', 'Goals', 'goals'],
  ['routines', 'Routines', 'routines'],
  ['activities', 'Activities', 'activities'],
]
const KIND_OF: Record<Filter, Filing['kind'] | null> = {
  all: null,
  notes: 'note',
  goals: 'goal',
  routines: 'routine',
  activities: 'activity',
}

type Loaded = {
  rows: ChronicleBranch[]
  filings: Filing[]
  acts: Activity[]
  goals: Goal[]
  routines: Routine[]
  notes: DayNote[]
  entries: Entry[]
}

/** how long a branch that has just taken something stays lit: tree.css's fade, and a little over */
export const GLOW_MS = 1600

const shift = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number)
  return localISO(new Date(y, m - 1, d + n, 12))
}

const countIn = (f: Filed, key: keyof Filed | null) =>
  key ? f[key] : f.activities + f.goals + f.routines + f.notes

const short = (s: string) => (s.length > 70 ? s.slice(0, 69) + '…' : s)

/**
 * what each of your things is called, finished and archived ones included: they stay filed where
 * they were, and a branch's panel lists them (treeFiled.ts has what leaving them out cost)
 */
function namesOf(d: Loaded): Map<string, string> {
  const out = new Map<string, string>()
  for (const a of d.acts) out.set(`activity:${a.id}`, a.name)
  for (const g of d.goals) out.set(`goal:${g.id}`, g.title)
  for (const r of d.routines) out.set(`routine:${r.id}`, r.name)
  for (const n of d.notes) out.set(`note:${n.id}`, short(n.body))
  return out
}

export function TreeOfLife() {
  const listHead = useRef<HTMLHeadingElement>(null)
  const room = useRef<HTMLDivElement>(null)
  const { reveal, shown, back } = useTreeReveal(room)
  const [data, setData] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  /** a branch id, '' for the Root Bed, null for nothing */
  const [picked, setPicked] = useState<string | null>(null)
  /** where it was picked, which is where Back goes */
  const [from, setFrom] = useState<From>('list')
  /** the outline is the picture in words: the same tree, for a screen reader or a small screen */
  const [outline, setOutline] = useState(false)
  const [query, setQuery] = useState('')
  /** where the keyboard is in the list, which the picture rings: a branch id, '' for the pot */
  const [cursor, setCursor] = useState<string | null>(null)
  /** where the Root Bed row being looked at would go, which the picture draws a line to */
  const [aim, setAim] = useState<{ to: string; kind: string } | null>(null)
  const latest = useRef(latestOnly())

  const load = useCallback(async () => {
    const ticket = latest.current.start()
    const today = localISO(new Date())
    const [rows, filings, acts, goals, routines, notes, entries] = await Promise.all([
      myBranches(),
      myFilings(),
      myActivities(),
      myGoals(),
      myRoutines(),
      /* the widest window the server allows, 400 days: a note older than that is still counted,
         and listed as "a day note" because its words were not read */
      dayNotesBetween(shift(today, -399), shift(today, 1)),
      /* the seasons need the last sitting and the last four weeks; sixty days covers winter's edge */
      entriesBetween(
        new Date(`${shift(today, -60)}T00:00`).toISOString(),
        new Date(`${shift(today, 1)}T00:00`).toISOString(),
      ),
    ])
    if (!latest.current.current(ticket)) return
    if (rows == null || filings == null) {
      setFailed(true)
      return
    }
    setFailed(false)
    setData({ rows, filings, acts, goals, routines, notes, entries })
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const tree = useMemo(() => (data ? branchTree(data.rows) : []), [data])
  const nodes = useMemo(() => flatten(tree), [tree])
  const shape = useMemo(() => canopy(tree), [tree])
  const today = localISO(new Date())

  const seasons = useMemo(() => {
    const out = new Map<string, Season>()
    if (!data) return out
    const where = new Map(data.filings.map((f) => [`${f.kind}:${f.id}`, f.branch]))
    const marks: Mark[] = []
    for (const e of data.entries) {
      const b = where.get(`activity:${e.activity}`)
      if (b) marks.push({ branch: b, day: dayOfStart(e.start) })
    }
    for (const n of data.notes) {
      const b = where.get(`note:${n.id}`)
      if (b) marks.push({ branch: b, day: n.on })
    }
    for (const [id, pulse] of vitalityByBranch(data.rows, marks, today))
      out.set(id, seasonOf(pulse, today))
    return out
  }, [data, today])

  const key = FILTERS.find(([f]) => f === filter)![2]
  const leaves = useMemo(
    () => new Map(nodes.map((n) => [n.id, countIn(n.filed, key)])),
    [nodes, key],
  )
  /* what the picture's first leaves on each limb are: a note, a goal, a routine or an activity */
  const kinds = useMemo(
    () => new Map(nodes.map((n) => [n.id, leafKinds(n.filed, key)])),
    [nodes, key],
  )

  const found = useMemo(() => findBranches(nodes, query), [nodes, query])

  /**
   * The branches that took something in the load just finished, which the picture lights for a
   * moment: the place a thing went, shown where the eye already is after pressing File.
   *
   * ⚠️ A COMPARISON WITH THE LOAD BEFORE, NOT A FLAG SET BY WHOEVER FILED. Things reach a branch
   * from the Root Bed, the composer, a branch's own page and a restored copy, and each would have
   * to remember to say so. Every one of them ends in a load, so the two loads are asked instead:
   * whatever holds more than it did has grown. The first load has nothing before it and lights
   * nothing, and the filter strip changes no total, so neither does it.
   */
  const totals = useMemo(() => new Map(nodes.map((n) => [n.id, countIn(n.filed, null)])), [nodes])
  const [before, setBefore] = useState<ReadonlyMap<string, number> | null>(null)
  const [grew, setGrew] = useState<ReadonlySet<string> | null>(null)
  if (data && totals !== before) {
    setBefore(totals)
    const more = before
      ? [...totals].filter(([id, n]) => n > (before.get(id) ?? 0)).map(([id]) => id)
      : []
    setGrew(more.length ? new Set(more) : null)
  }
  useEffect(() => {
    if (!grew) return
    const t = window.setTimeout(() => setGrew(null), GLOW_MS)
    return () => window.clearTimeout(t)
  }, [grew])

  const names = useMemo(() => (data ? namesOf(data) : new Map<string, string>()), [data])
  const filed = useMemo(() => new Set(data?.filings.map((f) => `${f.kind}:${f.id}`) ?? []), [data])
  /**
   * the Root Bed: live things that are not filed anywhere. Site-written activities are left out.
   * Only an activity or a goal has a level of its own; a routine or a day note is never shared, so
   * neither is ever `wide`.
   */
  const bed = useMemo<BedLeaf[]>(() => {
    if (!data) return []
    const want = KIND_OF[filter]
    const out: BedLeaf[] = []
    const add = (kind: Leaf['kind'], id: string, name: string, text: string, wide: boolean) => {
      if ((want == null || want === kind) && !filed.has(`${kind}:${id}`))
        out.push({ kind, id, name, text, wide })
    }
    for (const n of data.notes) add('note', n.id, short(n.body), n.body, false)
    for (const g of data.goals)
      if (!g.done) add('goal', g.id, g.title, g.title, g.visibility !== 'private')
    for (const r of data.routines) add('routine', r.id, r.name, r.name, false)
    for (const a of data.acts)
      if (!a.archived && !a.auto) add('activity', a.id, a.name, a.name, a.visibility !== 'private')
    return out
  }, [data, filed, filter])

  /* the few leaves drawn lying on the pot's soil: the kinds that are waiting, taken in turn */
  const bedKinds = useMemo(() => {
    const n = (kind: Leaf['kind']) => bed.filter((b) => b.kind === kind).length
    return leafKinds(
      { activities: n('activity'), goals: n('goal'), routines: n('routine'), notes: n('note') },
      null,
      BED_LEAVES,
    )
  }, [bed])

  /* the same function every draw, so the picture redraws only the limbs that changed */
  const pickLimb = useCallback((id: string) => press.current(id, 'picture'), [])
  const pickRow = useCallback((id: string) => press.current(id, 'list'), [])
  const open = (id: string, where: From) => {
    setPicked(id)
    setFrom(where)
    reveal(where)
  }
  /* a second press lets it go, unless its panel is off the screen: then it is asked for again */
  const press = useRef<(id: string, where: From) => void>(() => {})
  useEffect(() => {
    press.current = (id, where) => {
      if (id === picked && shown()) setPicked(null)
      else open(id, where)
    }
  })

  /* the outline has no picture to go back to */
  const cameFrom = from === 'picture' && !outline ? 'picture' : 'list'

  const node = picked ? nodes.find((n) => n.id === picked) : undefined
  /* a branch that went away (dropped here or in another tab) is not left selected */
  useEffect(() => {
    if (picked && data && !nodes.some((n) => n.id === picked)) setPicked(null)
  }, [picked, nodes, data])

  const here = useMemo(
    () => (data && node ? filedHere(data, names, node.id) : []),
    [data, names, node],
  )

  if (failed && !data)
    return (
      <div className="tree">
        <CouldNotLoad
          what="your tree"
          retrying={retrying}
          onRetry={() => {
            setRetrying(true)
            void load().finally(() => setRetrying(false))
          }}
        />
      </div>
    )
  if (!data) return <p className="muted tree">Loading your tree…</p>

  return (
    <div className="tree">
      {failed && (
        <CouldNotLoad
          what="the latest of your tree"
          retrying={retrying}
          onRetry={() => void load()}
        />
      )}
      <div className="tree-top">
        <div className="tree-filters" role="group" aria-label="Show">
          {FILTERS.map(([f, label]) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              className={'btn' + (filter === f ? ' is-on' : ' btn-ghost')}
              onClick={() => setFilter(f)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="tree-filters tree-view" role="group" aria-label="View">
          {(
            [
              [false, 'Picture'],
              [true, 'Outline'],
            ] as const
          ).map(([is, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={outline === is}
              className={'btn' + (outline === is ? ' is-on' : ' btn-ghost')}
              onClick={() => setOutline(is)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div ref={room} className={'tree-body' + (outline ? ' is-outline' : '')}>
        {!outline && (
          <div className="tree-picture">
            <TreeCanopy
              shape={shape}
              kinds={kinds}
              seasons={seasons}
              selected={picked}
              cursor={cursor}
              lit={found?.hits ?? null}
              bed={bed.length}
              bedKinds={bedKinds}
              aim={aim}
              grew={grew}
              onPick={pickLimb}
            />
          </div>
        )}

        <div className="tree-side">
          <TreeBranches
            headRef={listHead}
            tree={tree}
            nodes={nodes}
            counts={leaves}
            seasons={seasons}
            bed={bed.length}
            picked={picked}
            onPick={pickRow}
            onOpen={(id) => open(id, 'list')}
            outline={outline}
            query={query}
            onQuery={setQuery}
            found={found}
            onCursor={setCursor}
          />

          {/* one column has the panel under the list, however long that is: the way back up it.
              Not drawn beside the picture or the outline, where the list is still there (CSS) */}
          {picked != null && (
            <button type="button" className="btn tree-back" onClick={() => back(cameFrom)}>
              <span aria-hidden="true">‹</span> Back to the {cameFrom}
            </button>
          )}
          {node ? (
            <TreeInspector
              rows={data.rows}
              node={node}
              season={seasons.get(node.id) ?? 'spring'}
              leaves={here}
              only={KIND_OF[filter]}
              onChanged={load}
              onSelect={(id) => open(id, 'panel')}
              onDropped={() => {
                setPicked(null)
                listHead.current?.focus()
              }}
            />
          ) : picked === '' ? (
            <TreeTriage rows={data.rows} bed={bed} onChanged={load} onAim={setAim} />
          ) : (
            <TrunkForm
              rows={data.rows}
              onGrown={async (id) => {
                await load()
                open(id, 'panel')
              }}
            />
          )}
        </div>
      </div>

      <TreeComposer rows={data.rows} onPlanted={load} />
    </div>
  )
}

/** A new branch on the trunk: what the side shows when nothing is picked. */
function TrunkForm({
  rows,
  onGrown,
}: {
  rows: readonly ChronicleBranch[]
  onGrown: (id: string) => Promise<void>
}) {
  const ids = useId()
  const [name, setName] = useState('')
  const [why, setWhy] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const no = btrim(name) === '' ? null : whyNotCreate(rows, null, name)
  return (
    <form
      className="tree-inspector"
      aria-labelledby={`${ids}-h`}
      onSubmit={(e) => {
        e.preventDefault()
        if (!btrim(name) || no) return
        void (async () => {
          setBusy(true)
          const r = await saveBranch({ parent: null, name })
          setBusy(false)
          if (isWhy(r)) return setWhy(r.why)
          setName('')
          setWhy(null)
          await onGrown(r.id)
        })()
      }}
    >
      <h3 id={`${ids}-h`}>New branch</h3>
      <p className="muted tree-small">
        A part of your life: family, work, a project. It starts private.
      </p>
      <div className="tree-row">
        <label htmlFor={`${ids}-name`} className="sr-only">
          Name of the new branch
        </label>
        <input
          id={`${ids}-name`}
          value={name}
          maxLength={BRANCH_LIMIT.name + 10}
          placeholder="Name it"
          onChange={(e) => {
            setName(e.target.value)
            setWhy(null)
          }}
        />
        <button type="submit" className="btn" disabled={busy || !btrim(name) || !!no}>
          Grow it
        </button>
      </div>
      {(no || why) && (
        <p className="tree-why" role={why ? 'alert' : undefined}>
          {why ?? no}
        </p>
      )}
    </form>
  )
}
