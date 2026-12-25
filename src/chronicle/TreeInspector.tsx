import { useEffect, useId, useRef, useState } from 'react'
import {
  BRANCH_LIMIT,
  btrim,
  chars,
  flatten,
  branchTree,
  hiddenHere,
  moveTargets,
  privateAfterMove,
  whyNotCreate,
  whyNotDrop,
  whyNotRename,
  whyNotWords,
  type BranchNode,
  type ChronicleBranch,
} from './branches'
import {
  archiveBranch,
  dropBranch,
  isWhy,
  moveBranch,
  saveBranch,
  setBranchPrivate,
} from './branchCloud'
import type { Season } from './vitality'
import { TreeLeaves } from './TreeLeaves'
import { TreeTerms } from './TreeTerms'
import { whichShow, type FiledLeaf } from './treeFiled'
import { SEASON_SAYS, type Leaf } from './treeWords'
import './treePanel.css'

const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`

/**
 * One branch, and everything that can be done to it.
 *
 * ⚠️ EVERY REFUSAL IS CHECKED HERE FIRST AND SAID IN THE SERVER'S WORDS, from branches.ts, so a
 * button that cannot work is greyed with its reason under it rather than pressed and refused. The
 * server still decides: a refusal that comes back anyway (another tab, a race) is shown as it came.
 *
 * ⚠️ OPENING ASKS, CLOSING DOES NOT, and that asymmetry is the server's, not this file's. Making a
 * branch private can only show less; opening it can show more, so the switch answers how many
 * things would start reaching people and nothing changes until the second press says yes.
 */
export function TreeInspector({
  rows,
  node,
  season,
  leaves,
  only,
  onChanged,
  onSelect,
  onDropped,
}: {
  rows: readonly ChronicleBranch[]
  node: BranchNode
  season: Season
  /** everything filed here, whatever the filter strip is showing: opening and dropping count it all */
  leaves: readonly FiledLeaf[]
  /** the one kind the filter strip is showing, or null for all of them */
  only: Leaf['kind'] | null
  /** reload the tree; resolves when it has */
  onChanged: () => Promise<void>
  onSelect: (id: string) => void
  onDropped: () => void
}) {
  const ids = useId()
  const head = useRef<HTMLHeadingElement>(null)
  const [why, setWhy] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(node.name)
  const [about, setAbout] = useState(node.description)
  const [to, setTo] = useState<string>('')
  const [child, setChild] = useState('')
  /** how many things opening would show, once the server has said */
  const [opening, setOpening] = useState<number | null>(null)
  /** 'sure' before the first drop press is answered, a count once the server has asked */
  const [dropping, setDropping] = useState<'sure' | number | null>(null)

  /* a different branch is a different form: nothing typed for one may be saved onto another */
  useEffect(() => {
    setName(node.name)
    setAbout(node.description)
    setTo('')
    setChild('')
    setOpening(null)
    setDropping(null)
    setWhy(null)
  }, [node.id, node.name, node.description])

  const run = async (go: () => Promise<string | null>) => {
    setBusy(true)
    setWhy(null)
    const no = await go()
    setWhy(no)
    await onChanged()
    setBusy(false)
    return no
  }

  const renameNo = btrim(name) === node.name ? null : whyNotRename(rows, node.id, name)
  const aboutNo = whyNotWords({ description: about, creating: false })
  const childNo = btrim(child) === '' ? null : whyNotCreate(rows, node.id, child)
  const dropNo = whyNotDrop(rows, node.id)
  const parentHidden = node.parent != null && hiddenHere(rows, node.parent)
  const targets = moveTargets(rows as ChronicleBranch[], node.id)
  const named = new Map(flatten(branchTree(rows as ChronicleBranch[])).map((n) => [n.id, n]))
  const toId = to === '' ? undefined : to === 'trunk' ? null : to
  /* which ones: the number alone leaves somebody to work out which two of nine it means */
  const which = (n: number) => {
    const said = whichShow(leaves, n)
    return said && `: ${said}`
  }
  const closesOnMove = toId !== undefined && !node.private && privateAfterMove(rows, node.id, toId)

  return (
    <section className="tree-inspector" aria-labelledby={`${ids}-h`}>
      <h3 id={`${ids}-h`} ref={head} tabIndex={-1} className="tree-inspector-name">
        {node.name}
      </h3>
      <p className="tree-badges">
        <span className={'tree-badge' + (node.hidden ? ' is-private' : ' is-open')}>
          {node.hidden ? 'Private' : 'Open'}
        </span>
        {node.shut && (
          <span className="tree-badge">
            {node.archived ? 'Archived' : 'Inside an archived branch'}
          </span>
        )}
        <span className="muted">{SEASON_SAYS[season]}</span>
      </p>
      <p className="muted tree-small">
        {node.hidden
          ? 'Only you see what is filed here, whatever its own setting says.'
          : 'Each thing filed here shows to whoever its own setting names.'}
      </p>

      {why && (
        <p className="tree-why" role="alert">
          {why}
        </p>
      )}

      {/* ── what is here ── */}
      <TreeLeaves
        /* another branch is another list: no half-made move or "Put it back" may cross over */
        key={node.id}
        rows={rows}
        node={node}
        leaves={leaves}
        only={only}
        locked={busy}
        onChanged={onChanged}
      />

      {/* ── privacy ── */}
      <h4>Who sees it</h4>
      {node.private ? (
        opening == null ? (
          <>
            <button
              type="button"
              className="btn"
              disabled={busy || parentHidden}
              aria-describedby={parentHidden ? `${ids}-shut` : undefined}
              onClick={() =>
                void run(async () => {
                  const r = await setBranchPrivate(node.id, false, false)
                  if (isWhy(r)) return r.why
                  if (!r.ok) setOpening(r.widens)
                  return null
                })
              }
            >
              Open it
            </button>
            {parentHidden && (
              <p id={`${ids}-shut`} className="muted tree-small">
                It is inside a private branch. Open that one first.
              </p>
            )}
          </>
        ) : (
          <div className="tree-ask" role="group" aria-labelledby={`${ids}-ask`}>
            <p id={`${ids}-ask`}>
              {things(opening)} filed here would start showing to the people their own settings name
              {which(opening)}. Open it?
            </p>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const r = await setBranchPrivate(node.id, false, true)
                  setOpening(null)
                  return isWhy(r) ? r.why : null
                })
              }
            >
              Open it
            </button>{' '}
            <button type="button" className="btn btn-ghost" onClick={() => setOpening(null)}>
              Keep it private
            </button>
          </div>
        )
      ) : (
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const r = await setBranchPrivate(node.id, true, false)
              return isWhy(r) ? r.why : null
            })
          }
        >
          Make it private
        </button>
      )}

      {/* ── words ── */}
      <h4>Name and words</h4>
      <form
        className="tree-row"
        onSubmit={(e) => {
          e.preventDefault()
          if (renameNo || btrim(name) === node.name) return
          void run(async () => {
            const r = await saveBranch({ id: node.id, name })
            return isWhy(r) ? r.why : null
          })
        }}
      >
        <label htmlFor={`${ids}-name`} className="sr-only">
          Name
        </label>
        <input
          id={`${ids}-name`}
          value={name}
          maxLength={BRANCH_LIMIT.name + 10}
          onChange={(e) => setName(e.target.value)}
          aria-describedby={renameNo ? `${ids}-name-no` : undefined}
        />
        <button
          type="submit"
          className="btn"
          disabled={busy || !!renameNo || btrim(name) === node.name}
        >
          Rename
        </button>
      </form>
      {renameNo && (
        <p id={`${ids}-name-no`} className="tree-why">
          {renameNo}
        </p>
      )}

      <div className="tree-label">
        <label htmlFor={`${ids}-about`}>What it is for</label>
        <span id={`${ids}-about-n`} className={aboutNo ? 'tree-why' : 'muted'}>
          {chars(btrim(about))} / {BRANCH_LIMIT.description}
        </span>
      </div>
      <textarea
        id={`${ids}-about`}
        aria-describedby={`${ids}-about-n`}
        rows={2}
        value={about}
        onChange={(e) => setAbout(e.target.value)}
      />
      <button
        type="button"
        className="btn btn-ghost"
        disabled={busy || !!aboutNo || btrim(about) === node.description}
        onClick={() =>
          void run(async () => {
            /* '' clears it; this is the one place that means to */
            const r = await saveBranch({ id: node.id, description: btrim(about) })
            return isWhy(r) ? r.why : null
          })
        }
      >
        Save
      </button>
      {aboutNo && <p className="tree-why">{aboutNo}</p>}

      <TreeTerms
        label="Keywords"
        hint="Words that mean this branch. Suggestions match on them."
        terms={node.keywords}
        onSave={async (keywords) => {
          const r = await saveBranch({ id: node.id, keywords })
          await onChanged()
          return isWhy(r) ? r.why : null
        }}
      />
      <TreeTerms
        label="Other words for it"
        hint="Weaker than a keyword: a word or a short phrase."
        terms={node.synonyms}
        onSave={async (synonyms) => {
          const r = await saveBranch({ id: node.id, synonyms })
          await onChanged()
          return isWhy(r) ? r.why : null
        }}
      />

      {/* ── place ── */}
      <h4>Where it grows</h4>
      <div className="tree-row">
        <label htmlFor={`${ids}-to`} className="sr-only">
          Move to
        </label>
        <select
          id={`${ids}-to`}
          value={to}
          onChange={(e) => setTo(e.target.value)}
          disabled={busy || targets.length === 0}
        >
          <option value="">{targets.length ? 'Move to…' : 'Nowhere else it fits'}</option>
          {targets.map((t) =>
            t == null ? (
              <option key="trunk" value="trunk">
                The trunk
              </option>
            ) : (
              <option key={t} value={t}>
                {'– '.repeat(named.get(t)!.depth - 1) + named.get(t)!.name}
              </option>
            ),
          )}
        </select>
        <button
          type="button"
          className="btn"
          disabled={busy || toId === undefined}
          onClick={() =>
            void run(async () => {
              const r = await moveBranch(node.id, toId ?? null)
              setTo('')
              return isWhy(r) ? r.why : null
            })
          }
        >
          Move
        </button>
      </div>
      {closesOnMove && (
        <p className="muted tree-small">It becomes private there, and so does everything in it.</p>
      )}

      <form
        className="tree-row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!btrim(child) || childNo) return
          void (async () => {
            let grown: string | null = null
            await run(async () => {
              const r = await saveBranch({ parent: node.id, name: child })
              if (isWhy(r)) return r.why
              setChild('')
              grown = r.id
              return null
            })
            /* once the tree has been read again and has it: a branch that is not in the tree yet
               is one the room lets go of, and this panel would close on the press that grew it */
            if (grown) onSelect(grown)
          })()
        }}
      >
        <label htmlFor={`${ids}-child`} className="sr-only">
          New branch inside {node.name}
        </label>
        <input
          id={`${ids}-child`}
          value={child}
          placeholder="New branch inside"
          maxLength={BRANCH_LIMIT.name + 10}
          onChange={(e) => setChild(e.target.value)}
        />
        <button type="submit" className="btn" disabled={busy || !btrim(child) || !!childNo}>
          Grow it
        </button>
      </form>
      {childNo && <p className="tree-why">{childNo}</p>}

      {/* ── putting it away ── */}
      <h4>Put it away</h4>
      <div className="tree-row">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() =>
            void run(async () => (await archiveBranch(node.id, !node.archived))?.why ?? null)
          }
        >
          {node.archived ? 'Bring it back' : 'Archive'}
        </button>
        {dropping == null && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy || !!dropNo}
            aria-describedby={dropNo ? `${ids}-drop-no` : undefined}
            onClick={() => setDropping('sure')}
          >
            Drop
          </button>
        )}
      </div>
      {node.archived && (
        <p className="muted tree-small">
          Archived: nothing new can be filed in it. Who sees it is unchanged.
        </p>
      )}
      {dropNo && (
        <p id={`${ids}-drop-no`} className="muted tree-small">
          {dropNo}
        </p>
      )}
      {dropping != null && (
        <div className="tree-ask" role="group" aria-labelledby={`${ids}-drop-ask`}>
          <p id={`${ids}-drop-ask`}>
            {dropping === 'sure'
              ? `Drop ${node.name}? What is filed in it goes back to the Root Bed.`
              : `${things(dropping)} in it would start showing to the people their own settings name${which(dropping)}. Drop it anyway?`}
          </p>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() =>
              void (async () => {
                setBusy(true)
                const r = await dropBranch(node.id, dropping !== 'sure')
                if (isWhy(r)) {
                  setWhy(r.why)
                  setDropping(null)
                } else if (!r.ok) setDropping(r.widens)
                else {
                  await onChanged()
                  setBusy(false)
                  onDropped()
                  return
                }
                setBusy(false)
              })()
            }
          >
            Drop it
          </button>{' '}
          <button type="button" className="btn btn-ghost" onClick={() => setDropping(null)}>
            Keep it
          </button>
        </div>
      )}
    </section>
  )
}
