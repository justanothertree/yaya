import { createPortal } from 'react-dom'

/**
 * The game's toast.
 *
 * Lifted out of manager.tsx, markup and styles as they were, so that where it sits can be asked
 * about (SnakeToast.test.tsx): nothing rendered manager.tsx, so nothing held this in place.
 *
 * Live region stays mounted; only the card inside comes and goes. Assistive tech watches an
 * EXISTING region for changes — one that appears already-populated is usually missed, which is
 * what would have happened here. These messages are worth hearing: "Score saved!", every "Score
 * not saved", and both "continuing solo" warnings.
 */
export function SnakeToast({ toast }: { toast: string | null }) {
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      /* ⚠️ BELOW THE NAV, NOT AT THE WINDOW'S CORNER. It sat at top 12 / right 12, which is
         where the nav keeps the bell and the account menu, and covered them for as long as it
         was up — five seconds for anything that is not a save. `--nav-h` is kept exact by
         App. ⚠️ AND UNDER WHAT THE NAV OPENS: the bell's panel and the account menu are drawn
         inside the nav's z-index 100, at this same height on a phone, so the toast sits at
         99 and anything opened from the nav covers it rather than the other way round.
         Portalled to the body because the games card lifts on hover with a transform, and a
         transformed ancestor makes `fixed` mean "fixed to the card" (found in review). */
      style={{
        position: 'fixed',
        top: 'calc(var(--nav-h, 54px) + 8px)',
        right: 12,
        zIndex: 99,
        pointerEvents: 'none',
      }}
    >
      {toast && (
        <div className="card" style={{ padding: '6px 10px' }}>
          <div className="muted" style={{ fontWeight: 600 }}>
            {toast}
          </div>
        </div>
      )}
    </div>,
    document.body,
  )
}
