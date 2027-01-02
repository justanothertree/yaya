// The rating dialog, for one person on one title: the score first, and everything optional (vibes,
// gut reaction, again, recommend, tips, tags, a note, a photo) behind "Add more". Writes via the store.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { circuitStore, useCircuit } from '../store'
import { ratingId } from '../types'
import type { Movie, MovieReview } from '../types'
import { Modal } from './Modal'
import { BoardLoad } from './BoardLoad'
import {
  afterLoad,
  extrasIn,
  fieldsOf,
  mayRateSave,
  whatSaveDoes,
  withSaved,
  type RateFields,
  type RateSeed,
  type SaveDoes,
} from '../rateSheet'
import { RateScore } from './RateScore'
import { tipsFor, wordsFor } from './rateWords'
import { AddPicture, type PictureProgress } from '../../pictures/AddPicture'
import { useSeenPicture } from '../../pictures/seen'
import { useBigPicture } from '../../pictures/useBigPicture'
import { setRatingPicture } from '../picture'
import { showToast } from '../toast'
import { ratingsChanged } from '../../profile/profileReads'
import { MV_ICONS, REC, REWATCH, SENTIMENT, scoreColor, useMoviesWithRatings } from './movieMeta'
import { peekPersistedUserId } from '../../finance/auth'
import { focusIsLoose } from '../../ui/dialogContract'
import { personInk } from '../personInk'
import './MovieRate.css'

/** one of the optional questions: its name is over it, and is what a screen reader calls the group */
function Part({ name, hint, children }: { name: string; hint?: string; children: ReactNode }) {
  const id = useId()
  return (
    <div
      className="rate-part"
      role="group"
      aria-labelledby={id}
      aria-describedby={hint ? id + 'hint' : undefined}
    >
      <div className="rate-label" id={id}>
        {name}
      </div>
      {hint && (
        <p className="rate-hint" id={id + 'hint'}>
          {hint}
        </p>
      )}
      {children}
    </div>
  )
}

function Chip({
  on,
  onClick,
  onContextMenu,
  children,
}: {
  on: boolean
  onClick: () => void
  onContextMenu?: (e: React.MouseEvent) => void
  children: ReactNode
}) {
  /* ⚠️ `aria-pressed` IS THE ONLY PLACE ON/OFF IS SAID IN WORDS. The fill is colour alone, and
     every group in the sheet is made of these — so a screen reader heard five plain buttons under
     "Gut reaction" with nothing to say which one was chosen, or that pressing it again clears it. */
  return (
    <button
      type="button"
      className="rate-chip"
      onClick={onClick}
      onContextMenu={onContextMenu}
      aria-pressed={on}
    >
      {children}
    </button>
  )
}

