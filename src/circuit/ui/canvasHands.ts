import { ownsKey } from '../../instrument/keyOwner'
import { isTypingTarget } from '../../nav/typing'
import { dialogIsOpen } from '../../ui/dialogContract'

/**
 * Which canvas window a key belongs to, for the rooms that share the canvas with the Instrument:
 * Paint, the Circuit and the profile editor.
 *
 * ⚠️ ONE RULE, AND IT IS THE INSTRUMENT'S (`ownsKey` in src/instrument/keyOwner.ts): the window last
 * pressed or focused in, and only when that was in no window, the one the key comes from. Each room
 * here had a rule of its own and asked the two the other way round. They agree until a press leaves
 * the focus behind, which drawing a note, dragging a title bar and panning the canvas all do, and
 * then one Ctrl+Z was answered twice or by nobody: a note drawn while Paint's brush button still had
 * the focus took back the note AND a stroke, and after a piano key and then Paint's title bar it
 * did nothing at all (Instrument, 24 Dec 2026).
 *
 * ⚠️ AND ONE THING THE INSTRUMENT DOES NOT REMEMBER: THE LAST WINDOW USED. A press on the bare canvas
 * or on Tile is a press in no window. Paint keeps its keys through it, because dragging the canvas
 * to look at another part of it is the commonest thing done there. The Circuit read it as its own,
 * so a song changed in the Instrument, then Tile, then Ctrl+Z took back the last thing logged in the
 * Circuit, which is a write to the database. Now all three ask which window was used last, so at
 * most one of them answers, whichever was opened first.
 *
 * ⚠️ AND THAT MEMORY COMES BEFORE A FOCUS LEFT BEHIND, except on the Instrument. A button pressed in
 * the Log, a note drawn, and the canvas dragged to look at it: no press since has moved the focus off
 * that button, so asking the focus next made Ctrl+Z take back a workout. The exception is there
 * because the Instrument asks the focus itself, and one key must not be answered twice.
 *
 * ⚠️ ITS OWN LISTENERS, NOT `watchHands`. That one belongs to the Instrument's room and starts from
 * nothing each time it is called, so Paint calling it as well would make the Instrument forget.
 * Nothing here reads or writes what the Instrument remembers.
 */

/** the Instrument's window, which is the one room here that asks keyOwner.ts for itself */
const INSTRUMENT = 'instrument'

/** the canvas window a node is in, by its id; null for a node in none */
const paneOf = (n: EventTarget | null): string | null =>
  n instanceof Element ? (n.closest('[data-czid]')?.getAttribute('data-czid') ?? null) : null

/** the window the last press or focus landed in; null when it landed in none */
let lastPane: string | null = null
/** the last WINDOW used, which a press on the bare canvas or on Tile leaves as it was */
let lastWindow: string | null = null
/** what had the focus when the browser itself was left for another program or tab */
let away: Element | null = null
let watching = 0
let stopListening = () => {}

/** where the hands are, for a key that comes from this window. After a press in no window that is
    the last one used, unless the Instrument is about to answer for having the focus */
const handsFor = (keyPane: string | null): string | null =>
  lastPane ?? (keyPane !== null && keyPane !== INSTRUMENT ? lastWindow : null)

/** the window a key belongs to, by the window it comes from; null while none has been used at all */
const windowFor = (keyPane: string | null) => handsFor(keyPane) ?? keyPane ?? lastWindow

/**
 * ⚠️ A CTRL+Z THAT NO ROOM ANSWERS IS STILL THE BROWSER'S. Chrome has one undo for the whole page and
 * gives it to the last field typed in, wherever that is and whatever has the focus: 55 typed in the
 * Log, a stroke drawn, Paint minimised, and Ctrl+Z made it 5, with nothing on the screen to say so
 * and the 5 saved. So a field in some other window than the one the key belongs to keeps what was
 * typed in it. The field that has the focus always answers for itself.
 */
function strayUndo(e: Event) {
  const field = e.target
  if (!/^history/.test((e as InputEvent).inputType ?? '')) return
  if (field === document.activeElement) return
  if (paneOf(field) !== windowFor(paneOf(document.activeElement))) e.preventDefault()
}

