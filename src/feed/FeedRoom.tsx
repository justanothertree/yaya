import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { fetchFeed } from './cloud'
import {
  commentParts,
  dayKeyOf,
  groupByDay,
  madeNoun,
  matchParts,
  mergeEvents,
  oneMadePerDay,
  FEED_SCOPES,
  type FeedEvent,
  type FeedKind,
  type FeedScope,
} from './event'
import { moveTab } from '../ui/tabStrip'
import { spanText, countText } from '../chronicle/record'

/**
 * Everything happening here, in one list.
 *
 * ⚠️ IT IS NOT A SECOND COPY OF THE CIRCUIT'S FEED. That one is a workout browser — month, week,
 * day and table views over circuit logs, with goal bars and photos — and it keeps all of that.
 * What moved is the LIST: the thing the notification bell has always pointed at, which could
 * only ever show one of the five kinds of thing people do here.
 *
 * ⚠️ THE ROW IS BUILT PER KIND RATHER THAN FROM ONE SENTENCE. `feedSentence` exists and is
 * tested, and it is the right answer for a profile's activity line where everything must fit on
 * one row — but a feed has room, and "Rated Mistfall Hunter 94 · 29/10/2026" reads like a log
 * file. The sentence stays the fallback for a kind this build does not know how to draw.
 */

const DAYS = 14

const GLYPH: Record<FeedKind, string> = {
  sitting: '🗓️',
  circuit_log: '💪',
  rating: '⭐',
  snake_score: '🐍',
  snake_trophy: '🏆',
  comment: '💬',
  made: '🎨',
  match: '🎲',
}

