import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { LINE_MAX } from './chat'
import { useAfterPress } from './useAfterPress'

/** one line as the HUD shows it: who said it, whether it was you, and what */
type HudLine = { key: string | number; who: string; mine: boolean; text: string }

/* ⚠️ WIDE, IT FLOATS; NARROW, IT SITS IN THE PAGE. The snake games' chat is a fixed panel in the
   corner, which on a phone covers the bottom of a board game's board — the one part of a Lab toy
   you cannot afford to lose. So below the grid's own breakpoint (700px, CLAUDE.md §6) it is in the
   flow under the match bar, and from there up it floats like the snake games' — in the right-hand
   corner, since a wide page's board sits on the left — over the call dock when there is one (a
   match by turns can be open during a call). Portalled when floating: a transformed ancestor
   (every room's .reveal) would otherwise make `fixed` mean "fixed to the room". */
const WIDE = '(min-width: 700px)'
const wideNow = () => window.matchMedia(WIDE).matches
const onWide = (fn: () => void) => {
  const m = window.matchMedia(WIDE)
  m.addEventListener('change', fn)
  return () => m.removeEventListener('change', fn)
}

/**
 * The chat for a match by turns, the same on every toy that has them: the lines so far and a box
 * to write in. It is faded until something happens — a friend's line arriving, you typing, a mouse
 * moving in the row you write in — and never fully invisible, as the snake games' is. Floating and
 * faded, it lets taps and clicks through to the toy under it, all but that row's (lab.css has why,
 * and the figures). What travels, who may read it and what is kept is the caller's business
 * (MatchBar, with useMatchChat). A live game in a call has no chat of its own and uses the call's
 * (src/lab/social/CallChatButton.tsx).
 *
 * ⚠️ A LINE YOU SEND PUTS IT TO REST AT ONCE (Evan, 10 Dec). It used to stay awake, opaque and
 * taking every tap, for 6 s after you sent: your typing woke it and so did your own line coming
 * back, and with the box still focused after Enter, `:focus-within` held it for as long as the box
 * kept the focus. Measured with touch at 820, three taps on a die under the log at 0.3, 2 and 4 s
 * after sending all went to the chat, by Send or by Enter alike. So your own line wakes nothing,
 * and a sent line sets `is-resting`, which stops the focus counting (lab.css) without taking it
 * away: the keyboard stays up, and the next keystroke, a press in the row or a fresh focus wakes
 * it. A friend's line still wakes it for 6 s, and it rests again after (11 Dec: not under a mouse
 * resting on the panel until the change below).
 *
 * ⚠️ A MOUSE HOLDS IT ONLY IF IT CAME IN THROUGH THE ROW (11 Dec). `:hover` used to hold it, and
 * Chromium gives :hover to a mouse that has not moved: a style change does not hit-test under it
 * again, but the next layout anywhere in the page does. So a mouse resting on the toy under the
 * log got the panel when a friend's line made it live, and kept it with no end once the 6 s were
 * out: a press in place went to the chat, at 1440 and at 820 with a mouse, until the mouse moved
 * out and back. Now `is-pointed` holds it: set by a pointer moving in the compose row, cleared when
 * it leaves the panel, both through `later`. A target appearing under a still mouse gets
 * pointerover, and pointerenter where something listens, but never pointermove (measured), so it
 * holds nothing; and a mouse that comes onto the live log from outside holds nothing either
 * (default 2). lab.css honours it only where a pointer can hover, as it did :hover.
 *
 * ⚠️ AND NOTHING CHANGES UNDER A PRESS (useAfterPress.ts has the measurements). A friend's line
 * arriving mid-press waits for the press to end, its click included, and so does the end of the
 * 6 s: a press finishes where it started. And a friend's line stops the 6 s already counting the
 * moment it arrives, not when its wake runs: an earlier line's 6 s that ran out under the press
 * asked for a sleep after the new line's wake, the sleep had the last word at the release, and the
 * panel was live for under one 25 ms sample (the recheck of 10 Dec, at 1440 and with touch at 820).
 */
