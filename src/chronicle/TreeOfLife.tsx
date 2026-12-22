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
  type BranchNode,
  type ChronicleBranch,
  type Filed,
  type Filing,
} from './branches'
import { canopy } from './canopy'
import { seasonOf, vitalityByBranch, type Mark, type Season } from './vitality'
import { dayOfStart } from './sets'
import { latestOnly } from './latest'
import type { Activity, Entry } from './record'
import type { Goal } from './goal'
import type { DayNote } from './journal'
import { TreeCanopy } from './TreeCanopy'
import { TreeInspector } from './TreeInspector'
import { KIND_SAYS, SEASON_SAYS, type Leaf } from './treeWords'
import { TreeComposer } from './TreeComposer'

/**
 * The Tree of Life: your branches as a tree in a pot, what is filed on each, and the Root Bed where
 * everything unfiled waits.
 *
 * ⚠️ WHICH BRANCH IS OPEN LIVES HERE, IN MEMORY, AND NOWHERE ELSE. Not the address, not storage,
 * not the title: a branch's name is as private as the branch (treeLink.ts, and the source scan in
 * branchPrivacy.test.ts that covers every Tree* file).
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

const shift = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number)
  return localISO(new Date(y, m - 1, d + n, 12))
}

const countIn = (f: Filed, key: keyof Filed | null) =>
  key ? f[key] : f.activities + f.goals + f.routines + f.notes

const short = (s: string) => (s.length > 70 ? s.slice(0, 69) + '…' : s)

/** what each filed thing is called, among the ones the branch counts: live activities, open goals */
function namesOf(d: Loaded): Map<string, string> {
  const out = new Map<string, string>()
  for (const a of d.acts) if (!a.archived) out.set(`activity:${a.id}`, a.name)
  for (const g of d.goals) if (!g.done) out.set(`goal:${g.id}`, g.title)
  for (const r of d.routines) out.set(`routine:${r.id}`, r.name)
  for (const n of d.notes) out.set(`note:${n.id}`, short(n.body))
  return out
}

export function TreeOfLife() {
  const ids = useId()
  const listHead = useRef<HTMLHeadingElement>(null)
  const [data, setData] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  /** a branch id, '' for the Root Bed, null for nothing */
  const [picked, setPicked] = useState<string | null>(null)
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

  const names = useMemo(() => (data ? namesOf(data) : new Map<string, string>()), [data])
  const filed = useMemo(() => new Set(data?.filings.map((f) => `${f.kind}:${f.id}`) ?? []), [data])
  /** the Root Bed: live things that are not filed anywhere. Site-written activities are left out. */
  const bed = useMemo<Leaf[]>(() => {
    if (!data) return []
    const want = KIND_OF[filter]
    const out: Leaf[] = []
    const add = (kind: Leaf['kind'], id: string, name: string) => {
      if ((want == null || want === kind) && !filed.has(`${kind}:${id}`))
        out.push({ kind, id, name })
    }
    for (const n of data.notes) add('note', n.id, short(n.body))
    for (const g of data.goals) if (!g.done) add('goal', g.id, g.title)
    for (const r of data.routines) add('routine', r.id, r.name)
    for (const a of data.acts) if (!a.archived && !a.auto) add('activity', a.id, a.name)
    return out
  }, [data, filed, filter])

  const node = picked ? nodes.find((n) => n.id === picked) : undefined
  /* a branch that went away (dropped here or in another tab) is not left selected */
  useEffect(() => {
    if (picked && data && !nodes.some((n) => n.id === picked)) setPicked(null)
  }, [picked, nodes, data])

  const leavesOf = (n: BranchNode): Leaf[] => {
    if (!data) return []
    const want = KIND_OF[filter]
    return data.filings
      .filter((f) => f.branch === n.id && (want == null || f.kind === want))
      .flatMap((f) => {
        const name = names.get(`${f.kind}:${f.id}`) ?? (f.kind === 'note' ? 'A day note' : null)
        return name == null ? [] : [{ kind: f.kind, id: f.id, name }]
      })
  }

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

  const list = (branch: readonly BranchNode[]) => (
    <ul className="tree-list">
      {branch.map((n) => (
        <li key={n.id}>
          <button
            type="button"
            className={'tree-item' + (picked === n.id ? ' is-on' : '')}
            aria-current={picked === n.id ? 'true' : undefined}
            onClick={() => setPicked(picked === n.id ? null : n.id)}
          >
            <span className="tree-item-name">{n.name}</span>
            <span className="tree-item-meta">
              {countIn(n.filed, key)}
              <span className="sr-only"> filed</span>
              {' · '}
              {n.hidden ? 'Private' : 'Open'}
              {n.archived ? ' · Archived' : ''}
              <span className="sr-only">. {SEASON_SAYS[seasons.get(n.id) ?? 'spring']}</span>
            </span>
          </button>
          {n.children.length > 0 && list(n.children)}
        </li>
      ))}
    </ul>
  )

  return (
    <div className="tree">
      {failed && (
        <CouldNotLoad
          what="the latest of your tree"
          retrying={retrying}
          onRetry={() => void load()}
        />
      )}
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

      <div className="tree-body">
        <div className="tree-picture">
          <TreeCanopy
            shape={shape}
            leaves={leaves}
            seasons={seasons}
            selected={picked}
            bed={bed.length}
            onPick={(id) => setPicked(picked === id ? null : id)}
          />
        </div>

        <div className="tree-side">
          <h3 id={`${ids}-list`} ref={listHead} tabIndex={-1}>
            Your branches
          </h3>
          <button
            type="button"
            className={'tree-item tree-bed' + (picked === '' ? ' is-on' : '')}
            aria-current={picked === '' ? 'true' : undefined}
            onClick={() => setPicked(picked === '' ? null : '')}
          >
            <span className="tree-item-name">Root Bed</span>
            <span className="tree-item-meta">
              {bed.length}
              <span className="sr-only"> not filed</span>
            </span>
          </button>
          {tree.length === 0 ? (
            <p className="muted tree-small">No branches yet. Grow the first one below.</p>
          ) : (
            list(tree)
          )}

          {node ? (
            <TreeInspector
              rows={data.rows}
              node={node}
              season={seasons.get(node.id) ?? 'spring'}
              leaves={leavesOf(node)}
              onChanged={load}
              onSelect={setPicked}
              onDropped={() => {
                setPicked(null)
                listHead.current?.focus()
              }}
            />
          ) : picked === '' ? (
            <section className="tree-inspector" aria-label="Root Bed">
              <h3>Root Bed</h3>
              <p className="muted tree-small">Everything not filed in a branch.</p>
              {bed.length === 0 ? (
                <p className="muted tree-small">Nothing waiting.</p>
              ) : (
                <ul className="tree-leaves">
                  {bed.map((l) => (
                    <li key={`${l.kind}:${l.id}`}>
                      <span className="tree-kind">{KIND_SAYS[l.kind]}</span> {l.name}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : (
            <TrunkForm
              rows={data.rows}
              onGrown={async (id) => {
                await load()
                setPicked(id)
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
