import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { fileThing, isWhy } from './branchCloud'
import { branchMatcher } from './branchSuggest'
import { fileTargets, hiddenHere, type BranchNode, type ChronicleBranch } from './branches'
import { KIND_SAYS, type BedLeaf } from './treeWords'

/** rows offered at once; the rest wait behind "Show more", so a long Root Bed stays reviewable */
const PAGE = 20

const keyOf = (l: BedLeaf) => `${l.kind}:${l.id}`
const things = (n: number) => (n === 1 ? '1 thing' : `${n} things`)

/**
 * The Root Bed, sorted in a batch: each thing not filed anywhere, a suggestion beside it when the
 * branches' words find one, and a place to choose. Nothing moves until File is pressed, and a
 * suggestion fills in a choice only when it is tapped (OPEN-DECISIONS §35j), or all the visible
 * ones at once with "Use the suggestions", which is the same tap made once.
 *
 * ⚠️ A SHARED THING GOING INTO A PRIVATE BRANCH IS HELD FOR A YES. chronicle_file lets it through
 * at once and reports `narrowed`, because hiding more never needs the server to ask, but in a batch
 * it is easy to file a goal on your profile into a private branch without noticing that its friends
 * stop seeing it. So those are filed last, only after a second press that says how many and what
 * it does, and "Leave them" puts them back to "Leave it here". Everything else is filed first.
 *
 * ⚠️ ONE CALL PER THING, in order, never all at once: each takes the branches' lock, and a failure
 * must leave its row chosen and say why, not take the rest down with it.
 */
export function TreeTriage({
  rows,
  bed,
  onChanged,
}: {
  rows: readonly ChronicleBranch[]
  bed: readonly BedLeaf[]
  onChanged: () => Promise<void>
}) {
  const ids = useId()
  const askRef = useRef<HTMLParagraphElement>(null)
  const targets = useMemo(() => fileTargets(rows as ChronicleBranch[]), [rows])
  const named = useMemo(() => new Map(targets.map((t) => [t.id, t.name])), [targets])
  const [to, setTo] = useState<Record<string, string>>({})
  const [shown, setShown] = useState(PAGE)
  const [busy, setBusy] = useState(false)
  const [say, setSay] = useState<{ ok: boolean; text: string } | null>(null)
  const [held, setHeld] = useState<BedLeaf[] | null>(null)

  const visible = useMemo(() => bed.slice(0, shown), [bed, shown])
  /** the tree's words, read once for every row (branchMatcher) */
  const match = useMemo(() => branchMatcher(rows as ChronicleBranch[]), [rows])
  /**
   * one thing's best suggestion, only ever a branch it could be filed in. Each answer is kept while
   * the tree is the same, so Show more and the filters ask only about rows not asked about yet.
   */
  const hintOf = useMemo(() => {
    const asked = new Map<string, string | null>()
    return (l: BedLeaf) => {
      const k = `${keyOf(l)}\n${l.text}`
      let best = asked.get(k)
      if (best === undefined) {
        best = match(l.text).find((s) => named.has(s.branch))?.branch ?? null
        asked.set(k, best)
      }
      return best
    }
  }, [match, named])
  /**
   * the suggestions for the things ON SCREEN.
   * ⚠️ NOT FOR THE WHOLE BED. Nothing off screen needs one, and "Use the suggestions" only ever
   * fills the rows on screen. Measured on the stress tree (treeStress.fixture.ts), the whole bed of
   * 2,000 things still takes about half a second with the tree read once, where twenty take 5ms.
   */
  const hint = useMemo(() => {
    const out = new Map<string, string>()
    for (const l of visible) {
      const best = hintOf(l)
      if (best) out.set(keyOf(l), best)
    }
    return out
  }, [visible, hintOf])

  /* only what is still in the Root Bed, going to a branch that can still take it, is chosen */
  const chosen = bed.filter((l) => to[keyOf(l)] && named.has(to[keyOf(l)]))
  const open = visible.filter((l) => hint.has(keyOf(l)) && !to[keyOf(l)])

  useEffect(() => {
    if (held) askRef.current?.focus()
  }, [held])

  /* the same function every draw, so a row that did not change is not drawn again (TriageRow) */
  const choose = useCallback((l: BedLeaf, branch: string) => {
    setSay(null)
    setTo((t) => ({ ...t, [keyOf(l)]: branch }))
  }, [])

  /** file each in turn; the ones that went in are no longer chosen, the ones that did not say why */
  const fileAll = async (list: readonly BedLeaf[]): Promise<{ done: number; why: string[] }> => {
    let done = 0
    const why: string[] = []
    const went: string[] = []
    for (const l of list) {
      const dest = to[keyOf(l)]
      /* a dropped connection can throw rather than answer; that thing stays chosen, and the rest go on */
      const r = await fileThing(l.kind, l.id, dest, false).catch(() => ({
        why: 'that did not file — check your connection',
      }))
      if (isWhy(r)) why.push(r.why)
      else if (!r.ok) why.push('it would start showing')
      else {
        done++
        went.push(keyOf(l))
      }
    }
    setTo((t) => {
      const next = { ...t }
      for (const k of went) delete next[k]
      return next
    })
    return { done, why }
  }

  const said = (done: number, why: string[]) =>
    `Filed ${done}.` + (why.length ? ` ${things(why.length)} could not be: ${why[0]}.` : '')

  const file = async () => {
    if (chosen.length === 0) return
    setBusy(true)
    setSay(null)
    const hides = chosen.filter((l) => l.wide && hiddenHere(rows, to[keyOf(l)]))
    const quiet = chosen.filter((l) => !hides.includes(l))
    const { done, why } = await fileAll(quiet)
    if (quiet.length) setSay({ ok: why.length === 0, text: said(done, why) })
    setHeld(hides.length ? hides : null)
    setBusy(false)
    if (done) await onChanged()
  }

  const fileHeld = async () => {
    if (!held) return
    setBusy(true)
    const { done, why } = await fileAll(held)
    setHeld(null)
    setSay({ ok: why.length === 0, text: said(done, why) })
    setBusy(false)
    if (done) await onChanged()
  }

  const leaveHeld = () => {
    if (!held) return
    setTo((t) => {
      const next = { ...t }
      for (const l of held) delete next[keyOf(l)]
      return next
    })
    setHeld(null)
    setSay({ ok: true, text: `Left ${held.length} in the Root Bed.` })
  }

  return (
    <section className="tree-inspector tree-triage" aria-labelledby={`${ids}-h`}>
      <h3 id={`${ids}-h`}>Root Bed</h3>
      <p className="muted tree-small">
        Everything not filed in a branch. Choose where things grow, then press File.
      </p>
      {bed.length === 0 ? (
        <p className="muted tree-small">Nothing waiting.</p>
      ) : (
        <>
          {open.length > 0 && targets.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy || held != null}
              onClick={() => {
                setSay(null)
                setTo((t) => {
                  const next = { ...t }
                  for (const l of open) next[keyOf(l)] = hint.get(keyOf(l))!
                  return next
                })
              }}
            >
              Use the suggestions ({open.length})
            </button>
          )}
          <ul className="tree-triage-list">
            {visible.map((l) => {
              const k = keyOf(l)
              const h = hint.get(k)
              return (
                <TriageRow
                  key={k}
                  leaf={l}
                  hint={h ?? ''}
                  hintName={h ? (named.get(h) ?? '') : ''}
                  pick={to[k] && named.has(to[k]) ? to[k] : ''}
                  locked={busy || held != null}
                  targets={targets}
                  onChoose={choose}
                />
              )
            })}
          </ul>
          {bed.length > shown && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setShown((n) => n + PAGE)}
            >
              Show {Math.min(PAGE, bed.length - shown)} more
            </button>
          )}
          <div className="tree-row tree-file-bar">
            <button
              type="button"
              className="btn"
              disabled={busy || held != null || chosen.length === 0}
              onClick={() => void file()}
            >
              File {chosen.length}
            </button>
            {chosen.length > 0 && held == null && (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => {
                  setTo({})
                  setSay(null)
                }}
              >
                Clear
              </button>
            )}
          </div>
        </>
      )}
      {held && (
        <div className="tree-ask" role="group" aria-labelledby={`${ids}-ask`}>
          <p id={`${ids}-ask`} ref={askRef} tabIndex={-1}>
            {held.length === 1
              ? `${held[0].name} is shared now. Filing it in a private branch hides it from the people who see it. File it?`
              : `${held.length} of these are shared now. Filing them in private branches hides them from the people who see them. File them?`}
          </p>
          <button type="button" className="btn" disabled={busy} onClick={() => void fileHeld()}>
            {held.length === 1 ? 'File it' : 'File them'}
          </button>{' '}
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={leaveHeld}>
            {held.length === 1 ? 'Leave it' : 'Leave them'}
          </button>
        </div>
      )}
      {say && (
        <p className={say.ok ? 'muted tree-small' : 'tree-why'} role={say.ok ? 'status' : 'alert'}>
          {say.text}
        </p>
      )}
    </section>
  )
}

