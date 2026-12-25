import {
  memo,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import type { BranchNode, Filed } from './branches'
import { Caret, PotMark, SeasonMark } from './TreeMarks'
import { shutAbove, treeKey, typeAhead, visibleOrder, type Found } from './treeNav'
import { SEASON_SAYS } from './treeWords'
import type { Season } from './vitality'

/** a search box is worth its row from this many branches; with fewer the list is the search */
export const FIND_FROM = 8

/** how long a pause ends a typed name, in ms: the WAI-ARIA tree's own half a second, and a little */
const TYPED_FOR = 600

const KINDS: Array<[keyof Filed, string, string]> = [
  ['notes', 'note', 'notes'],
  ['goals', 'goal', 'goals'],
  ['routines', 'routine', 'routines'],
  ['activities', 'activity', 'activities'],
]

/** what is filed on a branch, in words: "2 notes, 1 goal" */
const filedSays = (f: Filed): string => {
  const said = KINDS.filter(([k]) => f[k] > 0).map(([k, one, many]) =>
    f[k] === 1 ? `1 ${one}` : `${f[k]} ${many}`,
  )
  return said.length ? said.join(', ') : 'Nothing filed'
}

/**
 * The branches as a list: the Root Bed, a search once there are enough branches to need one, and
 * the tree itself as a WAI-ARIA tree view.
 *
 * ⚠️ THIS IS THE KEYBOARD'S WAY THROUGH THE PICTURE, AND THE PICTURE STAYS A PICTURE. TreeCanopy's
 * own note says why nothing there takes focus: a second, worse list announcing coordinates. So the
 * arrows move through this list, one tab stop for the whole tree, and the canopy rings the limb the
 * keyboard is on (`onCursor`) and dims what a search did not find. A keyboard reaches every limb,
 * and the pot, and sees where it is on the tree as it goes.
 *
 * ⚠️ WHICH BRANCHES ARE CLOSED, WHERE THE KEYBOARD IS AND WHAT WAS SEARCHED LIVE IN MEMORY, for the
 * same reason the open branch does (TreeOfLife): a branch's name is as private as the branch, and a
 * search is a name being typed. Nothing here goes into the address, storage or history.
 */
export function TreeBranches({
  headRef,
  tree,
  nodes,
  counts,
  seasons,
  bed,
  picked,
  onPick,
  onOpen,
  outline,
  query,
  onQuery,
  found,
  onCursor,
}: {
  headRef: RefObject<HTMLHeadingElement | null>
  tree: readonly BranchNode[]
  nodes: readonly BranchNode[]
  /** how many leaves each branch has, from what the filter strip lets through */
  counts: ReadonlyMap<string, number>
  seasons: ReadonlyMap<string, Season>
  /** how many things wait in the Root Bed */
  bed: number
  /** a branch id, '' for the Root Bed, null for nothing */
  picked: string | null
  /** pick it, or let it go if it is the one picked */
  onPick: (id: string) => void
  /** open it, and never let it go: what the search box's Enter asks for */
  onOpen: (id: string) => void
  /** the text view: what the picture says, in words */
  outline: boolean
  query: string
  onQuery: (q: string) => void
  found: Found | null
  /** where the keyboard is, for the picture: a branch id, '' for the Root Bed, null for nowhere */
  onCursor: (id: string | null) => void
}) {
  const ids = useId()
  const listRef = useRef<HTMLUListElement>(null)
  const [shut, setShut] = useState<ReadonlySet<string>>(() => new Set())
  const [cursor, setCursor] = useState<string | null>(null)
  const typed = useRef({ text: '', at: -Infinity })

  const order = useMemo(() => visibleOrder(tree, shut, found), [tree, shut, found])
  const has = (id: string | null) => id != null && order.some((n) => n.id === id)
  /* one tab stop for the whole tree: where the keyboard last was, else the open branch, else the top */
  const stop = has(cursor) ? cursor : has(picked) ? picked : (order[0]?.id ?? null)

  /**
   * ⚠️ PICKING A LIMB INSIDE A CLOSED BRANCH OPENS THE WAY TO IT, ONCE. Compared with the last pick
   * rather than run on every draw, so closing a branch above the open one again is allowed to stay
   * closed: a flag would also misfire under StrictMode's second mount (CLAUDE.md §2).
   *
   * ⚠️ AND IN THE SAME DRAW AS THE PICK, NOT IN AN EFFECT AFTER IT. The panel under this list is
   * brought into view as the pick is drawn (treeReveal.ts), and lines opening one draw later would
   * push it back down.
   */
  const [was, setWas] = useState<string | null>(null)
  if (picked !== was) {
    setWas(picked)
    const above = shutAbove(nodes, shut, picked)
    if (above.length) {
      const next = new Set(shut)
      for (const id of above) next.delete(id)
      setShut(next)
    }
  }

  /**
   * From a laptop's width a long list scrolls in a box of its own (treePanel.css), so a branch
   * picked in the picture can be out of it. Only the box is moved, never the page; and where the
   * list is as tall as its branches there is no box, and nothing to do.
   */
  useLayoutEffect(() => {
    const box = listRef.current
    const line = box?.querySelector('[aria-selected="true"] > .tree-item')
    if (!box || !line || box.scrollHeight <= box.clientHeight) return
    const [b, l] = [box.getBoundingClientRect(), line.getBoundingClientRect()]
    if (l.top < b.top) box.scrollTop -= b.top - l.top + 4
    else if (l.bottom > b.bottom) box.scrollTop += l.bottom - b.bottom + 4
  }, [picked])

  const item = (id: string) =>
    [...(listRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])].find(
      (el) => el.dataset.branch === id,
    )
  const focusOn = (id: string) => {
    setCursor(id)
    item(id)?.focus()
  }
  /* what a closed list would leave: only the branches on the trunk */
  const parents = useMemo(() => nodes.filter((n) => n.children.length > 0), [nodes])
  const allShut = parents.every((n) => shut.has(n.id))
  const toggle = (id: string, open: boolean) =>
    setShut((s) => {
      const next = new Set(s)
      if (open) next.delete(id)
      else next.add(id)
      return next
    })

  const onKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const at = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')?.dataset.branch
    if (!at) return
    const move = treeKey(e.key, at, order, shut, found != null)
    if (move) {
      e.preventDefault()
      if (move.open) toggle(move.open, true)
      if (move.close) toggle(move.close, false)
      if (move.pick) onPick(move.pick)
      if (move.focus) focusOn(move.focus)
      return
    }
    if (e.key.length !== 1 || e.key === ' ') return
    const was = typed.current
    let text = e.timeStamp - was.at < TYPED_FOR ? was.text + e.key : e.key
    let to = typeAhead(order, at, text)
    /* "w" then "m" quickly is somebody going to Music, not looking for a name that starts "wm" */
    if (!to && text.length > 1) to = typeAhead(order, at, (text = e.key))
    typed.current = { text, at: e.timeStamp }
    if (to) {
      e.preventDefault()
      focusOn(to)
    }
  }

  /* the picture rings what the KEYBOARD is on, so a click (which focuses too) is not ringed twice */
  const keyboardHere = (el: Element) => {
    try {
      return el.matches(':focus-visible')
    } catch {
      return true
    }
  }
  const onFocus = (e: FocusEvent<HTMLUListElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')
    const id = el?.dataset.branch
    if (!el || !id) return
    setCursor(id)
    onCursor(keyboardHere(el) ? id : null)
  }
  const onBlur = (e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onCursor(null)
  }

  const searching = found != null
  const hits = found?.hits.size ?? 0

  const list = (branch: readonly BranchNode[], level: number) =>
    branch
      .filter((n) => !found || found.shown.has(n.id))
      .map((n) => {
        const kids = searching
          ? n.children.some((c) => found.shown.has(c.id))
          : n.children.length > 0
        const open = kids && (searching || !shut.has(n.id))
        return (
          <li
            key={n.id}
            role="treeitem"
            className="tree-node"
            data-branch={n.id}
            aria-level={level}
            aria-selected={picked === n.id}
            aria-expanded={kids ? open : undefined}
            aria-labelledby={`${ids}-${n.id}`}
            tabIndex={stop === n.id ? 0 : -1}
          >
            <BranchRow
              id={`${ids}-${n.id}`}
              node={n}
              count={counts.get(n.id) ?? 0}
              season={seasons.get(n.id) ?? 'spring'}
              on={picked === n.id}
              kids={kids}
              open={open}
              lit={searching ? (found.hits.has(n.id) ? 'hit' : 'above') : ''}
              outline={outline}
              canClose={!searching}
              onPick={onPick}
              onToggle={toggle}
            />
            {open && (
              <ul role="group" className="tree-list">
                {list(n.children, level + 1)}
              </ul>
            )}
          </li>
        )
      })

  return (
    <div className="tree-branches">
      <div className="tree-branches-head">
        <h3 id={`${ids}-list`} ref={headRef} tabIndex={-1}>
          Your branches
        </h3>
        {nodes.length >= FIND_FROM && parents.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost"
            /* a search shows what it found, closed or not */
            disabled={searching}
            onClick={() => setShut(new Set(allShut ? [] : parents.map((n) => n.id)))}
          >
            {allShut ? 'Open all' : 'Close all'}
          </button>
        )}
      </div>
      <button
        type="button"
        className={'tree-item tree-bed' + (picked === '' ? ' is-on' : '')}
        aria-current={picked === '' ? 'true' : undefined}
        onClick={() => onPick('')}
        onFocus={(e) => onCursor(keyboardHere(e.currentTarget) ? '' : null)}
        onBlur={onBlur}
      >
        <PotMark />
        <span className="tree-item-name">Root Bed</span>
        <span className="tree-item-meta">{bed} not filed</span>
      </button>
      {nodes.length >= FIND_FROM && (
        <div className="tree-find">
          <label htmlFor={`${ids}-find`} className="sr-only">
            Find a branch
          </label>
          <input
            id={`${ids}-find`}
            type="search"
            placeholder="Find a branch"
            autoComplete="off"
            spellCheck={false}
            value={query}
            aria-describedby={`${ids}-found`}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.preventDefault()
                onQuery('')
              } else if (e.key === 'Enter' && found?.first) {
                /* jump: open the best match and put the keyboard on it */
                e.preventDefault()
                onOpen(found.first)
                focusOn(found.first)
              } else if (e.key === 'ArrowDown' && order.length) {
                e.preventDefault()
                focusOn(found?.first ?? order[0].id)
              }
            }}
          />
          {/* a count, never a name: it is read aloud as it changes */}
          <span id={`${ids}-found`} className="muted tree-small" role="status">
            {!searching
              ? ''
              : hits === 0
                ? 'No branch has that in its name or words'
                : hits === 1
                  ? '1 branch'
                  : `${hits} branches`}
          </span>
        </div>
      )}
      {tree.length === 0 ? (
        <p className="muted tree-small">No branches yet. Grow the first one below.</p>
      ) : (
        <ul
          ref={listRef}
          role="tree"
          className="tree-list"
          aria-labelledby={`${ids}-list`}
          onKeyDown={onKey}
          onFocus={onFocus}
          onBlur={onBlur}
        >
          {list(tree, 1)}
        </ul>
      )}
    </div>
  )
}