function listen(): () => void {
  const mark = (e: Event) => {
    /* coming back to the browser focuses again whatever was left: that is not the hands moving */
    const returned = e.type === 'focusin' && e.target === away
    away = null
    if (returned) return
    lastPane = paneOf(e.target)
    if (lastPane !== null) lastWindow = lastPane
  }
  const left = () => {
    away = document.activeElement
  }
  /* ⚠️ CAPTURE, because a window's resize handles stop their press from travelling, and because
     what was pressed can be gone from the page by the time the key follows it. The blur is not in
     the capture phase, which would hear every element's own */
  window.addEventListener('pointerdown', mark, true)
  window.addEventListener('focusin', mark, true)
  window.addEventListener('blur', left)
  window.addEventListener('beforeinput', strayUndo, true)
  return () => {
    window.removeEventListener('pointerdown', mark, true)
    window.removeEventListener('focusin', mark, true)
    window.removeEventListener('blur', left)
    window.removeEventListener('beforeinput', strayUndo, true)
  }
}

/**
 * Remember where the hands are for as long as a room on the canvas wants to know. Returns the way
 * to stop. One set of listeners however many rooms hold it, and only the last to let go forgets,
 * so closing Paint does not make the Circuit lose its place.
 */
export function watchCanvasHands(): () => void {
  if (watching++ === 0) stopListening = listen()
  let held = true
  return () => {
    if (!held) return
    held = false
    if (--watching > 0) return
    stopListening()
    lastPane = null
    lastWindow = null
    away = null
  }
}

/**
 * The window a key belongs to, null while no window has been used at all.
 *
 * `sure` is false when only the memory names it, or when the key comes from a control in some other
 * window. A room that is not sure leaves a key that has been answered already.
 */
export function windowOfKey(e: KeyboardEvent): { pane: string | null; sure: boolean } {
  const keyPane = paneOf(e.target)
  const pane = windowFor(keyPane)
  return { pane, sure: pane !== null && pane === (keyPane ?? lastPane) }
}

/** the same question keyOwner.ts asks of the Instrument's window, its panels included. No options
    to checkVisibility: see CLAUDE.md §2. A browser too old to have it counts as seeing the window */
export const onScreen = (pane: string) =>
  [...document.querySelectorAll('[data-czid]')].some(
    (el) => el.getAttribute('data-czid') === pane && el.checkVisibility?.() !== false,
  )

/**
 * Is this key the room's to act on? For a room that is one window: Paint, and the profile editor.
 * `pane` is that window, from InCanvasWindow, and null as a page of its own, where nothing is asked.
 *
 * ⚠️ A KEY THAT IS NOT OURS IS LEFT EXACTLY AS PRESSED, with no preventDefault, because a room that
 * is not sure reads that as "already answered" and stands down.
 *
 * ⚠️ NOR IS ANY KEY THE ROOM'S WHILE A DIALOG COVERS IT, page or window. A dialog keeps the keys
 * pressed in it, and a press on its words leaves the focus on nothing: Ctrl+Z then took back a stroke
 * behind the bug report.
 */
export function keyIsFor(e: KeyboardEvent, pane: string | null): boolean {
  if (dialogIsOpen()) return false
  if (pane === null) return true
  const t = e.target as HTMLElement | null
  const keyPane = paneOf(t)
  /* a field next door keeps what is typed in it, and a control next door that has used the key keeps
     that, whichever window was pressed last: the Try field takes plain letters */
  if (keyPane !== null && keyPane !== pane && (e.defaultPrevented || isTypingTarget(t)))
    return false
  const shown = onScreen(pane)
  if (ownsKey({ pane, shown, lastPane: handsFor(keyPane), keyPane })) return true
  /* after a press on the bare canvas, with nothing focused, the keys stay with the last window used.
     Only the page body is nowhere: Tile, or a link in the nav, still holding the focus is somewhere */
  const nowhere = !t || t === document.body || t === document.documentElement
  return shown && nowhere && lastPane === null && lastWindow === pane && !e.defaultPrevented
}
