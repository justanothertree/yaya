import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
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
import { Caret, SeasonMark } from './TreeMarks'
import { TreeTerms } from './TreeTerms'
import { whichShow, type FiledLeaf } from './treeFiled'
import { useLand } from './treeLand'
import { SEASON_SAYS, type Leaf } from './treeWords'
import './treePanel.css'

const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`

/** the parts of the panel, each of which says its own refusals */
type Part = 'see' | 'inside' | 'words' | 'place' | 'away'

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
 *
 * ⚠️ WHAT IS READ COMES FIRST AND WHAT IS SET ONCE IS FOLDED. Everything here used to be open, and
 * a phone scrolled two screens of form to get past it. Where the branch is, what it is for, what is
 * filed on it, what grows inside it and who sees it stay open; its names, its place and putting it
 * away are three lines until one is pressed. Which are open is kept while you go from branch to
 * branch, so renaming five of them opens the fold once.
 *
 * ⚠️ A REFUSAL IS SAID WHERE THE PRESS WAS. It was said once, at the top, which is off the screen
 * from the bottom of this panel on any phone.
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
  const root = useRef<HTMLElement>(null)
  const land = useLand(root, 'name')
  const [why, setWhy] = useState<{ at: Part; text: string } | null>(null)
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
    setTo('')
    setChild('')
    setOpening(null)
    setDropping(null)
    setWhy(null)
  }, [node.id])
  /* ⚠️ EACH FIELD FOLLOWS ITS OWN COLUMN. One effect filled both from the branch whenever either
     changed, so pressing Rename put the old description back over a new one not saved yet */
  useEffect(() => setName(node.name), [node.id, node.name])
  useEffect(() => setAbout(node.description), [node.id, node.description])

  /** save something in one part of the panel; `then` is where the keyboard goes, if not to its name */
  const run = async (at: Part, go: () => Promise<string | null>, then: () => string = () => at) => {
    setBusy(true)
    setWhy(null)
    const no = await go()
    setWhy(no == null ? null : { at, text: no })
    await onChanged()
    setBusy(false)
    land(then())
  }
  const refused = (at: Part) =>
    why?.at === at && (
      <p className="tree-why" role="alert">
        {why.text}
      </p>
    )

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
  const above: BranchNode[] = []
  for (let up = node.parent; up && named.has(up); up = named.get(up)!.parent)
    above.unshift(named.get(up)!)
  const closesOnMove = toId !== undefined && !node.private && privateAfterMove(rows, node.id, toId)

  return (
    <section ref={root} className="tree-inspector" aria-labelledby={`${ids}-h`}>
      <header className="tree-about">
        <p className="tree-path">
          {above.length === 0 ? (
            'On the trunk'
          ) : (
            <>
              In{' '}
              {above.map((up, i) => (
                <span key={up.id}>
                  {i > 0 && <span aria-hidden="true"> › </span>}
                  <button type="button" onClick={() => onSelect(up.id)}>
                    {up.name}
                  </button>
                </span>
              ))}
            </>
          )}
        </p>
        <h3 id={`${ids}-h`} tabIndex={-1} data-land="name" className="tree-inspector-name">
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
          <span className="tree-season muted">
            <SeasonMark season={season} />
            {SEASON_SAYS[season]}
          </span>
        </p>
        {node.description && <p className="tree-words">{node.description}</p>}
      </header>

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

      {/* ── what grows on it: nothing can, on a branch as deep as they go ── */}
      {node.depth < BRANCH_LIMIT.depth && (
        <div className="tree-part">
          <h4 tabIndex={-1} data-land="inside">
            Branches inside
          </h4>
          {node.children.length > 0 && (
            <ul className="tree-inside">
              {node.children.map((c) => (
                <li key={c.id}>
                  <button type="button" className="btn btn-ghost" onClick={() => onSelect(c.id)}>
                    {c.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="tree-row"
            onSubmit={(e) => {
              e.preventDefault()
              if (!btrim(child) || childNo) return
              void (async () => {
                let grown: string | null = null
                await run('inside', async () => {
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
          {refused('inside')}
        </div>
      )}

      {/* ── privacy ── */}
      <div className="tree-part">
        <h4 tabIndex={-1} data-land="see">
          Who sees it
        </h4>
        <p className="muted tree-small">
          {node.hidden
            ? 'Only you see what is filed here, whatever its own setting says.'
            : 'Each thing filed here shows to whoever its own setting names.'}
        </p>
        {node.private ? (
          opening == null ? (
            <>
              <button
                type="button"
                className="btn"
                data-land="open"
                disabled={busy || parentHidden}
                aria-describedby={parentHidden ? `${ids}-shut` : undefined}
                onClick={() => {
                  let asks = false
                  void run(
                    'see',
                    async () => {
                      const r = await setBranchPrivate(node.id, false, false)
                      if (isWhy(r)) return r.why
                      asks = !r.ok
                      if (!r.ok) setOpening(r.widens)
                      return null
                    },
                    () => (asks ? 'see-ask' : 'see'),
                  )
                }}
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
              <p id={`${ids}-ask`} tabIndex={-1} data-land="see-ask">
                {things(opening)} filed here would start showing to the people their own settings
                name
                {which(opening)}. Open it?
              </p>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() =>
                  void run('see', async () => {
                    const r = await setBranchPrivate(node.id, false, true)
                    setOpening(null)
                    return isWhy(r) ? r.why : null
                  })
                }
              >
                Open it
              </button>{' '}
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setOpening(null)
                  land('open')
                }}
              >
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
              void run('see', async () => {
                const r = await setBranchPrivate(node.id, true, false)
                return isWhy(r) ? r.why : null
              })
            }
          >
            Make it private
          </button>
        )}
        {refused('see')}
      </div>

      {/* ── words ── */}
      <Fold title="Name and words" at="words">
        <form
          className="tree-row"
          onSubmit={(e) => {
            e.preventDefault()
            if (renameNo || btrim(name) === node.name) return
            void run('words', async () => {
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
          rows={3}
          value={about}
          onChange={(e) => setAbout(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy || !!aboutNo || btrim(about) === node.description}
          onClick={() =>
            void run('words', async () => {
              /* '' clears it; this is the one place that means to */
              const r = await saveBranch({ id: node.id, description: btrim(about) })
              return isWhy(r) ? r.why : null
            })
          }
        >
          Save
        </button>
        {aboutNo && <p className="tree-why">{aboutNo}</p>}
        {refused('words')}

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
      </Fold>

      {/* ── place ── */}
      <Fold title="Where it grows" at="place">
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
              void run('place', async () => {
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
          <p className="muted tree-small">
            It becomes private there, and so does everything in it.
          </p>
        )}
        {refused('place')}
      </Fold>

      {/* ── putting it away ── */}
      <Fold title="Put it away" at="away">
        <div className="tree-row">
          <button
            type="button"
            className="btn btn-ghost"
            data-land="archive"
            disabled={busy}
            onClick={() =>
              void run(
                'away',
                async () => (await archiveBranch(node.id, !node.archived))?.why ?? null,
                () => 'archive',
              )
            }
          >
            {node.archived ? 'Bring it back' : 'Archive'}
          </button>
          {dropping == null && (
            <button
              type="button"
              className="btn btn-ghost"
              data-land="drop"
              disabled={busy || !!dropNo}
              aria-describedby={dropNo ? `${ids}-drop-no` : undefined}
              onClick={() => {
                setDropping('sure')
                land('drop-ask')
              }}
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
            <p id={`${ids}-drop-ask`} tabIndex={-1} data-land="drop-ask">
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
                    setWhy({ at: 'away', text: r.why })
                    setDropping(null)
                    land('drop')
                  } else if (!r.ok) {
                    setDropping(r.widens)
                    land('drop-ask')
                  } else {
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
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setDropping(null)
                land('drop')
              }}
            >
              Keep it
            </button>
          </div>
        )}
        {refused('away')}
      </Fold>
    </section>
  )
}

/** a part of the panel that is one line until it is pressed */
function Fold({ title, at, children }: { title: string; at: Part; children: ReactNode }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  return (
    <div className="tree-part is-fold">
      <h4 className="tree-fold">
        <button
          type="button"
          data-land={at}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          <Caret open={open} />
          {title}
        </button>
      </h4>
      {/* kept while it is shut, so a word half typed is still there when it opens again */}
      <div id={id} className="tree-fold-in" hidden={!open}>
        {children}
      </div>
    </div>
  )
}