/** what Save would do, said beside it whenever that is not simply saving what is on screen */
const SAVE_SAYS: Record<SaveDoes, string> = {
  saves: '',
  'saves with no score': 'It will save with no score.',
  removes: 'Nothing is left, so Save takes this rating away.',
  nothing: 'Nothing to save yet.',
}
const REFILLED = 'Filled in again from what is saved.'
const KEPT_YOURS = 'Your saved rating had changed. What you filled in here is kept.'
/** how long the latest ratings are waited for before the dialog offers to ask again */
const LATE_MS = 15_000
const NO_PHOTO: PictureProgress = { at: 'none', failed: false }
const photoSays = ({ at, failed }: PictureProgress, waiting: boolean): string => {
  if (at === 'sending')
    return waiting ? 'Waiting for your photo, then this saves.' : 'Your photo is going up.'
  if (failed) return 'Your photo was not added. Try it again under Add more.'
  return at === 'chosen' ? 'Your photo is not added yet. Press Keep it under Add more.' : ''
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
 * filled again from the live rating when the board loads and has another one, and Save opens only then.
 * The board this device kept is one of those, and is what every visit starts on. One filled from a
 * loaded board is never refilled. The rules are in rateSheet.ts; the adapter refuses the write too when
 * a load has failed, and this is the half people can see.
 */
export function MovieRate(props: RateProps) {
  const { loadFailed, kept } = useCircuit()
  const failed = !!loadFailed?.length
  const unloaded = failed || !!kept
  /* the live rating, not the snapshot the opener held — that is what a refill fills from */
  const live = useMoviesWithRatings().find((m) => m.id === props.movie.id) ?? props.movie
  const saved = JSON.stringify(live.ratings[props.personId] ?? null)
  const [seed, setSeed] = useState<RateSeed>(() => ({
    fromLoadedBoard: !unloaded,
    from: saved,
    again: 0,
  }))
  useEffect(() => {
    const next = afterLoad(seed, unloaded, saved)
    if (next) setSeed(next)
  }, [seed, unloaded, saved])
  const canSave = mayRateSave(seed, unloaded)
  /* a board that failed has its own notice, with its Retry */
  const coming = !canSave && !failed
  /* ⚠️ AND ONE THAT NEITHER COMES NOR FAILS GETS THE SAME, AFTER A WHILE. On a stalled line the reads
     answer nothing for minutes, and Cancel, which loses the score, was the only way out. */
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!coming) return setLate(false)
    const t = window.setTimeout(() => setLate(true), LATE_MS)
    return () => window.clearTimeout(t)
  }, [coming])
  return (
    <RateForm
      {...props}
      movie={live}
      canSave={canSave}
      coming={coming && !late}
      late={coming && late}
      again={seed.again}
    />
  )
}

