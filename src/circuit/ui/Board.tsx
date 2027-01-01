// Standings board — monthly points per person, with month navigation,
// day-squares (per-day glance), and current-streak flair (ported from the standalone).
import { useMemo, useState } from 'react'
import { useCircuit } from '../store'
import { currentStreak, monthDaily, monthLabel, monthTotal } from '../scoring'
import { dayOfMonth, localISO, todayISO, todayMonth } from '../dates'
import { peopleInGroup } from '../groupFilter'
import { CircuitPersonProfile } from './CircuitPersonProfile'
import type { Person } from '../types'
import { personInk } from '../personInk'
import { usePersonInk } from '../usePersonInk'

export function Board({
  onLogToday,
  onLogDate,
  viewGroup = '',
  demo = false,
}: {
  onLogToday?: (personId: string) => void
  onLogDate?: (personId: string, date: string) => void
  // which circuit to scope to (shared filter from the Circuit shell; '' = all)
  viewGroup?: string
  /** the signed-out sandbox, where the bundled snapshot is all the data there will ever be */
  demo?: boolean
} = {}) {
  usePersonInk()
  const state = useCircuit()
  const [profile, setProfile] = useState<Person | null>(null)
  const visiblePeople = useMemo(
    () => peopleInGroup(state.people, viewGroup),
    [state.people, viewGroup],
  )
  const curMonth = todayMonth()
  const todayStr = todayISO()
  const [picked, setPicked] = useState('')

  /**
   * The newest month that actually has something in it, for the demo to open on.
   *
   * ⚠️ ONLY IN THE DEMO, and the distinction is the whole point. Signed in, this defaults to the
   * CURRENT month because "latest month with data" made the board jump last-month →
   * current-month when the live data replaced the bundled snapshot mid-load — anchoring to the
   * current month means the label never moves and data simply populates into it.
   *
   * That reasoning does not apply signed OUT, because no live data is ever coming: the bundled
   * snapshot is the whole of it. So the old rule left a visitor looking at whatever month it
   * happens to be now, which has nothing in it and never will. Measured today: the newest entry
   * in the public snapshot is from May and the board opened on September, so the first thing
   * anyone saw of the flagship project was an empty board.
   */
  const latestWithData = useMemo(() => {
    const ids = new Set(visiblePeople.map((p) => p.id))
    let newest = ''
    for (const l of state.logs) {
      if (!ids.has(l.personId) || !l.entries.length) continue
      if (l.date > newest) newest = l.date
    }
    return newest.slice(0, 7)
  }, [state.logs, visiblePeople])

  const ym = picked || (demo && latestWithData ? latestWithData : curMonth)
  const [yNum, mNum] = ym.split('-').map(Number)
  const days = new Date(yNum, mNum, 0).getDate()
  const shiftMonth = (d: number) => {
    const dt = new Date(yNum, mNum - 1 + d, 1)
    setPicked(localISO(dt).slice(0, 7))
  }

  const rows = useMemo(
    () =>
      visiblePeople
        .map((p) => {
          const now = new Date()
          const curYm = todayMonth()
          const elapsedDays = ym === curYm ? now.getDate() : days
          const daily = monthDaily(p, state.logs, ym, days)
          const daysLogged = daily.filter((d) => d > 0).length
          const total = monthTotal(p, state.logs, ym)
          return {
            p,
            total,
            goal: p.goal ?? 100,
            daily,
            daysLogged,
            // pace over the month SO FAR (calendar days elapsed), not just workout days —
            // skipping a day should lower your average, that's what pace means
            avgDay: total / Math.max(1, elapsedDays),
            streak: currentStreak(p, state.logs),
          }
        })
        .sort((a, b) => b.total - a.total),
    [visiblePeople, state.logs, ym, days],
  )
  const max = Math.max(1, ...rows.map((r) => r.total))
  const anyData = rows.some((r) => r.total > 0)
  // today's day-of-month when the board is showing the current month (−1 otherwise) —
  // drives the highlighted "today" column, like the old fitness sheet's header
  const todayDay = ym === curMonth ? Number(todayStr.slice(8, 10)) : -1

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Standings</h3>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            maxWidth: '100%',
            minWidth: 0,
          }}
        >
          <button className="btn" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
            ◀
          </button>
          <strong
            style={{ flex: '1 1 auto', minWidth: 0, textAlign: 'center', whiteSpace: 'nowrap' }}
          >
            {monthLabel(ym)}
          </strong>
          <button
            className="btn"
            aria-label="Next month"
            onClick={() => shiftMonth(1)}
            disabled={ym >= curMonth}
          >
            ▶
          </button>
          {ym !== curMonth && (
            <button
              className="btn btn-ghost"
              onClick={() => setPicked(curMonth)}
              style={{ fontSize: '0.78rem' }}
              title="Jump back to the current month"
            >
              ● This month
            </button>
          )}
        </span>
      </div>

      {visiblePeople.length === 0 ? (
        <p className="muted" style={{ marginTop: '1rem' }}>
          {viewGroup
            ? 'No one’s in this circuit yet — open the 👥 Circuits tab and “➕ Add me” to put yourself in it.'
            : 'No participants yet — your Circuit data will appear here once it’s seeded or synced.'}
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
          {!anyData && (
            <p className="muted" style={{ margin: 0 }}>
              No logs in {monthLabel(ym)} — try ◀ for an earlier month.
            </p>
          )}
          {/* day-number header — one cell per day, aligned with every row's squares;
              today's column gets the accent pill (the fitness sheet's highlighted header) */}
          <div
            className="cz-board-days cz-board-dayhead"
            style={{
              display: 'flex',
              gap: 1.5,
              margin: '0 0 -6px calc(1.5rem + 0.75rem + 6rem + 0.75rem)',
            }}
            aria-hidden
          >
            {Array.from({ length: days }, (_, di) => {
              const isToday = di + 1 === todayDay
              return (
                <span
                  key={di}
                  className={isToday ? 'is-today' : undefined}
                  title={isToday ? 'Today' : undefined}
                  style={{
                    flex: '1 1 0',
                    minWidth: 0,
                    textAlign: 'center',
                    fontSize: '0.58rem',
                    lineHeight: '13px',
                    height: 13,
                    borderRadius: 4,
                    overflow: 'hidden',
                    fontWeight: isToday ? 800 : 500,
                    // on the accent, so it takes the accent's computed text colour
                    color: isToday ? 'var(--btn-text)' : 'var(--ink2, rgba(127,127,127,0.75))',
                    background: isToday ? 'var(--accent, #7c6af7)' : 'transparent',
                  }}
                >
                  {di + 1}
                </span>
              )
            })}
          </div>
          {rows.map((r, i) => (
            <div key={r.p.id}>
              <div
                className="cz-board-row"
                style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}
              >
                <span
                  style={{
                    width: '1.5rem',
                    textAlign: 'center',
                    opacity: i < 3 ? 1 : 0.55,
                    fontSize: i < 3 ? '1rem' : undefined,
                  }}
                >
                  {i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}
                </span>
                {/* A real button, not a clickable span: this is the only way into someone's
                    Circuit profile, and as a span there was no keyboard route to it at all —
                    not focusable, no Enter, invisible to anything driving the page by
                    keyboard. Styled back down to look exactly like the text it was. */}
                <button
                  type="button"
                  className="cz-board-name"
                  onClick={() => setProfile(r.p)}
                  title={`${r.p.name}'s stats`}
                  aria-label={`${r.p.name} — open stats`}
                  style={{
                    width: '6rem',
                    fontWeight: 700,
                    color: personInk(r.p.color),
                    cursor: 'pointer',
                  }}
                >
                  {r.p.name}
                </button>
                <span
                  className="cz-board-bar"
                  style={{
                    flex: 1,
                    position: 'relative',
                    background: 'var(--b1, rgba(127,127,127,0.18))',
                    borderRadius: 6,
                    height: 18,
                  }}
                >
                  <span
                    style={{
                      display: 'block',
                      height: '100%',
                      width: `${Math.min(100, (r.total / max) * 100)}%`,
                      background: r.p.color,
                      borderRadius: 6,
                      transition: 'width .7s cubic-bezier(.22,1,.36,1)',
                    }}
                  />
                  {(() => {
                    const pct = Math.min(100, (r.total / max) * 100)
                    const inside = pct > 16
                    const c = r.p.color.replace('#', '')
                    const n =
                      c.length === 3
                        ? c
                            .split('')
                            .map((x) => x + x)
                            .join('')
                        : c
                    const v = parseInt(n, 16)
                    const lum =
                      (0.2126 * ((v >> 16) & 255) +
                        0.7152 * ((v >> 8) & 255) +
                        0.0722 * (v & 255)) /
                      255
                    return (
                      <span
                        className="cz-num"
                        title={`${Math.round(r.total)} pts · goal ${r.goal}/day`}
                        style={{
                          position: 'absolute',
                          top: '50%',
                          left: `${pct}%`,
                          transform: inside ? 'translate(-100%, -50%)' : 'translateY(-50%)',
                          padding: '0 6px',
                          color: inside
                            ? lum > 0.55
                              ? '#10101a'
                              : '#fff'
                            : 'var(--text, #eeeef8)',
                          fontWeight: 800,
                          fontSize: '0.8rem',
                          lineHeight: 1,
                          zIndex: 1,
                          pointerEvents: 'none',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {Math.round(r.total)}
                      </span>
                    )
                  })()}
                  {/* a tick at every 100-pt milestone; the goal-pace mark (goal × days) is brighter */}
                  {Array.from({ length: Math.floor(max / 100) }, (_, k) => (k + 1) * 100).map(
                    (mark) => (
                      <span
                        key={mark}
                        title={mark === r.goal * days ? `goal pace · ${mark}` : `${mark}`}
                        style={{
                          position: 'absolute',
                          top: -2,
                          height: 22,
                          width: mark === r.goal * days ? 2 : 1,
                          left: `${(mark / max) * 100}%`,
                          background:
                            mark === r.goal * days
                              ? 'rgba(255,255,255,0.5)'
                              : 'rgba(255,255,255,0.15)',
                          pointerEvents: 'none',
                        }}
                      />
                    ),
                  )}
                </span>
                {/* The month total, for phones. On desktop the number rides inside the bar,
                    but the bar is too narrow to be worth drawing on a phone — and hiding it
                    took the score with it, leaving a standings board with no scores. This
                    span carries the number wherever the bar isn't. */}
                <span
                  className="cz-num cz-board-total"
                  style={{
                    flexShrink: 0,
                    fontWeight: 800,
                    fontSize: '0.95rem',
                    color: personInk(r.p.color),
                  }}
                  title={`${Math.round(r.total)} pts · goal ${r.goal}/day`}
                >
                  {Math.round(r.total)}
                </span>
                <span
                  style={{
                    flexShrink: 0,
                    width: '2.6rem',
                    textAlign: 'right',
                    fontSize: '0.78rem',
                    opacity: r.streak > 0 ? 0.9 : 0,
                  }}
                  title={r.streak > 0 ? `${r.streak}-day streak` : undefined}
                >
                  {r.streak > 0 ? `🔥${r.streak}` : ''}
                </span>
                <span
                  className="cz-num cz-board-avg"
                  style={{
                    flexShrink: 0,
                    width: '3rem',
                    textAlign: 'right',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    color:
                      r.avgDay <= 0
                        ? 'transparent'
                        : r.avgDay >= r.goal
                          ? '#22cc78'
                          : r.avgDay >= r.goal * 0.6
                            ? '#f5c060'
                            : '#f46b6b',
                  }}
                  title={
                    r.avgDay > 0
                      ? `${Math.round(r.avgDay)} pts/day across ${r.daysLogged} logged days`
                      : undefined
                  }
                >
                  {r.avgDay > 0 ? `${Math.round(r.avgDay)}/d` : ''}
                </span>
                {onLogToday && (
                  <button
                    className="cz-tap"
                    onClick={() => onLogToday(r.p.id)}
                    /**
                     * ⚠️ THE WORD AS WELL AS THE TOOLTIP, because a tooltip does not exist on a
                     * phone — and this is the board's main action, sitting on every row. A
                     * glyph explained only by `title` reads as "plus" to a screen reader and as
                     * nothing at all to a thumb. It also names WHO, since there is one of these
                     * per person and "Log today" on its own does not say whose day it is.
                     */
                    aria-label={
                      state.logs.some((l) => l.personId === r.p.id && l.date === todayStr)
                        ? `${r.p.name} — logged today`
                        : `Log today for ${r.p.name}`
                    }
                    title={
                      state.logs.some((l) => l.personId === r.p.id && l.date === todayStr)
                        ? 'Logged today'
                        : 'Log today'
                    }
                    style={{
                      flexShrink: 0,
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      // explicit colour — a bare glyph fell back to UA black on the dark board
                      color: 'var(--accent, #7c6af7)',
                      fontWeight: 700,
                      opacity: state.logs.some((l) => l.personId === r.p.id && l.date === todayStr)
                        ? 1
                        : 0.65,
                      padding: '0 2px',
                      /* 24px with a mouse (OPEN-DECISIONS 22a; it measured 19x20). A touch screen's
                         .cz-tap is !important and grows it to 38 over this. */
                      minWidth: 24,
                      minHeight: 24,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {state.logs.some((l) => l.personId === r.p.id && l.date === todayStr)
                      ? '✓'
                      : '＋'}
                  </button>
                )}
              </div>
              {/* day-squares: one per day of the month */}
              <div
                className="cz-board-days"
                style={{
                  display: 'flex',
                  gap: 1.5,
                  marginTop: 5,
                  marginLeft: 'calc(1.5rem + 0.75rem + 6rem + 0.75rem)',
                }}
              >
                {r.daily.map((pts, di) => {
                  const hit = pts >= r.goal
                  const some = pts > 0 && !hit
                  const isToday = di + 1 === todayDay
                  const dStr = dayOfMonth(ym, di + 1)
                  return (
                    <span
                      key={di}
                      onClick={onLogDate ? () => onLogDate(r.p.id, dStr) : undefined}
                      title={`${dStr}: ${Math.round(pts)} pts${onLogDate ? ' · click to log' : ''}`}
                      style={{
                        flex: '1 1 0',
                        minWidth: 0,
                        height: 8,
                        borderRadius: 1.5,
                        background: hit || some ? r.p.color : 'var(--b1, rgba(127,127,127,0.18))',
                        opacity: hit ? 1 : some ? 0.45 : isToday ? 0.85 : 0.5,
                        // today's column stays visible down every row (accent ring),
                        // goal-hit keeps its white inner ring
                        boxShadow:
                          [
                            hit ? 'inset 0 0 0 1px rgba(255,255,255,0.55)' : '',
                            isToday ? '0 0 0 1.5px var(--accent, #7c6af7)' : '',
                          ]
                            .filter(Boolean)
                            .join(', ') || undefined,
                        cursor: onLogDate ? 'pointer' : undefined,
                      }}
                    />
                  )
                })}
              </div>
            </div>
          ))}
          {anyData && (
            <div className="muted" style={{ fontSize: '0.72rem', marginTop: 2 }}>
              <span className="cz-board-bar">bar = month total · </span>each square = a day
              {todayDay > 0 ? ' · ▣ purple column = today' : ''} · ▢ ring = goal hit · 🔥 = current
              streak
            </div>
          )}
        </div>
      )}
      {profile && (
        <CircuitPersonProfile person={profile} ym={ym} onClose={() => setProfile(null)} />
      )}
    </div>
  )
}