/** a page on the site, by username — the same door the name at the start of each row is */
const pageOf = (who: string) => '#profile?u=' + encodeURIComponent(who)

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** Today / Yesterday / a weekday, from day keys rather than from instants */
function dayName(key: string, todayKey: string): string {
  if (key === todayKey) return 'Today'
  const y = new Date()
  y.setDate(y.getDate() - 1)
  if (key === dayKeyOf(y.toISOString())) return 'Yesterday'
  return new Date(key + 'T12:00:00').toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

/** what the event says, in the shape its own kind deserves */
function What({ e }: { e: FeedEvent }) {
  if (e.kind === 'sitting') {
    const len = e.until ? spanText(Date.parse(e.until) - Date.parse(e.at)) : null
    return (
      <span className="feed-what">
        {e.colour ? (
          <span className="feed-dot" style={{ background: e.colour }} aria-hidden />
        ) : null}
        <span className="feed-noun">{e.detail ?? 'Something'}</span>
        {len ? <span className="muted feed-sub">{len}</span> : null}
        {e.amount != null && e.metric ? (
          <span className="muted feed-sub">
            {countText(e.amount)} {e.metric}
          </span>
        ) : null}
      </span>
    )
  }
  if (e.kind === 'circuit_log') {
    const did = (e.items ?? [])
      .map((it) => `${countText(it.val)}${it.unit ? ' ' + it.unit : ''} ${it.name}`)
      .join(', ')
    return (
      <span className="feed-what">
        <span className="feed-noun">{did || 'Logged a workout'}</span>
        {e.score ? <span className="muted feed-sub">{e.score} pts</span> : null}
        {/* the circuits you SHARE with them, never the ones you do not -- the server decides
            this and sends null when you share none */}
        {e.detail ? <span className="muted feed-sub">{e.detail}</span> : null}
      </span>
    )
  }
  if (e.kind === 'rating')
    return (
      <span className="feed-what">
        <span className="muted feed-verb">Rated</span>
        <span className="feed-noun">{e.detail ?? 'something'}</span>
        {e.score != null ? <span className="feed-score">{e.score}</span> : null}
      </span>
    )
  if (e.kind === 'comment') {
    const { verb, noun, quote, result } = commentParts(e)
    return (
      <span className="feed-what">
        <span className="muted feed-verb">{verb}</span>
        {/* a guestbook is somebody's page, so it is a door to it -- unless it is yours */}
        {e.on === 'guestbook' && e.aboutWho && !e.aboutMine ? (
          <a className="feed-noun" href={pageOf(e.aboutWho)}>
            {noun}
          </a>
        ) : (
          <span className="feed-noun">{noun}</span>
        )}
        {/* the server sent at most 80 characters on one line; this is all of what travels. A Lab
            note's recorded result rides in those characters as a marker, so it is taken off and
            drawn as what it is -- never the marker, and never an empty quote beside it */}
        {quote ? <q className="muted feed-quote">{quote}</q> : null}
        {result ? <span className="muted feed-sub feed-result">{result}</span> : null}
      </span>
    )
  }
  if (e.kind === 'made')
    return (
      <span className="feed-what">
        <span className="muted feed-verb">Put</span>
        <span className="feed-noun">{madeNoun(e.detail, e.count)}</span>
        {/* the thing is on their page, so "their page" is the way to it */}
        <a className="muted feed-sub" href={pageOf(e.who)}>
          on {e.mine ? 'your' : 'their'} page
        </a>
      </span>
    )
  if (e.kind === 'match') {
    const { verb, whom, toy, tail } = matchParts(e)
    return (
      <span className="feed-what">
        <span className="muted feed-verb">{verb}</span>
        {/* named only when the server said this reader may know them; a page is a door */}
        {e.otherWho && !e.otherMine ? (
          <a className="feed-noun" href={pageOf(e.otherWho)}>
            {whom}
          </a>
        ) : (
          <span className="feed-noun">{whom}</span>
        )}
        <span className="muted feed-verb">at</span>
        {/* the toy, never the match: only its two players can open the match itself */}
        <a className="feed-noun" href={`#lab?${new URLSearchParams({ demo: e.detail ?? '' })}`}>
          {toy}
        </a>
        {tail ? <span className="muted feed-sub">{tail}</span> : null}
      </span>
    )
  }
  if (e.kind === 'snake_trophy')
    return (
      <span className="feed-what">
        <span className="muted feed-verb">Won</span>
        <span className="feed-noun">{e.detail}</span>
        {e.score != null ? <span className="muted feed-sub">score {e.score}</span> : null}
      </span>
    )
  return (
    <span className="feed-what">
      <span className="muted feed-verb">Scored</span>
      <span className="feed-noun">{e.score}</span>
      {e.detail ? <span className="muted feed-sub">{e.detail}</span> : null}
    </span>
  )
}

export function FeedRoom({ authed }: { authed: boolean }) {
  const [events, setEvents] = useState<FeedEvent[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [scope, setScope] = useState<FeedScope>('you_and_friends')

  /**
   * ⚠️ THE STRIP AND ITS PANEL ARE NAMED, and the roving tabIndex is the contract
   * `role="tablist"` takes on — the same reasoning written up over Chronicle's strip. Declaring
   * the role and not keeping it is worse than two plain buttons, because the announcement
   * promises arrow keys that would not be there.
   */
  const tabsId = useId()
  const panelId = `${tabsId}-panel`

  /**
   * ⚠️ THE SCOPE CAN CHANGE WHILE A FETCH IS IN FLIGHT, and without a guard the slower answer
   * wins. Switch to All members and back quickly and the first request — the wider, slower one —
   * lands last and fills the narrow tab with everybody. The flag is captured per run and checked
   * before every setState, so a superseded run finishes quietly instead of overwriting the tab
   * somebody is actually looking at.
   */
  const live = useRef(0)

  const load = useCallback(async () => {
    if (!authed) return
    const run = ++live.current
    const to = new Date()
    const from = new Date(to.getTime() - DAYS * 86_400_000)
    try {
      const rows = await fetchFeed(from.toISOString(), to.toISOString(), 40, scope)
      if (run !== live.current) return
      /* merged even though the server already ordered them: the client is what holds the
         previous window, and a refresh that overlaps is the normal case rather than a fault.
         Then one "made" row per person, kind and day, on the reader's own days. */
      setEvents(oneMadePerDay(mergeEvents(rows)))
      setFailed(false)
    } catch {
      if (run !== live.current) return
      setEvents([])
      setFailed(true)
    }
  }, [authed, scope])

  useEffect(() => {
    void load()
  }, [load])

  if (!authed)
    return (
      <p className="muted">
        The feed is what everyone here has been up to. <a href="#signin">Sign in</a> to see it.
      </p>
    )

  const todayKey = dayKeyOf(new Date().toISOString())
  const current = Math.max(
    0,
    FEED_SCOPES.findIndex((s) => s.id === scope),
  )

  /**
   * ⚠️ THE STRIP SITS OUTSIDE EVERY STATE BELOW, and the first draft had it inside the one that
   * draws rows. The states that most need it are the empty ones: a tab you switch to and find
   * empty is exactly where you want to switch back, and a strip that appears only when there is
   * something to show takes the way out away at the moment it is wanted. The same goes for the
   * loading and failed states, which used to return on their own.
   */
  return (
    <div className="feed-room">
      <div className="feed-scope" role="tablist" aria-label="Whose activity">
        {FEED_SCOPES.map((s, i) => (
          <button
            key={s.id}
            role="tab"
            id={`${tabsId}-${i}`}
            aria-selected={scope === s.id}
            aria-controls={panelId}
            tabIndex={scope === s.id ? 0 : -1}
            className={'btn feed-tab' + (scope === s.id ? ' is-on' : ' btn-ghost')}
            onKeyDown={(e) => moveTab(e, i, FEED_SCOPES.length, (n) => setScope(FEED_SCOPES[n].id))}
            onClick={() => setScope(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={`${tabsId}-${current}`}>
        {events === null ? (
          <p className="muted" aria-busy>
            Looking…
          </p>
        ) : failed ? (
          <p className="muted">
            The feed could not be loaded just now.{' '}
            <button className="btn btn-ghost" onClick={() => void load()}>
              Try again
            </button>
          </p>
        ) : events.length === 0 ? (
          <div className="feed-none">
            <p className="muted">
              {scope === 'you_and_friends'
                ? 'Nothing from you or your friends in the last fortnight.'
                : 'Nothing in the last fortnight.'}
            </p>
            {/**
             * ⚠️ IT OFFERS DOORS RATHER THAN DESCRIBING THEM. The Chronicle friends list had an
             * empty state naming three switches in prose with not one link in it — the page that
             * proved the switches were off was the page that could not turn them on. Whatever is
             * missing here, the next thing somebody wants is a way in. On the narrow tab the
             * nearest door is the wider tab, so it is a button rather than a sentence about one.
             *
             * ⚠️ AND IT HANDS FOCUS TO THAT TAB, because pressing it takes this button away: it is
             * only drawn on the narrow tab, so the render that switches removes the thing that
             * had focus. Focus fell to <body> — no ring anywhere, and nothing said the tab had
             * changed. The tab is already in the strip, so it can take focus before the render.
             */}
            {scope === 'you_and_friends' && (
              <p className="muted">
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    setScope('all_members')
                    const wider = FEED_SCOPES.findIndex((s) => s.id === 'all_members')
                    document.getElementById(`${tabsId}-${wider}`)?.focus()
                  }}
                >
                  Look at all members
                </button>
              </p>
            )}
            <p className="muted">
              Start something in <a href="#chronicle">Chronicle</a>, log a workout in{' '}
              <a href="#circuit">the Circuit</a>, or <a href="#ratings">rate something</a> — it
              shows up here.
            </p>
          </div>
        ) : (
          <div className="feed">
            {groupByDay(events).map(([key, rows]) => (
              <section key={key} className="feed-day">
                <h3>{dayName(key, todayKey)}</h3>
                <ul>
                  {rows.map((e) => (
                    <li key={`${e.kind}:${e.id}`} className={'feed-row is-' + e.kind}>
                      <span className="feed-glyph" aria-hidden>
                        {GLYPH[e.kind]}
                      </span>
                      <span className="feed-who">
                        {e.mine ? 'You' : <a href={pageOf(e.who)}>{e.name}</a>}
                      </span>
                      <What e={e} />
                      {/* a workout is a day with no clock (cloud.ts stamps it at that day's local
                          midnight), so any time here would be invented; the cell stays, so the
                          row keeps its columns */}
                      <span className="muted feed-when">
                        {e.kind === 'circuit_log' ? null : clock(e.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
