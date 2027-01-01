import { useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { putAwayRenamed, renamed, renamedLines, subscribeRenamed } from '../library/renamed'

/**
 * "Your account already has a different Rex, so the minion you saved here is now Rex 2."
 *
 * ⚠️ OVER WHATEVER ROOM THEY ARE IN, because it is found out when the network answers, which can be
 * a minute and two rooms after the save.
 *
 * ⚠️ IT WAITS TO BE PUT AWAY, unlike the toasts. It is the only thing that says why something has a
 * name nobody gave it, and a pill that has gone in two seconds is one nobody read.
 *
 * ⚠️ OVER THE PAGE AND NEVER IN IT. Somebody may be drawing: a line that arrives above the paper
 * moves it out from under the pen. It sits where the game's toast does, for the reasons written
 * there (SnakeToast), and the live region stays mounted so that what arrives in it is read out — only
 * what arrives, because a whole library can step aside one thing at a time.
 */
export function RenamedNote() {
  const lines = renamedLines(useSyncExternalStore(subscribeRenamed, renamed, renamed))
  return createPortal(
    <div className="renamed-note" role="status" aria-atomic={false}>
      {lines.length > 0 && (
        <div className="card">
          <div className="renamed-list">
            {lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          <button type="button" className="btn" onClick={putAwayRenamed}>
            Got it
          </button>
        </div>
      )}
    </div>,
    document.body,
  )
}
