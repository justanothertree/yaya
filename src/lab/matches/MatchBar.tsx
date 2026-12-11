import { useState } from 'react'
import { here } from '../links'
import type { LabMatch } from './useLabMatch'
import { toyName } from './names'
import { matchHash, matchLine, otherName } from './words'
import { ChatHud } from './ChatHud'

/**
 * Everything around the board while a toy shows a match by turns: who is playing whom, the
 * status line, and the match's own buttons. The board itself stays the toy's.
 *
 * ⚠️ RESIGNING ASKS IN THE PAGE, NOT WITH window.confirm, which some browsers suppress and the
 * Browser pane answers "no" on its own — a confirm that cannot be seen is a button that does not
 * work. The second press is a different button, so a double tap cannot resign by accident.
 */
export function MatchBar({ lm, sides }: { lm: LabMatch; sides: [string, string] }) {
  const v = lm.view
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)

  if (!v)
    return (
      <div className="match-bar">
        <p className="mc-line" aria-live="polite">
          {lm.error ?? 'Opening the match…'}
        </p>
        <div className="lab-controls">
          {lm.needsSignIn && (
            <a className="btn" href="#signin">
              🔑 Sign in
            </a>
          )}
          <button className="btn btn-ghost" onClick={lm.leave}>
            ← Back to {lm.error ? 'the toy' : 'playing alone'}
          </button>
        </div>
      </div>
    )

  const them = otherName(v)
  const link = `${here()}${matchHash(v.demo, v.id)}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }
  const seats =
    v.mode === 'together'
      ? `You and ${them} · ${sides[0]}, against the computer · ${sides[1]}`
      : v.you === 0
        ? `You · ${sides[0]}, ${them} · ${sides[1]}`
        : `${them} · ${sides[0]}, you · ${sides[1]}`
  const over = v.status === 'finished' || v.status === 'declined' || v.status === 'expired'

  return (
    /* set aside from the Lab's focus rescue (focusRescue.ts): a press on the board that goes away
       never hands the focus up into the bar, where the next Enter left the match ("← Back to
       playing alone") or a move's key went into the chat (at 375 the chat is in here). It rests
       on the status line instead */
    <div
      className="match-bar"
      aria-label={`${toyName(v.demo)} with ${them}, by turns`}
      data-focus-aside
    >
      <p className="match-who">
        <strong>
          {toyName(v.demo)} with {them}
        </strong>{' '}
        <span className="muted">· by turns · {seats}</span>
      </p>
      {/* focusable, never in the Tab order: a control that goes with the game it was about can
          hand the focus here, to the sentence saying what happened (Go's ending-pass answers),
          and it is where any press in the toy that goes away rests it when nothing else in the
          toy is left to press (`data-focus-rest`, focusRescue.ts). Marked `data-focus-back` while
          the board is yours to play, so a rest the rescue made goes back to the board when the
          turn comes back */}
      <p
        className="mc-line"
        aria-live="polite"
        tabIndex={-1}
        data-focus-rest
        data-focus-back={lm.canPlay || undefined}
      >
        {matchLine(
          v,
          lm.sending ? 'sending' : lm.hasPending ? (lm.canUndo ? 'chosen' : 'kept') : 'none',
        )}
      </p>
      {/* a send's own failure is said at the thumb, by MatchSend, and not twice */}
      {lm.error && lm.error !== lm.sendError && (
        <p className="lab-warn" role="alert">
          {lm.error}
        </p>
      )}

      {v.status === 'invited' && v.you === 1 && (
        <div className="lab-controls">
          <button className="btn" disabled={lm.busy} onClick={() => void lm.accept()}>
            Accept
          </button>
          <button className="btn btn-ghost" disabled={lm.busy} onClick={() => void lm.decline()}>
            Decline
          </button>
        </div>
      )}

      <div className="lab-controls">
        {v.status === 'active' && v.canClaim && (
          <button className="btn" disabled={lm.busy} onClick={() => void lm.claim()}>
            Claim the win
          </button>
        )}
        {v.status === 'active' &&
          (confirming ? (
            <>
              <button
                className="btn"
                disabled={lm.busy}
                onClick={() => {
                  setConfirming(false)
                  void lm.resign()
                }}
              >
                Yes, resign
              </button>
              <button className="btn btn-ghost" onClick={() => setConfirming(false)}>
                Keep playing
              </button>
            </>
          ) : (
            <button className="btn btn-ghost" onClick={() => setConfirming(true)}>
              Resign…
            </button>
          ))}
        {over && (
          <button className="btn" disabled={lm.busy} onClick={() => void lm.rematch()}>
            ↻ Rematch
          </button>
        )}
        <button className="btn btn-ghost" onClick={() => void copy()}>
          🔗 Copy link
        </button>
        <button className="btn btn-ghost" onClick={lm.leave}>
          ← Back to playing alone
        </button>
      </div>
      {copied === 'yes' && (
        <p className="muted mc-note" aria-live="polite">
          Copied. The link opens this match for you and {them}, and nobody else.
        </p>
      )}
      {copied === 'no' && (
        <p className="muted mc-note">
          Copy this link: <code className="match-link">{link}</code>
        </p>
      )}
      {v.status !== 'declined' && lm.chat.ready && (
        <ChatHud
          label={`Chat with ${them}`}
          lines={lm.chat.lines.map((l) => ({
            key: l.id,
            who: l.mine ? 'You' : (v.seats[l.seat].name ?? them),
            mine: l.mine,
            text: l.body,
          }))}
          onSend={lm.chat.send}
          busy={lm.chat.busy}
          error={lm.chat.error}
          empty={`Only you and ${them} can see this. It stays with the match.`}
        />
      )}
    </div>
  )
}

/**
 * The move's own corner, placed AFTER the board: Send and Undo for a move waiting on Send, and
 * what became of a send that did not land. Empty otherwise — on a toy that sends on the tap, it
 * shows nothing at all until something goes wrong, and the bar's line says "Sending your move…".
 *
 * ⚠️ AFTER, BECAUSE STICKY ONLY HOLDS WHAT WOULD FALL BELOW THE SCREEN. Above the board, a phone
 * scrolled down to play a square near the bottom had already carried Send off the top, and
 * `position: sticky; bottom` does nothing for something above you. Below the board it rides at the
 * bottom of the screen while the board is in view, which is where the thumb that just chose the
 * move already is — and so where a phone says why a send did not land, since the bar and its line
 * may be scrolled out of sight above.
 *
 * ⚠️ AND A SENTENCE HERE IS STICKY AT EVERY WIDTH (`is-said`, lab.css). Send and Undo ride the
 * thumb on a phone only, but on a wide screen the corner sits under the board, below the window
 * whenever the tap was high on it, while the bar is off the top whenever the tap was low: either
 * place alone hid the sentence at 820 and 1440. Said once, so a screen reader hears one alert.
 *
 * ⚠️ A SEND THAT NEVER ARRIVED KEEPS ITS MOVE, so the corner offers it again (Send again) rather
 * than asking for it to be made twice; Undo stays off for a performance, which is never undone.
 */
export function MatchSend({
  lm,
  send = 'Send move',
  undo = 'Undo',
  sendFocus,
  undoFocus,
}: {
  lm: LabMatch
  /** what sending is called on this toy: "Take the shot" */
  send?: string
  undo?: string
  /**
   * Where the focus goes when Send is disabled under it, as `data-focus-next` (focusRescue.ts):
   * for a toy that keeps everything disabled or hidden while the move is on its way, so the rescue
   * would go on past it (Sea battle's first shot, which names the status line)
   */
  sendFocus?: string
  /**
   * Where the focus goes when Undo takes the move back, as `data-focus-next` (focusRescue.ts):
   * for a toy whose controls for changing the move were hidden while it waited, which the rescue
   * cannot find on its own (Sea battle's fleet, under a first shot)
   */
  undoFocus?: string
}) {
  const refused = !lm.hasPending && lm.sendError && lm.view?.status === 'active'
  if (refused)
    return (
      <div className="lab-controls match-send is-said" role="group" aria-label="Your move">
        <p className="lab-warn" role="alert">
          {lm.sendError}
        </p>
      </div>
    )
  if (!lm.hasPending) return null
  const failed = !!lm.sendError && !lm.sending
  return (
    <div
      className={`lab-controls match-send${lm.sendError ? ' is-said' : ''}`}
      role="group"
      aria-label="Your chosen move"
    >
      {failed && (
        <p className="lab-warn" role="alert">
          {lm.sendError}
        </p>
      )}
      <button className="btn" disabled={lm.busy} data-focus-next={sendFocus} onClick={lm.send}>
        {lm.sending ? 'Sending…' : failed ? 'Send again' : send}
      </button>
      {lm.canUndo && (
        <button
          className="btn btn-ghost match-undo"
          disabled={lm.busy}
          data-focus-next={undoFocus}
          onClick={lm.undo}
        >
          {undo}
        </button>
      )}
    </div>
  )
}
