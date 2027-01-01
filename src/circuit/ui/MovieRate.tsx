// Full-richness movie rating sheet: score + vibes + sentiment + rewatch + recommend
// + tip-of-the-cap + tags + hot-take, for one person on one movie. Writes via the store.
import { useEffect, useMemo, useState } from 'react'
import { circuitStore, useCircuit } from '../store'
import { ratingId } from '../types'
import type { Movie, MovieReview } from '../types'
import { Modal } from './Modal'
import { BoardLoad } from './BoardLoad'
import { mayRateSave, mustReseed, type RateSeed } from '../rateSheet'
import { AddPicture } from '../../pictures/AddPicture'
import { useSeenPicture } from '../../pictures/seen'
import { useBigPicture } from '../../pictures/useBigPicture'
import { setRatingPicture } from '../picture'
import { ratingsChanged } from '../../profile/profileReads'
import {
  MV_ICONS,
  REC,
  REWATCH,
  SENTIMENT,
  TAG_PRESETS,
  TIPS,
  scoreColor,
  useMoviesWithRatings,
} from './movieMeta'
import { peekPersistedUserId } from '../../finance/auth'
import { personInk } from '../personInk'

const sectionLabel: React.CSSProperties = {
  fontSize: '0.72rem',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  opacity: 0.6,
  margin: '0.9rem 0 0.4rem',
}

function Chip({
  on,
  onClick,
  children,
  color,
}: {
  on: boolean
  onClick: () => void
  children: React.ReactNode
  color?: string
}) {
  /* ⚠️ `aria-pressed` IS THE ONLY PLACE ON/OFF IS SAID IN WORDS. The fill is colour alone, and
     every group in the sheet is made of these — so a screen reader heard five plain buttons under
     "Gut reaction" with nothing to say which one was chosen, or that pressing it again clears it. */
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      style={{
        border: `1px solid ${on ? color || 'var(--accent, #7c6af7)' : 'var(--b2, rgba(127,127,127,0.35))'}`,
        background: on ? color || 'var(--accent, #7c6af7)' : 'transparent',
        color: on ? '#fff' : 'inherit',
        borderRadius: 999,
        padding: '4px 10px',
        fontSize: '0.8rem',
        fontWeight: 600,
        cursor: 'pointer',
        lineHeight: 1.3,
      }}
    >
      {children}
    </button>
  )
}

type RateProps = {
  movie: Movie
  personId: string
  personName: string
  color: string
  onClose: () => void
}

/**
 * The rating sheet.
 *
 * ⚠️ SAVE WAITS FOR A BOARD THAT LOADED — AND FOR A FORM FILLED FROM ONE. The form fills its
 * fields once, from the rating the board holds, and Save writes all of them back (or deletes the
 * rating when they look empty). Opened on ratings that did not load, it erased a review and
 * Save-with-no-change deleted the rating (the 27 Nov 2026 audit). Holding Save while the board
 * stayed unloaded was half of it: a Retry inside the sheet loaded the board and switched Save back
 * on over the blank form (found in review, 28 Nov 2026). So a form filled from an unloaded board is
 * filled again — remounted from the live rating — the moment the board loads, and Save opens only
 * then. One filled from a loaded board is never refilled. The rules are in rateSheet.ts; the
 * adapter refuses the write too, and this is the half people can see.
 */
export function MovieRate(props: RateProps) {
  const unloaded = !!useCircuit().loadFailed?.length
  /* the live rating, not the snapshot the opener held — that is what a refill fills from */
  const live = useMoviesWithRatings().find((m) => m.id === props.movie.id) ?? props.movie
  const [seed, setSeed] = useState<RateSeed & { gen: number }>(() => ({
    gen: 0,
    fromLoadedBoard: !unloaded,
  }))
  useEffect(() => {
    if (mustReseed(seed, unloaded)) setSeed((s) => ({ gen: s.gen + 1, fromLoadedBoard: true }))
  }, [seed, unloaded])
  return <RateForm key={seed.gen} {...props} movie={live} canSave={mayRateSave(seed, unloaded)} />
}

