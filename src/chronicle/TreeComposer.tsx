import { useId, useMemo, useState } from 'react'
import { localISO } from '../circuit/dates'
import { addDayNote, dayNotesBetween, saveGoal, saveRoutine } from './cloud'
import { fileThing, isWhy } from './branchCloud'
import { branchMatcher } from './branchSuggest'
import { btrim, chars, fileTargets, type ChronicleBranch, type FileKind } from './branches'

/**
 * A new leaf: write something, say what it is, say where it grows.
 *
 * ⚠️ THE ROOT BED IS THE DEFAULT, AND A SUGGESTION IS A CHIP, NEVER A CHOICE MADE FOR YOU. Filing
 * changes who can see a thing, so nothing is filed until somebody picks a branch: the two chips
 * under the box only fill in the destination when tapped (OPEN-DECISIONS §35j).
 *
 * ⚠️ AND WHAT EACH PILL MAKES IS §35l's DEFAULT, EVAN'S TO RENAME: a Note is a note on today, a Day
 * is a goal for today, a Goal is one with no date on it, and a Routine starts with no steps. All
 * four start Only me, which is every table's default, so planting one in a branch can only narrow
 * who sees it and never asks.
 */
type Pill = 'note' | 'day' | 'goal' | 'routine'

const PILLS: Array<{ id: Pill; label: string; kind: FileKind; most: number; what: string }> = [
  { id: 'note', label: 'Note', kind: 'note', most: 4000, what: 'a note on today' },
  { id: 'day', label: 'Day', kind: 'goal', most: 120, what: 'something for today' },
  { id: 'goal', label: 'Goal', kind: 'goal', most: 120, what: 'a goal with no date on it' },
  {
    id: 'routine',
    label: 'Routine',
    kind: 'routine',
    most: 60,
    what: 'a routine, steps added later',
  },
]

const nextDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return localISO(new Date(y, m - 1, d + 1, 12))
}

/** make the thing; its id, or the server's sentence */
async function make(pill: Pill, text: string): Promise<{ id: string } | { why: string }> {
  if (pill === 'day' || pill === 'goal') {
    const today = localISO(new Date())
    return saveGoal({
      title: text,
      scope: pill === 'day' ? 'day' : 'life',
      anchor: pill === 'day' ? today : null,
      every: null,
      target: null,
      unit: null,
    })
  }
  if (pill === 'routine') return saveRoutine(text, [])
  const today = localISO(new Date())
  const no = await addDayNote(today, text)
  if (no) return no
  /**
   * ⚠️ THE NOTE'S ID IS READ BACK, because chronicle_day_note_add answers nothing on success. The
   * newest note on today with exactly this body is the one just written; if it cannot be found the
   * note is still safely written, in the Root Bed, and the room says so rather than guessing.
   */
  const notes = await dayNotesBetween(today, nextDay(today))
  const mine = notes
    .filter((n) => n.on === today && n.body === btrim(text))
    .sort((a, b) => b.at.localeCompare(a.at))[0]
  return mine ? { id: mine.id } : { why: 'written, in the Root Bed — file it from there' }
}

export function TreeComposer({
  rows,
  onPlanted,
}: {
  rows: readonly ChronicleBranch[]
  onPlanted: () => Promise<void>
}) {
  const ids = useId()
  const [pill, setPill] = useState<Pill>('note')
  const [text, setText] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [say, setSay] = useState<{ ok: boolean; text: string } | null>(null)
  const p = PILLS.find((x) => x.id === pill)!
  const targets = useMemo(() => fileTargets(rows as ChronicleBranch[]), [rows])
  /* the tree's words are read once, not on every keystroke (branchMatcher) */
  const match = useMemo(() => branchMatcher(rows as ChronicleBranch[]), [rows])
  const words = btrim(text)
  const long = chars(words) > p.most
  const hints = match(text, to || null)
  const named = useMemo(() => new Map(targets.map((t) => [t.id, t.name])), [targets])

  const plant = async () => {
    if (!words || long) return
    setBusy(true)
    setSay(null)
    const made = await make(pill, words)
    if (isWhy(made)) {
      setSay({ ok: false, text: made.why })
      setBusy(false)
      await onPlanted()
      return
    }
    let where = 'the Root Bed'
    if (to) {
      const r = await fileThing(p.kind, made.id, to, false)
      if (isWhy(r) || !r.ok) {
        setSay({
          ok: false,
          text: `Planted in the Root Bed; filing it said: ${isWhy(r) ? r.why : 'it would start showing'}`,
        })
        setBusy(false)
        await onPlanted()
        return
      }
      where = named.get(to) ?? 'that branch'
    }
    setText('')
    setSay({ ok: true, text: `Planted in ${where}.` })
    await onPlanted()
    setBusy(false)
  }

  return (
    <form
      className="tree-composer"
      aria-labelledby={`${ids}-h`}
      onSubmit={(e) => {
        e.preventDefault()
        void plant()
      }}
    >
      <h3 id={`${ids}-h`}>Plant something</h3>
      <fieldset className="tree-pills">
        <legend className="sr-only">What is it?</legend>
        {PILLS.map((x) => (
          <label key={x.id} className={'tree-pill' + (pill === x.id ? ' is-on' : '')}>
            <input
              type="radio"
              name={`${ids}-kind`}
              value={x.id}
              checked={pill === x.id}
              onChange={() => setPill(x.id)}
            />
            {x.label}
          </label>
        ))}
      </fieldset>
      <div className="tree-label">
        <label htmlFor={`${ids}-text`}>{p.what[0].toUpperCase() + p.what.slice(1)}</label>
        <span id={`${ids}-count`} className={long ? 'tree-why' : 'muted'}>
          {chars(words)} / {p.most}
        </span>
      </div>
      <textarea
        id={`${ids}-text`}
        aria-describedby={`${ids}-count`}
        rows={pill === 'note' ? 3 : 1}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setSay(null)
        }}
      />
      {hints.length > 0 && (
        <p className="tree-hints">
          <span className="muted">Maybe:</span>{' '}
          {hints.map((h) => (
            <button
              key={h.branch}
              type="button"
              className="btn btn-ghost tree-hint"
              onClick={() => setTo(h.branch)}
            >
              {named.get(h.branch) ?? 'that branch'}
            </button>
          ))}
        </p>
      )}
      <div className="tree-row">
        <label htmlFor={`${ids}-to`} className="sr-only">
          Where it grows
        </label>
        <select id={`${ids}-to`} value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">The Root Bed (not filed)</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {'– '.repeat(t.depth - 1) + t.name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn" disabled={busy || !words || long}>
          Plant
        </button>
      </div>
      {say && (
        <p className={say.ok ? 'muted tree-small' : 'tree-why'} role={say.ok ? 'status' : 'alert'}>
          {say.text}
        </p>
      )}
    </form>
  )
}
