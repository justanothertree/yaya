import { useContext, useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { useDialogContract } from '../ui/dialogContract'

/** Escape is the sheet's own business, not the shared contract's: see Sheet */
const stay = () => {}

/**
 * A sheet for the instrument's set-once settings: ⚙ Sound and the song's speed and length — the
 * #311 layout, 14 Nov 2026. From the floor on a phone, a centred card wider up. (A part's ⋯ was a
 * third until 15 Nov 2026; it is the part's menu now, which is a side panel on a desktop — see
 * Panel.tsx, which keeps this sheet's look on a phone.)
 *
 * ⚠️ PORTALLED TO THE BODY, for the reason the settings sheet gives: `position: fixed` inside a
 * transformed ancestor (a canvas window, the zoomed main) measures from that ancestor, and the
 * sheet would hang somewhere in the page instead of resting on the floor.
 *
 * ⚠️ SO IT CARRIES THE WINDOW'S OWN ID. On the canvas a press in here is a press in the
 * Instrument's window, and off the end of the body there is nothing to say so: Ctrl+Z asks which
 * window the hands are in (see keyOwner.ts), and so does the Circuit. The canvas reads it too, so
 * a press on a blank part of a sheet no longer pans the canvas behind it. No window, no attribute.
 *
 * ⚠️ THE KEYS STILL PLAY UNDER IT. The dialog contract listens on window for Escape and Tab and
 * stops nothing else, so the room's own keyboard listener still hears every letter — you can turn
 * the echo up and press Z to hear it, which is how the effects were tuned when they sat inline.
 * Typing into a text box in here does not play, by the room's own rule about text entry.
 */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement | null>(null)
  const titleId = useId()
  const { paneId } = useContext(InCanvasWindow)
  /* everything a dialog owes a keyboard but Escape, which is below */
  useDialogContract(box, stay)
  /**
   * ⚠️ ESCAPE CLOSES THE SHEET AND NOTHING UNDER IT (22 Dec 2026). The part's panel and the note
   * editor listen on window for Escape too, so closing a sheet opened over them closed all three.
   * In the capture phase, which is asked before any of them. A dialog opened from in here (naming a
   * rig) is on top of the sheet, and is left its own.
   */
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const first = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const open = document.querySelectorAll('[role="dialog"][aria-modal="true"]')
      if (open[open.length - 1] !== box.current) return
      e.stopPropagation()
      closeRef.current()
    }
    window.addEventListener('keydown', first, { capture: true })
    return () => window.removeEventListener('keydown', first, { capture: true })
  }, [])
  return createPortal(
    <div
      className="inst-sheet-back"
      data-czid={paneId ?? undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={box}
        className="inst-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="inst-sheet-head">
          <h3 id={titleId}>{title}</h3>
          <button className="btn btn-ghost inst-sheet-x" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