function RateForm({
  movie,
  personId,
  personName,
  color,
  onClose,
  canSave,
  coming,
  late,
  again,
}: RateProps & {
  canSave: boolean
  /** the board is on its way, and Save waits for it */
  coming: boolean
  /** it still is, after longer than it ever takes */
  late: boolean
  /** how many times what was saved has turned out to be something else: see RateSeed */
  again: number
}) {
  const existing = movie.ratings[personId]
  /* ⚠️ WHAT THE FORM WAS FILLED FROM, WHICH IS WHAT SAVE COMPARES WITH. The board under this goes on
     changing: with this open on a laptop and the title rated on a phone, Save with nothing given took
     the phone's rating away, and a photo added there came off. */
  const filledFrom = () => ({ had: !!existing, fields: fieldsOf(existing), again })
  const [from, setFrom] = useState(filledFrom)
  const words = wordsFor(movie.kind)
  const rv = existing?.review ?? {}
  /**
   * ⚠️ THE PICTURE IS HELD HERE AND ATTACHED AFTER THE SAVE, because circuit_rating_picture refuses an
   * attachment to a rating that does not exist yet — "no such rating", which is the right answer
   * from the server and a baffling one to be shown while looking at the form you are filling in.
   * A first-time rater has no row until Save, so the id waits in state and goes up behind it.
   */
  const [form, setForm] = useState<RateFields>(from.fields)
  const { score, icons, sentiment, rewatch, rec, tips, tags, note, picture } = form
  const put = (part: Partial<RateFields>) => setForm((f) => ({ ...f, ...part }))
  const [customTag, setCustomTag] = useState('')
  /* what it came with, and every tag typed since: a chip taken off stays where it was, to be put
     back, rather than going from under the finger with the focus in it */
  const [cameWith, setCameWith] = useState({ tips, tags })
  const [typedTags, setTypedTags] = useState<string[]>([])
  /** whether this says what is saved, as Save would write it: a note of one line break is no note */
  const saysTheSame = (f: RateFields, saved: RateFields) =>
    !customTag.trim() &&
    JSON.stringify({ ...f, note: f.note.trim() }) ===
      JSON.stringify({ ...saved, note: saved.note.trim() })
  /** what was said when it was filled in again */
  const [refill, setRefill] = useState('')
  /* and what was kept can have been taken back since: a press that turned out to be a scroll */
  const filled = refill && saysTheSame(form, from.fields) ? REFILLED : refill
  const [more, setMore] = useState(false)
  const moreId = useId()
  /**
   * ⚠️ FILLED IN AGAIN WHERE IT STANDS, AND ONLY WHAT WAS NOT TOUCHED. It was the whole dialog built
   * again: the focus went to ✕ in the middle of a word, and the next space pressed it. Everything typed
   * was gone, nothing was saved, and nothing was said (review, 2 Jan 2027).
   *
   * While drawing, and not in an effect after it, so the old form is never on screen with Save open.
   */
  if (from.again !== again) {
    const now = filledFrom()
    const next = withSaved(from.fields, form, now.fields)
    setFrom(now)
    setForm(next)
    setCameWith({
      tips: [...cameWith.tips, ...now.fields.tips],
      tags: [...cameWith.tags, ...now.fields.tags],
    })
    setRefill(saysTheSame(next, now.fields) ? REFILLED : KEPT_YOURS)
  }
  const shot = useSeenPicture(picture)
  const bigPicture = useBigPicture()
  const [photo, setPhoto] = useState(NO_PHOTO)
  /** the one it has, and not the control for another */
  const showsPhoto = !!picture && photo.at === 'none'

  /* ⚠️ WHAT HAD THE FOCUS CAN GO: Clear, the ＋ of a vibe or Retry when the saved rating lands, "Keep it" when
     it is pressed, "Remove" with the photo. It went to the page behind, and the next Tab began again at ✕.
     So it goes to what is always here: "Add more", or the foot, which is next after a photo.
     Hidden and greyed are gone too, and a browser goes on naming what has just become so for a moment. */
  const moreButton = useRef<HTMLButtonElement>(null)
  const foot = useRef<HTMLDivElement>(null)
  const drawn = useRef({ again, canSave, at: photo.at, showsPhoto })
  useEffect(() => {
    const was = drawn.current
    drawn.current = { again, canSave, at: photo.at, showsPhoto }
    const arrived = was.again !== again || was.canSave !== canSave
    /* and nothing on opening: where the focus starts is the dialog's own to say */
    if (!arrived && was.at === photo.at && was.showsPhoto === showsPhoto) return
    const at = document.activeElement
    if (focusIsLoose(at, document.body, !!at?.closest('[hidden], :disabled')))
      (arrived ? moreButton : foot).current?.focus({ preventScroll: true })
  }, [again, canSave, photo.at, showsPhoto])
  /** Save was pressed with a photo still on its way up */
  const [waiting, setWaiting] = useState(false)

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

  const toggle = (part: 'tips' | 'tags', v: string) =>
    put({
      [part]: form[part].includes(v) ? form[part].filter((x) => x !== v) : [...form[part], v],
    })

  /* vibes stack: the same reaction can be there several times (🔥×3). icons is a flat list with
     repeats: a tap puts one on or takes them all off, ＋ adds another, right-click takes one off */
  const iconCount = (id: string) => icons.filter((x) => x === id).length
  // functional updaters so rapid repeats accumulate (don't read a stale `icons`)
  const setIcons = (to: (prev: string[]) => string[]) =>
    setForm((f) => ({ ...f, icons: to(f.icons) }))
  const addIcon = (id: string) => setIcons((prev) => [...prev, id])
  const tapIcon = (id: string) =>
    setIcons((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  const removeIcon = (id: string) =>
    setIcons((prev) => {
      const i = prev.indexOf(id)
      return i < 0 ? prev : [...prev.slice(0, i), ...prev.slice(i + 1)]
    })
  /* typed and not added counts as added: the button for it is in the fold, and Save is not */
  const typedTag = customTag.trim().toLowerCase()
  const withTyped = typedTag && !tags.includes(typedTag) ? [...tags, typedTag] : tags
  const addTag = () => {
    if (!typedTag) return
    put({ tags: withTyped })
    setTypedTags((prev) => [...prev, typedTag])
    setCustomTag('')
  }

  const asked: RateFields = { ...form, tags: withTyped }
  const extras = extrasIn(asked)
  const tipChips = tipsFor(movie.kind, cameWith.tips)
  const does = (hung: string | null) => whatSaveDoes({ ...asked, picture: hung }, from.had)
  /* ⚠️ A PHOTO ON ITS WAY IS COUNTED, because Save waits for it. Worked out without it, the line read
     "then this saves" and "Save takes this rating away" together */
  const willDo = does(photo.at === 'sending' ? 'on its way' : picture)
  /** the way past a photo that will not land, when there is anything to save without it */
  const withoutPhoto = does(picture)
  const canSkipPhoto = waiting && withoutPhoto !== 'removes' && withoutPhoto !== 'nothing'

  const rowId = ratingId(movie.id, personId)
  /** `hung` is the photo to hang on it: the one in the form, or the one that has just landed */
  const write = (hung: string | null) => {
    if (!canSave) return
    const now = does(hung)
    if (now === 'removes') void circuitStore.deleteRating(rowId).then(ratingsChanged)
    else if (now !== 'nothing') void keep(hung)
    onClose()
  }
  const keep = async (hung: string | null) => {
    /* ⚠️ OVER WHAT WAS THERE, so a part of a review this dialog does not ask about is not dropped
       because somebody opened it and pressed Save (CLAUDE.md §8) */
    const given = { sentiment, rewatch, rec, tips, tags: withTyped, note: note.trim() }
    const review: MovieReview = { ...rv, ...given }
    const reviewed =
      extrasIn({ ...asked, icons: [], picture: null }) > 0 ||
      Object.keys(rv).some((k) => !(k in given))
    /**
     * ⚠️ ONE ROW, NOT THE WHOLE FILM. This used to be
     *     saveMovie({ ...movie, ratings: { ...movie.ratings, [personId]: … } })
     * — a read-modify-write of everybody's ratings at once. Two people reviewing the same thing
     * inside one round trip meant the second save erased the first, and what got erased was not
     * a tap: a score, vibe icons, sentiment, rewatch, recommend, tips, tags and a written note.
     * Reviewing at the same time is the normal case here, so the write had to stop being able to
     * reach anybody else's work. The policies enforce the same thing server-side.
     */
    const landed = await circuitStore.saveRating({
      id: rowId,
      movieId: movie.id,
      userId: personId,
      score,
      icons: icons.length ? icons : undefined,
      review: reviewed ? review : undefined,
    })
    /* ⚠️ ONLY WHEN IT CHANGED. saveRating does not touch the column, so an unchanged
       attachment needs no round trip — and sending one on every Save would mean a rating
       opened and closed rewrote a photograph it never looked at.
       ⚠️ AND ONLY WHEN THE RATING LANDED. The page has one toast, and the store has just used it to say
       why the score was lost: a second one about the photo was all that stayed on screen. */
    const there = existing ? from.fields.picture : null /* a row made by this save has none */
    if (landed && hung !== there) {
      const bad = await setRatingPicture(movie.id, hung).catch(() => ({ why: 'not sent' }))
      /* the dialog has gone, so the page says it */
      if (bad) showToast(hung ? 'Your photo was not added' : 'Your photo was not taken off')
      else circuitStore.pictureHung(rowId, hung)
    }
    /* once it is on the server, so a profile open beside this counts it — see profileReads */
    ratingsChanged()
  }

  /**
   * ⚠️ A PHOTO STILL GOING UP IS WAITED FOR. Save used to close the dialog over it: the picture landed
   * in the gallery with no rating to hang on, and the rating was saved without it. What it waits with
   * is the form as it is when the photo lands, which is why this is the latest render's and not the
   * one that pressed Keep it.
   */
  const latest = useRef({ waiting, write })
  latest.current = { waiting, write }
  useEffect(
    () => () => {
      /* cancelled: a photo landing after this has nothing to save */
      latest.current.waiting = false
    },
    [],
  )
  const onKept = ({ id }: { id: string }) => {
    put({ picture: id })
    setPhoto(NO_PHOTO)
    setWaiting(false)
    if (latest.current.waiting) latest.current.write(id)
  }
  const onProgress = (p: PictureProgress) => {
    setPhoto(p)
    if (p.at !== 'sending') setWaiting(false)
  }
  const save = () => (photo.at === 'sending' ? setWaiting(true) : write(picture))

  return (
    <Modal
      title={
        <span className="rate-title">
          <span style={{ color: personInk(color) }}>{personName}</span>
          <span style={{ opacity: 0.6, fontWeight: 400 }}> · {movie.title}</span>
        </span>
      }
      onClose={onClose}
      footer={
        <div
          className="rate-foot"
          ref={foot}
          tabIndex={-1}
          /* it can have the focus and has nothing to press, and a space went on to scroll the page behind */
          onKeyDown={(e) => {
            if (e.key === ' ' && e.target === e.currentTarget) e.preventDefault()
          }}
        >
          {/* why Save is off, said where Save is: the room's own notice is behind this sheet, and at the
              top of the part that scrolls it was out of sight of somebody writing a note */}
          <BoardLoad what="the ratings" late={late} onRetry={() => foot.current?.focus()} />
          {/* ⚠️ DOWN HERE, WHERE IT IS SEEN WHATEVER IS FOLDED OR SCROLLED AWAY */}
          <p className="rate-says" role="status">
            {coming
              ? 'Getting the latest ratings…'
              : [filled, photoSays(photo, waiting), SAVE_SAYS[willDo]].filter(Boolean).join(' ')}
          </p>
          <div className="rate-do">
            {/* ⚠️ A WAY PAST A PHOTO THAT WILL NOT LAND. An upload has no time limit, and both of the
                photo's own buttons are off while it runs: Cancel, which loses the score, was the only
                way out. Not a second press of Save, which is how somebody double-clicks. */}
            {canSkipPhoto && (
              <button className="btn btn-ghost" onClick={() => write(picture)} disabled={!canSave}>
                Save without it
              </button>
            )}
            <button className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn" onClick={save} disabled={!canSave}>
              Save
            </button>
          </div>
        </div>
      }
    >
      <RateScore score={score} saved={from.fields.score} onScore={(score) => put({ score })} />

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
              <div className="rate-label">Where it ranks for {personName}</div>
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

      {/* ⚠️ ONE NAME WHETHER IT IS OPEN OR SHUT, and `aria-expanded` says which. The count is why a
          rating that has extras does not have to open by itself: the score still comes first, and
          nobody is left thinking their note has gone. */}
      <button
        ref={moreButton}
        type="button"
        className="btn btn-ghost rate-more"
        aria-expanded={more}
        aria-controls={moreId}
        onClick={() => setMore((m) => !m)}
      >
        <span aria-hidden>{more ? '▾' : '▸'}</span> Add more
        {extras > 0 && ` · ${extras} added`}
      </button>

      {/* ⚠️ HIDDEN, NOT TAKEN OUT. A photo on its way up, or chosen and not kept yet, lives in the
          control in here, and a control that is taken out forgets it. */}
      <div id={moreId} hidden={!more}>
        <Part name="Vibes" hint="Tap to add, tap again to take it off. ＋ adds the same one again.">
          <div className="rate-chips">
            {MV_ICONS.map((ic) => {
              const n = iconCount(ic.id)
              return (
                <span key={ic.id} className="rate-vibe">
                  <Chip
                    on={n > 0}
                    onClick={() => tapIcon(ic.id)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      removeIcon(ic.id)
                    }}
                  >
                    {ic.emoji} {ic.label}
                    {n > 1 && ` ×${n}`}
                  </Chip>
                  {n > 0 && (
                    <button
                      type="button"
                      className="rate-chip rate-another"
                      aria-label={`Another ${ic.label}`}
                      onClick={() => addIcon(ic.id)}
                    >
                      ＋
                    </button>
                  )}
                </span>
              )
            })}
          </div>
        </Part>

        <Part name="Gut reaction">
          <div className="rate-chips">
            {SENTIMENT.map((s, i) => (
              <Chip
                key={i}
                on={sentiment === i}
                onClick={() => put({ sentiment: sentiment === i ? null : i })}
              >
                {s.e} {s.l}
              </Chip>
            ))}
          </div>
        </Part>

        <Part name={words.again}>
          <div className="rate-chips">
            {REWATCH.map((rw) => (
              <Chip
                key={rw.v}
                on={rewatch === rw.v}
                onClick={() => put({ rewatch: rewatch === rw.v ? null : rw.v })}
              >
                {rw.e} {words.answers[rw.v]}
              </Chip>
            ))}
          </div>
        </Part>

        <Part name={words.recommend}>
          <div className="rate-chips">
            {REC.map((rc) => (
              <Chip
                key={rc.v}
                on={rec === rc.v}
                onClick={() => put({ rec: rec === rc.v ? null : rc.v })}
              >
                {rc.e} {rc.l}
              </Chip>
            ))}
          </div>
        </Part>

        {tipChips.length > 0 && (
          <Part name="🎩 Tip of the cap">
            <div className="rate-chips">
              {tipChips.map((t) => (
                <Chip key={t.id} on={tips.includes(t.id)} onClick={() => toggle('tips', t.id)}>
                  {t.e} {t.l}
                </Chip>
              ))}
            </div>
          </Part>
        )}

        <Part name="Tags">
          <div className="rate-chips">
            {[...new Set([...words.tags, ...cameWith.tags, ...typedTags])].map((t) => (
              <Chip key={t} on={tags.includes(t)} onClick={() => toggle('tags', t)}>
                {t}
              </Chip>
            ))}
          </div>
          <div className="rate-own">
            <input
              value={customTag}
              placeholder="add a custom tag…"
              aria-label="Your own tag"
              onChange={(e) => setCustomTag(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addTag()}
            />
            <button type="button" className="btn btn-ghost" onClick={addTag}>
              Add
            </button>
          </div>
        </Part>

        <Part name="Hot take">
          <textarea
            className="rate-note"
            value={note}
            placeholder={words.note}
            aria-label="Hot take"
            onChange={(e) => put({ note: e.target.value })}
            rows={3}
          />
        </Part>

        {/**
         * ⚠️ ONLY WITH AN ACCOUNT, and `canRateAs` is not that check. It is `!me || raterId === me`
         * — signed out can rate anybody, deliberately, because the public board is a playground.
         * A photograph is different: it goes to an ACCOUNT's gallery through an RPC that refuses
         * `auth.uid() is null`. Seen in the pane on the signed-out board, which offered "+ Add a
         * photo" and a file picker for an upload that could only answer "not authenticated".
         */}
        {peekPersistedUserId() ? (
          <Part name="Photo">
            {showsPhoto && (
              <div className="rate-photo">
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
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => put({ picture: null })}
                >
                  Remove
                </button>
              </div>
            )}
            {/* ⚠️ HIDDEN BESIDE A SAVED ONE, AND NOT TAKEN OUT. One can turn out to be saved already while a
                photo is being chosen, or taken, or is on its way, and it lives in here */}
            <div hidden={showsPhoto}>
              <AddPicture label="+ Add a photo" onKept={onKept} onProgress={onProgress} />
            </div>
          </Part>
        ) : null}
      </div>
      {bigPicture.viewer}
    </Modal>
  )
}