/**
 * One thing in the Root Bed: what it is, the suggestion, and where it grows.
 *
 * ⚠️ MEMOISED, BECAUSE EVERY ROW CARRIES THE WHOLE TREE. Each row's list offers every branch that
 * can take something, so a hundred rows on a full tree is over seven thousand options, and Show
 * more, a choice or a suggestion tapped used to draw every one of them again. Its props are its own
 * answers, so only the rows that changed are drawn.
 */
const TriageRow = memo(function TriageRow({
  leaf: l,
  hint,
  hintName,
  pick,
  locked,
  targets,
  onChoose,
}: {
  leaf: BedLeaf
  /** the suggested branch's id and name, or '' for none: words, so a row that did not change is equal */
  hint: string
  hintName: string
  pick: string
  locked: boolean
  targets: readonly BranchNode[]
  onChoose: (l: BedLeaf, branch: string) => void
}) {
  return (
    <li className="tree-triage-row">
      <span className="tree-triage-what">
        <span className="tree-kind">{KIND_SAYS[l.kind]}</span>{' '}
        <span className="tree-triage-name">{l.name}</span>
        {l.wide && <span className="tree-badge">Shared</span>}
      </span>
      <span className="tree-row">
        {hint && !pick && (
          <button
            type="button"
            className="btn btn-ghost tree-hint"
            disabled={locked}
            aria-label={`File ${l.name} in ${hintName}`}
            onClick={() => onChoose(l, hint)}
          >
            Maybe: {hintName}
          </button>
        )}
        <select
          aria-label={`Where ${l.name} grows`}
          value={pick}
          disabled={locked}
          onChange={(e) => onChoose(l, e.target.value)}
        >
          <option value="">Leave it here</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {'– '.repeat(t.depth - 1) + t.name}
            </option>
          ))}
        </select>
      </span>
    </li>
  )
})
