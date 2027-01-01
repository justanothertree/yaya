// Activity feed — multi-view: List · Month · Week · Day · Table.
// All views share the person filter. Month/Table day cells drill into Day view.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useCircuit } from '../store'
import { peopleInGroup } from '../groupFilter'
import { isImportedTotal, logPoints } from '../scoring'
import { catColor } from '../catColors'
import { personInk } from '../personInk'
import { readableOn } from '../../theme/customTheme'
import { usePersonInk } from '../usePersonInk'
import { GoalBar } from './GoalBar'
import { dayOfMonth, todayISO as isoToday, localISO } from '../dates'
import {
  afterPost,
  sayAfter,
  useFeedSocial,
  KUDOS,
  COMMENT_MAX,
  type AuthorName,
  type FeedSocial,
  type Said,
} from '../social'
import { kudosGroups, kudosLine } from '../kudos'
import type { DayLog, Person } from '../types'
import { useSeenPicture } from '../../pictures/seen'
import { useBigPicture } from '../../pictures/useBigPicture'
import { CouldNotLoad } from '../../ui/CouldNotLoad'

type View = 'list' | 'month' | 'week' | 'day' | 'table'
function isoAdd(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return localISO(d)
}
function startOfWeek(iso: string): string {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() - d.getDay()) // back to Sunday
  return localISO(d)
}
function fmtDate(d: string, opts?: Intl.DateTimeFormatOptions): string {
  return new Date(d + 'T00:00:00').toLocaleDateString(
    'en-US',
    opts || { weekday: 'short', month: 'short', day: 'numeric' },
  )
}
function monthCells(ym: string): (string | null)[] {
  const [y, m] = ym.split('-').map(Number)
  const lead = new Date(y, m - 1, 1).getDay()
  const days = new Date(y, m, 0).getDate()
  const cells: (string | null)[] = []
  for (let i = 0; i < lead; i++) cells.push(null)
  for (let d = 1; d <= days; d++) cells.push(dayOfMonth(ym, d))
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

type Pill = { label: string; color: string }
function pillsFor(person: Person, log: DayLog): Pill[] {
  if (isImportedTotal(log)) return []
  return (log.entries || [])
    .filter((e) => e.val > 0)
    .map((e) => {
      const ex = person.exercises.find((x) => x.id === e.eid)
      return {
        label: ex ? `${ex.name} ${e.val}${ex.unit ? ' ' + ex.unit : ''}` : `${e.val}`,
        color: catColor(ex?.cat),
      }
    })
}

// ── shared rich card ────────────────────────────────────────────────────────
function LogCard({
  log,
  person,
  onPhoto,
  onOpen,
  compact,
  social,
  me,
}: {
  log: DayLog
  person: Person
  onPhoto: (src: string, alt?: string | null) => void
  onOpen?: () => void
  compact?: boolean
  social?: FeedSocial
  me?: AuthorName
}) {
  const p = person
  const pts = Math.round(logPoints(p, log))
  const goal = p.goal ?? 100
  const hit = pts >= goal
  const pills = pillsFor(p, log)
  const imported = isImportedTotal(log)
  return (
    <div
      onClick={onOpen}
      title={onOpen ? `Open ${p.name}'s log for this day` : undefined}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '0.7rem',
        padding: '0.6rem 0.7rem',
        background: 'var(--b1, rgba(127,127,127,0.05))',
        borderRadius: 10,
        borderLeft: `3px solid ${p.color}`,
        cursor: onOpen ? 'pointer' : undefined,
      }}
    >
      {!compact && (
        <span
          style={{
            width: 34,
            height: 34,
            borderRadius: '50%',
            background: p.color,
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 800,
            fontSize: '0.9rem',
            flexShrink: 0,
          }}
        >
          {p.name.charAt(0)}
        </span>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap' }}>
          <strong style={{ color: personInk(p.color) }}>
            {onOpen ? (
              /* ⚠️ THE NAME IS THE CARD'S DOOR FOR A KEYBOARD. Opening this person's log was a
                 click on the card's <div> and nothing else: no tab stop, no key, and a title a
                 phone never shows. The card cannot be the button itself, because the photo and
                 the kudos buttons sit inside it and a button may not hold a button. So the name
                 is one, and it stops its own click so the card under it does not open twice.
                 Drawn as the name always was; 24px is the WCAG 2.5.8 floor for a short name. */
              <button
                type="button"
                aria-label={`Open ${p.name}'s log for ${fmtDate(log.date)}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpen()
                }}
                style={{
                  font: 'inherit',
                  color: 'inherit',
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  minWidth: 24,
                  minHeight: 24,
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                {p.name}
              </button>
            ) : (
              p.name
            )}
          </strong>
          {!compact && (
            <span className="muted" style={{ fontSize: '0.76rem' }}>
              {fmtDate(log.date)}
            </span>
          )}
          <span
            style={{
              marginLeft: 'auto',
              fontWeight: 800,
              fontVariantNumeric: 'tabular-nums',
              color: hit ? '#22cc78' : 'inherit',
            }}
            title={`goal ${goal}`}
          >
            {pts}
            {hit ? ' ✓' : ''}
          </span>
        </div>
        <div style={{ margin: '5px 0' }}>
          <GoalBar total={pts} goal={goal} color={p.color} height={5} radius={3} />
        </div>
        {imported ? (
          <span className="muted" style={{ fontSize: '0.76rem' }}>
            📊 imported total
          </span>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
            {pills.map((pill, i) => (
              <span
                key={i}
                style={{
                  fontSize: '0.72rem',
                  padding: '1px 8px',
                  borderRadius: 10,
                  background: pill.color + '22',
                  color: pill.color,
                  fontWeight: 600,
                  border: `1px solid ${pill.color}55`,
                }}
              >
                {pill.label}
              </span>
            ))}
          </div>
        )}
        <LogPhoto id={log.picture} onPhoto={onPhoto} />
        {social && <SocialBar logId={log.id} social={social} me={me ?? 'Me'} />}
      </div>
    </div>
  )
}

/**
 * The photograph on a workout, if there is one and you may see it.
 *
 * ⚠️ IT TAKES AN ID AND FETCHES A URL, which is the opposite of what was here. The old block
 * rendered `log.img` directly — a column that has never held anything (708 logs, 0 populated) and
 * could not safely hold a URL anyway, because a link into private R2 is signed for an hour. The
 * id is the durable thing; the link is minted when somebody looks.
 *
 * ⚠️ AND `useSeenPicture` BATCHES, so a month of cards is one request rather than thirty. The
 * alternative was resolving up in `Feed` and threading a lookup down through WeekView and DayView
 * to get here.
 */
function LogPhoto({
  id,
  onPhoto,
}: {
  id?: string | null
  onPhoto: (src: string, alt?: string | null) => void
}) {
  const pic = useSeenPicture(id)
  if (!pic) return null
  /* ⚠️ THE PICTURE IS INSIDE A BUTTON, so a keyboard can open it: a bare <img> with a click was
     out of the tab order, and opening the photo was mouse-only */
  return (
    <button
      type="button"
      aria-label={`Open the photo${pic.alt ? `: ${pic.alt}` : ''}`}
      onClick={(e) => {
        e.stopPropagation()
        onPhoto(pic.url, pic.alt)
      }}
      style={{
        marginTop: 6,
        padding: 0,
        border: 'none',
        background: 'none',
        borderRadius: 8,
        cursor: 'zoom-in',
        display: 'block',
      }}
    >
      <img
        src={pic.thumbUrl}
        alt={pic.alt ?? 'workout'}
        style={{ maxHeight: 96, borderRadius: 8, display: 'block' }}
      />
    </button>
  )
}

// ── kudos + comments under a log card ────────────────────────────────────────
function SocialBar({ logId, social, me }: { logId: string; social: FeedSocial; me: AuthorName }) {
  const [open, setOpen] = useState(false)
  const [picker, setPicker] = useState(false)
  /** the ＋ Kudos toggle, which takes focus back when its picker shuts */
  const pickerToggle = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState('')
  const reactions = social.reactionsByLog[logId] ?? []
  const comments = social.commentsByLog[logId] ?? []
  const kudos = kudosGroups(reactions, social.uid)
  const stop = (e: React.MouseEvent) => e.stopPropagation()
  const chip: React.CSSProperties = {
    fontSize: '0.74rem',
    padding: '1px 7px',
    borderRadius: 12,
    cursor: 'pointer',
    background: 'transparent',
    lineHeight: 1.6,
    /* 24px with a mouse: at 820 the kudos chips measured 23 tall, under the WCAG 2.5.8 floor —
       reachable only once the feed had a stand-in (OPEN-DECISIONS §22c), and the 10 Nov sweep
       measured 820 with the touch rules on. A touch screen's .cz-tap is !important and grows them
       to 38 over this, as for the board's log-today ＋. */
    minHeight: 24,
  }
  /** what the last kudos, comment or delete came back with, when it did not land */
  const [said, setSaid] = useState<Said | null>(null)
  /* every kudos, post and delete takes a place in line, so the message line can tell an action
     begun after a failure appeared from one that was already in flight beside it — see sayAfter */
  const line = useRef(0)
  const answer = (from: string, started: number, why: string | null) =>
    setSaid((was) => sayAfter(was, from, why, started, line.current))
  const [posting, setPosting] = useState(false)
  /* ⚠️ THE BOX KEEPS ITS TEXT UNTIL THE INSERT HAS LANDED. It was emptied the instant Post was
     pressed, so a comment the server refused — or one sent with no session to send it as — was
     simply gone (the Supabase failure audit, social.ts:90 and :144). See afterPost. */
  const post = () => {
    const sent = draft
    if (!sent.trim() || posting) return
    setPosting(true)
    const started = ++line.current
    void social.addComment(logId, sent, me).then((why) => {
      setPosting(false)
      answer('post', started, why)
      setDraft((now) => afterPost(now, sent, why))
    })
  }
  /* ⚠️ ONE OF EACH KUDOS AT A TIME: whether it is yours is worked out from the list as it was, so a
     second tap on the same emoji before the first had landed sent the same insert twice, and the
     key's refusal read as "Couldn't give that kudos" about one that had been given (found in
     review). PER EMOJI, because a guard for the whole card dropped a different emoji tapped
     meanwhile without a word (found in the second review). A ref, not state, so two taps inside one
     frame cannot both see it clear, and cleared however the call ends. */
  const kudoing = useRef(new Set<string>())
  const kudo = (emoji: string) => {
    if (kudoing.current.has(emoji)) return
    kudoing.current.add(emoji)
    const started = ++line.current
    void social
      .toggleReaction(logId, emoji, me)
      .then(
        (why) => answer('kudo:' + emoji, started, why),
        () => answer('kudo:' + emoji, started, 'Couldn’t change that kudos. Try again.'),
      )
      .finally(() => kudoing.current.delete(emoji))
  }
  return (
    <div
      onClick={stop}
      style={{
        marginTop: 8,
        paddingTop: 6,
        borderTop: '1px solid var(--b1, rgba(127,127,127,0.15))',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        {kudos.map((info) => (
          <button
            key={info.emoji}
            className="cz-tap"
            onClick={() => kudo(info.emoji)}
            title={info.names.join(', ')}
            /* the names in the accessible name too: a screen reader on a phone may not read a
               title, and the chip's own text is an emoji and a number (OPEN-DECISIONS §22d) */
            aria-label={`${info.emoji} ${info.count}: ${info.names.join(', ')}`}
            aria-pressed={info.mine}
            style={{
              ...chip,
              border: `1px solid ${info.mine ? 'var(--accent, #7c6af7)' : 'var(--b2, rgba(127,127,127,0.3))'}`,
              background: info.mine ? 'rgba(124,106,247,0.12)' : 'transparent',
              fontWeight: info.mine ? 700 : 400,
            }}
          >
            {info.emoji} {info.count}
          </button>
        ))}
        {/* ⚠️ THE PICKER SAYS IT IS OPEN, AND A KEYBOARD CAN SHUT IT. The toggle read "＋ Kudos,
            button" open or shut, and only the toggle or an emoji closed the row of five — so it
            stayed over the card above it. Escape closes it and puts focus back on the toggle,
            and so does choosing one: the emoji that had focus is gone the moment it is pressed.
            ⚠️ Focus LEAVING closes it only when it went to something else on the page. Safari
            does not focus a button on a click, so a mouse press on an emoji blurs the toggle to
            nothing (`relatedTarget` null) — closing then would take the emoji away before its
            click landed. */}
        <span
          style={{ position: 'relative' }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !picker) return
            /* this Escape is spent on the picker, not on whatever holds the feed */
            e.stopPropagation()
            setPicker(false)
            pickerToggle.current?.focus()
          }}
          onBlur={(e) => {
            const to = e.relatedTarget
            if (to instanceof Node && !e.currentTarget.contains(to)) setPicker(false)
          }}
        >
          <button
            ref={pickerToggle}
            className="cz-tap"
            onClick={() => setPicker((p) => !p)}
            aria-expanded={picker}
            title="Add kudos"
            style={{ ...chip, border: '1px solid var(--b2, rgba(127,127,127,0.3))' }}
          >
            {/* ⚠️ A WORD, NOT ONLY ＋: the meaning lived in the title, and a tooltip does not exist on
                a phone — on a card with no kudos yet this was a plus sign with nothing to say
                what it added (CLAUDE.md §6; found by scripts/mobile-audit.js, `wordless`) */}
            ＋ Kudos
          </button>
          {picker && (
            <span
              style={{
                position: 'absolute',
                bottom: '120%',
                left: 0,
                display: 'flex',
                gap: 2,
                padding: '3px 5px',
                background: 'var(--panel, #1a1a28)',
                border: '1px solid var(--b2, rgba(127,127,127,0.3))',
                borderRadius: 10,
                zIndex: 5,
              }}
            >
              {KUDOS.map((e) => (
                <button
                  key={e}
                  onClick={() => {
                    kudo(e)
                    setPicker(false)
                    pickerToggle.current?.focus()
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '1rem',
                    /* a thumb's worth each: with no size of their own they were 23px tall, under
                       the 24px floor (WCAG 2.5.8; scripts/mobile-audit.js, `tooSmall`) */
                    minWidth: 32,
                    minHeight: 32,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {e}
                </button>
              ))}
            </span>
          )}
        </span>
        <button
          className="cz-tap"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={comments.length ? `Comments, ${comments.length}` : 'Comments'}
          style={{ ...chip, marginLeft: 'auto', color: 'var(--muted)' }}
        >
          💬 {comments.length || ''}
        </button>
      </div>
      {open && (
        <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {/* who gave which kudos, which a chip only said in a tooltip (OPEN-DECISIONS §22d) */}
          {kudos.length > 0 && (
            <div className="muted" style={{ fontSize: '0.74rem', overflowWrap: 'anywhere' }}>
              {kudosLine(kudos)}
            </div>
          )}
          {comments.map((c) => (
            /* ⚠️ `overflowWrap: 'anywhere'`, or one pasted link takes the page sideways: a map
               link with no hyphen in it ran 31px past the card at 375, and a 1000-character word
               5,024px at 1440. Found once the feed had a stand-in (OPEN-DECISIONS §22c). It
               breaks a word only when nothing else fits, so ordinary sentences wrap as before. */
            <div key={c.id} style={{ fontSize: '0.78rem', overflowWrap: 'anywhere' }}>
              <strong>{c.author_name || 'Member'}</strong> <span className="muted">{c.body}</span>
              {/* ⚠️ A BUTTON, NOT A SPAN WITH A CLICK. It was a bare `×` in a <span>, measured 8.5x16
                  at 375, out of the tab order, and named only by a title a phone never shows. */}
              {c.user_id === social.uid && (
                <button
                  type="button"
                  onClick={() => {
                    const started = ++line.current
                    void social
                      .deleteComment(c.id)
                      .then((why) => answer('delete:' + c.id, started, why))
                  }}
                  aria-label="Delete your comment"
                  title="Delete"
                  style={{
                    minWidth: 24,
                    minHeight: 24,
                    padding: 0,
                    marginLeft: 2,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    verticalAlign: 'middle',
                    background: 'transparent',
                    border: 'none',
                    color: 'inherit',
                    cursor: 'pointer',
                    opacity: 0.5,
                  }}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          <div style={{ display: 'flex', gap: 4 }}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') post()
              }}
              placeholder="Add a comment…"
              maxLength={COMMENT_MAX}
              style={{ flex: 1, minWidth: 0, padding: '0.3rem 0.5rem', fontSize: '0.78rem' }}
            />
            <button
              className="btn btn-ghost"
              onClick={post}
              disabled={!draft.trim() || posting}
              style={{ fontSize: '0.76rem' }}
            >
              {posting ? 'Posting…' : 'Post'}
            </button>
          </div>
        </div>
      )}
      {said && (
        <p className="muted" role="alert" style={{ margin: '4px 0 0', fontSize: '0.76rem' }}>
          {said.text}
        </p>
      )}
    </div>
  )
}

export function Feed({
  onOpenLog,
  authed = false,
  viewGroup = '',
}: {
  onOpenLog?: (personId: string, date: string) => void
  authed?: boolean
  viewGroup?: string
} = {}) {
  usePersonInk()
  const state = useCircuit()
  const social = useFeedSocial(authed)
  // people scoped to the viewed circuit (shared filter); keying the feed off this map
  // scopes every entry to the group automatically
  const groupPeople = useMemo(
    () => peopleInGroup(state.people, viewGroup),
    [state.people, viewGroup],
  )
  // the current member's display name (their own person's name) for kudos/comments
  /* how to name whoever a kudos or comment goes out as — resolved from the uid it is actually
     sent with, never worked out in advance from a uid that may not be known yet (social.ts) */
  const me = useMemo(
    () => (uid: string) => state.people.find((p) => p.ownerUserId === uid)?.name ?? 'Me',
    [state.people],
  )
  const cardSocial = authed ? social : undefined
  const [view, setView] = useState<View>('list')
  // The list rendered every entry at once — 309 of them built a 43,000px page (53 screens)
  // that a phone has to lay out and scroll through. Show a page at a time instead.
  const PAGE = 30
  const [shown, setShown] = useState(PAGE)
  const [filter, setFilter] = useState('') // '' = everyone
  // start the list back at page one whenever the set of entries changes under it, so
  // narrowing to one person doesn't leave you scrolled into a page you can no longer see
  useEffect(() => setShown(PAGE), [filter, view])
  const bigPicture = useBigPicture()
  const [cursor, setCursor] = useState<string | null>(null)
  const [filterOpen, setFilterOpen] = useState(() => {
    try {
      return localStorage.getItem('circuit_feed_filter_open') !== '0'
    } catch {
      return true
    }
  })
  const toggleFilterOpen = () =>
    setFilterOpen((o) => {
      const next = !o
      try {
        localStorage.setItem('circuit_feed_filter_open', next ? '1' : '0')
      } catch {
        /* ignore */
      }
      return next
    })

  const peopleById = useMemo(
    () => Object.fromEntries(groupPeople.map((p) => [p.id, p])) as Record<string, Person>,
    [groupPeople],
  )

  const rows = useMemo(
    () =>
      state.logs
        .filter((l) => peopleById[l.personId] && (!filter || l.personId === filter))
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date)),
    [state.logs, filter, peopleById],
  )

  const latestDate = useMemo(
    () =>
      state.logs.length
        ? state.logs
            .map((l) => l.date)
            .sort()
            .pop()!
        : isoToday(),
    [state.logs],
  )
  const cur = cursor || latestDate

  // date -> logs (filtered)
  const logsByDate = useMemo(() => {
    const m: Record<string, DayLog[]> = {}
    for (const l of rows) (m[l.date] ||= []).push(l)
    return m
  }, [rows])

  // date -> personId -> points (filtered)
  const ptsIndex = useMemo(() => {
    const idx: Record<string, Record<string, number>> = {}
    for (const l of rows) {
      const p = peopleById[l.personId]
      if (!p) continue
      ;(idx[l.date] ||= {})[l.personId] = (idx[l.date]?.[l.personId] || 0) + logPoints(p, l)
    }
    return idx
  }, [rows, peopleById])

  const drillToDay = (date: string) => {
    setCursor(date)
    setView('day')
  }

  if (!state.logs.length) return <p className="muted">No activity yet.</p>

  const views: [View, string][] = [
    ['list', '📜 List'],
    ['month', '🗓️ Month'],
    ['week', '📆 Week'],
    ['day', '☀️ Day'],
    ['table', '▦ Table'],
  ]

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Activity</h3>
        <span className="muted" style={{ fontSize: '0.85rem' }}>
          {rows.length} entries
        </span>
        <span
          style={{ display: 'inline-flex', gap: '0.3rem', marginLeft: 'auto', flexWrap: 'wrap' }}
        >
          {views.map(([k, label]) => (
            <button key={k} className="btn" onClick={() => setView(k)} aria-pressed={view === k}>
              {label}
            </button>
          ))}
        </span>
      </div>

      {/* once, here, rather than under every card: the kudos and comments did not load, so what
          the cards show may be missing or out of date — never "nobody has said anything" */}
      {cardSocial?.failed && <CouldNotLoad what="kudos and comments" onRetry={cardSocial.retry} />}

      {/* person filter (collapsible) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          flexWrap: 'wrap',
          margin: '0.8rem 0 1rem',
        }}
      >
        <button
          className="btn btn-ghost"
          onClick={toggleFilterOpen}
          aria-expanded={filterOpen}
          title={filterOpen ? 'Hide the person filter' : 'Show the person filter'}
          style={{ fontSize: '0.82rem' }}
        >
          {filterOpen ? '▾' : '▸'} Filter
          {!filterOpen && (
            <span
              style={{
                marginLeft: 4,
                color: filter ? personInk(peopleById[filter]?.color ?? '') : undefined,
              }}
            >
              : {filter ? (peopleById[filter]?.name ?? '—') : 'All'}
            </span>
          )}
        </button>
        {filterOpen && (
          <>
            <button
              className={`cz-chip${filter === '' ? ' cz-on' : ''}`}
              onClick={() => setFilter('')}
              aria-pressed={filter === ''}
              style={filter === '' ? { background: 'var(--accent, #7c6af7)' } : undefined}
            >
              All
            </button>
            {groupPeople.map((p) => {
              const on = filter === p.id
              return (
                <button
                  key={p.id}
                  className={`cz-chip${on ? ' cz-on' : ''}`}
                  aria-pressed={on}
                  onClick={() => setFilter(p.id)}
                  style={{
                    borderColor: on ? 'transparent' : p.color,
                    color: on ? readableOn(p.color) : personInk(p.color),
                    background: on ? p.color : 'transparent',
                  }}
                >
                  {p.name}
                </button>
              )
            })}
          </>
        )}
      </div>

      {/* date nav (month/week/day only) */}
      {view !== 'list' && view !== 'table' && (
        <DateNav view={view} cur={cur} latest={latestDate} onShift={(n) => setCursor(n)} />
      )}

      {view === 'list' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {rows.slice(0, shown).map((log) => (
            <LogCard
              key={log.id}
              log={log}
              person={peopleById[log.personId]}
              onPhoto={bigPicture.open}
              onOpen={onOpenLog ? () => onOpenLog(log.personId, log.date) : undefined}
              social={cardSocial}
              me={me}
            />
          ))}
          {rows.length > shown && (
            <button
              className="btn"
              onClick={() => setShown((n) => n + PAGE)}
              style={{ alignSelf: 'center', marginTop: '0.4rem' }}
            >
              Show more ({rows.length - shown} older)
            </button>
          )}
        </div>
      )}

      {view === 'month' && (
        <MonthView
          ym={cur.slice(0, 7)}
          people={groupPeople}
          ptsIndex={ptsIndex}
          filter={filter}
          onDay={drillToDay}
        />
      )}

      {view === 'week' && (
        <WeekView
          cur={cur}
          logsByDate={logsByDate}
          peopleById={peopleById}
          onPhoto={bigPicture.open}
          onDay={drillToDay}
          onOpenLog={onOpenLog}
          social={cardSocial}
          me={me}
        />
      )}

      {view === 'day' && (
        <DayView
          cur={cur}
          logsByDate={logsByDate}
          peopleById={peopleById}
          onPhoto={bigPicture.open}
          onOpenLog={onOpenLog}
          social={cardSocial}
          me={me}
        />
      )}

      {view === 'table' && (
        <TableView
          rows={rows}
          people={groupPeople}
          ptsIndex={ptsIndex}
          filter={filter}
          onDay={drillToDay}
        />
      )}

      {/* ⚠️ PORTALLED NOW, because this was a fixed overlay inside a TRANSFORMED ancestor — see
          the long note in pictures/PhotoViewer.tsx. It opened off-screen on a scrolled feed, and
          nobody had seen it because the only route in was `log.img`, a column with 0 of 708 rows
          populated. */}
      {bigPicture.viewer}
    </div>
  )
}

// ── date navigation header ──────────────────────────────────────────────────
function DateNav({
  view,
  cur,
  latest,
  onShift,
}: {
  view: View
  cur: string
  latest: string
  onShift: (iso: string) => void
}) {
  let label = ''
  let prev = cur
  let next = cur
  let nextDisabled = false
  if (view === 'month') {
    const [y, m] = cur.split('-').map(Number)
    label = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    prev = localISO(new Date(y, m - 2, 1))
    next = localISO(new Date(y, m, 1))
    nextDisabled = cur.slice(0, 7) >= latest.slice(0, 7)
  } else if (view === 'week') {
    const sow = startOfWeek(cur)
    const eow = isoAdd(sow, 6)
    label = `${fmtDate(sow, { month: 'short', day: 'numeric' })} – ${fmtDate(eow, { month: 'short', day: 'numeric' })}`
    prev = isoAdd(sow, -7)
    next = isoAdd(sow, 7)
    nextDisabled = sow >= startOfWeek(latest)
  } else {
    label = fmtDate(cur, { weekday: 'long', month: 'long', day: 'numeric' })
    prev = isoAdd(cur, -1)
    next = isoAdd(cur, 1)
    nextDisabled = cur >= latest
  }
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        marginBottom: '0.9rem',
      }}
    >
      <button className="btn btn-ghost" aria-label="Previous" onClick={() => onShift(prev)}>
        ◀
      </button>
      <strong style={{ flex: '1 1 auto', minWidth: 0, textAlign: 'center', whiteSpace: 'nowrap' }}>
        {label}
      </strong>
      <button
        className="btn btn-ghost"
        aria-label="Next"
        onClick={() => onShift(next)}
        disabled={nextDisabled}
      >
        ▶
      </button>
    </div>
  )
}

// ── month calendar ──────────────────────────────────────────────────────────
function MonthView({
  ym,
  people,
  ptsIndex,
  filter,
  onDay,
}: {
  ym: string
  people: Person[]
  ptsIndex: Record<string, Record<string, number>>
  filter: string
  onDay: (date: string) => void
}) {
  const cells = monthCells(ym)
  const today = isoToday()
  const peopleById = Object.fromEntries(people.map((p) => [p.id, p])) as Record<string, Person>
  const WD = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
  return (
    <div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, 1fr)',
          gap: 4,
          marginBottom: 4,
        }}
      >
        {WD.map((d, i) => (
          <div
            key={i}
            className="muted"
            style={{ textAlign: 'center', fontSize: '0.68rem', fontWeight: 700 }}
          >
            {d}
          </div>
        ))}
      </div>
      <div
        className="cz-monthgrid"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}
      >
        {cells.map((date, i) => {
          if (!date) return <div key={i} />
          const dayNum = Number(date.slice(8))
          const byP = ptsIndex[date] || {}
          const pids = Object.keys(byP).filter((pid) => byP[pid] > 0)
          const total = pids.reduce((s, pid) => s + byP[pid], 0)
          const isToday = date === today
          const has = pids.length > 0
          return (
            <button
              key={i}
              className="cz-monthcell"
              onClick={() => onDay(date)}
              title={has ? `${pids.length} logged · ${Math.round(total)} pts` : 'No activity'}
              style={{
                aspectRatio: '1 / 1',
                minHeight: 52,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 2,
                padding: '4px 5px',
                borderRadius: 8,
                border: isToday
                  ? '1px solid var(--accent, #7c6af7)'
                  : '1px solid var(--border, rgba(127,127,127,0.12))',
                background: has ? 'var(--b1, rgba(127,127,127,0.06))' : 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  width: '100%',
                }}
              >
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    opacity: isToday ? 1 : 0.55,
                    color: isToday ? 'var(--accent, #7c6af7)' : 'inherit',
                  }}
                >
                  {dayNum}
                </span>
                {has && (
                  <span
                    className="cz-num"
                    style={{
                      fontSize: '0.64rem',
                      fontWeight: 800,
                      /* 0.85 dropped a just-passing ink back under 4.5:1 on the light card */
                      opacity: filter ? 1 : 0.85,
                      color: filter ? personInk(peopleById[pids[0]]?.color ?? '') : 'inherit',
                    }}
                  >
                    {Math.round(total)}
                  </span>
                )}
              </div>
              {!filter && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 'auto' }}>
                  {pids.slice(0, 6).map((pid) => {
                    const p = peopleById[pid]
                    const hit = byP[pid] >= (p?.goal ?? 100)
                    return (
                      <span
                        key={pid}
                        title={`${p?.name}: ${Math.round(byP[pid])} pts${hit ? ' ✓ goal' : ''}`}
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: hit ? p?.color || '#888' : 'transparent',
                          border: `1.5px solid ${p?.color || '#888'}`,
                          opacity: hit ? 1 : 0.7,
                        }}
                      />
                    )
                  })}
                  {pids.length > 6 && (
                    <span className="muted" style={{ fontSize: '0.6rem', lineHeight: 1 }}>
                      +{pids.length - 6}
                    </span>
                  )}
                </div>
              )}
            </button>
          )
        })}
      </div>
      <p className="muted" style={{ fontSize: '0.75rem', marginTop: '0.6rem' }}>
        Tap a day to see everyone's logs · number = total pts · ● hit goal · ○ logged
      </p>
    </div>
  )
}

// ── week (7 compact columns) ────────────────────────────────────────────────
function WeekView({
  cur,
  logsByDate,
  peopleById,
  onPhoto,
  onDay,
  onOpenLog,
  social,
  me,
}: {
  cur: string
  logsByDate: Record<string, DayLog[]>
  peopleById: Record<string, Person>
  onPhoto: (src: string, alt?: string | null) => void
  onDay: (date: string) => void
  onOpenLog?: (personId: string, date: string) => void
  social?: FeedSocial
  me?: AuthorName
}) {
  const sow = startOfWeek(cur)
  const days = Array.from({ length: 7 }, (_, i) => isoAdd(sow, i))
  const today = isoToday()
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
        gap: '0.6rem',
      }}
    >
      {days.map((date) => {
        const logs = (logsByDate[date] || []).slice().sort((a, b) => {
          const pa = peopleById[a.personId]
          const pb = peopleById[b.personId]
          return logPoints(pb, b) - logPoints(pa, a)
        })
        const isToday = date === today
        return (
          <div
            key={date}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem',
              padding: '0.5rem',
              borderRadius: 10,
              background: 'var(--b1, rgba(127,127,127,0.04))',
              border: isToday
                ? '1px solid var(--accent, #7c6af7)'
                : '1px solid var(--border, rgba(127,127,127,0.1))',
            }}
          >
            <button
              onClick={() => onDay(date)}
              className="muted"
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.74rem',
                fontWeight: 700,
                textAlign: 'left',
                padding: 0,
                /* ⚠️ a tap target, not just a line of text: with no padding it was 14px tall on a
                   phone, under the 24px floor (WCAG 2.5.8; scripts/mobile-audit.js, `tooSmall`) */
                minHeight: 28,
                display: 'inline-flex',
                alignItems: 'center',
                color: isToday ? 'var(--accent, #7c6af7)' : undefined,
              }}
            >
              {fmtDate(date, { weekday: 'short' })} {Number(date.slice(8))}
            </button>
            {logs.length === 0 ? (
              <span className="muted" style={{ fontSize: '0.72rem', opacity: 0.6 }}>
                —
              </span>
            ) : (
              logs.map((log) => (
                <LogCard
                  key={log.id}
                  log={log}
                  person={peopleById[log.personId]}
                  onPhoto={onPhoto}
                  onOpen={onOpenLog ? () => onOpenLog(log.personId, log.date) : undefined}
                  compact
                  social={social}
                  me={me}
                />
              ))
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── single day (full cards) ─────────────────────────────────────────────────
function DayView({
  cur,
  logsByDate,
  peopleById,
  onPhoto,
  onOpenLog,
  social,
  me,
}: {
  cur: string
  logsByDate: Record<string, DayLog[]>
  peopleById: Record<string, Person>
  onPhoto: (src: string, alt?: string | null) => void
  onOpenLog?: (personId: string, date: string) => void
  social?: FeedSocial
  me?: AuthorName
}) {
  const logs = (logsByDate[cur] || [])
    .slice()
    .sort((a, b) => logPoints(peopleById[b.personId], b) - logPoints(peopleById[a.personId], a))
  if (!logs.length)
    return (
      <p className="muted" style={{ marginTop: '0.5rem' }}>
        No activity on this day.
      </p>
    )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      {logs.map((log) => (
        <LogCard
          key={log.id}
          log={log}
          person={peopleById[log.personId]}
          onPhoto={onPhoto}
          onOpen={onOpenLog ? () => onOpenLog(log.personId, log.date) : undefined}
          social={social}
          me={me}
        />
      ))}
    </div>
  )
}

// ── table matrix (dates × people) ───────────────────────────────────────────
function TableView({
  rows,
  people,
  ptsIndex,
  filter,
  onDay,
}: {
  rows: DayLog[]
  people: Person[]
  ptsIndex: Record<string, Record<string, number>>
  filter: string
  onDay: (date: string) => void
}) {
  const dates = useMemo(
    () => [...new Set(rows.map((l) => l.date))].sort((a, b) => b.localeCompare(a)),
    [rows],
  )
  const cols = filter
    ? people.filter((p) => p.id === filter)
    : people.filter((p) => rows.some((l) => l.personId === p.id))
  return (
    <div style={{ overflow: 'auto', maxHeight: '70vh' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
        <thead>
          <tr style={{ textAlign: 'left' }}>
            <th
              style={{
                padding: '6px 8px',
                position: 'sticky',
                top: 0,
                background: 'var(--panel, #141a2a)',
                zIndex: 1,
              }}
            >
              Date
            </th>
            {cols.map((p) => (
              <th
                key={p.id}
                style={{
                  padding: '6px 8px',
                  textAlign: 'center',
                  color: personInk(p.color),
                  position: 'sticky',
                  top: 0,
                  background: 'var(--panel, #141a2a)',
                  zIndex: 1,
                }}
              >
                {p.name}
              </th>
            ))}
            <th
              style={{
                padding: '6px 8px',
                textAlign: 'center',
                position: 'sticky',
                top: 0,
                background: 'var(--panel, #141a2a)',
                zIndex: 1,
              }}
            >
              Σ
            </th>
          </tr>
        </thead>
        <tbody>
          {dates.map((date) => {
            const byP = ptsIndex[date] || {}
            const total = cols.reduce((s, p) => s + (byP[p.id] || 0), 0)
            return (
              <tr key={date} style={{ borderTop: '1px solid var(--b1, rgba(127,127,127,0.15))' }}>
                <td style={{ padding: '5px 8px', whiteSpace: 'nowrap' }}>
                  <button
                    onClick={() => onDay(date)}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'inherit',
                      padding: 0,
                      fontSize: '0.82rem',
                      /* the same floor as the week view's day headers: it was 15px tall */
                      minHeight: 28,
                      display: 'inline-flex',
                      alignItems: 'center',
                    }}
                    title="Open this day"
                  >
                    {fmtDate(date, { month: 'short', day: 'numeric' })}
                  </button>
                </td>
                {cols.map((p) => {
                  const v = byP[p.id] || 0
                  return (
                    <td key={p.id} style={{ padding: '5px 8px', textAlign: 'center' }}>
                      {v > 0 ? (
                        <span
                          style={{
                            display: 'inline-block',
                            minWidth: 30,
                            padding: '1px 6px',
                            borderRadius: 6,
                            background: p.color + '22',
                            color: personInk(p.color),
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {Math.round(v)}
                        </span>
                      ) : (
                        <span className="muted" style={{ opacity: 0.35 }}>
                          ·
                        </span>
                      )}
                    </td>
                  )
                })}
                <td
                  style={{
                    padding: '5px 8px',
                    textAlign: 'center',
                    fontWeight: 800,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {Math.round(total)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
