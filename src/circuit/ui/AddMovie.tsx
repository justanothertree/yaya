// Add a new review to the board (ratings get added afterward via the rating sheet).
// A review is any rated thing — a movie, a meal, a beer, a restaurant — tagged by kind.
import { useId, useState } from 'react'
import { circuitStore, useCircuit } from '../store'
import type { CircuitGroup, Movie } from '../types'
import { REVIEW_KINDS, kindOf } from '../reviewKinds'
import { defaultMovieGroup } from './movieMeta'
import { Modal } from './Modal'
import { peekPersistedUserId } from '../../finance/auth'
import { todayISO } from '../dates'

// A new movie must join a group everyone in the crew can see, or it's invisible to
// members (RLS scopes by group membership). Default to wherever the collection already
// lives — the group most existing movies belong to — falling back to the user's first
// group. This is what a movie added with no group silently broke: it siloed in a private
// group and friends couldn't see it. Now just the STARTING point for the picker below,
// not the final word — see the comment on the picker itself for why that changed.
export function AddMovie({
  onClose,
  onAdded,
  viewGroup = '',
  groups = [],
}: {
  onClose: () => void
  onAdded?: (m: Movie) => void
  /** the circuit filter you're currently looking at — '' means "all circuits" */
  viewGroup?: string
  groups?: CircuitGroup[]
}) {
  const [picked, setPicked] = useState('movie')
  /** the category they are typing, once they choose to name their own */
  const [own, setOwn] = useState<string | null>(null)
  const ownHint = useId()
  const [title, setTitle] = useState('')
  /**
   * did-it-tonight is the overwhelming case — default today, still editable.
   *
   * ⚠️ THE LOCAL DATE, NEVER `toISOString().slice(0, 10)`. That is UTC, and dates.ts carries a
   * warning against it at the top of the file for this exact reason: in any zone behind UTC it
   * returns TOMORROW from the evening onwards. Measured in America/New_York — at 19:30 both agree
   * on the 15th, at 20:30 this said the 16th; in Los Angeles it is already wrong at 19:30. So the
   * one case this default exists for was the case it got wrong: you did a thing tonight, and the
   * form opened with tomorrow in the box.
   */
  const [date, setDate] = useState(() => todayISO())
  const [rt, setRt] = useState('')
  /* one typed here can be one there is ("tv"), and then it is that one: see kindOf. Nothing typed is
     not a category, and kindOf would call it a film */
  const k = kindOf(own === null ? picked : own.trim() || 'other')
  const state = useCircuit()
  /* ⚠️ only once the server has said which circuits you are in: see CircuitState.groupsLoaded */
  const inNoCircuit =
    !!peekPersistedUserId() && !!state.groupsLoaded && (state.groups ?? []).length === 0
  /**
   * Which circuit a new review joins used to be entirely invisible — silently whichever one
   * already had the most reviews, with no indication on screen, which is exactly what read as
   * "confusing" about adding one while looking at 'All circuits': there IS no current circuit
   * in that view, so the silent default could land somewhere you didn't expect. If you're
   * looking at a SPECIFIC circuit, that's obviously where a new review should join — so that's
   * the default now, edited here only if you deliberately change it. Only shown at all when
   * there's more than one circuit to choose between.
   */
  const [group, setGroup] = useState(() => viewGroup || defaultMovieGroup())

  const save = () => {
    const t = title.trim()
    if (!t) return
    const id = 'm' + (crypto.randomUUID?.() ?? String(Date.now()))
    const movie: Movie = {
      id,
      title: t,
      kind: k.id,
      date: date || undefined,
      rt: k.watched ? rt.trim() || undefined : undefined,
      ratings: {},
      groupId: group,
    }
    void circuitStore.saveMovie(movie)
    onAdded?.(movie)
    onClose()
  }

  const field: React.CSSProperties = { width: '100%', padding: '0.45rem 0.6rem', marginTop: 4 }
  const label: React.CSSProperties = {
    fontSize: '0.8rem',
    fontWeight: 600,
    display: 'block',
    marginTop: '0.75rem',
  }

  return (
    <Modal
      title="Add a review"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn"
            onClick={save}
            disabled={!title.trim()}
            style={{
              background: 'var(--accent, #7c6af7)',
              color: 'var(--btn-text)',
              borderColor: 'transparent',
            }}
          >
            Add
          </button>
        </>
      }
    >
      {groups.length > 1 && (
        <label style={{ ...label, marginTop: 0 }}>
          Circuit
          <select
            value={group ?? ''}
            onChange={(e) => setGroup(e.target.value || undefined)}
            style={field}
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <span className="muted" style={{ fontSize: '0.78rem', fontWeight: 400 }}>
            Only people in this circuit will see it.
          </span>
        </label>
      )}
      {inNoCircuit && (
        <p style={{ margin: 0, fontSize: '0.85rem' }}>
          <strong>Where it goes: Just me.</strong>{' '}
          <span className="muted">You’re not in a circuit, so it isn’t shared with one.</span>
        </p>
      )}
      <span style={label}>What is it?</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: 4 }}>
        {REVIEW_KINDS.map((rk) => (
          <button
            key={rk.id}
            type="button"
            className={'cz-chip' + (k.id === rk.id ? ' cz-on' : '')}
            aria-pressed={k.id === rk.id}
            style={
              k.id === rk.id
                ? { background: 'var(--accent, #7c6af7)', color: 'var(--btn-text)' }
                : undefined
            }
            onClick={() => {
              setPicked(rk.id)
              setOwn(null)
            }}
          >
            {rk.emoji} {rk.label}
          </button>
        ))}
        {/* Categories are open-ended — the built-ins can't cover "soda", "hot sauce", "hike".
            Typing one here makes it a real category the moment it's used. */}
        {own !== null ? (
          <input
            autoFocus
            value={own}
            onChange={(e) => setOwn(e.target.value)}
            placeholder="Your category"
            maxLength={20}
            aria-label="Your own category"
            aria-describedby={ownHint}
            style={{ width: 150, padding: '0.3rem 0.55rem', fontSize: '0.85rem' }}
          />
        ) : (
          <button
            type="button"
            className="cz-chip"
            onClick={() => setOwn('')}
            aria-describedby={ownHint}
          >
            ＋ Custom
          </button>
        )}
      </div>
      {/* in words, because it was in a `title`, and a phone has no tooltip to show one in */}
      <p id={ownHint} className="muted" style={{ margin: '0.35rem 0 0', fontSize: '0.78rem' }}>
        {own === null
          ? 'Not here? Press ＋ Custom and name your own.'
          : 'Type a category. Left empty, it goes under Other.'}
      </p>
      <label style={label}>
        {k.watched ? 'Title' : k.id === 'other' ? 'Name' : `${k.label} name`}
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder={placeholderFor(k.id)}
          style={field}
        />
      </label>
      <label style={label}>
        {k.watched ? 'Date watched' : 'Date'} <span className="muted">(optional)</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={field} />
      </label>
      {k.watched && (
        <label style={label}>
          Rotten Tomatoes % <span className="muted">(optional)</span>
          <input
            value={rt}
            onChange={(e) => setRt(e.target.value)}
            placeholder="e.g. 94%"
            style={field}
          />
        </label>
      )}
    </Modal>
  )
}

function placeholderFor(kind: string): string {
  switch (kind) {
    case 'movie':
      return 'Movie title'
    case 'tv':
      return 'Show title'
    case 'food':
      return 'e.g. Margherita pizza'
    case 'beer':
      return 'e.g. Hazy IPA'
    case 'restaurant':
      return "e.g. Tony's Diner"
    case 'game':
      return 'e.g. Elden Ring'
    default:
      return 'What you rated'
  }
}