function RateForm({
  movie,
  personId,
  personName,
  color,
  onClose,
  canSave,
}: RateProps & { canSave: boolean }) {
  const existing = movie.ratings[personId]
  const isMovie = (movie.kind ?? 'movie') === 'movie'
  const rv = existing?.review ?? {}
  const [score, setScore] = useState<number | null>(existing?.score ?? null)
  const [icons, setIcons] = useState<string[]>(existing?.icons ?? [])
  const [sentiment, setSentiment] = useState<number | null>(rv.sentiment ?? null)
  const [rewatch, setRewatch] = useState<number | null>(rv.rewatch ?? null)
  const [rec, setRec] = useState<'y' | 'n' | 'm' | null>(rv.rec ?? null)
  const [tips, setTips] = useState<string[]>(rv.tips ?? [])
  const [tags, setTags] = useState<string[]>(rv.tags ?? [])
  const [note, setNote] = useState(rv.note ?? '')
  const [customTag, setCustomTag] = useState('')
  /**
   * ⚠️ HELD HERE AND ATTACHED AFTER THE SAVE, because circuit_rating_picture refuses an
   * attachment to a rating that does not exist yet — "no such rating", which is the right answer
   * from the server and a baffling one to be shown while looking at the form you are filling in.
   * A first-time rater has no row until Save, so the id waits in state and goes up behind it.
   */
  const [picture, setPicture] = useState<string | null>(existing?.picture ?? null)
  const shot = useSeenPicture(picture)
  const bigPicture = useBigPicture()

  // this person's other rated movies, ranked — to show where the current score lands
  /* ⚠️ merged: on the raw list this ranking was always empty for a signed-in rater, so the
     "where does this score land" panel showed nothing next to the score being set. */
  const allMovies = useMoviesWithRatings()
  const ranked = useMemo(
    () =>
      allMovies
        .filter((x) => x.id !== movie.id)
        .map((x) => ({ title: x.title, score: x.ratings[personId]?.score }))
        .filter((r): r is { title: string; score: number } => r.score != null)
        .sort((a, b) => b.score - a.score),
    [allMovies, movie.id, personId],
  )

  const toggle = (arr: string[], set: (v: string[]) => void, v: string) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])

  // vibes stack: the same reaction can be added multiple times (🔥×3). icons is a flat
  // list with repeats; click adds one, right-click removes one.
  const iconCount = (id: string) => icons.filter((x) => x === id).length
  // functional updaters so rapid repeats accumulate (don't read a stale `icons`)
  const addIcon = (id: string) => setIcons((prev) => [...prev, id])
  const removeIcon = (id: string) =>
    setIcons((prev) => {
      const i = prev.indexOf(id)
      return i < 0 ? prev : [...prev.slice(0, i), ...prev.slice(i + 1)]
    })

  const save = () => {
    if (!canSave) return
    const review: MovieReview = { sentiment, rewatch, rec, tips, tags, note: note.trim() }
    const reviewEmpty =
      sentiment == null &&
      rewatch == null &&
      rec == null &&
      !tips.length &&
      !tags.length &&
      !review.note
    /* ⚠️ A PHOTOGRAPH IS CONTENT. Without it in this test, attaching a picture and nothing else
       counted as "empty", so Save deleted the row — and the attachment with it, since the column
       lives on the row. A photo of the place you ate is a rating of it. */
    const allEmpty = score == null && !icons.length && reviewEmpty && !picture
    /**
     * ⚠️ ONE ROW, NOT THE WHOLE FILM. This used to be
     *     saveMovie({ ...movie, ratings: { ...movie.ratings, [personId]: … } })
     * — a read-modify-write of everybody's ratings at once. Two people reviewing the same thing
     * inside one round trip meant the second save erased the first, and what got erased was not
     * a tap: a score, vibe icons, sentiment, rewatch, recommend, tips, tags and a written note.
     * Reviewing at the same time is the normal case here, so the write had to stop being able to
     * reach anybody else's work. The policies enforce the same thing server-side.
     */
    const id = ratingId(movie.id, personId)
    if (allEmpty) {
      void circuitStore.deleteRating(id).then(ratingsChanged)
      onClose()
      return
    }
    void (async () => {
      await circuitStore.saveRating({
        id,
        movieId: movie.id,
        userId: personId,
        score,
        icons: icons.length ? icons : undefined,
        review: reviewEmpty ? undefined : review,
      })
      /* ⚠️ ONLY WHEN IT CHANGED. saveRating does not touch the column, so an unchanged
         attachment needs no round trip — and sending one on every Save would mean a rating
         opened and closed rewrote a photograph it never looked at. */
      if (picture !== (existing?.picture ?? null)) await setRatingPicture(movie.id, picture)
      /* once it is on the server, so a profile open beside this counts it — see profileReads */
      ratingsChanged()
    })()
    onClose()
  }

  return (
    <Modal
      title={
        <span>
          <span style={{ color: personInk(color) }}>{personName}</span>
          <span style={{ opacity: 0.6, fontWeight: 400 }}> · {movie.title}</span>
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn"
            onClick={save}
            disabled={!canSave}
            style={{
              background: 'var(--accent, #7c6af7)',
              color: 'var(--btn-text)',
              borderColor: 'transparent',
            }}
          >
            Save
          </button>
        </>
      }
    >
      {/* why Save is off, said where Save is — the room's own notice is behind this sheet */}
      <BoardLoad what="the ratings" />
      {/* score — the caption above is a <div>, not a <label>, so each control is named itself:
          unnamed, the slider was read as "slider, 0" and the box by its placeholder, "–" */}
      <div style={sectionLabel}>Score</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <input
          type="range"
          min={0}
          max={100}
          value={score ?? 0}
          aria-label="Score out of 100"
          onChange={(e) => setScore(Number(e.target.value))}
          style={{ flex: 1, accentColor: scoreColor(score) }}
        />
        <input
          type="number"
          min={0}
          max={100}
          value={score ?? ''}
          placeholder="–"
          aria-label="Score out of 100"
          onChange={(e) => setScore(e.target.value === '' ? null : Number(e.target.value))}
          style={{
            width: 64,
            textAlign: 'center',
            fontWeight: 800,
            padding: '0.3rem',
            color: scoreColor(score),
          }}
        />
      </div>

      {/* live ranking context: where this score lands among this person's other movies */}
      {ranked.length > 0 &&
        (() => {
          if (score == null) return null
          const sc = score
          let idx = ranked.findIndex((r) => r.score < sc)
          if (idx === -1) idx = ranked.length
          const from = Math.max(0, idx - 2)
          const to = Math.min(ranked.length, idx + 2)
          const list = [
            ...ranked.slice(from, idx).map((r) => ({ ...r, me: false })),
            { title: movie.title, score: sc, me: true },
            ...ranked.slice(idx, to).map((r) => ({ ...r, me: false })),
          ]
          return (
            <>
              <div style={sectionLabel}>Where it ranks for {personName}</div>
              <div
                style={{
                  background: 'var(--b1, rgba(127,127,127,0.07))',
                  borderRadius: 8,
                  padding: '0.4rem 0.6rem',
                }}
              >
                {from > 0 && (
                  <div className="muted" style={{ fontSize: '0.7rem', textAlign: 'center' }}>
                    ↑ {from} higher
                  </div>
                )}
                {list.map((r, k) => (
                  <div
                    key={k}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '2px 0',
                      opacity: r.me ? 1 : 0.7,
                    }}
                  >
                    <span
                      style={{
                        width: '1.6rem',
                        textAlign: 'right',
                        fontSize: '0.72rem',
                        opacity: 0.6,
                      }}
                    >
                      {from + k + 1}
                    </span>
                    <span
                      style={{
                        flex: 1,
                        fontSize: '0.78rem',
                        fontWeight: r.me ? 800 : 400,
                        color: r.me ? personInk(color) : 'inherit',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {r.me ? `${r.title} (this)` : r.title}
                    </span>
                    <span
                      style={{ fontSize: '0.78rem', fontWeight: 700, color: scoreColor(r.score) }}
                    >
                      {Math.round(r.score)}
                    </span>
                  </div>
                ))}
                {to < ranked.length && (
                  <div className="muted" style={{ fontSize: '0.7rem', textAlign: 'center' }}>
                    ↓ {ranked.length - to} lower
                  </div>
                )}
              </div>
            </>
          )
        })()}

      {/* vibes — stack the same reaction by clicking again */}
      <div style={sectionLabel}>
        Vibes (optional){' '}
        <span className="muted" style={{ fontWeight: 400, textTransform: 'none' }}>
          — click to add, right-click to remove
        </span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
        {MV_ICONS.map((ic) => {
          const n = iconCount(ic.id)
          return (
            <button
              key={ic.id}
              type="button"
              title={`${ic.label} — click +1, right-click −1`}
              onClick={() => addIcon(ic.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                removeIcon(ic.id)
              }}
              style={{
                fontSize: '1.2rem',
                padding: '2px 7px',
                borderRadius: 8,
                cursor: 'pointer',
                border: `1px solid ${n > 0 ? 'var(--accent, #7c6af7)' : 'transparent'}`,
                background: n > 0 ? 'var(--b1, rgba(124,106,247,0.15))' : 'transparent',
                opacity: n > 0 ? 1 : 0.5,
              }}
            >
              {ic.emoji}
              {n > 1 && (
                <sup style={{ fontSize: '0.6rem', fontWeight: 700, marginLeft: 1 }}>{n}</sup>
              )}
            </button>
          )
        })}
      </div>

      {/* gut reaction */}
      <div style={sectionLabel}>Gut reaction</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
        {SENTIMENT.map((s, i) => (
          <Chip
            key={i}
            on={sentiment === i}
            onClick={() => setSentiment(sentiment === i ? null : i)}
          >
            {s.e} {s.l}
          </Chip>
        ))}
      </div>

      {/* do it again — "watch" for movies, generic elsewhere */}
      <div style={sectionLabel}>{isMovie ? 'Watch it again?' : 'Again?'}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
        {REWATCH.map((rw) => (
          <Chip
            key={rw.v}
            on={rewatch === rw.v}
            onClick={() => setRewatch(rewatch === rw.v ? null : rw.v)}
          >
            {rw.e} {rw.l}
          </Chip>
        ))}
      </div>

      {/* recommend */}
      <div style={sectionLabel}>Recommend?</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
        {REC.map((rc) => (
          <Chip key={rc.v} on={rec === rc.v} onClick={() => setRec(rec === rc.v ? null : rc.v)}>
            {rc.e} {rc.l}
          </Chip>
        ))}
      </div>

      {/* tip of the cap — soundtrack/plot/cinematography only make sense for movies */}
      {isMovie && (
        <>
          <div style={sectionLabel}>🎩 Tip of the cap</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {TIPS.map((t) => (
              <Chip key={t.id} on={tips.includes(t.id)} onClick={() => toggle(tips, setTips, t.id)}>
                {t.e} {t.l}
              </Chip>
            ))}
          </div>
        </>
      )}

      {/* tags */}
      <div style={sectionLabel}>Tags</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
        {[...new Set([...TAG_PRESETS, ...tags])].map((t) => (
          <Chip key={t} on={tags.includes(t)} onClick={() => toggle(tags, setTags, t)}>
            {t}
          </Chip>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.5rem' }}>
        <input
          value={customTag}
          placeholder="add a custom tag…"
          onChange={(e) => setCustomTag(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && customTag.trim()) {
              toggle(tags, setTags, customTag.trim().toLowerCase())
              setCustomTag('')
            }
          }}
          style={{ flex: 1, padding: '0.35rem 0.5rem' }}
        />
        <button
          className="btn"
          onClick={() => {
            if (customTag.trim()) {
              toggle(tags, setTags, customTag.trim().toLowerCase())
              setCustomTag('')
            }
          }}
        >
          Add
        </button>
      </div>

      {/* hot take */}
      <div style={sectionLabel}>Hot take</div>
      <textarea
        value={note}
        placeholder="a line or two…"
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        style={{ width: '100%', padding: '0.5rem', resize: 'vertical', fontFamily: 'inherit' }}
      />

      {/**
       * ⚠️ ONLY WITH AN ACCOUNT, and `canRateAs` is not that check. It is `!me || raterId === me`
       * — signed out can rate anybody, deliberately, because the public board is a playground.
       * A photograph is different: it goes to an ACCOUNT's gallery through an RPC that refuses
       * `auth.uid() is null`. Seen in the pane on the signed-out board, which offered "+ Add a
       * photo" and a file picker for an upload that could only answer "not authenticated".
       */}
      {peekPersistedUserId() ? (
        <>
          {/* a photograph of it */}
          <div style={sectionLabel}>Photo</div>
          {picture ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              {shot ? (
                /* ⚠️ A BUTTON, NOT AN IMG WITH AN onClick. A 72px thumbnail that enlarges is a
                   control, so it needs to be reachable by keyboard and to say what it does —
                   this shipped yesterday as a bare <img> with no handler at all, so the only
                   copy of the photograph anybody could see was 72px tall. */
                <button
                  type="button"
                  className="btn btn-ghost pics-zoom"
                  aria-label="See this photo full size"
                  onClick={() => bigPicture.open(shot.url, shot.alt)}
                >
                  <img src={shot.thumbUrl} alt={shot.alt ?? ''} />
                </button>
              ) : (
                <span className="muted">finding it…</span>
              )}
              <button className="btn btn-ghost" onClick={() => setPicture(null)}>
                Remove
              </button>
            </div>
          ) : (
            <AddPicture label="+ Add a photo" onKept={(k) => setPicture(k.id)} />
          )}
        </>
      ) : null}
      {bigPicture.viewer}
    </Modal>
  )
}
