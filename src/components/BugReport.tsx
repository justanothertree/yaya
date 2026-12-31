import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { isTypingTarget } from '../nav/typing'
import { askKey, scrimMeansNo } from '../ui/askRules'
import { useDialogContract } from '../ui/dialogContract'
import { getSupabaseClient } from '../finance/client'

/**
 * Telling me something is broken, from wherever it broke.
 *
 * ⚠️ THE POINT IS THAT IT COSTS NOTHING TO REPORT. A bug you have to remember until you are next
 * near a keyboard is a bug that gets reported as "something went weird on one of the pages", if
 * it gets reported at all. So this opens from the menu on every page, keeps what you typed if you
 * close it by accident, and fills in the part nobody can be expected to write down — which page,
 * how big the window was, which browser.
 *
 * ⚠️ EVERYTHING IT WILL SEND IS SHOWN BEFORE IT SENDS IT. Collecting the browser and the page
 * quietly would be the normal thing to do and is exactly the wrong thing on a site whose whole
 * premise is that you can see what it does with your data. It is a short list, it is on screen,
 * and nothing else goes with it.
 */
export function BugReport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)
  /** where the press on the page behind went down, and where it came up */
  const press = useRef({ down: false, up: false })
  /* Escape closes it, focus moves in and is trapped, and whatever opened it gets focus back.
     ⚠️ The form carried `role="dialog" aria-modal="true"` and none of that: Escape did nothing,
     focus stayed on the control behind the overlay, and Tab walked the page underneath an overlay
     that had just told a screen reader the page was inert. See src/ui/dialogContract.ts.
     The flag is `open` because this component renders null rather than being unmounted, and a
     hook cannot be called conditionally. */
  useDialogContract(cardRef, onClose, open)

  /* what was happening, gathered when the dialog opens rather than when it sends: by the time you
     have finished typing you may have resized the window or navigated away */
  const [ctx, setCtx] = useState({ route: '', size: '', browser: '' })
  useEffect(() => {
    if (!open) return
    setDone(false)
    /* ⚠️ THE ERROR IS LEFT. The box can be closed while it is sending, and a failure that arrives
       after that has only the next opening to be said in. The words it is about are still here
       too, and sending them again clears it. */
    setCtx({
      route: location.hash.replace(/^#/, '') || 'home',
      size: `${window.innerWidth}×${window.innerHeight}`,
      /* ⚠️ the engine, not the full user-agent string: the full one is a fingerprint and the
         part that ever helps is which browser it was */
      browser: /Firefox\//.test(navigator.userAgent)
        ? 'Firefox'
        : /Edg\//.test(navigator.userAgent)
          ? 'Edge'
          : /Chrome\//.test(navigator.userAgent)
            ? 'Chrome'
            : /Safari\//.test(navigator.userAgent)
              ? 'Safari'
              : 'other',
    })
  }, [open])

  if (!open) return null

  const send = async () => {
    const body = text.trim()
    if (body.length < 4 || sending) return
    setSending(true)
    setErr(null)
    const { error } = await getSupabaseClient()
      .from('bug_report')
      .insert({
        body: body.slice(0, 2000),
        route: ctx.route.slice(0, 80),
        viewport: ctx.size.slice(0, 20),
        browser: ctx.browser,
      })
    setSending(false)
    if (error) {
      setErr(error.message.slice(0, 160))
      return
    }
    setDone(true)
    setText('')
  }

  /** a press of the main button on the page behind, and not on the box */
  const outside = (e: MouseEvent) => e.target === e.currentTarget && e.button === 0

  /* ⚠️ THE KEYS STAY IN THE BOX, as they do in AskBox: Paint deletes on Delete and the site changes
     room on the arrows, both from the window. A held Enter makes new lines in the words and presses
     nothing, or the one that sent the report would also close the answer. */
  const onKey = (e: KeyboardEvent) => {
    const what = askKey(e)
    if (what === 'swallow' && !isTypingTarget(e.target as HTMLElement)) e.preventDefault()
    if (what !== 'pass') e.stopPropagation()
  }

  return (
    /* ⚠️ THE SAME PRESS AS THE SITE'S OWN QUESTIONS (AskBox), AND IT MATTERS NOW THAT THIS COVERS
       THE PAGE. Dragging across your words to select them and letting go past the edge of the box
       sends the click out here, and so does the second half of a double click on the menu row that
       opened it. Neither is a press on the page behind, and closing on them is a box that
       vanishes while you are using it.
       ⚠️ THE MAIN BUTTON ONLY, AND ONLY A CLICK THAT IS OUT HERE. A right press sends no click, so
       it was still being held against the next one, and that is Enter on Send it. */
    <div
      className="modal-back"
      role="presentation"
      onMouseDown={(e) => {
        press.current = { down: outside(e) && e.detail < 2, up: false }
      }}
      onMouseUp={(e) => {
        press.current.up = outside(e)
      }}
      onClick={(e) => {
        const { down, up } = press.current
        press.current = { down: false, up: false }
        /* nor while it is sending, when closing it would hide whether it went */
        if (e.target === e.currentTarget && scrimMeansNo(down, up) && !sending) onClose()
      }}
    >
      <div
        className="card bug-card"
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label="Report a bug"
        /* ⚠️ so a press on its words puts the focus on the box and not on the page behind, where
           Ctrl+Z took back a stroke and D walked the creature in the playground */
        tabIndex={-1}
        onKeyDown={onKey}
      >
        <h3 style={{ marginTop: 0 }}>Something broken?</h3>
        {done ? (
          <>
            <p className="muted" id="bug-sent">
              Got it — thank you. It landed with the page you were on.
            </p>
            <div className="ask-do">
              {/* the button that was pressed has gone, so the focus is put here, and a screen
                  reader reads the line above with it */}
              <button className="btn" autoFocus aria-describedby="bug-sent" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted" style={{ marginTop: 0 }}>
              What happened? What did you expect instead?
            </p>
            <textarea
              className="bug-text"
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, 2000))}
              rows={5}
              autoFocus
              placeholder="The note editor put the note a row above where I clicked…"
            />
            <p className="muted bug-ctx">
              Sent with this: page <strong>{ctx.route}</strong>, window <strong>{ctx.size}</strong>,{' '}
              <strong>{ctx.browser}</strong>. Nothing else.
            </p>
            {err && (
              <p className="bug-err" role="alert">
                Not sent yet. {err}
              </p>
            )}
            <div className="ask-do">
              <button className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              {/* ⚠️ NEVER `disabled` WHILE IT SENDS: a disabled button drops the focus to the page
                  behind. `send` already refuses a second press. */}
              <button
                className="btn"
                onClick={send}
                disabled={text.trim().length < 4}
                aria-disabled={sending}
              >
                {sending ? 'Sending…' : 'Send it'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
