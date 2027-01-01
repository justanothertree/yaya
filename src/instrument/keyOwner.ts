/**
 * Whether an undo key is the Instrument's to answer.
 *
 * ⚠️ ON THE CANVAS THE INSTRUMENT IS ONE WINDOW AMONG SEVERAL, and its listeners sit on `window`,
 * so they hear a Ctrl+Z meant for whichever room is beside it. Until 24 Dec 2026 they took every
 * one: undoing a stroke in Paint also took back the last change to the song, and in a profile
 * editor, which stands aside for a key somebody else has prevented, Ctrl+Z did nothing there at
 * all and undid the song instead. The Circuit stopped doing this first and then Paint (42e in
 * OPEN-DECISIONS), and this asks the same thing: which window are the hands in?
 *
 *   · the one last pressed or focused in;
 *   · and if that was in no window (the empty canvas, the site's header), the one the focus is
 *     still in, or none.
 *
 * ⚠️ THE PRESS COMES BEFORE THE FOCUS, because a press does not always take the focus with it.
 * Drawing a note in the note editor, dragging a window by its title bar and panning the canvas all
 * leave it where it was. Asking the focused element first gave Ctrl+Z to Paint straight after a
 * note was drawn, because Paint's brush button still had the focus (measured 24 Dec 2026).
 *
 * ⚠️ A KEY THAT IS NOT OURS IS LEFT EXACTLY AS PRESSED, never prevented, or the room it belongs to
 * may stand aside for it. And one that IS ours is taken even if another room has prevented it: that
 * room asked the focus first and the last press second (Paint, the profile editor, the Circuit),
 * and standing aside for it would leave our own change where it was. So
 * `defaultPrevented` is not read here, and nothing depends on which room was opened first.
 *
 * ⚠️ OFF THE CANVAS NOTHING IS ASKED. The room is the page, there is nobody to take a key from,
 * and Ctrl+Z answers from anywhere on it as it always has.
 *
 * It knows nothing about the Instrument, so another room can ask it the same thing.
 */
export type KeyAsk = {
  /** the canvas window the asking room is in; null on the page */
  pane: string | null
  /** something of that window's is on screen: the window, or a sheet or panel opened from it */
  shown: boolean
  /** the window the last press or focus landed in; null when it landed in none */
  lastPane: string | null
  /** the window the focus is in, which is where the key came from */
  keyPane: string | null
}

export function ownsKey({ pane, shown, lastPane, keyPane }: KeyAsk): boolean {
  if (pane === null) return true
  /* a minimised window was the last one pressed in, on its own minimise button */
  if (!shown) return false
  return (lastPane ?? keyPane) === pane
}

/** the canvas window a node is in, by its id; null for a node in none */
const paneOf = (n: EventTarget | null): string | null =>
  n instanceof Element ? (n.closest('[data-czid]')?.getAttribute('data-czid') ?? null) : null

let lastPane: string | null = null
/** what had the focus when the browser itself was left for another program or tab */
let away: Element | null = null
/** how many rooms are watching, and the way to stop the one set of listeners they share */
let watching = 0
let stopListening = () => {}

/**
 * Remember which window the hands last landed in. Returns the way to stop.
 *
 * ⚠️ READ AT THE PRESS, NOT AT THE KEY. What was pressed can be gone by the time a key follows it
 * (a note right-clicked away in the note editor), and a node off the page is in no window.
 *
 * ⚠️ COMING BACK TO THE BROWSER IS NOT THE HANDS MOVING. The browser focuses again whatever had the
 * focus when it was left, so a note drawn with Paint's brush button still focused, then a look at
 * another program, gave Ctrl+Z to Paint on the way back. That one focusin is not read. A return
 * made with a click still counts, because the press comes after it.
 *
 * ⚠️ ONE SET OF LISTENERS, HOWEVER MANY ROOMS ASK. Each holds it for as long as it is mounted: the
 * first starts them, the last to go stops them and forgets, and nobody in between touches what is
 * remembered. It was one caller's until 28 Dec 2026, so a second Instrument would have wiped what
 * the first had seen. The note editor reads it and never starts it.
 */
export function watchHands(): () => void {
  if (watching++ === 0) stopListening = listen()
  let held = true
  return () => {
    /* a second call from the same room must not let go of another's */
    if (!held) return
    held = false
    if (--watching > 0) return
    stopListening()
    lastPane = null
    away = null
  }
}

function listen(): () => void {
  const mark = (e: Event) => {
    const returned = e.type === 'focusin' && e.target === away
    away = null
    if (!returned) lastPane = paneOf(e.target)
  }
  /* not in the capture phase, which would hear every element's own blur as well */
  const left = () => {
    away = document.activeElement
  }
  window.addEventListener('pointerdown', mark, true)
  window.addEventListener('focusin', mark, true)
  window.addEventListener('blur', left)
  return () => {
    window.removeEventListener('pointerdown', mark, true)
    window.removeEventListener('focusin', mark, true)
    window.removeEventListener('blur', left)
  }
}

/**
 * The hands were last in some OTHER window on the canvas. For a panel closing on an Escape pressed
 * over there, which must not take the focus, and the next undo with it, back to this one.
 */
export const handsAreElsewhere = (pane: string | null) =>
  pane !== null && lastPane !== null && lastPane !== pane

/**
 * Something matching `selector` is in this very window, or on the page and in none for null. A room
 * asking the whole document whether its own editor is open hears another window's.
 */
export const inPane = (pane: string | null, selector: string) =>
  [...document.querySelectorAll(selector)].some((el) => paneOf(el) === pane)

/** anything carrying the window's id counts, so a side panel left open over a minimised window
    still has its keys. No options to checkVisibility: see CLAUDE.md §2. A browser too old to have
    it (Safari before 17.4) counts as seeing the window, which is only wrong for a minimised one */
const onScreen = (pane: string) =>
  [...document.querySelectorAll('[data-czid]')].some(
    (el) => el.getAttribute('data-czid') === pane && el.checkVisibility?.() !== false,
  )

/** the question, asked of a real key. `pane` is the room's own window, from InCanvasWindow */
export function handsAreOn(e: KeyboardEvent, pane: string | null): boolean {
  return ownsKey({
    pane,
    shown: pane !== null && onScreen(pane),
    lastPane,
    keyPane: paneOf(e.target),
  })
}
