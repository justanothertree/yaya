// Group detail modal — all ratings for one movie, aggregated gut reactions + tag cloud.
// A rating's photograph is drawn here too: see RatingPhoto at the foot of this file.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useCircuit } from '../store'
import { Modal } from './Modal'
import {
  MV_ICONS,
  REC,
  REWATCH,
  SENTIMENT,
  TIPS,
  canRateAs,
  scoreColor,
  useMoviesWithRatings,
  useYou,
} from './movieMeta'
import { ratersOf, ratingsUnseen } from './raters'
import { countRatings, gaveScore, holdsBack, reviewOnly } from './asSeen'
import { wordsFor } from './rateWords'
import { useSeenPicture } from '../../pictures/seen'
import { useBigPicture } from '../../pictures/useBigPicture'
import { MovieRate } from './MovieRate'
import { MoveTitle } from './MoveTitle'
import { MoviePersonProfile } from './MoviePersonProfile'
import { personInk } from '../personInk'
import { kindOf, kindsPresent } from '../reviewKinds'
import { circuitStore } from '../store'
import { focusIsLoose } from '../../ui/dialogContract'
import type { Movie, Person } from '../types'

export function MovieDetail({
  movie: opened,
  onClose,
  myName,
}: {
  movie: Movie
  onClose: () => void
  /** your display name, for your own card before any person row gives you one */
  myName?: string | null
}) {
  const state = useCircuit()
  const { people, movies } = state
  const you = useYou(myName)
  /**
   * ⚠️ THE TITLE AS IT IS NOW, not as it was when this opened. The board hands over a copy, so a
   * score given from in here was saved and the dialog under it went on saying "Not rated yet", with
   * Rate to press again. Signed out it is still the copy: the demo is left exactly as it was.
   */
  const live = useMoviesWithRatings().find((m) => m.id === opened.id)
  const movie = (you && live) || opened
  /* tapping a photograph opens it full-size over this dialog — see PhotoViewer's own note on
     why Escape has to be handled in the capture phase to close the photo and not the modal */
  const bigPicture = useBigPicture()
  const [editing, setEditing] = useState<Person | null>(null)
  const [personProfile, setPersonProfile] = useState<Person | null>(null)

  /* WARNING the movie's OWN circuit, not the one you happen to be filtered to. A film belongs
     to the circle that rated it, so opening it from "all circuits" must still offer that
     circle's people — and anyone who has already rated it is kept whatever their membership
     says now, or leaving a circuit would erase your scores from view. */
  const raters = useMemo(() => ratersOf(people, movie, you), [people, movie, you])

  /* only a signed-in member can retag; the demo sandbox has no account to attribute it to */
  const canEdit = !!you
  /**
   * ⚠️ WITH THE TITLE'S OWN RATINGS, NOT `movie`'s, which have everybody's rows folded in for reading
   * (useMoviesWithRatings). Saved with those, the title held a copy of every score, and a copy is not
   * taken away when its row is: a score cleared after a change of category stayed here and on the
   * board, and the next Save put it back on the server.
   */
  const retag = (kind: string) => {
    const ratings = movies.find((m) => m.id === movie.id)?.ratings ?? {}
    void circuitStore.saveMovie({ ...movie, ratings, kind })
  }
  const gave = raters.filter((p) => gaveScore(movie.ratings[p.id])).length
  const scores = raters.map((p) => movie.ratings[p.id]?.score).filter((s): s is number => s != null)
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null

  /** sent to an admin without them, and not theirs to rate: nothing is said of who has or has not */
  const unseen = !!you && ratingsUnseen(movie, you.id, state)
  /** the ones with no score in them, which are said to be there while they wait for yours */
  const reviews = countRatings(movie).reviews - (you && reviewOnly(movie.ratings[you.id]) ? 1 : 0)
  const reviewsWait = Object.values(movie.ratings).some((r) => r?.reviewHidden)
  /* yours to give, so `gave` is how many other people have. One that has gone is nobody's to rate */
  const me =
    you &&
    live &&
    !unseen &&
    movie.ratings[you.id]?.score == null &&
    raters.find((p) => p.id === you.id)
  const toRate = !!me
  const ownRate = useRef<HTMLButtonElement>(null)
  const wasToRate = useRef(toRate)
  /* ⚠️ THE BUTTON AT THE TOP GOES WHEN YOU HAVE RATED IT, AND THE FOCUS WITH IT, to the page behind the
     dialog. Your own card's button is where it can be changed, so it goes there. Not while the rating is
     being given: the focus is in that one until it shuts */
  useEffect(() => {
    if (editing) return
    if (wasToRate.current && !toRate && focusIsLoose(document.activeElement, document.body, false))
      ownRate.current?.focus()
    wasToRate.current = toRate
  }, [toRate, editing])

  /* ⚠️ EVERYBODY'S SCORES COME ON TO THE PAGE AT ONCE, and somebody who cannot see that was told nothing.
     Said when they do, and not of a title that was whole when it was opened */
  const held = holdsBack(movie)
  const wasHeld = useRef(held)
  const [aloud, setAloud] = useState('')
  useEffect(() => {
    if (wasHeld.current !== held) setAloud(held ? '' : 'Scores are showing now.')
    wasHeld.current = held
  }, [held])

  // Sentiment distribution across all raters
  const sentDist = [0, 0, 0, 0, 0]
  raters.forEach((p) => {
    const s = movie.ratings[p.id]?.review?.sentiment
    if (s != null && s >= 0 && s < 5) sentDist[s]++
  })

  // Tips aggregated
  const tipsCounts: Record<string, number> = {}
  raters.forEach((p) => {
    ;(movie.ratings[p.id]?.review?.tips ?? []).forEach(
      (t) => (tipsCounts[t] = (tipsCounts[t] || 0) + 1),
    )
  })
  const tipsList = Object.entries(tipsCounts).sort((a, b) => b[1] - a[1])

  // Tags aggregated
  const tagCounts: Record<string, number> = {}
  raters.forEach((p) => {
    ;(movie.ratings[p.id]?.review?.tags ?? []).forEach(
      (t) => (tagCounts[t] = (tagCounts[t] || 0) + 1),
    )
  })
  const tagList = Object.entries(tagCounts).sort((a, b) => b[1] - a[1])

  const headerLabel = (
    <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
      <span style={{ fontWeight: 800, fontSize: '1.05rem' }}>{movie.title}</span>
      {avg != null && (
        <span
          style={{
            background: scoreColor(avg),
            color: '#fff',
            borderRadius: 6,
            padding: '1px 9px',
            fontSize: '0.88rem',
            fontWeight: 700,
          }}
        >
          {avg.toFixed(1)}
        </span>
      )}
    </span>
  )

  return (
    <>
      <Modal title={headerLabel} onClose={onClose} width={680}>
        {/* Meta row */}
        <div
          style={{
            display: 'flex',
            gap: '0.75rem',
            alignItems: 'center',
            marginBottom: '0.85rem',
            flexWrap: 'wrap',
          }}
        >
          {movie.date && (
            <span className="muted" style={{ fontSize: '0.78rem' }}>
              {kindOf(movie.kind).watched ? 'Watched ' : ''}
              {movie.date.slice(0, 7)}
            </span>
          )}
          {movie.rt && (
            <span style={{ color: '#fa4242', fontWeight: 700, fontSize: '0.82rem' }}>
              🍅 {movie.rt}
            </span>
          )}
          {!unseen && (
            <span className="muted" style={{ fontSize: '0.78rem' }}>
              {gave} of {raters.length} rated
            </span>
          )}
          {/**
           * ⚠️ THE CATEGORY WAS WRITE-ONCE, and that is why the board looked like it was only
           * for films. A review has been "a rated thing with a kind" for a while — REVIEW_KINDS, and
           * anything somebody types — but the only place a kind could ever be set was the Add sheet.
           * So every review made before kinds existed, and every one where the chip was missed on the
           * way in, was stuck reading as a movie for good, with nothing anywhere to change it.
           *
           * ⚠️ Signed-in only, and the database has the final word: this is one more write that
           * RLS decides on, and a refusal rolls the store back and toasts like any other.
           */}
          {canEdit && (
            <label
              className="muted"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                fontSize: '0.78rem',
              }}
              title="What kind of thing is this?"
            >
              <span aria-hidden>{kindOf(movie.kind).emoji}</span>
              <select
                value={kindOf(movie.kind).id}
                onChange={(e) => retag(e.target.value)}
                style={{ fontSize: '0.78rem' }}
              >
                {kindsPresent([movie.kind ?? '']).map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.emoji} {k.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {me && (
          <div className="cz-rate-first">
            <button type="button" className="btn" onClick={() => setEditing(me)}>
              Rate it
            </button>
            <p className="muted">
              {gave > 0
                ? `${gave === 1 ? '1 person has' : `${gave} people have`} rated it.`
                : reviews > 0
                  ? `Nobody has given it a score yet. ${reviews === 1 ? '1 person' : `${reviews} people`} left a review without one.`
                  : 'Nobody has rated it yet.'}
              {held
                ? ' Scores show once you’ve rated it.'
                : reviewsWait &&
                  (reviews === 1 ? ' It shows' : ' They show') + ' once you’ve rated it.'}
            </p>
          </div>
        )}

        {/* told when it is not on the board: the copy this opened with outlives a title that has gone */}
        {you && <MoveTitle movie={movie} gone={!live} me={you.id} unseen={unseen} />}
        {/* always here, so a reader hears it change */}
        {you && (
          <span className="sr-only" role="status">
            {aloud}
          </span>
        )}

        {/* Gut reactions */}
        {sentDist.some((c) => c > 0) && (
          <>
            <div
              className="muted"
              style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: '0.06em',
                marginBottom: '0.3rem',
              }}
            >
              GUT REACTIONS
            </div>
            <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.85rem' }}>
              {SENTIMENT.map(
                (s, i) =>
                  sentDist[i] > 0 && (
                    <span key={i} title={s.l} style={{ fontSize: '1.1rem' }}>
                      {s.e}
                      {sentDist[i] > 1 && (
                        <sup style={{ fontSize: '0.65rem', fontWeight: 700 }}>{sentDist[i]}</sup>
                      )}
                    </span>
                  ),
              )}
            </div>
          </>
        )}

        {/* Tips of the cap */}
        {tipsList.length > 0 && (
          <>
            <div
              className="muted"
              style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: '0.06em',
                marginBottom: '0.3rem',
              }}
            >
              TIPS OF THE CAP
            </div>
            <div
              style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}
            >
              {tipsList.map(([tip, count]) => {
                const t = TIPS.find((x) => x.id === tip)
                return t ? (
                  <span
                    key={tip}
                    style={{
                      fontSize: '0.8rem',
                      background: 'var(--b1,rgba(127,127,127,0.1))',
                      borderRadius: 12,
                      padding: '2px 9px',
                    }}
                  >
                    {t.e} {t.l}
                    {count > 1 && <span style={{ opacity: 0.6 }}> ×{count}</span>}
                  </span>
                ) : null
              })}
            </div>
          </>
        )}

        {/* Tags */}
        {tagList.length > 0 && (
          <>
            <div
              className="muted"
              style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: '0.06em',
                marginBottom: '0.3rem',
              }}
            >
              TAGS
            </div>
            <div
              style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}
            >
              {tagList.map(([tag, count]) => (
                <span
                  key={tag}
                  style={{
                    fontSize: '0.76rem',
                    background: 'var(--b1,rgba(127,127,127,0.1))',
                    borderRadius: 12,
                    padding: '2px 8px',
                  }}
                >
                  #{tag}
                  {count > 1 && <span style={{ opacity: 0.6 }}> ×{count}</span>}
                </span>
              ))}
            </div>
          </>
        )}

        {/* Per-rater cards */}
        {!unseen && (
          <div
            className="muted"
            style={{
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.06em',
              marginBottom: '0.5rem',
            }}
          >
            RATINGS
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {(unseen ? [] : raters).map((p) => {
            const r = movie.ratings[p.id]
            const rv = r?.review
            const sentItem = rv?.sentiment != null ? SENTIMENT[rv.sentiment] : null
            const rewItem = rv?.rewatch != null ? REWATCH.find((x) => x.v === rv.rewatch) : null
            const recItem = rv?.rec ? REC.find((x) => x.v === rv.rec) : null
            /* what there is to say when a card has nothing else in it. A note with no score is shown
               like any other once you have rated it, and until then it is said to be there */
            const word =
              !r || (!!you && p.id !== you.id && !gaveScore(r) && !reviewOnly(r))
                ? 'Not rated yet'
                : r.scoreHidden
                  ? 'Rated'
                  : r.reviewHidden
                    ? 'Review, no score'
                    : null
            // stack repeated reactions multiplicatively: 🔥🔥🔥 → 🔥×3 (counted here, sized in JSX)
            const vibeCounts = new Map<string, number>()
            for (const id of r?.icons ?? []) {
              const emoji = MV_ICONS.find((x) => x.id === id)?.emoji
              if (emoji) vibeCounts.set(emoji, (vibeCounts.get(emoji) ?? 0) + 1)
            }

            return (
              <div
                key={p.id}
                style={{
                  background: 'var(--b1,rgba(127,127,127,0.07))',
                  borderRadius: 10,
                  padding: '0.55rem 0.7rem',
                  borderLeft: `3px solid ${p.color}`,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    flexWrap: 'wrap',
                  }}
                >
                  {/* hero gut-reaction emoji, blown up */}
                  <span
                    title={sentItem?.l}
                    style={{ fontSize: '2rem', lineHeight: 1, width: '2rem', textAlign: 'center' }}
                  >
                    {sentItem ? sentItem.e : <span style={{ opacity: 0.25 }}>·</span>}
                  </span>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                    {/* a button, so a keyboard can open their stats too — it was a span with a
                        click. `.cz-board-name` is the same unstyled button the board's names use */}
                    <button
                      type="button"
                      className="cz-board-name cz-rater-name"
                      onClick={() => setPersonProfile(p)}
                      style={{
                        fontWeight: 700,
                        color: personInk(p.color),
                        cursor: 'pointer',
                        fontSize: '0.9rem',
                      }}
                      title={`${p.name}'s rating stats`}
                      aria-label={`${p.name} — rating stats`}
                    >
                      {p.name}
                    </button>
                    {/* vibes + rec + rewatch, blown up; counts kept small as superscripts */}
                    {([...vibeCounts.entries()].length > 0 || recItem || rewItem) && (
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          fontSize: '1.45rem',
                          lineHeight: 1,
                        }}
                      >
                        {[...vibeCounts.entries()].map(([e, n]) => (
                          <span key={e}>
                            {e}
                            {n > 1 && (
                              <sup style={{ fontSize: '0.6rem', fontWeight: 700 }}>×{n}</sup>
                            )}
                          </span>
                        ))}
                        {recItem && <span title={recItem.l}>{recItem.e}</span>}
                        {rewItem && (
                          <span title={wordsFor(movie.kind).answers[rewItem.v]}>{rewItem.e}</span>
                        )}
                      </span>
                    )}
                  </span>
                  <span
                    style={{
                      marginLeft: 'auto',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                    }}
                  >
                    {r?.score != null && (
                      <span
                        style={{
                          background: scoreColor(r.score),
                          color: '#fff',
                          borderRadius: 6,
                          padding: '2px 10px',
                          fontWeight: 700,
                          fontSize: '0.95rem',
                        }}
                      >
                        {r.score}
                      </span>
                    )}
                    {/* only your own — a rating row carries your account id and the policies
                        refuse anybody else's, so offering the button would be offering a
                        failure */}
                    {canRateAs(p.id) && (
                      /* ⚠️ 24 HIGH, BECAUSE 2px OF PADDING ON 0.7rem TEXT IS 17. Measured at 375
                         while checking the photo above it: this and its "Rate" twin were the only
                         two things in the dialog under WCAG 2.5.8's floor, and they are the button
                         somebody taps to write a review. A min-height cannot reflow anything —
                         the row is already taller than this — so it costs the look nothing. */
                      <button
                        ref={you ? ownRate : undefined}
                        className="btn"
                        /* there is one, and it is yours. Signed out everybody has one */
                        aria-label={
                          !you
                            ? undefined
                            : r?.score != null
                              ? `Edit your rating, ${r.score} now`
                              : `Rate ${movie.title}`
                        }
                        style={{ fontSize: '0.7rem', padding: '2px 8px', minHeight: 24 }}
                        onClick={() => setEditing(p)}
                      >
                        {r?.score != null ? 'Edit' : 'Rate'}
                      </button>
                    )}
                  </span>
                </div>
                {(rv?.tips ?? []).length > 0 && (
                  <div
                    style={{
                      fontSize: '0.76rem',
                      display: 'flex',
                      gap: '0.4rem',
                      flexWrap: 'wrap',
                      marginTop: '0.3rem',
                    }}
                  >
                    {rv!.tips!.map((tip) => {
                      const t = TIPS.find((x) => x.id === tip)
                      return t ? (
                        <span key={tip} className="muted">
                          {t.e} {t.l}
                        </span>
                      ) : null
                    })}
                  </div>
                )}
                {(rv?.tags ?? []).length > 0 && (
                  <div className="muted" style={{ fontSize: '0.74rem', marginTop: '0.25rem' }}>
                    {rv!.tags!.map((t) => `#${t}`).join(' ')}
                  </div>
                )}
                {rv?.note && (
                  <p
                    className="muted"
                    style={{ fontSize: '0.8rem', fontStyle: 'italic', margin: '0.3rem 0 0' }}
                  >
                    "{rv.note}"
                  </p>
                )}
                {/**
                 * ⚠️ THE ONE PART OF A RATING NOBODY COULD READ. Everything else a person writes
                 * reaches this block — the vibes, the recommend, the rewatch, the tips, the tags
                 * and the note — and the photograph did not, anywhere. It was drawn in exactly
                 * one place: the dialog you use to ATTACH it. So the person who took it had to
                 * reopen their own rating to see it, and nobody else could see it at all.
                 *
                 * The hard half was already built and is why this is three lines. `pictures_i_can_see`
                 * has a `circuit_ratings` branch — a picture is signable by whoever may see the
                 * rating it hangs on, requiring the picture's owner to match the rating's owner so
                 * an id written onto somebody else's row resolves to nothing. The adapter selects
                 * `picture` for every rater, `movieMeta` carries it onto each one. Nothing ever
                 * asked for the URL.
                 */}
                <RatingPhoto id={r?.picture} who={p.name} onPhoto={bigPicture.open} />
                {word && (
                  <span className="muted" style={{ fontSize: '0.8rem' }}>
                    {word}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </Modal>
      {/* ⚠️ OUTSIDE the Modal, so the photo is not clipped by the dialog it was opened from —
          PhotoViewer portals to document.body and sits above it at z-index 1600 */}
      {bigPicture.viewer}

      {editing && (
        <MovieRate
          movie={movie}
          personId={editing.id}
          personName={editing.name}
          color={editing.color}
          onClose={() => setEditing(null)}
        />
      )}
      {personProfile && (
        <MoviePersonProfile
          personId={personProfile.id}
          personName={personProfile.name}
          color={personProfile.color}
          viewGroup={movie.groupId ?? ''}
          myName={myName}
          onClose={() => setPersonProfile(null)}
        />
      )}
    </>
  )
}

/**
 * The photograph somebody hung on their rating, if there is one and you may see it.
 *
 * ⚠️ IT TAKES AN ID AND FETCHES A URL, never a stored link. A URL into private R2 is signed for
 * an hour, so a link kept in a row is one that stops working with nothing to say it has. The id
 * is the durable thing and the link is minted when somebody looks — the same shape as `LogPhoto`
 * in Feed.tsx, which this deliberately mirrors rather than inventing a second way.
 *
 * ⚠️ AND `useSeenPicture` BATCHES. A film with eight raters is one request for eight pictures,
 * not eight requests — `src/pictures/seen.ts` collects the ids asked for in a tick and splits
 * them into calls of sixty, which is the cap the `seen` op enforces on the other side.
 *
 * It renders nothing at all when the id is absent, unresolvable, or belongs to somebody whose
 * rating you cannot see. That last case is the server's answer, not a guess made here.
 */
function RatingPhoto({
  id,
  who,
  onPhoto,
}: {
  id?: string | null
  who?: string | null
  onPhoto: (src: string, alt?: string | null) => void
}) {
  const pic = useSeenPicture(id)
  if (!pic) return null
  /* the alt somebody typed, else whose rating it is — never an empty alt on a real photograph */
  const alt = pic.alt ?? (who ? `${who}'s photo` : 'photo on this rating')
  /* ⚠️ THE PICTURE IS INSIDE A BUTTON, the way LogPhoto's is and for its reason: a bare <img> with
     a click is out of the tab order, so the full-size photograph was mouse-only and a keyboard
     got the 120px thumbnail and nothing more. This copy had been left behind when that one was
     fixed. */
  return (
    <button
      type="button"
      aria-label={`Open the photo: ${alt}`}
      onClick={(e) => {
        e.stopPropagation()
        onPhoto(pic.url, pic.alt)
      }}
      style={{
        marginTop: 6,
        padding: 0,
        border: 'none',
        background: 'none',
        maxWidth: '100%',
        borderRadius: 8,
        cursor: 'zoom-in',
        display: 'block',
      }}
    >
      <img
        src={pic.thumbUrl}
        alt={alt}
        style={{ maxHeight: 120, maxWidth: '100%', borderRadius: 8, display: 'block' }}
      />
    </button>
  )
}