/**
 * One branch's line in the list. The keyboard lands on the tree item around it; this is what is
 * drawn and what a click picks.
 *
 * ⚠️ MEMOISED, like the canopy's limbs: moving the keyboard or picking a branch redraws the two
 * lines that changed and not a hundred.
 */
const BranchRow = memo(function BranchRow({
  id,
  node: n,
  count,
  season,
  on,
  kids,
  open,
  lit,
  outline,
  canClose,
  onPick,
  onToggle,
}: {
  id: string
  node: BranchNode
  count: number
  season: Season
  on: boolean
  kids: boolean
  open: boolean
  /** a search's answer: 'hit', 'above' a hit, or '' for no search */
  lit: '' | 'hit' | 'above'
  outline: boolean
  canClose: boolean
  onPick: (id: string) => void
  onToggle: (id: string, open: boolean) => void
}) {
  return (
    <div
      id={id}
      className={
        'tree-item' +
        (on ? ' is-on' : '') +
        (lit === 'above' ? ' is-above' : '') +
        (n.archived ? ' is-away' : '')
      }
      onClick={() => onPick(n.id)}
    >
      {/* the mouse's way to open and close; the keyboard's is Right and Left */}
      <span
        className={'tree-twisty' + (kids && canClose ? '' : ' is-still')}
        aria-hidden="true"
        onClick={(e) => {
          if (!kids || !canClose) return
          e.stopPropagation()
          onToggle(n.id, !open)
        }}
      >
        {kids && <Caret open={open} />}
      </span>
      <SeasonMark season={season} />
      <span className="tree-item-name">{n.name}</span>
      <span className="tree-item-meta">
        <span className={count ? 'tree-count' : undefined}>{count}</span>
        <span className="sr-only"> filed</span>
        {' · '}
        {n.hidden ? 'Private' : <span className="tree-open">Open</span>}
        {n.archived ? ' · Archived' : ''}
        {!outline && <span className="sr-only">. {SEASON_SAYS[season]}</span>}
      </span>
      {outline && (
        <span className="tree-item-more">
          {filedSays(n.filed)}. {SEASON_SAYS[season]}
        </span>
      )}
    </div>
  )
})
