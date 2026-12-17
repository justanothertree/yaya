import {
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type FocusEvent,
} from 'react'
import { captainOf, chairOf, startable, type LiveRules } from './chairs'
import { lineOf, type LinkButton } from './link'
import {
  ADD_COMPUTER,
  CHOOSE_WHO,
  DOOR_GAVE_UP,
  EMPTY_CHAIR,
  END_ROUND,
  GATE_CLOSED,
  HEADING,
  LOST,
  LOST_ROUND,
  MOVE,
  ON_YOUR_OWN,
  OPEN_LINE,
  REFUSED,
  RELOAD,
  ROUND_BROKE,
  ROUND_LOST_HERE,
  SIT,
  STAND,
  START,
  TOGETHER,
  TRY_AGAIN,
  UNREACHABLE,
  VERSUS,
  WAKING_SAID,
  WATCHING_LINE,
  backWords,
  captainGoneWords,
  captainWords,
  chairName,
  computerChair,
  movedWords,
  moveToWords,
  offCallWords,
  refereeFooter,
  refereeWords,
  startingLine,
  waitingWords,
  wakingWords,
  watchingWords,
  type View,
} from './liveWords'
import type { LiveTableView } from './useLiveTable'

/**
 * A live table on screen: the chairs, the captain's controls, the game server's line and the one
 * polite region, laid out from liveWords.ts (docs/2026-11-23-lab-live-tables.md, step 6). It
 * decides nothing — CallTable's rule: every rule is chairs.ts's, link.ts's or useLiveTable's, and a
 * button that would be refused is not shown.
 *
 * ⚠️ ONE STATUS REGION, AND EVERY FAILURE IS SAID IN IT ONCE, WHEN IT BEGINS. A screen-reader user
 * is told the round stopped or the table closed, not only shown it: LOST, LOST_ROUND,
 * ROUND_LOST_HERE, ROUND_BROKE, UNREACHABLE, DOOR_GAVE_UP, GATE_CLOSED and every refusal. One that
 * clears and comes back is said again; one that stays is not repeated. Each sentence is a fresh
 * node (`key`), so the same words said twice are announced twice. Never two regions (TourStrip's
 * rule).
 *
 * ⚠️ THE COUNTDOWN'S DIGITS ARE aria-hidden: the region says it once (startingSaid), and a screen
 * reader must not count along. The same for the ● and ◌ marks, which a screen reader would read
 * as "black circle"; their words are beside them in `.sr-only`.
 *
 * ⚠️ ▶ START, LOCKED, IS aria-disabled AND NEVER `disabled`: a disabled button drops keyboard
 * focus to the body, and focus staying where it was is recent work here (#541, #549).
 *
 * ⚠️ AND A CONTROL THAT GOES AWAY UNDER THE KEYBOARD HANDS THE FOCUS TO THE TABLE ITSELF (the
 * section, `tabIndex={-1}`). The lock kept the focus for two seconds, and then the round landed,
 * the captain's whole row unmounted, and the focus fell to the page; so did choosing who to move
 * (that chair's button goes), Move X here and a computer's level (measured on the stub, every
 * keyboard start). It is done in a layout effect, before the Lab's focus rescue (focusRescue.ts)
 * looks, so in a toy and out of one the focus ends in the same place. Inside a toy the rescue
 * also takes an aria-disabled control as gone and would move the focus at the lock, to Move…,
 * where the next Enter opens the chooser; ▶ Start names the table as where it goes instead
 * (`data-focus-next`). A focus the person moved elsewhere is theirs, and left alone.
 *
 * ⚠️ THE COMPUTER'S LEVELS ARE BUTTONS, NEVER A <select>: a select takes its touch size from the
 * width query alone, so it is 21 px on a tablet held in the hand (CLAUDE.md §6). And nothing here
 * is explained only by a `title`; a tooltip does not exist on a phone.
 *
 * The waking count and the countdown are read against a clock this component ticks while either
 * is showing: the hook renders on what the link and the call do, and neither changes once a second.
 */

