import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { fileThing, isWhy } from './branchCloud'
import { suggestBranches } from './branchSuggest'
import { fileTargets, hiddenHere, type ChronicleBranch } from './branches'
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
  /**
   * the best suggestion for each thing ON SCREEN, only ever a branch it could be filed in.
   * ⚠️ NOT FOR THE WHOLE BED: measured, 2,000 things against a full tree of 100 branches took 9.3
   * seconds, a frozen tab, where the twenty shown take about 95ms. Nothing off screen needs one,
   * and "Use the suggestions" only ever fills the rows on screen.
   */
  const hint = useMemo(() => {
    const out = new Map<string, string>()
    for (const l of visible) {
      const best = suggestBranches(l.text, rows as ChronicleBranch[]).find((s) =>
        named.has(s.branch),
      )
      if (best) out.set(keyOf(l), best.branch)
    }
    return out
  }, [visible, rows, named])

  /* only what is still in the Root Bed, going to a branch that can still take it, is chosen */
  const chosen = bed.filter((l) => to[keyOf(l)] && named.has(to[keyOf(l)]))
  const open = visible.filter((l) => hint.has(keyOf(l)) && !to[keyOf(l)])

  useEffect(() => {
    if (held) askRef.current?.focus()
  }, [held])

  const choose = (l: BedLeaf, branch: string) => {
    setSay(null)
    setTo((t) => ({ ...t, [keyOf(l)]: branch }))
  }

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
              const pick = to[k] && named.has(to[k]) ? to[k] : ''
              return (
                <li key={k} className="tree-triage-row">
                  <span className="tree-triage-what">
                    <span className="tree-kind">{KIND_SAYS[l.kind]}</span>{' '}
                    <span className="tree-triage-name">{l.name}</span>
                    {l.wide && <span className="tree-badge">Shared</span>}
                  </span>
                  <span className="tree-row">
                    {h && !pick && (
                      <button
                        type="button"
                        className="btn btn-ghost tree-hint"
                        disabled={busy || held != null}
                        aria-label={`File ${l.name} in ${named.get(h)}`}
                        onClick={() => choose(l, h)}
                      >
                        Maybe: {named.get(h)}
                      </button>
                    )}
                    <select
                      aria-label={`Where ${l.name} grows`}
                      value={pick}
                      disabled={busy || held != null}
                      onChange={(e) => choose(l, e.target.value)}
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
          <div className="tree-row">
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
