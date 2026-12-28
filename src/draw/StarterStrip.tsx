import { useEffect, useRef, useState, type RefObject, type SyntheticEvent } from 'react'
import { ArtThumb } from './ArtThumb'
import { STARTERS, rememberStrip, stripOpen, type Starter } from './starters'
import './StarterStrip.css'

/**
 * This browser's storage, or nothing where it is blocked.
 *
 * ⚠️ READING THE PROPERTY CAN THROW, not only using it: with storage blocked for the site,
 * `window.localStorage` itself raises. stripOpen and rememberStrip take it from there.
 */
const here = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** two presses on the strip are two presses on the strip, never the board's "go fullscreen" */
const stop = (e: SyntheticEvent) => e.stopPropagation()

/** how long the paper is covered after a press here — about a double-click's second press */
const SHIELD_MS = 500

/**
 * "Start from a doodle": six starters over the bottom of Paint's empty page.
 *
 * Wiring only. What a starter IS, what it puts on the page and what the room says about it are
 * all in starters.ts, where a test can ask; the room decides when the page is empty (`show`) and
 * what a pick does (`onPick`).
 *
 * ⚠️ IT IS INSIDE THE BOARD AND OUT OF THE LAYOUT — see StarterStrip.css for why that is the
 * only placement a phone survives.
 *
 * ⚠️ IT GETS OUT OF THE WAY OF A STROKE. The panel covers the bottom of the paper, and somebody
 * who starts a line higher up and drags down would be drawing under it. So it goes the moment a
 * press lands on the paper, and comes back only if that press left nothing behind (a right-drag
 * to pan, a colour taken with the dropper). The first real stroke makes the page not empty and
 * the room stops showing it at all.
 *
 * @param board the paper's own box, which the room already holds a ref to
 * @param steps the one line under the doodles — the room knows who is looking
 */
export function StarterStrip({
  show,
  board,
  steps,
  onPick,
}: {
  show: boolean
  board: RefObject<HTMLDivElement | null>
  steps: string
  onPick: (s: Starter) => void
}) {
  /* ⚠️ READ ONCE, WRITTEN ONLY BY A PRESS. Never on mount: a key written for everybody who
     merely opened the room would make "has hidden the starters" true of people who never saw
     them. */
  const [open, setOpen] = useState(() => stripOpen(here()))
  const [pressed, setPressed] = useState(false)
  const [shield, setShield] = useState(false)
  const timer = useRef(0)
  /* read by a listener that is installed once */
  const shown = useRef(show)
  shown.current = show

  useEffect(() => {
    const el = board.current
    if (!el) return
    /**
     * ⚠️ THE PAPER, AND ONLY THE PAPER. Every doodle's picture on its button is a canvas too, and
     * it is inside the board — so "a press on a canvas" took the panel away under the finger
     * that was pressing a starter, between the press and the release, and the click never
     * arrived. The paper is the canvas that is the board's own child.
     *
     * ⚠️ CAPTURE, so this is heard before the room's own handler starts the stroke, and whatever
     * that handler does with the event afterwards.
     */
    const down = (e: PointerEvent) => {
      const t = e.target
      if (shown.current && t instanceof HTMLCanvasElement && t.parentElement === el)
        setPressed(true)
    }
    /* on the window, because a captured pointer is released wherever it happens to be */
    const up = () => setPressed(false)
    el.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [board])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  /**
   * Cover the paper for a moment — see `.paint-starters-shield`.
   *
   * ⚠️ AFTER EVERY PRESS HERE, NOT ONLY A PICK. Hide and Starters each remove the button that was
   * pressed as well, and the second press of a double-click on either would land on the paper:
   * a dot on the page, and then the board's double-click, which is fullscreen.
   */
  const guard = () => {
    window.clearTimeout(timer.current)
    setShield(true)
    timer.current = window.setTimeout(() => setShield(false), SHIELD_MS)
  }

  /* ⚠️ THE KEYBOARD GOES WITH THE BUTTON. Hide and Starters replace each other, so the one that
     was pressed is gone by the next render; without this the focus falls back to the top of the
     page and the next Tab starts the whole site again. Only after a press — never on arrival. */
  const opener = useRef<HTMLButtonElement>(null)
  const hider = useRef<HTMLButtonElement>(null)
  const toggled = useRef(false)
  useEffect(() => {
    if (!toggled.current) return
    toggled.current = false
    ;(open ? hider : opener).current?.focus()
  }, [open])

  const toggle = (next: boolean) => {
    guard()
    toggled.current = true
    setOpen(next)
    rememberStrip(here(), next)
  }

  /**
   * ⚠️ AND A PICK TAKES ALL SIX WITH IT, so it owes the keyboard the same. The first version moved
   * the focus for Hide and Starters and not here, and a doodle picked with Enter left it on nothing.
   *
   * ⚠️ TO THE PAPER, WHICH IS WHERE THE DOODLE WENT AND WHERE THE STRIP COMES BACK. One Undo and
   * one Tab from there is the six again, so they can be looked through without a mouse. Not to the
   * guide a minion opens: Undo closes that again and the focus would go with it. And not to a
   * button: Enter repeats while it is held, so the press that picked the doodle would press that
   * as well.
   *
   * ⚠️ THE TABINDEX IS BORROWED. Left on the board, every later press on the paper would take the
   * focus off whatever has it. preventScroll, because the paper is already being looked at.
   *
   * ⚠️ ONLY WHEN THE FOCUS WENT WITH THE DOODLE. Some browsers do not focus a button that is
   * clicked, and whatever has the keyboard then has lost nothing.
   */
  const picked = useRef(false)
  useEffect(() => {
    if (show || !picked.current) return
    picked.current = false
    const paper = board.current
    if (!paper) return
    paper.tabIndex = -1
    paper.addEventListener('blur', () => paper.removeAttribute('tabindex'), { once: true })
    paper.focus({ preventScroll: true })
  }, [show, board])

  const pick = (s: Starter, button: HTMLButtonElement) => {
    /* ⚠️ the panel opens where the Starters button was, so on a phone the second tap of a double
       tap on it lands on the first doodle; the shield below covers the paper and not the panel */
    if (shield) return
    guard()
    picked.current = document.activeElement === button
    onPick(s)
  }

  const visible = show && !pressed
  return (
    <>
      {shield && <div className="paint-starters-shield" onDoubleClick={stop} aria-hidden />}
      {visible && !open && (
        <button
          ref={opener}
          type="button"
          className="btn btn-ghost paint-starters-open"
          /* an opener, so expanded rather than pressed — and it is only here while shut */
          aria-expanded={false}
          onClick={() => toggle(true)}
          onDoubleClick={stop}
        >
          Starters
        </button>
      )}
      {visible && open && (
        /* the paper, as something the panel's stylesheet can ask the size of */
        <div className="paint-starters-over">
          <div className="paint-starters" role="group" aria-label="Starters" onDoubleClick={stop}>
            <div className="paint-starters-head">
              <strong>Start from a doodle</strong>
              <button
                ref={hider}
                type="button"
                className="btn btn-ghost paint-starters-hide"
                onClick={() => toggle(false)}
              >
                Hide
              </button>
            </div>
            <div className="paint-starters-row">
              {STARTERS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="btn btn-ghost paint-starter"
                  onClick={(e) => pick(s, e.currentTarget)}
                >
                  {/* the picture is hidden from a screen reader by ArtThumb; the words are the name */}
                  <ArtThumb art={s.art} w={36} h={36} />
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
            <span className="muted paint-starters-steps">{steps}</span>
          </div>
        </div>
      )}
    </>
  )
}
