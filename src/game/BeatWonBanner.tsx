import { useRef, useState } from 'react'

export type BeatWon = { mine: number; theirs: number; who: string }

/**
 * The banner for a run that beat the score you came to beat, and its Tell them.
 *
 * Telling them is a BUTTON, never automatic. Firing a message the instant someone beats a score
 * would make the site something that messages your friends on your behalf, which is exactly the
 * kind of thing this site is deliberately not. `tell` reuses the paths a challenge already takes,
 * so it can only reach people you could already message, and answers why it did not go, or null.
 *
 * ⚠️ ONE MESSAGE PER PRESS, AND NO PRESS WHILE ONE IS OUT (OPEN-DECISIONS §33, item 4). A second
 * press while the first send was in flight sent a second message, and a failure invites exactly
 * that press. The ref is what refuses it: `disabled` takes a render to arrive, and two presses
 * can land before it does. The tick is for a message the server took (see tellBeat).
 */
export function BeatWonBanner({
  won,
  tell,
  onDismiss,
}: {
  won: BeatWon
  tell: (won: BeatWon) => Promise<string | null>
  onDismiss: () => void
}) {
  const [told, setTold] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const out = useRef(false)

  const press = async () => {
    if (out.current) return
    out.current = true
    setSending(true)
    setErr(null)
    try {
      const why = await tell(won)
      if (why) setErr(why)
      else setTold(true)
    } catch {
      setErr('Couldn’t send that.')
    } finally {
      out.current = false
      setSending(false)
    }
  }

  return (
    <div className="snake-beat-banner is-won">
      🎉 You beat <strong>{won.who}</strong>&apos;s {won.theirs} with <strong>{won.mine}</strong>
      {told ? (
        <span className="muted"> · told them ✓</span>
      ) : (
        <button
          className="btn"
          onClick={() => void press()}
          disabled={sending}
          aria-busy={sending || undefined}
          title={`Tell ${won.who}`}
        >
          {sending ? 'Sending…' : 'Tell them'}
        </button>
      )}
      <button className="btn snake-beat-x" onClick={onDismiss} aria-label="Dismiss">
        ✕
      </button>
      {/* a message that did not go says so, on its own line, and Tell them is still there to
          press. After the ✕ so the row above it keeps its shape. */}
      {err && !told && (
        <span className="snake-beat-err" role="alert">
          {err}
        </span>
      )}
    </div>
  )
}
