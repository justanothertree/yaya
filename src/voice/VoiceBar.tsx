import { useEffect, useState } from 'react'
import { useVoiceSession } from './useVoiceSession'
import { callWord, callHelp, peerWord, speakingNames } from './callWords'
import { MicSettings } from './MicSettings'
import type { RoomKind } from './voiceSession'
import { heldBecause } from '../circuit/callName'

/**
 * The call strip inside a conversation.
 *
 * One button until you're in a call — someone with no computer literacy should see "Call"
 * and nothing else. Once connected you get who's here, mute and leave; the fiddly bits
 * (mic sensitivity, per-person volume) sit behind a settings toggle so they're there when
 * wanted and invisible when not.
 *
 * Reads the session directly rather than taking a dozen props: the call is a global thing
 * now, and threading it through would only invite the two surfaces to disagree.
 *
 * It does NOT render the audio — CallDock does, once, at app level. Two elements playing one
 * stream would double it, and audio mounted here would cut out when you navigated away.
 */
export function VoiceBar({
  roomId,
  roomName,
  meId,
  myName,
  occupancy,
  roomKind,
}: {
  roomId: string
  roomName: string
  /**
   * Who the call is, on the wire — the `from` on every message — or null for "not known yet". In
   * the Lounge it is the id the server issued, and ⚠️ NULL HOLDS THE CALL for the reason the name
   * does: the only id there is to fall back to is the account's.
   */
  meId: string | null
  /**
   * Who the call announces you as, or null for "not known yet" — the Lounge before its name has
   * loaded. ⚠️ NULL HOLDS THE CALL rather than falling back to anything, because the only name
   * there is to fall back to is the real one, which is what the Lounge exists not to show.
   */
  myName: string | null
  /** how many are already in this room's call, from voice presence */
  occupancy?: number
  /** circuit, lounge or dm — said here because the call itself cannot know */
  roomKind?: RoomKind
}) {
  const v = useVoiceSession()
  const [showAudio, setShowAudio] = useState(false)
  /**
   * Wake the relay as soon as a call button is on screen, not when it's pressed.
   *
   * The relay sleeps when idle and takes the better part of a minute to wake. Doing this at
   * mount means that cold start runs while you're reading the conversation, so the credentials
   * are already in hand by the time anyone joins — instead of the first call of the day being
   * the one that has to wait for it, or give up on it.
   */
  useEffect(() => {
    void v.warmIce()
    // once per mount; the session caches the result
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const mine = v.inCall && v.roomId === roomId
  /* why Call is held, if it is — the Lounge is named only in the Lounge */
  const held = heldBecause(roomKind, myName, meId)

  if (!mine) {
    return (
      <div className="voice-bar">
        <button
          className="btn"
          disabled={v.joining || myName === null || meId === null}
          onClick={() => {
            if (myName !== null && meId !== null)
              void v.join(roomId, roomName, meId, myName, occupancy, roomKind)
          }}
          title={
            held !== null
              ? held
              : v.inCall
                ? `Leave ${v.roomName} and join this call instead`
                : `Start a voice call in ${roomName}`
          }
        >
          {/* Switching used to be blocked until you'd left the other call first. It just
              moves you now, so the button says which it's about to do. "Connecting…" exists
              because a cold call relay can hold this up for most of a minute, and a button
              that does nothing that long reads as broken — and gets pressed again. */}
          {v.joining ? '⏳ Connecting…' : v.inCall ? '🎙 Switch to this call' : '🎙 Call'}
        </button>
        {/* This describes where YOU are, not this room -- it renders on every OTHER room's
            bar while you're in a call anywhere, and "In a call in Josh" under the Circuit
            row read as if the Circuit had an active call rather than as a note about
            somewhere else entirely. Made unambiguous instead. */}
        {v.inCall && <span className="voice-status muted">You're in a call in {v.roomName}</span>}
        {v.error && <span className="voice-err">{v.error}</span>}
      </div>
    )
  }

  return (
    <div className="voice-wrap">
      <div className="voice-bar is-live">
        <span className="voice-dot" aria-hidden />
        <span className="voice-status" title={v.peers.map(peerWord).join('\n')}>
          {speakingNames(v.peers).length > 0 ? (
            <span className="voice-talking">🗣️ {speakingNames(v.peers).join(', ')}</span>
          ) : (
            callWord(v.peers)
          )}
        </span>
        <button
          className={'btn' + (v.muted ? ' is-muted' : '')}
          onClick={v.toggleMute}
          /* ⚠️ A SWITCH, THE SAME WAY ROUND AS THE CALL DOCK'S MIC, which is on screen beside
             it whenever you are in a call. "🔇 Muted" said what was true rather than what
             pressing does, so with no pressed state it was announced "Muted, button" — and
             pressing it unmuted. It is "Mic", pressed while you can be heard, as the dock's
             "Microphone" is: live is filled, and muted keeps this bar's own red `is-muted`.
             The glyph and the "off" are markers for the eye. */
          aria-pressed={!v.muted}
          title={v.muted ? 'Unmute your microphone' : 'Mute your microphone'}
        >
          <span aria-hidden>{v.muted ? '🔇' : '🎙'}</span> Mic
          <span aria-hidden>{v.muted ? ' off' : ''}</span>
        </button>
        <button
          className="btn"
          onClick={() => setShowAudio((s) => !s)}
          aria-expanded={showAudio}
          title="Microphone sensitivity and how loud each person is"
        >
          ⚙
        </button>
        {/* Wrapped, not passed bare: onClick would hand leave() the click event as its
            `silent` argument, and an event object is truthy — every hang-up would have been
            silent. TypeScript caught it; the runtime would not have. */}
        <button className="btn voice-leave" onClick={() => v.leave()} title="Leave the call">
          Leave
        </button>
        {callHelp(v.peers) && <span className="voice-err">{callHelp(v.peers)}</span>}
      </div>

      {showAudio && <MicSettings />}
    </div>
  )
}
