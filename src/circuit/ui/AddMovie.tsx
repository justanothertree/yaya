// Add a new review to the board (ratings get added afterward via the rating sheet).
// A review is any rated thing — a movie, a meal, a beer, a restaurant — tagged by kind.
import { useId, useRef, useState } from 'react'
import { circuitStore, useCircuit } from '../store'
import type { CircuitGroup, Movie } from '../types'
import { everyBoardPublic } from '../circuitPeople'
import { REVIEW_KINDS, kindOf } from '../reviewKinds'
import { defaultMovieGroup } from './movieMeta'
import { Modal } from './Modal'
import { CouldNotLoad } from '../../ui/CouldNotLoad'
import { answered } from '../../auth/answered'
import { peekPersistedUserId } from '../../finance/auth'
import { todayISO } from '../dates'

/**
 * ⚠️ WHERE THE TITLE GOES IS SAID, ALWAYS, AND CHOSEN (Evan, 1 Jan 2027). It was asked only of somebody in
 * two circuits or more, and then only from a board with nothing on it: the other way in was given neither
 * the circuits nor the one being looked at. Everybody else's title went where `defaultMovieGroup` said,
 * without a word. Somebody in one circuit had it put in that one, with no way to keep it to themselves.
 * Somebody in no circuit had it kept out of one, and was never told that is why no friend could see it.
 *
 * So the circuits come from the board itself, with whether they are known yet, and no caller can forget
 * them.
 *
 * ⚠️ AND IT IS SAID WHERE THE HANDS ARE, which is the box for the title: the focus starts there. The box
 * is described by it, for somebody who cannot see the page and could share a title with a whole circuit
 * unheard. And it is right above the box, which is what a phone's keyboard leaves in sight.
 */
export function AddMovie({
  onClose,
  onAdded,
  viewGroup,
}: {
  onClose: () => void
  onAdded?: (m: Movie) => void
  /** the circuit filter you're currently looking at — '' means "all circuits" */
  viewGroup: string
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
  const { people, groups = [], groupsLoaded = false, loadFailed } = useCircuit()
  const me = peekPersistedUserId()
  /* the circuits are only ever known for somebody who is signed in */
  const asks = !!me || groupsLoaded
  /**
   * Where it goes: a circuit, null for none, and undefined until the server has said which you are in
   * (see CircuitState.groupsLoaded). An empty list before that reads the same as being in none, and a
   * title was kept out of the circuit it was for by somebody being quick.
   *
   * It starts as the circuit you are looking at, or else the one with the most titles. ⚠️ ONCE: a board
   * coming in with this open may not change where it goes under somebody about to press Add.
   */
  const [goes, setGoes] = useState<CircuitGroup | null | undefined>(undefined)
  /** the circuit it was going to, when you are not in that one any more */
  const [lost, setLost] = useState<string | null>(null)
  if (groupsLoaded && goes === undefined) {
    const start = groups.some((g) => g.id === viewGroup) ? viewGroup : defaultMovieGroup()
    setGoes(groups.find((g) => g.id === start) ?? null)
  }
  /* ⚠️ TO JUST ME, AND NEVER TO ANOTHER OF YOURS: that would be people nobody mentioned. It stays there,
     too, if the circuit comes back. Showing it to them is for you to say */
  if (goes && !groups.some((g) => g.id === goes.id)) {
    setLost(goes.name)
    setGoes(null)
  }
  const ready = !asks || goes !== undefined
  const told = useId()
  const toldBox = useRef<HTMLDivElement>(null)
  /** asked for again from here, and not answered */
  const [asking, setAsking] = useState(false)
  /* the board did not load, and its own notice, with its Retry, is behind this */
  const noAnswer = !ready && !asking && !!loadFailed?.length
  const askAgain = () => {
    /* before the button that has the focus goes */
    toldBox.current?.focus()
    setAsking(true)
    void answered(circuitStore.refresh())
      .catch(() => undefined)
      .finally(() => setAsking(false))
  }

  const save = () => {
    const t = title.trim()
    if (!t || !ready) return
    const id = 'm' + (crypto.randomUUID?.() ?? String(Date.now()))
    const movie: Movie = {
      id,
      title: t,
      kind: k.id,
      date: date || undefined,
      rt: k.watched ? rt.trim() || undefined : undefined,
      ratings: {},
      groupId: asks ? (goes?.id ?? null) : defaultMovieGroup(),
      /* not sent: it is what the server will say. Until it has, this is how the title is known to be
         yours, and a title of yours can be moved */
      createdBy: me ?? undefined,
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
            disabled={!title.trim() || !ready}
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
      {asks && (
        <div className="cz-goes">
          {groups.length > 0 && goes !== undefined && (
            <label style={{ ...label, marginTop: 0 }}>
              Where it goes
              <select
                value={goes?.id ?? ''}
                onChange={(e) => {
                  setLost(null)
                  setGoes(groups.find((g) => g.id === e.target.value) ?? null)
                }}
                style={{ ...field, minHeight: 44 }}
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
                <option value="">Just me</option>
              </select>
            </label>
          )}
          <div id={told} className="cz-goes-told" ref={toldBox} tabIndex={-1}>
            {/* always here, so a reader hears it change */}
            <p role="status">
              {lost ? (
                `You’re not in ${lost} any more, so this is Just me now.`
              ) : noAnswer ? null : goes === undefined ? (
                'Checking which circuits you’re in…'
              ) : goes ? (
                `Everyone in ${goes.name} will see it${
                  everyBoardPublic(people, goes.id)
                    ? ', and so can people who aren’t signed in'
                    : ''
                }.`
              ) : groups.length ? (
                'It isn’t shared with a circuit. You can move it into one later.'
              ) : (
                <>
                  <strong>Where it goes: Just me.</strong> You’re not in a circuit, so it isn’t
                  shared with one.
                </>
              )}
            </p>
            {noAnswer && <CouldNotLoad what="which circuits you’re in" onRetry={askAgain} />}
          </div>
        </div>
      )}
      <label style={label}>
        {k.watched ? 'Title' : k.id === 'other' ? 'Name' : `${k.label} name`}
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            /* ⚠️ the focus is back on ＋ Add by the end of this, and the same press would press it */
            e.preventDefault()
            save()
          }}
          aria-describedby={asks ? told : undefined}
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
