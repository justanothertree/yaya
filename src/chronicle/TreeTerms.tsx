import { useId, useState } from 'react'
import { BRANCH_LIMIT, btrim, chars, cleanTerms } from './branches'

/**
 * One list of words on a branch, as chips: the keywords, or the other words that mean it. These
 * are what suggestions match against, so they are worth a line under the box saying so.
 *
 * ⚠️ THE CHIPS ARE WHAT THE SERVER KEPT, never what was typed: the writer tidies every list
 * (lower case, trimmed, no repeats, no blanks — chronicle_terms_clean) and the room reloads before
 * drawing it, so "Gym" typed reads "gym" at once rather than after the next visit. `cleanTerms`
 * here only keeps a repeat from being sent; making it a no-op changes nothing a test can see,
 * which was checked rather than assumed.
 *
 * ⚠️ AND IT SAVES AS A WHOLE. The writer replaces the list it is given, so an add and a remove are
 * the same call with a different list, and null is never sent from here — that would mean "leave
 * it alone", which is not what pressing Save asks for.
 */
export function TreeTerms({
  label,
  hint,
  terms,
  onSave,
}: {
  label: string
  hint: string
  terms: readonly string[]
  /** answers the server's sentence on a refusal, or null */
  onSave: (next: string[]) => Promise<string | null>
}) {
  const id = useId()
  const [draft, setDraft] = useState('')
  const [why, setWhy] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const full = terms.length >= BRANCH_LIMIT.terms
  const word = btrim(draft).toLowerCase()
  const long = chars(word) > BRANCH_LIMIT.term
  const again = word !== '' && terms.includes(word)

  const save = async (next: string[]) => {
    setBusy(true)
    const no = await onSave(cleanTerms(next))
    setBusy(false)
    setWhy(no)
    return no
  }

  const add = async () => {
    if (!word || full || long || again) return
    if ((await save([...terms, word])) == null) setDraft('')
  }

  return (
    <div className="tree-terms">
      <div className="tree-terms-head">
        <label htmlFor={id}>{label}</label>
        <span className="muted tree-terms-count" aria-live="polite">
          {terms.length} / {BRANCH_LIMIT.terms}
        </span>
      </div>
      {terms.length > 0 && (
        <ul className="tree-chips" aria-label={label}>
          {terms.map((t) => (
            <li key={t} className="tree-chip">
              <span>{t}</span>
              <button
                type="button"
                className="btn btn-ghost tree-chip-x"
                aria-label={`Remove ${t}`}
                disabled={busy}
                onClick={() => void save(terms.filter((x) => x !== t))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="tree-terms-add">
        <input
          id={id}
          value={draft}
          maxLength={BRANCH_LIMIT.term + 8}
          disabled={full || busy}
          placeholder={full ? 'That is 20 — remove one first' : 'Add a word'}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            setDraft(e.target.value)
            setWhy(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void add()
            }
          }}
        />
        <button
          type="button"
          className="btn"
          disabled={!word || full || long || again || busy}
          onClick={() => void add()}
        >
          Add
        </button>
      </div>
      <p id={`${id}-hint`} className="muted tree-small">
        {long ? `At most ${BRANCH_LIMIT.term} characters.` : again ? 'Already there.' : hint}
      </p>
      {why && (
        <p className="tree-why" role="alert">
          {why}
        </p>
      )}
    </div>
  )
}
