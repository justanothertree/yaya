// Reviews board — per-person scores + group average, sortable. Any category of thing: films
// were first, but a soda or a restaurant works the same way. RT% is only for what is watched, so
// that column hides itself whenever you aren't looking at films or shows.
// (Detail modal / reviews / stats / watchlist from the standalone come later.)
import { useEffect, useMemo, useRef, useState } from 'react'
import { circuitStore, useCircuit } from '../store'
import { moviesInGroup } from '../groupFilter'
import type { Movie, Person } from '../types'
import { MovieRate } from './MovieRate'
import { AddMovie } from './AddMovie'
import { MoviePersonProfile } from './MoviePersonProfile'
import { MovieDetail } from './MovieDetail'
import { Modal } from './Modal'
import { MovieStats } from './MovieStats'
import { BoardLoad } from './BoardLoad'
import { canRateAs, scoreColor, useMoviesWithRatings, useYou, wentTo } from './movieMeta'
import { ratersOver, ratingsUnseen } from './raters'
import { countRatings, gaveScore, holdsBack } from './asSeen'
import { kindEmoji, kindOf, kindsPresent } from '../reviewKinds'
import { personInk } from '../personInk'
import { showToast } from '../toast'
import { focusIsLoose } from '../../ui/dialogContract'
import { readableOn } from '../../theme/customTheme'

type SortKey = 'avg' | 'alpha' | 'rt' | 'date'

