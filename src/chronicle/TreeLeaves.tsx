import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { fileThing, isWhy } from './branchCloud'
import { fileTargets, hiddenHere, type BranchNode, type ChronicleBranch } from './branches'
import type { FiledLeaf } from './treeFiled'
import { KIND_MANY, KIND_SAYS, type Leaf } from './treeWords'

/** rows shown at once: the panel's other sections are under this list, and a phone scrolls past it */
export const FILED_PAGE = 8

const keyOf = (l: Pick<Leaf, 'kind' | 'id'>) => `${l.kind}:${l.id}`
const others = (n: number) => (n === 1 ? '1 other thing is' : `${n} other things are`)

/** a question waiting for a yes: `opens` when it would start showing, else it would stop */
type Ask = { leaf: FiledLeaf; from: string | null; to: string | null; opens: boolean }

/**
 * What is filed on a branch, each thing with a way out of it: Move, to another branch, and Unfile,
 * back to the Root Bed.
 *
 * ⚠️ IT ASKS IN BOTH DIRECTIONS, AND ONLY ONE OF THEM IS THE SERVER'S QUESTION. Taking a shared
 * thing out of a private branch would start showing it, so chronicle_file changes nothing and says
 * so; that answer is the question. Moving one INTO a private branch only hides more, which the
 * server allows at once, but somebody tidying their tree would not expect a goal to leave their
 * profile, so it is asked here first, in the Root Bed's own words (TreeTriage). A yes to the second
 * question is never passed on as a yes to the first: if the branch was opened in another tab in
 * between, the server asks again.
 *
 * ⚠️ AND A PRESS CAN BE TAKEN BACK. Unfile is one press beside Move on a phone, and what it takes
 * out is not always somewhere it can be filed from again: a finished goal, an archived activity and
 * a note older than the room reads are in no list but this one. So the line that says where a thing
 * went carries "Put it back".
 *
 * ⚠️ EVERY PRESS HERE GREYS OR REMOVES THE BUTTON THAT WAS PRESSED, and a browser then puts the
 * keyboard at the top of the page. `land` says where it goes instead, and `[data-land]` marks the
 * places. Somebody who has gone elsewhere on the page meanwhile is left where they are.
 */