export function ChatHud({
  lines,
  onSend,
  label,
  error,
  busy,
  empty,
}: {
  lines: HudLine[]
  /** send a line: true once it has gone, so the box is cleared only then */
  onSend: (text: string) => Promise<boolean>
  label: string
  error?: string | null
  /** a line is on its way: Send waits for it */
  busy: boolean
  /** what the log says before anybody has said anything */
  empty: string
}) {
  const wide = useSyncExternalStore(onWide, wideNow, () => false)
  const [draft, setDraft] = useState('')
  const [live, setLive] = useState(false)
  const [resting, setResting] = useState(false)
  const later = useAfterPress()
  const fade = useRef<number | undefined>(undefined)
  const log = useRef<HTMLDivElement | null>(null)
  const stick = useRef(true)
  // every change to what takes the pointer goes through `later`: none lands mid-press
  const wake = useCallback(() => {
    setLive(true)
    window.clearTimeout(fade.current)
    fade.current = window.setTimeout(() => later(() => setLive(false)), 6000)
  }, [later])
  /** your own hand in it, a focus or a keystroke: awake, and no longer at rest */
  const stir = useCallback(
    () =>
      later(() => {
        setResting(false)
        wake()
      }),
    [later, wake],
  )
  useEffect(() => () => window.clearTimeout(fade.current), [])
  /** a pointer that moved in the compose row holds it awake until it leaves the panel */
  const [pointed, setPointed] = useState(false)
  const pointing = useRef(false)
  const point = useCallback(
    (on: boolean) => {
      if (pointing.current === on) return
      pointing.current = on
      later(() => setPointed(on))
    },
    [later],
  )

  // ⚠️ BY KEY, NOT BY COUNT: useMatchChat keeps the last 100 lines, so from the 101st on a new line
  // changes which lines are held and not how many, and a count stopped waking the panel there.
  // The log follows any new line down, unless you have scrolled up to read; only a friend's wakes it.
  const lastKey = lines.length ? lines[lines.length - 1].key : undefined
  let theirs: HudLine['key'] | undefined
  for (let i = lines.length - 1; i >= 0 && theirs === undefined; i--)
    if (!lines[i].mine) theirs = lines[i].key
  useEffect(() => {
    const el = log.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [lastKey])
  useEffect(() => {
    if (theirs === undefined) return
    window.clearTimeout(fade.current)
    later(wake)
  }, [theirs, later, wake])

  const send = async () => {
    const text = draft.trim()
    if (!text || busy) return
    if (await onSend(text)) {
      setDraft('')
      later(() => {
        window.clearTimeout(fade.current)
        setLive(false)
        setResting(true)
      })
    }
  }

  const panel = (
    <section
      className={
        'lab-chat' +
        (wide ? ' is-floating' : '') +
        (live ? ' is-live' : '') +
        (resting ? ' is-resting' : '') +
        (pointed ? ' is-pointed' : '')
      }
      aria-label={label}
      onPointerLeave={() => point(false)}
    >
      <div
        className="lab-chat-log"
        ref={log}
        aria-live="polite"
        onScroll={() => {
          const el = log.current
          if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
        }}
      >
        {lines.length === 0 ? (
          <p className="muted lab-chat-empty">{empty}</p>
        ) : (
          lines.map((l) => (
            <p key={l.key} className={'lab-chat-line' + (l.mine ? ' is-mine' : '')}>
              <b>{l.who}:</b> {l.text}
            </p>
          ))
        )}
      </div>
      <form
        className="lab-chat-form"
        onPointerDown={() => later(() => setResting(false))}
        onPointerMove={() => point(true)}
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <input
          value={draft}
          onFocus={stir}
          onChange={(e) => {
            setDraft(e.target.value)
            stir()
          }}
          onKeyDown={(e) => {
            // a board's own keys stay the board's: nothing typed here reaches the toy
            e.stopPropagation()
            if (e.key === 'Escape') {
              setDraft('')
              e.currentTarget.blur()
            }
          }}
          maxLength={LINE_MAX}
          placeholder="Say something…"
          aria-label={`${label}: your line`}
        />
        <button className="btn btn-ghost" type="submit" disabled={busy || !draft.trim()}>
          Send
        </button>
      </form>
      {error && (
        <p className="lab-warn lab-chat-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
  return wide ? createPortal(panel, document.body) : panel
}