type Props<O> = {
  t: LiveTableView<O>
  rules: LiveRules<O>
  /** the computer's levels as the toy names them, in rules.levels' order; null: the rules' own */
  levelNames: readonly string[] | null
  /** Play on your own: the toy carries on without the table */
  onAlone: () => void
  /** the toy's sentence for a starter whose link is down mid-round */
  droppedWords?: (v: View, id: string) => string
}

/** the failures the region says once when they begin (the link line's, and the round's) */
const FAILURES = new Set<string>([
  LOST,
  LOST_ROUND,
  ROUND_BROKE,
  UNREACHABLE,
  DOOR_GAVE_UP,
  GATE_CLOSED,
  ...Object.values(REFUSED),
])
const WAKING = wakingWords(0).slice(0, -'0:00'.length)
const BUTTON: Record<LinkButton, string> = { again: TRY_AGAIN, alone: ON_YOUR_OWN, reload: RELOAD }

/** what the region compares from one render to the next */
type Seen = {
  saidN: number
  failures: Set<string>
  waking: boolean
  captain: string | null
  seated: Map<string, number>
  here: Set<string>
  on: boolean
  ref: string | null
  linkIn: boolean
  down: Set<string>
  offCall: Set<string>
}

export function LiveTable<O>({ t, rules, levelNames, onAlone, droppedWords }: Props<O>) {
  const headId = useId()
  const [, tick] = useReducer((n: number) => n + 1, 0)
  const [moving, setMoving] = useState<null | { a: number; id: string } | 'choose'>(null)
  const [picking, setPicking] = useState(false)
  const [said, setSaid] = useState<{ words: string; n: number } | null>(null)
  const seen = useRef<Seen | null>(null)
  const sectionRef = useRef<HTMLElement>(null)
  /** the control inside the table that last had the focus, until the person moves it elsewhere */
  const focused = useRef<HTMLElement | null>(null)
  // a control that went away holding the focus: the table takes it, rather than the page
  useLayoutEffect(() => {
    const el = focused.current
    const active = document.activeElement
    if (!el || el.isConnected || (active !== null && active !== document.body)) return
    focused.current = null
    sectionRef.current?.focus()
  })
  const section = {
    ref: sectionRef,
    className: 'live-table',
    'aria-labelledby': headId,
    tabIndex: -1,
    'data-live-table': headId,
    onFocus: (e: FocusEvent<HTMLElement>) => {
      focused.current = e.target
    },
    onBlur: (e: FocusEvent<HTMLElement>) => {
      const was = e.target
      const to = e.relatedTarget as Node | null
      if (to !== null) {
        if (!sectionRef.current?.contains(to)) focused.current = null
        return
      }
      /* nowhere: the person clicked the page, or the control is going away under the focus */
      queueMicrotask(() => {
        if (focused.current === was && was.isConnected && document.activeElement !== was)
          focused.current = null
      })
    },
  }

  const table = t.table
  const v = t.view
  const me = v.me
  const on = table?.round.phase === 'on'
  const starter = !!table && on && table.round.starters.includes(me)
  const captain = table ? captainOf(table) : null
  const mine = table ? chairOf(table, me) : null
  const now = performance.now()
  const line = t.gateShut ? null : lineOf(t.link.state, now, starter)
  const left = t.starting ? t.starting.at + t.starting.ms - now : null
  const counting = left !== null && left > -250
  const k = t.link.state.k
  /* ⚠️ "BACK" MEANS BACK SINCE THE LOSS, NEVER MERELY 'in'. The hook reports a round lost with
     this tab's own link in (the starter who presses Try again and claims with no snapshot, the
     game moving to a tab that has heard none), and hidden for being 'in' that round read `over`
     with nothing on screen saying it stopped (measured by the review). So each lost round keeps
     whether the link has been out since it was lost, and its line goes only once it has come back.
     ⚠️ AND WHO LOST IT IS DECIDED WHEN IT LANDS. One lost with the link in was not the game
     server's doing, and LOST_ROUND said it was on every tab (the review's hook probe: the tab
     running the game hidden before its first snapshot, every link in). So it keeps whether the
     link was out when the loss came: LOST_ROUND then, ROUND_LOST_HERE otherwise, and a link that
     drops afterwards does not change what lost the round.
     ⚠️ AND ONLY IF THIS TAB SAW THE ROUND PLAYED. A tab that opens the toy or reloads after a round
     was lost with every link in first sees it over with its own link 'off', 'opening' or 'door'
     (the review's hook probe on 9fcd64ff), and LOST_ROUND blamed the game server until the connect
     was done. A loss from before the tab was there has no cause it can know: the neutral words.
     ⚠️ AND "SAW IT PLAYED" MEANS WITH ITS OWN LINK IN, NOT MERELY 'on'. The table comes over the
     call and the link waits LINK_AFTER_MS, then connects, then the door asks, so a tab that opens
     the toy or reloads mid-round sees the round 'on' seconds before its link is in; recorded on
     'on' alone, a loss landing in that window blamed the game server on that tab only (the
     review's hook probe on e6341cae). Its other way in is its own line: a starter whose link gave
     up after a loss has already said LOST_ROUND about this round, End round beside it, and the
     round's words agree with it. The docs' table in "Step 6, the generic half" has every row */
  const [onN, setOnN] = useState<number | null>(null)
  if (on && table && (k === 'in' || line?.words === LOST_ROUND) && table.round.n !== onN)
    setOnN(table.round.n)
  const lostN = t.stopped === 'lost' ? (table?.round.n ?? 0) : null
  const [lostOut, setLostOut] = useState<{ n: number; out: boolean; server: boolean } | null>(null)
  const lostNow =
    lostN === null
      ? null
      : lostOut?.n === lostN
        ? { n: lostN, out: lostOut.out || k !== 'in', server: lostOut.server }
        : { n: lostN, out: k !== 'in', server: k !== 'in' && onN === lostN }
  if (
    lostNow?.n !== lostOut?.n ||
    lostNow?.out !== lostOut?.out ||
    lostNow?.server !== lostOut?.server
  )
    setLostOut(lostNow)
  const stoppedWords =
    t.stopped === 'broke'
      ? ROUND_BROKE
      : t.stopped === 'lost'
        ? lostNow?.server
          ? LOST_ROUND
          : ROUND_LOST_HERE
        : null
  const ticking = counting || k === 'opening' || k === 'door' || k === 'due'
  const lostGaveUp = t.link.state.k === 'gave-up' && t.link.state.why === 'lost'

  // the clock the waking count and the countdown read, while either shows
  useEffect(() => {
    if (!ticking) return
    const i = setInterval(tick, 250)
    return () => clearInterval(i)
  }, [ticking])

  // a move or a level picker left open over a table that has changed under it is closed
  const roundN = table?.round.n ?? 0
  useEffect(() => {
    setMoving(null)
    setPicking(false)
  }, [on, roundN, captain])

  // the one region: what has begun since the last render
  useEffect(() => {
    const words: string[] = []
    const failures = new Set<string>()
    if (t.gateShut) failures.add(GATE_CLOSED)
    /* ⚠️ NOT A ROUND'S END UNDER A LINK THAT GAVE UP MID-LOSS: for that one render the line is
       UNREACHABLE, and then useLiveTable's roundOver opens the link again. Said, it was "Couldn't
       reach the game server." followed by "Connected…" (measured on the stub). If the link stays
       given up, the next render says it. */
    const comingBack = !on && !!seen.current?.on && lostGaveUp
    if (line && FAILURES.has(line.words) && !comingBack) failures.add(line.words)
    if (stoppedWords) failures.add(stoppedWords)
    const seated = new Map<string, number>()
    table?.chairs.forEach((ch, i) => ch.id !== null && seated.set(ch.id, i))
    const here = new Set([me, ...(table?.present ?? [])])
    const ref = on && t.referee && t.referee.e >= 1 ? t.referee.by : null
    const linkIn = k === 'in'
    const down = new Set(
      table && on && linkIn
        ? table.round.starters.filter((s): s is string => s !== null && !t.linked.has(s))
        : [],
    )
    const offCall = new Set(t.offCall)
    const was = seen.current
    const waking = !!line && line.words.startsWith(WAKING)
    if (was) {
      if (t.said && t.said.n !== was.saidN) words.push(t.said.words)
      if (waking && !was.waking) words.push(WAKING_SAID)
      for (const f of failures) if (!was.failures.has(f)) words.push(f)
      if (was.captain !== null && captain !== was.captain) {
        /* ⚠️ NOTHING WHEN THE OLD CAPTAIN IS STILL HERE AND SEATED: an earlier chair's captain came
           back (a reload, or a tab hidden a moment), and the one in between never moved. Said as
           "left", it named a friend who was sitting at the table (measured on the stub). The
           table's line already says who sets it */
        const how = !here.has(was.captain) ? 'left' : !seated.has(was.captain) ? 'stood' : null
        const gone = how && captainGoneWords(v, was.captain, how, captain)
        if (gone) words.push(gone)
      }
      if (!on && !was.on && was.captain !== null)
        for (const [id, i] of seated) {
          const j = was.seated.get(id)
          if (j !== undefined && j !== i)
            words.push(movedWords(v, was.captain, id, rules.label?.(i, mine) ?? null))
        }
      if (on && was.on && ref !== null && was.ref !== null && ref !== was.ref)
        words.push(refereeWords(v, ref))
      if (on && was.on && linkIn && was.linkIn)
        for (const id of was.down)
          if (!down.has(id) && t.linked.has(id)) words.push(backWords(v, id))
      for (const id of offCall) if (!was.offCall.has(id)) words.push(offCallWords(v, id))
    }
    seen.current = {
      saidN: t.said?.n ?? 0,
      failures,
      waking,
      captain,
      seated,
      here,
      on,
      ref,
      linkIn,
      down,
      offCall,
    }
    /* the link's own sentences (CONNECTED, BACK_ON) and the countdown's arrive as t.said */
    if (words.length) setSaid((s) => ({ words: words.join(' '), n: (s?.n ?? 0) + 1 }))
  }, [
    table,
    t.gateShut,
    t.referee,
    t.offCall,
    t.said,
    t.linked,
    line,
    lostGaveUp,
    stoppedWords,
    me,
    on,
    k,
    captain,
    v,
    rules,
    mine,
  ])

  if (!t.live && !t.gateShut) return null
  /* ⚠️ ONE SECTION AND ONE REGION WHATEVER THE TABLE SAYS, the region FIRST in both: React keeps a
     node by its place, so the region is the same node from the table to the gate shutting under
     it, and the sentence saying so lands where a screen reader is already listening */
  if (t.gateShut || !table)
    return (
      <section {...section}>
        <Region said={said} />
        <div className="live-top">
          <h3 id={headId} className="live-head">
            {HEADING}
          </h3>
        </div>
        {t.gateShut && (
          <>
            <p className="live-line">{GATE_CLOSED}</p>
            <div className="live-controls">
              <button type="button" className="btn btn-ghost live-btn" onClick={onAlone}>
                {ON_YOUR_OWN}
              </button>
            </div>
          </>
        )}
      </section>
    )

  const people = table.chairs.filter((ch) => ch.id !== null).length
  const watching = [me, ...table.present].filter((id) => chairOf(table, id) === null).length
  const captaining = captain === me && !on
  const levels = rules.levels ?? []
  const levelName = (i: number) => levelNames?.[i] ?? levels[i] ?? ''
  const empty = table.chairs.findIndex((ch) => ch.id === null && ch.cpu === null)
  const notYet = captaining ? startable(rules, table, t.linked) : null
  const tableLine =
    people === 0
      ? OPEN_LINE
      : mine === null
        ? WATCHING_LINE
        : captain !== null
          ? captainWords(v, captain)
          : null
  const act = t.act

  const chairButton = (i: number) => {
    const ch = table.chairs[i]
    const label = rules.label?.(i, mine) ?? null
    if (captaining && moving !== null) {
      if (moving === 'choose')
        return ch.id !== null ? (
          <button
            type="button"
            className="btn btn-ghost live-btn"
            onClick={() => setMoving({ a: i, id: ch.id! })}
          >
            {chairName(v, ch.id, t.linked.has(ch.id)).name}
          </button>
        ) : null
      if (i === moving.a) return null
      const m = moveToWords(v, moving.id, label)
      return (
        <button
          type="button"
          className="btn btn-ghost live-btn"
          aria-label={m.named ?? undefined}
          onClick={() => {
            act({ t: 'swap', a: moving.a, b: i, id: moving.id })
            setMoving(null)
          }}
        >
          {m.text}
        </button>
      )
    }
    if (ch.id !== null)
      return ch.id === me && !on ? (
        <button
          type="button"
          className="btn btn-ghost live-btn"
          onClick={() => act({ t: 'stand' })}
        >
          {STAND}
        </button>
      ) : null
    if (ch.cpu !== null) {
      const c = computerChair(on, rules.takeMidRound)
      return c.button && mine === null ? (
        <button
          type="button"
          className="btn btn-ghost live-btn"
          onClick={() => act({ t: 'sit', chair: i })}
        >
          {c.button}
        </button>
      ) : null
    }
    return !on && mine === null ? (
      <button
        type="button"
        className="btn btn-ghost live-btn"
        onClick={() => act({ t: 'sit', chair: i })}
      >
        {SIT}
      </button>
    ) : null
  }

  const chairFace = (i: number) => {
    const ch = table.chairs[i]
    if (ch.id !== null) {
      const c = chairName(v, ch.id, t.linked.has(ch.id))
      if (captaining && moving === 'choose') return null
      return (
        <span className="live-chair-who">
          <span className="live-chair-name">{c.name}</span>
          <span className="live-mark" aria-hidden="true">
            {c.mark}
          </span>
          {c.sr && <span className="sr-only">{c.sr}</span>}
        </span>
      )
    }
    if (ch.cpu !== null) {
      const c = computerChair(on, rules.takeMidRound)
      return (
        <span className="live-chair-who">
          <span className="live-chair-name">{c.text}</span>
          {levels.length > 1 && <span className="live-chair-level">{levelName(ch.cpu)}</span>}
        </span>
      )
    }
    return (
      <span className="live-chair-who">
        <span className="live-chair-name">{EMPTY_CHAIR}</span>
      </span>
    )
  }

  const down =
    on && k === 'in'
      ? table.round.starters.filter((s): s is string => s !== null && !t.linked.has(s))
      : []
  /* ⚠️ A STOPPED ROUND'S SENTENCE IS ITS OWN LINE, NEVER IN PLACE OF THE LINK'S. In its place it
     hid the link's own line and buttons (no Try again under DOOR_GAVE_UP) while the region said
     them; and LOST_ROUND, "the game server didn't come back", stayed on every tab after it had,
     until the next round (measured on the stub, 61 s after the server was back). So a lost round
     is shown until the link has come back since the loss (one lost with the link in stays, in
     ROUND_LOST_HERE's words), and a broken one until the next round: the link did not break it.
     The region has said either once already */
  const backSinceLost = !!lostNow?.out && k === 'in'
  const stoppedLine = on || stoppedWords === null || backSinceLost ? null : stoppedWords
  const linkWords = line?.words ?? null
  const linkButtons = line?.buttons ?? []
  const endable = on && captain === me && line?.words === LOST_ROUND
  const shownLeft = left === null ? 0 : Math.max(0, Math.ceil(left / 1000))
  const count = counting ? startingLine(shownLeft) : null

  return (
    <section {...section}>
      <Region said={said} />
      <div className="live-top">
        <h3 id={headId} className="live-head">
          {HEADING}
        </h3>
        <span className="live-watching muted">{watchingWords(watching)}</span>
      </div>
      {tableLine && <p className="live-line">{tableLine}</p>}
      {captaining && moving === 'choose' && <p className="live-line">{CHOOSE_WHO}</p>}

      <ul className="live-chairs">
        {table.chairs.map((_, i) => {
          const label = rules.label?.(i, mine) ?? null
          const face = chairFace(i)
          const button = chairButton(i)
          return (
            <li key={i} className="live-chair">
              {label && <span className="live-chair-label muted">{label}</span>}
              {face}
              {button}
            </li>
          )
        })}
      </ul>

      {captaining && (
        <div className="live-controls">
          {rules.modes.length > 1 && (
            <div className="live-group" role="group" aria-label="How to play">
              {rules.modes.includes('versus') && (
                <button
                  type="button"
                  className="btn btn-ghost live-btn"
                  aria-pressed={table.mode === 'versus'}
                  onClick={() => act({ t: 'mode', mode: 'versus' })}
                >
                  {VERSUS}
                </button>
              )}
              {rules.modes.includes('together') && (
                <button
                  type="button"
                  className="btn btn-ghost live-btn"
                  aria-pressed={table.mode === 'together'}
                  onClick={() => act({ t: 'mode', mode: 'together' })}
                >
                  {TOGETHER}
                </button>
              )}
            </div>
          )}
          {levels.length > 0 && empty >= 0 && (
            <button
              type="button"
              className="btn btn-ghost live-btn"
              aria-expanded={picking}
              onClick={() => setPicking((p) => !p)}
            >
              {ADD_COMPUTER}
            </button>
          )}
          {picking && empty >= 0 && (
            <div className="live-group" role="group" aria-label="How well the computer plays">
              {levels.map((l, i) => (
                <button
                  key={l}
                  type="button"
                  className="btn btn-ghost live-btn"
                  onClick={() => {
                    act({ t: 'cpu', chair: empty, level: i })
                    setPicking(false)
                  }}
                >
                  {levelName(i)}
                </button>
              ))}
            </div>
          )}
          {people > 0 && table.chairs.length > 1 && (
            <button
              type="button"
              className="btn btn-ghost live-btn"
              aria-pressed={moving !== null}
              onClick={() => setMoving((m) => (m === null ? 'choose' : null))}
            >
              {MOVE}
            </button>
          )}
          {notYet === null && (
            <button
              type="button"
              className="btn live-btn live-start"
              aria-disabled={t.startLocked ? 'true' : undefined}
              data-focus-next={`[data-live-table="${headId}"]`}
              onClick={() => {
                if (!t.startLocked) act({ t: 'start', n: table.round.n + 1 })
              }}
            >
              {t.startLocked ? startingLine(0).before : START}
            </button>
          )}
        </div>
      )}
      {notYet && notYet.t !== 'playing' && (
        <p className="live-line muted">
          {notYet.t === 'waiting' ? waitingWords(v, notYet.id) : notYet.words}
        </p>
      )}

      {count && (
        <p className="live-line live-count">
          {count.before}
          {count.digits && <span aria-hidden="true">{count.digits}</span>}
          {count.after}
        </p>
      )}

      {stoppedLine && <p className="live-line">{stoppedLine}</p>}
      {linkWords && (
        <div className="live-link">
          <p className="live-line">{linkWords}</p>
          {(linkButtons.length > 0 || endable) && (
            <div className="live-controls">
              {linkButtons.map((b) => (
                <button
                  key={b}
                  type="button"
                  className="btn btn-ghost live-btn"
                  onClick={() =>
                    b === 'again' ? t.link.retry() : b === 'alone' ? onAlone() : location.reload()
                  }
                >
                  {BUTTON[b]}
                </button>
              ))}
              {endable && (
                <button type="button" className="btn btn-ghost live-btn" onClick={t.endRound}>
                  {END_ROUND}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {t.offCall.map((id) => (
        <p key={id} className="live-line muted">
          {offCallWords(v, id)}
        </p>
      ))}
      {droppedWords &&
        down.map((id) => (
          <p key={id} className="live-line muted">
            {droppedWords(v, id)}
          </p>
        ))}

      {on && t.referee && t.referee.e >= 1 && (
        <p className="live-foot muted">{refereeFooter(v, t.referee.by)}</p>
      )}
    </section>
  )
}

/** the table's one polite region: each sentence a fresh node, so the same words said again are */
function Region({ said }: { said: { words: string; n: number } | null }) {
  return (
    <p className="sr-only" role="status" aria-live="polite">
      {said && <span key={said.n}>{said.words}</span>}
    </p>
  )
}
