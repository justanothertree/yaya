/**
 * Scroll an element to the top of the screen and keep it there while the page around it is still
 * arriving, until somebody takes the scroll over themselves.
 *
 * ⚠️ ONE SCROLL IS NOT ENOUGH, BECAUSE THE PAGE IS NOT FINISHED WHEN IT IS ASKED. Measured on a
 * 360×800 phone opening `#lab?demo=sand` (24 Dec): the toy's line was 2,299 px down and the
 * scroll stopped at 2,190, the bottom of a page whose toy had not been drawn yet, leaving the line
 * 61 px lower than asked. A pick moves the page as well, once a filter hides the other kinds (PR
 * 605): the toy you were on leaves the picker when it is no longer the one on screen, and the line
 * rises by a row after the scroll has already been measured. So the element is put back each time the page changes size,
 * for a moment, and never once a finger, a wheel or a key has moved anything: a correction that
 * lands after somebody has started scrolling is the page fighting them.
 *
 * A link is brought at once ('auto'). The smooth scroll, and what is said of a pick below, are for a
 * toy picked from the buttons on a phone, which the Lab does not bring yet (OPEN-DECISIONS 85g).
 */

/** how long the page is watched after a bring: past the toy's own first draw on a slow phone */
export const SETTLE_MS = 2000

const TAKEN = ['touchstart', 'wheel', 'keydown', 'pointerdown'] as const

/** how far below its place an element still is while the room it is in slides up (index.css, .reveal) */
function rising(el: Element): number {
  const room = el.closest('.reveal')
  const moved = room ? getComputedStyle(room).transform : ''
  return moved && moved !== 'none' ? new DOMMatrixReadOnly(moved).m42 : 0
}

/**
 * Bring `el` to the top (the scroller's scroll-padding decides where the top is) and keep it
 * there while `watch` changes size, for `ms`. Returns a stop, which is safe to call twice and says
 * whether it was still being kept there. A function is asked again each time: which row of a toy goes
 * first can change as the toy arrives (topRow.ts).
 */
export function bring(
  el: Element | (() => Element),
  behavior: ScrollBehavior,
  watch: Element,
  ms = SETTLE_MS,
): () => boolean {
  const to = () => {
    const it = typeof el === 'function' ? el() : el
    it.scrollIntoView({ block: 'start', behavior })
    /* ⚠️ TO WHERE IT WILL BE, NOT WHERE IT IS. A room comes in from 10 px below its place, and that is
       not a change of size, so nothing corrected it: a link from another room came to rest with the
       toy's first line cut through by the top bar (25 Dec 2026, with motion on, which is why the
       checks made with it off had it exact). Not in a smooth scroll, which this would end: that is
       for a press on a page that has long since arrived. */
    const by = behavior === 'smooth' ? 0 : rising(it)
    if (by) window.scrollBy({ top: -by, behavior: 'instant' })
  }
  to()
  let done = false
  const stop = () => {
    if (done) return false
    done = true
    clearTimeout(timer)
    ro?.disconnect()
    for (const t of TAKEN) window.removeEventListener(t, taken, true)
    return true
  }
  /* ⚠️ A SMOOTH SCROLL OUTLIVES THE WATCHING. Letting go of the corrections left the scroll itself
     running, so a Tab pressed 50 ms into it put the focus on a button that the page then carried
     off the top of the screen. It is ended where it has got to. A key held down is not a new
     press: the Enter that chose the toy, held a moment long, would stop its own scroll halfway. */
  const taken = (e: Event) => {
    if ((e as KeyboardEvent).repeat) return
    stop()
    if (behavior === 'smooth') window.scrollTo({ top: window.scrollY, behavior: 'instant' })
  }
  /* ⚠️ THE FIRST CALLBACK COUNTS TOO, though nothing has changed size since the observe. A pick
     scrolls from its own press, before React has drawn what the press changed, so by the time the
     observer first answers the picker may already be a row shorter: skipped as "only the
     observe", that was the one correction a pick needed. Where nothing moved it asks for the
     same place again, which goes nowhere. */
  const ro =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => void (done || to()))
  ro?.observe(watch)
  for (const t of TAKEN) window.addEventListener(t, taken, { capture: true, passive: true })
  const timer = setTimeout(stop, ms)
  return stop
}