export function TreeLeaves({
  rows,
  node,
  leaves,
  only,
  locked: panelBusy,
  onChanged,
}: {
  rows: readonly ChronicleBranch[]
  node: BranchNode
  /** everything filed here, whatever the filter strip is showing */
  leaves: readonly FiledLeaf[]
  /** the one kind the filter strip is showing, or null for all of them */
  only: Leaf['kind'] | null
  /** the panel is saving something else */
  locked: boolean
  /** reload the tree; resolves when it has */
  onChanged: () => Promise<void>
}) {
  const ids = useId()
  const root = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(FILED_PAGE)
  const [busy, setBusy] = useState(false)
  /** the row whose list of places is open, and the place chosen in it */
  const [moving, setMoving] = useState<string | null>(null)
  const [to, setTo] = useState('')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [say, setSay] = useState<{
    ok: boolean
    text: string
    back: Omit<Ask, 'opens'> | null
  } | null>(null)
  const [land, setLand] = useState<{ at: string } | null>(null)

  const targets = useMemo(
    () => fileTargets(rows as ChronicleBranch[]).filter((t) => t.id !== node.id),
    [rows, node.id],
  )
  const listed = only ? leaves.filter((l) => l.kind === only) : leaves
  const visible = listed.slice(0, shown)
  const unlisted = leaves.length - listed.length
  const locked = busy || panelBusy || ask != null
  const chosen = targets.find((t) => t.id === to)

  useEffect(() => {
    const list = root.current
    if (!land || !list) return
    /* ⚠️ AROUND THE LIST IS NOT ELSEWHERE. Safari does not focus a button that is clicked: the
       focus goes to the nearest thing around it that takes one, which here is the page's <main>.
       Asked only whether it was the body, that read as somebody who had moved on (WebKit, 24 Dec) */
    const on = document.activeElement
    if (on && !on.contains(list) && !list.contains(on)) return
    const spots = [...list.querySelectorAll<HTMLElement>('[data-land]')]
    const spot = spots.find((el) => el.dataset.land === land.at)
    ;(spot ?? spots.find((el) => el.dataset.land === 'head'))?.focus()
  }, [land])

  const spotFor = (leaf: FiledLeaf, dest: string | null) =>
    `${keyOf(leaf)}/${dest == null ? 'unfile' : 'move'}`

  const question = (q: Ask) => {
    setMoving(null)
    setAsk(q)
    setLand({ at: 'ask' })
  }

  /**
   * File `leaf` at `dest`, or ask first. `agreed` is the question that has just been answered yes,
   * or 'back' for undoing the last press, which nobody needs to be asked about twice.
   */
  const put = async (
    leaf: FiledLeaf,
    from: string | null,
    dest: string | null,
    agreed: '' | 'hides' | 'opens' | 'back' = '',
  ) => {
    setSay(null)
    if (!agreed && leaf.wide && !hiddenHere(rows, from) && hiddenHere(rows, dest)) {
      question({ leaf, from, to: dest, opens: false })
      return
    }
    setBusy(true)
    /* a dropped connection can throw rather than answer */
    const r = await fileThing(leaf.kind, leaf.id, dest, agreed === 'opens').catch(() => ({
      why: 'that did not move — check your connection',
    }))
    if (!isWhy(r) && !r.ok) {
      setBusy(false)
      question({ leaf, from, to: dest, opens: true })
      return
    }
    setMoving(null)
    setAsk(null)
    if (isWhy(r)) setSay({ ok: false, text: r.why, back: null })
    else
      setSay({
        ok: true,
        text: went(leaf, dest),
        /* an archived branch takes nothing back, and putting back is not itself put back */
        back: dest === node.id || node.shut ? null : { leaf, from: dest, to: from },
      })
    /* a refusal reloads too: it means this list and the account no longer agree */
    await onChanged()
    setBusy(false)
    setLand({ at: isWhy(r) ? spotFor(leaf, dest) : 'head' })
  }

  const went = (leaf: FiledLeaf, dest: string | null) =>
    dest === node.id
      ? `${leaf.name} is back here.`
      : dest != null
        ? `${leaf.name} is in ${targets.find((t) => t.id === dest)?.name ?? 'the other branch'}.`
        : leaf.waits
          ? `${leaf.name} is in the Root Bed.`
          : `${leaf.name} is out of this branch.`

  const stop = (at: string) => {
    setMoving(null)
    setAsk(null)
    setLand({ at })
  }
  const onEscape = (at: string) => (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || busy) return
    e.preventDefault()
    e.stopPropagation()
    stop(at)
  }

  /** what a yes does, which is also what the question ends by asking */
  const yes = (q: Ask) =>
    q.to == null ? 'Unfile it' : q.to === node.id ? 'Put it back' : 'Move it'
  const asking = ask && (
    <div
      className="tree-ask"
      role="group"
      aria-labelledby={`${ids}-ask`}
      onKeyDown={onEscape(spotFor(ask.leaf, ask.to))}
    >
      <p id={`${ids}-ask`} tabIndex={-1} data-land="ask">
        {ask.opens
          ? `${ask.leaf.name} would start showing to the people its own setting names. `
          : `${ask.leaf.name} is shared now. A private branch hides it from the people who see it. `}
        {yes(ask)}?
      </p>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() => void put(ask.leaf, ask.from, ask.to, ask.opens ? 'opens' : 'hides')}
      >
        {yes(ask)}
      </button>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={busy}
        onClick={() => stop(spotFor(ask.leaf, ask.to))}
      >
        Leave it
      </button>
    </div>
  )
  /* the question goes under the thing it is about, or up here once that thing has left the list */
  const asked = ask && visible.some((l) => keyOf(l) === keyOf(ask.leaf)) ? keyOf(ask.leaf) : null

  return (
    <div ref={root} className="tree-filed">
      <h4 tabIndex={-1} data-land="head">
        Filed here
      </h4>
      {say && (
        <div className="tree-row">
          <p
            className={say.ok ? 'muted tree-small tree-filed-say' : 'tree-why tree-filed-say'}
            role={say.ok ? 'status' : 'alert'}
          >
            {say.text}
          </p>
          {say.back && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={locked}
              onClick={() => void put(say.back!.leaf, say.back!.from, say.back!.to, 'back')}
            >
              Put it back
            </button>
          )}
        </div>
      )}
      {asking && asked == null && asking}

      {leaves.length === 0 ? (
        <p className="muted tree-small">Nothing yet.</p>
      ) : (
        unlisted > 0 && (
          <p className="muted tree-small">
            {listed.length === 0
              ? `No ${KIND_MANY[only!]} here. ${others(unlisted)} filed here.`
              : `Only ${KIND_MANY[only!]} are showing. ${others(unlisted)} filed here too.`}
          </p>
        )
      )}

      {visible.length > 0 && (
        <ul className="tree-filed-list">
          {visible.map((l) => {
            const k = keyOf(l)
            /* with its own list unread, what it is and who sees it are not known: nothing to press */
            const loose = l.known || l.kind === 'note'
            return (
              <li key={k} className="tree-filed-row">
                <span className="tree-filed-what">
                  <span className="tree-kind">{KIND_SAYS[l.kind]}</span>{' '}
                  <span className="tree-filed-name">{l.name}</span>
                  {l.away && <span className="tree-badge">{l.away}</span>}
                  {l.wide && !node.hidden && <span className="tree-badge">Shared</span>}
                  {!loose && <span className="muted tree-small">Its name did not load.</span>}
                </span>
                {loose && (
                  <span className="tree-filed-acts">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      data-land={`${k}/move`}
                      aria-label={`Move ${l.name}`}
                      aria-expanded={moving === k}
                      aria-describedby={targets.length === 0 ? `${ids}-nowhere` : undefined}
                      disabled={locked || targets.length === 0}
                      onClick={() => {
                        setSay(null)
                        setTo('')
                        setMoving(moving === k ? null : k)
                        if (moving !== k) setLand({ at: 'to' })
                      }}
                    >
                      Move
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      data-land={`${k}/unfile`}
                      aria-label={`Unfile ${l.name}`}
                      disabled={locked}
                      onClick={() => void put(l, node.id, null)}
                    >
                      Unfile
                    </button>
                  </span>
                )}
                {moving === k && (
                  <span className="tree-row tree-filed-to" onKeyDown={onEscape(`${k}/move`)}>
                    <select
                      data-land="to"
                      aria-label={`Where to move ${l.name}`}
                      value={to}
                      disabled={locked}
                      onChange={(e) => setTo(e.target.value)}
                    >
                      <option value="">Move to…</option>
                      {targets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {'– '.repeat(t.depth - 1) + t.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn"
                      disabled={locked || !chosen}
                      onClick={() => chosen && void put(l, node.id, chosen.id)}
                    >
                      Move it
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={locked}
                      onClick={() => stop(`${k}/move`)}
                    >
                      Cancel
                    </button>
                  </span>
                )}
                {asked === k && asking}
              </li>
            )
          })}
        </ul>
      )}
      {listed.length > shown && (
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            /* the last press takes the button away, so the keyboard goes to the first new row */
            if (listed.length <= shown + FILED_PAGE)
              setLand({ at: `${keyOf(listed[shown])}/unfile` })
            setShown((n) => n + FILED_PAGE)
          }}
        >
          Show {Math.min(FILED_PAGE, listed.length - shown)} more
        </button>
      )}
      {listed.length > 0 && targets.length === 0 && (
        <p id={`${ids}-nowhere`} className="muted tree-small">
          There is no other branch to move things to.
        </p>
      )}
      {listed.some((l) => l.away) && (
        <p className="muted tree-small">
          Finished and archived things are not in the number beside a branch.
        </p>
      )}
    </div>
  )
}
