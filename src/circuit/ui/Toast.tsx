import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { subscribeToast } from '../toast'

/**
 * ⚠️ ONE TOAST ON THE PAGE, HOWEVER MANY ROOMS MOUNT ONE.
 *
 * Circuit, Ratings, Chronicle, the Instrument and Account each render <Toast/>, and every one of
 * them hears every message on the bus. That was fine while only one room was mounted at a time.
 * But with the canvas open on a desktop, App keeps Circuit mounted on every page. So two live
 * regions received each message and a screen reader said it twice, and inside a transformed
 * canvas window the second pill was drawn somewhere else again.
 *
 * So the hosts take turns: the earliest one still mounted shows the toast, and the rest draw
 * nothing. It is portalled to <body> so that whichever room it belongs to, it sits at the
 * bottom of the screen, never inside a canvas window's transform.
 */
const hosts: symbol[] = []
const listeners = new Set<() => void>()
const subscribeHosts = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const changed = () => listeners.forEach((fn) => fn())

export function Toast() {
  const [me] = useState(() => Symbol('toast host'))
  useEffect(() => {
    hosts.push(me)
    changed()
    return () => {
      hosts.splice(hosts.indexOf(me), 1)
      changed()
    }
  }, [me])
  const leading = useSyncExternalStore(
    subscribeHosts,
    () => hosts[0] === me,
    () => false,
  )
  return leading ? createPortal(<ToastRegion />, document.body) : null
}

function ToastRegion() {
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const unsub = subscribeToast((m) => {
      clearTimeout(timer)
      setMsg(m)
      timer = setTimeout(() => setMsg(null), 2200)
    })
    return () => {
      unsub()
      clearTimeout(timer)
    }
  }, [])

  /**
   * ⚠️ The live region is ALWAYS mounted; only its contents change.
   *
   * This used to `return null` with no message, so the whole element appeared and disappeared.
   * Two problems: nothing carried aria-live at all, so "Logged", "Undone" and the rest were
   * never announced — a screen-reader user got no confirmation their action had worked — and
   * adding aria-live to an element that mounts at the same moment as its text is unreliable,
   * because assistive tech watches an EXISTING region for changes. A region that arrives
   * already-populated is often missed entirely.
   *
   * So the positioning wrapper stays in the DOM permanently and carries the announcement, and
   * the visible pill is what comes and goes inside it. `role="status"` implies polite +
   * atomic, which is right here: these are confirmations, not warnings, and should never
   * interrupt what is being read.
   *
   * ⚠️ AND IT SPANS THE SCREEN WITH AN INSET RATHER THAN CENTRING ON `left: 50%`. The pill was
   * `white-space: nowrap` inside a wrapper translated by half its own width, so a long message
   * was as wide as its whole line and both ends fell off a phone: "Not saved — the database
   * refused it…" lost "Not saved" at 320px, and a backup's "Added 1 — 1 songs, 0 drawings…" lost
   * both its count and its end at 375. A fixed element cannot be scrolled to. Now a short
   * message is still a one-line pill, and a long one wraps inside the screen.
   */
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: '2.5rem',
        left: '1rem',
        right: '1rem',
        display: 'flex',
        justifyContent: 'center',
        zIndex: 2000,
        pointerEvents: 'none',
      }}
    >
      {msg && (
        <div
          className="toast-pill"
          style={{
            background: 'var(--accent, #7c6af7)',
            color: 'var(--btn-text)',
            padding: '0.45rem 1.25rem',
            borderRadius: 24,
            fontWeight: 600,
            fontSize: '0.88rem',
            boxShadow: '0 4px 20px rgba(0,0,0,0.35)',
            maxWidth: '100%',
            overflowWrap: 'anywhere',
            textAlign: 'center',
            letterSpacing: '0.01em',
          }}
        >
          {msg}
        </div>
      )}
    </div>
  )
}