function avgOf(m: Movie): number | null {
  const xs = Object.values(m.ratings)
    .map((r) => r.score)
    .filter((s): s is number => s != null)
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

const NO_UNDO = "It can't be undone here."
const some = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
/**
 * What the question before a title is removed says goes with it.
 *
 * ⚠️ EVERYTHING ANYBODY GAVE IT, and not only what you are shown or what has a score. Over a note with no
 * score in it this said that nothing else was lost.
 */
function goesToo(m: Movie, signedIn: boolean, unseen: boolean): string {
  if (unseen) return `Its ratings can’t be seen from here. Any there are go too. ${NO_UNDO}`
  const { scores, reviews } = countRatings(m)
  const parts = [
    scores && some(scores, 'rating'),
    /* signed out it is the demo's, which says what it always has */
    signedIn && reviews && `${some(reviews, 'review')} with no score`,
  ].filter(Boolean)
  return parts.length
    ? `This also deletes ${parts.join(' and ')}${signedIn && !m.groupId ? '' : ' from the group'}. ${NO_UNDO}`
    : 'Nobody has rated this yet, so nothing else is lost.'
}

const stickyTh: React.CSSProperties = {
  padding: '6px 8px',
  position: 'sticky',
  top: 0,
  background: 'var(--panel, #141a2a)',
  zIndex: 1,
}

export function Movies({
  viewGroup = '',
  myName,
}: {
  viewGroup?: string
  /** your display name, for the column you have before any person row gives you one */
  myName?: string | null
} = {}) {
  const state = useCircuit()
  const you = useYou(myName)
  const [rate, setRate] = useState<{ movie: Movie; person: Person } | null>(null)
  const [adding, setAdding] = useState(false)
  const [profile, setProfile] = useState<Person | null>(null)
  const [detail, setDetail] = useState<Movie | null>(null)
  const [confirmDel, setConfirmDel] = useState<Movie | null>(null)
  const [view, setView] = useState<'board' | 'stats'>('board')
  const addButton = useRef<HTMLButtonElement>(null)
  /* the dialog gives the focus back to the button that opened it, and that one goes with the empty board:
     the first title, added from the keyboard, left the focus on the page */
  const wasAdding = useRef(false)
  useEffect(() => {
    if (wasAdding.current && !adding && focusIsLoose(document.activeElement, document.body, false))
      addButton.current?.focus()
    wasAdding.current = adding
  }, [adding])

  /* ⚠️ The merge lives in movieMeta now, because three other files needed it and were
     quietly reading the unmerged list instead. This used to be its only home. */
  const withRatings = useMoviesWithRatings()

  // scope to the viewed circuit (shared filter) — '' shows everything you can see
  const inGroup = useMemo(() => moviesInGroup(withRatings, viewGroup), [withRatings, viewGroup])
  // which review kinds are present here, and the active category filter ('' = all)
  const kindCounts = useMemo(() => {
    const m = new Map<string, number>()
    inGroup.forEach((r) => {
      const k = kindOf(r.kind).id
      m.set(k, (m.get(k) ?? 0) + 1)
    })
    return m
  }, [inGroup])
  const multiKind = kindCounts.size > 1
  const [kindFilter, setKindFilter] = useState('')
  /* ⚠️ the last one of a kind going left "Nothing rated yet" over a board with titles on it, and no chip
     to take the filter off */
  if (kindFilter && !kindCounts.has(kindFilter)) setKindFilter('')
  /**
   * What the first column is called.
   *
   * ⚠️ IT SAID "Movie" OVER EVERYTHING. Reviews have been generic for a while — a review is a
   * rated thing with a kind (REVIEW_KINDS, and any category somebody types) — but the board still
   * headed the column with the kind that happened to be first. A game sat under a column labelled
   * Movie, which makes the whole board look like it is for films and the game look like a mistake.
   *
   * Filtered to one kind, it says that kind. Holding one kind, same. Holding several, there is no
   * honest single word for the column, so it says what every row has: a title.
   */
  const titleCol = kindFilter
    ? kindOf(kindFilter).label
    : kindCounts.size === 1
      ? kindOf([...kindCounts.keys()][0]).label
      : 'Title'
  // RT% is a score for what is watched. Show the column when a film or a show is actually in view:
  // the filter is on one, or there's no filter and one is present.
  const showRt = (kindFilter ? [kindFilter] : [...kindCounts.keys()]).some((k) => kindOf(k).watched)
  const movies = useMemo(
    () => (kindFilter ? inGroup.filter((r) => kindOf(r.kind).id === kindFilter) : inGroup),
    [inGroup, kindFilter],
  )

  // Raters = people you can see who have rated something — not a hardcoded crew list, so a
  // member viewing another circuit doesn't get nameless ghost columns. Derived from the
  // WHOLE visible set (all kinds), not the category-filtered view: otherwise filtering to a
  // fresh category with no ratings yet leaves zero rater columns and you can't rate it.
  const allRaters = useMemo<Person[]>(() => {
    const present = new Set<string>()
    inGroup.forEach((m) =>
      Object.entries(m.ratings).forEach(([id, r]) => {
        if (gaveScore(r)) present.add(id)
      }),
    )
    /**
     * ⚠️ FILTER THE ACCOUNT-KEYED LIST, NOT THE RAW PEOPLE. `present` is built from
     * `movie.ratings`, whose keys became ACCOUNT ids when ratings became rows — while
     * `state.people[].id` is still the circuit_people id. The two never match, so this returned
     * an empty list for everyone: no rater columns, nothing to rate in, and a Columns button that
     * opened onto nothing. raters.ts does the swap.
     *
     * ⚠️ And YOU are always here, rated or not. Every candidate had to have a score already,
     * which cannot heal: with no column to rate in you never get a rating, so the board stays
     * empty for a circuit that has not started yet. Your own column appears whether or not you
     * have used it, and whether or not you are on anybody's board.
     */
    return ratersOver(state.people, inGroup, you, viewGroup).filter(
      (p) => present.has(p.id) || p.id === you?.id,
    )
  }, [inGroup, state.people, viewGroup, you])

  const [hidden, setHidden] = useState<Set<string>>(() => {
    try {
      return new Set<string>(JSON.parse(localStorage.getItem('circuit_movies_hidecols') || '[]'))
    } catch {
      return new Set<string>()
    }
  })
  const [showCols, setShowCols] = useState(false)
  const toggleCol = (id: string) =>
    setHidden((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      try {
        localStorage.setItem('circuit_movies_hidecols', JSON.stringify([...next]))
      } catch {
        /* ignore */
      }
      return next
    })
  const raters = allRaters.filter((p) => !hidden.has(p.id))

  const [sort, setSort] = useState<string>('avg') // 'avg'|'alpha'|'rt'|'date'|'p:<personId>'
  const [dir, setDir] = useState(-1)
  const setSortKey = (k: string) => {
    if (sort === k) setDir((d) => -d)
    else {
      setSort(k)
      setDir(k === 'alpha' ? 1 : -1)
    }
  }

  const me = you?.id
  const signedIn = !!me
  const rows = useMemo(() => {
    const list = movies.map((m) => ({ m, avg: avgOf(m) }))
    type Row = (typeof list)[0]
    /* ⚠️ YOUR OWN COLUMN, LOWEST FIRST, STARTS WITH WHAT YOU HAVE NOT RATED: it is the one way to get
       them together at the top. Which those are is yours to know, so it gives nothing away */
    const none = me && sort === 'p:' + me && dir > 0 ? -1 : 1
    /* sort by a per-row number; unrated always sinks to the bottom regardless of direction. ⚠️ AND SO DO
       THE ONES WHOSE SCORES YOU ARE NOT SHOWN YET, by title: any order they came in could be an answer */
    const byScore =
      (get: (r: Row) => number | null) =>
      (a: Row, b: Row): number => {
        const av = get(a),
          bv = get(b)
        if (av == null && bv == null) return signedIn ? a.m.title.localeCompare(b.m.title) : 0
        if (av == null) return none
        if (bv == null) return -none
        return (av - bv) * dir
      }
    let cmp: (a: Row, b: Row) => number
    if (sort.startsWith('p:')) {
      const pid = sort.slice(2)
      cmp = byScore((r) => r.m.ratings[pid]?.score ?? null)
    } else if (sort === 'alpha') cmp = (a, b) => a.m.title.localeCompare(b.m.title) * dir
    else if (sort === 'rt')
      cmp = (a, b) => ((parseInt(a.m.rt || '') || 0) - (parseInt(b.m.rt || '') || 0)) * dir
    else if (sort === 'date') cmp = (a, b) => (a.m.date || '').localeCompare(b.m.date || '') * dir
    else if (signedIn) cmp = byScore((r) => r.avg)
    else cmp = (a, b) => ((a.avg ?? -1) - (b.avg ?? -1)) * dir
    return [...list].sort(cmp)
  }, [movies, sort, dir, signedIn, me])

  const arrow = (k: string) => (sort === k ? (dir > 0 ? ' ↑' : ' ↓') : '')
  const chip = (v: number | null) => (
    <span
      className="cz-num"
      style={{
        display: 'inline-block',
        minWidth: 30,
        padding: '2px 6px',
        borderRadius: 6,
        textAlign: 'center',
        fontWeight: 700,
        fontSize: '0.82rem',
        color: v == null ? 'var(--muted, #888)' : '#fff',
        background: scoreColor(v),
      }}
    >
      {v == null ? '–' : Math.round(v)}
    </span>
  )
  const unseen = (m: Movie) => !!me && ratingsUnseen(m, me, state)
  /** only where there is a circuit it could have been in */
  const justMe = (m: Movie) =>
    !!me && !viewGroup && !m.groupId && m.createdBy === me && !!state.groups?.length
  /** the title being asked about, as it is now and not as it was when ✕ was pressed */
  const going = confirmDel && (withRatings.find((m) => m.id === confirmDel.id) ?? confirmDel)
  /** in place of a score there is and you are not shown yet: see asSeen */
  const waits = (word: string) => <span className="muted cz-hidden-score">{word}</span>

  /* ⚠️ ONE, KEYED, FOR BOTH BOARDS BELOW. A title coming in turns the empty one into the other, and the
     dialog open over it was taken down with it, and put up again with nothing typed in it */
  const add = adding && (
    <AddMovie
      key="add"
      onClose={() => setAdding(false)}
      onAdded={(m) => {
        const kind = kindOf(m.kind)
        const filteredOut = kindFilter && kindFilter !== kind.id
        /* one sentence: what keeps it off the page, or else where it is */
        const said =
          filteredOut && (!viewGroup || m.groupId === viewGroup)
            ? `“${m.title}” is under ${kind.plural}`
            : wentTo(m, viewGroup)
        if (said) showToast(said)
      }}
      viewGroup={viewGroup}
    />
  )
  /**
   * ⚠️ THE NOTICE OF A LOAD THAT FAILED IS IN HERE, AND THE DIALOGS ARE NOT IN IT. Around all of this, as
   * it was, a failed load took down whatever was open: the Add dialog with a title typed in it, which
   * waits for the very load that failed, and a rating half given.
   */
  if (movies.length === 0)
    return (
      <div>
        <BoardLoad what="the ratings">
          <button className="btn" ref={addButton} onClick={() => setAdding(true)}>
            ＋ Add a review
          </button>
          <p className="muted" style={{ marginTop: '0.75rem' }}>
            {viewGroup ? 'Nothing rated in this circuit yet.' : 'Nothing rated yet.'} Rate a movie,
            a meal, a beer — anything you want to compare.
          </p>
        </BoardLoad>
        {add}
      </div>
    )

  return (
    <div>
      <BoardLoad what="the ratings" />
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Reviews</h3>
        <span className="muted" style={{ fontSize: '0.85rem' }}>
          {/* signed in it stood over titles that each say "Rate it" */}
          {you
            ? `${movies.length} title${movies.length === 1 ? '' : 's'}`
            : `${movies.length} rated`}
        </span>
        <button className="btn" ref={addButton} onClick={() => setAdding(true)}>
          ＋ Add
        </button>
        {/* ⚠️ No marginLeft:auto. Pushed right it left a hole beside the title on a phone and
            still wrapped to its own line anyway, so the gap bought nothing. */}
        <span className="cz-view-tools" style={{ display: 'inline-flex', gap: '0.35rem' }}>
          {(
            [
              ['board', '📋 Board'],
              ['stats', '📊 Stats'],
            ] as ['board' | 'stats', string][]
          ).map(([k, label]) => (
            <button key={k} className="btn" onClick={() => setView(k)} aria-pressed={view === k}>
              {label}
            </button>
          ))}
        </span>
      </div>

      {/* category filter — only appears once the board holds more than movies */}
      {multiKind && (
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.6rem' }}>
          <button
            className={'cz-chip' + (kindFilter === '' ? ' cz-on' : '')}
            aria-pressed={kindFilter === ''}
            style={
              kindFilter === ''
                ? { background: 'var(--accent, #7c6af7)', color: 'var(--btn-text)' }
                : undefined
            }
            onClick={() => setKindFilter('')}
          >
            All {inGroup.length}
          </button>
          {kindsPresent(kindCounts.keys())
            .filter((rk) => kindCounts.has(rk.id))
            .map((rk) => (
              <button
                key={rk.id}
                className={'cz-chip' + (kindFilter === rk.id ? ' cz-on' : '')}
                aria-pressed={kindFilter === rk.id}
                style={
                  kindFilter === rk.id
                    ? { background: 'var(--accent, #7c6af7)', color: 'var(--btn-text)' }
                    : undefined
                }
                onClick={() => setKindFilter(rk.id)}
              >
                {rk.emoji} {rk.plural} {kindCounts.get(rk.id)}
              </button>
            ))}
        </div>
      )}

      {/* the rater toggles, under the row that opens them */}
      {view === 'board' && showCols && (
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
          {allRaters.map((p) => {
            const on = !hidden.has(p.id)
            return (
              <button
                key={p.id}
                className="btn"
                onClick={() => toggleCol(p.id)}
                title={on ? `Hide ${p.name}` : `Show ${p.name}`}
                style={{
                  borderColor: p.color,
                  color: on ? readableOn(p.color) : personInk(p.color),
                  background: on ? p.color : 'transparent',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                }}
              >
                {on ? '✓ ' : ''}
                {p.name}
              </button>
            )
          })}
        </div>
      )}

      {view === 'stats' && (
        <div style={{ marginTop: '0.9rem' }}>
          <MovieStats viewGroup={viewGroup} myName={myName} />
        </div>
      )}

      {/**
       * ⚠️ ONE ROW OF VIEW CONTROLS, left aligned. Columns had a line, the sorts had another,
       * and the sorts hugged the right edge — so on a phone this was two rows with a hole in
       * each. They answer the same question, which is what the board shows, so they belong on
       * the same line and the line should start where the eye already is.
       */}
      {view === 'board' && (
        <span
          className="cz-view-tools"
          style={{
            display: 'flex',
            gap: '0.35rem',
            flexWrap: 'wrap',
            alignItems: 'center',
            marginTop: '0.6rem',
          }}
        >
          <button
            className="btn btn-ghost"
            onClick={() => setShowCols((v) => !v)}
            style={{ fontSize: '0.82rem' }}
            aria-expanded={showCols}
          >
            👁 Columns
            {hidden.size ? ` (${allRaters.length - hidden.size}/${allRaters.length})` : ''}
          </button>
          {(
            [
              ['avg', 'Avg'],
              ['alpha', 'A–Z'],
              // RT% is meaningless for a soda; only offer it when something watched is in view
              ...((showRt ? [['rt', 'RT%']] : []) as [SortKey, string][]),
              ['date', 'Date'],
            ] as [SortKey, string][]
          ).map(([k, label]) => (
            <button key={k} className="btn" onClick={() => setSortKey(k)} aria-pressed={sort === k}>
              {label}
              {arrow(k)}
            </button>
          ))}
        </span>
      )}

      {view === 'board' && movies.some(holdsBack) && (
        <p className="muted cz-scores-wait">Each title’s scores show once you’ve rated it.</p>
      )}

      {view === 'board' && (
        <div style={{ overflow: 'auto', maxHeight: '70vh', marginTop: '0.9rem' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr style={{ textAlign: 'left' }}>
                <th style={{ ...stickyTh, opacity: 0.6, width: 28 }}>#</th>
                <th style={stickyTh}>{titleCol}</th>
                {raters.map((p) => (
                  <th
                    key={p.id}
                    style={{ ...stickyTh, textAlign: 'center', color: personInk(p.color) }}
                  >
                    {/* a button like the sorts above the table, and for the same reason as the
                        title below: as a span it could only be pressed with a pointer. On a
                        touch screen it takes the 36px index.css gives every button in this
                        table's head, so the head is 18px taller there (67 → 85 at 375). */}
                    <button
                      type="button"
                      className="cz-board-name"
                      onClick={() => setSortKey('p:' + p.id)}
                      aria-pressed={sort === 'p:' + p.id}
                      style={{
                        color: 'inherit',
                        cursor: 'pointer',
                        textAlign: 'center',
                        overflow: 'visible',
                        /* .cz-board-name is nowrap, for the board's own name column. Here a
                           two-word name has to break the way the span did, or the column is as
                           wide as the whole name and the title column pays for it on a phone */
                        whiteSpace: 'normal',
                      }}
                      title={`Sort by ${p.name}'s ratings`}
                    >
                      {p.name}
                      {arrow('p:' + p.id)}
                    </button>
                    <button
                      onClick={() => setProfile(p)}
                      title={`${p.name}'s rating stats`}
                      style={{
                        display: 'block',
                        margin: '1px auto 0',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '0.7rem',
                        opacity: 0.75,
                      }}
                    >
                      📊
                    </button>
                  </th>
                ))}
                <th style={{ ...stickyTh, textAlign: 'center' }}>Avg</th>
                {showRt && (
                  <th style={{ ...stickyTh, textAlign: 'center', color: '#fa4242' }}>RT%</th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ m, avg }, i) => (
                <tr key={m.id} style={{ borderTop: '1px solid var(--b1, rgba(127,127,127,0.15))' }}>
                  <td
                    style={{ padding: '6px 8px', opacity: 0.5, fontVariantNumeric: 'tabular-nums' }}
                  >
                    {i + 1}
                  </td>
                  <td style={{ padding: '6px 8px', fontWeight: 600 }}>
                    {/**
                     * ⚠️ A REAL BUTTON, NOT A CLICKABLE SPAN — the same fix Board.tsx records for
                     * its names. This is the only way into a review's detail, and the detail holds
                     * everybody's ratings and the Rate button; as a span it took no focus and no
                     * Enter, so none of that could be reached from a keyboard. `.cz-board-name`
                     * takes the button chrome back off.
                     *
                     * ⚠️ `whiteSpace` AND `overflow` ARE PUT BACK BECAUSE THAT CLASS IS FOR ONE-LINE
                     * NAMES. It sets nowrap, an ellipsis and a clip, and a title has always
                     * wrapped in this column: on a phone a long one would push the score columns
                     * off to the right instead.
                     *
                     * ⚠️ ONE THING A BUTTON CANNOT KEEP: it is one box in its line, where the span
                     * broke across lines like text. So a title that wraps takes the full width,
                     * and a date that used to share its last line drops to the next, beside the
                     * ✕. Measured at 375 with three raters, 22 Dec 2026, old markup beside new
                     * under the real stylesheet: one wrapped row of three went 136 → 154px; the
                     * other two, and every one-line row, measured the same. At 768 and 1024
                     * nothing moved at all.
                     */}
                    <button
                      type="button"
                      className="cz-board-name cz-review-title"
                      onClick={() => setDetail(m)}
                      style={{
                        color: 'inherit',
                        cursor: 'pointer',
                        whiteSpace: 'normal',
                        overflow: 'visible',
                      }}
                      title="See all ratings"
                      aria-label={`${m.title} — see all ratings`}
                    >
                      {multiKind && (
                        <span aria-hidden style={{ marginRight: 5 }}>
                          {kindEmoji(m.kind)}
                        </span>
                      )}
                      {m.title}
                    </button>
                    {/* and with every circuit in view, which ones are in none of them */}
                    {(m.date || justMe(m)) && (
                      <span className="muted" style={{ marginLeft: 6, fontSize: '0.72rem' }}>
                        {[m.date?.slice(0, 7), justMe(m) && 'Just\u00a0me']
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                    {/* Removal had no UI at all, so a duplicate entry was permanent. Confirmed
                        first: a review can carry the whole group's ratings, and a mis-tap on a
                        phone shouldn't delete them. */}
                    <button
                      className="cz-review-x"
                      onClick={(e) => {
                        e.stopPropagation()
                        setConfirmDel(m)
                      }}
                      title={`Remove ${m.title}`}
                      aria-label={`Remove ${m.title}`}
                    >
                      ✕
                    </button>
                  </td>
                  {raters.map((p) => {
                    const r = m.ratings[p.id]
                    /* and not one the server will not let you rate, which only an admin is shown */
                    const mine = canRateAs(p.id) && !unseen(m)
                    /* signed out, where anybody's can be given, it is a "–" to press as it always was */
                    const unrated = signedIn && mine && r?.score == null
                    // Vibes/reactions live in the detail modal (click the title), so the list
                    // stays a tight grid of score chips — no per-row emoji band bloating height.
                    /**
                     * ⚠️ THE CELL KEEPS THE PRESS AND THE BUTTON IS HOW A KEYBOARD GETS TO IT.
                     * Your own score was a bare <td onClick>, so rating from the board was
                     * pointer-only. The button inside carries no handler of its own on purpose:
                     * Enter or Space on it is a click, a click bubbles to the cell, and so there
                     * is one handler and the whole cell is still the target under a finger — a
                     * row made tall by a wrapped title included. The cell's padding moved onto
                     * the button so its own box is the size the cell's used to be, and it is
                     * centred by its margins rather than a width: `.cz-board-name` is forced to
                     * `width: auto` on a phone, for the Circuit board's sake. Its name says the
                     * score too, because a label replaces the number drawn inside it.
                     *
                     * ⚠️ AND UNTIL YOU HAVE RATED IT, IT SAYS SO. It was a "–", which is also what a
                     * score nobody gave looks like in everybody else's column, and nobody new to it
                     * took it for a button. It is the same button after, as the chip: the dialog
                     * gives the focus back to what opened it.
                     */
                    return (
                      <td
                        key={p.id}
                        className={unrated ? 'cz-rate-cell' : undefined}
                        onClick={mine ? () => setRate({ movie: m, person: p }) : undefined}
                        title={mine ? `Rate as ${p.name}` : `${p.name}'s rating`}
                        style={{
                          padding: mine ? 0 : '4px 8px',
                          textAlign: 'center',
                          cursor: mine ? 'pointer' : 'default',
                        }}
                      >
                        {mine ? (
                          <button
                            type="button"
                            className={unrated ? 'btn cz-rate-it' : 'cz-board-name'}
                            /* ⚠️ it begins with the words on the button, for somebody who says them to
                               press it */
                            aria-label={
                              unrated
                                ? `Rate it: ${m.title}`
                                : `Rate ${m.title} as ${p.name}` +
                                  (r?.score != null ? `, ${Math.round(r.score)} now` : '')
                            }
                            style={
                              unrated
                                ? undefined
                                : {
                                    display: 'block',
                                    margin: '0 auto',
                                    padding: '4px 8px',
                                    cursor: 'pointer',
                                  }
                            }
                          >
                            {unrated ? 'Rate it' : chip(r?.score ?? null)}
                          </button>
                        ) : r?.scoreHidden ? (
                          waits('Rated')
                        ) : (
                          chip(r?.score ?? null)
                        )}
                      </td>
                    )
                  })}
                  {/* ⚠️ a word is wider than the number it stands for, and on a phone the titles paid
                      for it: a small board's rows got a line taller, and it scrolled sideways */}
                  <td
                    style={{
                      padding: avg == null && holdsBack(m) ? '6px 3px' : '6px 8px',
                      textAlign: 'center',
                    }}
                  >
                    {avg == null && holdsBack(m)
                      ? waits('Hidden')
                      : chip(avg == null ? null : Math.round(avg * 10) / 10)}
                  </td>
                  {showRt && (
                    <td
                      style={{
                        padding: '6px 8px',
                        textAlign: 'center',
                        color: '#fa4242',
                        fontWeight: 700,
                      }}
                    >
                      {m.rt || '—'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {rate && (
        <MovieRate
          movie={rate.movie}
          personId={rate.person.id}
          personName={rate.person.name}
          color={rate.person.color}
          onClose={() => setRate(null)}
        />
      )}
      {add}
      {profile && (
        <MoviePersonProfile
          personId={profile.id}
          personName={profile.name}
          color={profile.color}
          viewGroup={viewGroup}
          myName={myName}
          onClose={() => setProfile(null)}
        />
      )}
      {going && (
        <Modal
          title={`Remove “${going.title}”?`}
          onClose={() => setConfirmDel(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setConfirmDel(null)}>
                Keep it
              </button>
              <button
                className="btn"
                onClick={() => {
                  void circuitStore.deleteMovie(going.id)
                  setConfirmDel(null)
                }}
                style={{
                  background: 'var(--accent-2,#ff5566)',
                  color: '#fff',
                  borderColor: 'transparent',
                }}
              >
                Remove
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>{goesToo(going, signedIn, unseen(going))}</p>
        </Modal>
      )}
      {detail && <MovieDetail movie={detail} myName={myName} onClose={() => setDetail(null)} />}
    </div>
  )
}
