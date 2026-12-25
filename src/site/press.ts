/**
 * Is this press the toy's, or the browser's?
 *
 * ⚠️ THE RIGHT BUTTON OPENS THE BROWSER'S MENU, AND ON A MAC SO DOES Ctrl WITH THE LEFT ONE. There
 * and on Linux the menu opens on the way down, and the page is not told when the button comes up.
 * So a toy that answers such a press is left holding it: one of the hero's keys stayed lit and was
 * silent the next time it was pressed, and the scratch pad went on drawing behind a mouse with
 * nothing held down. (Found in review, 25 Dec 2026, by sending Chrome a press and keeping the
 * release back. There was no Mac here to try it on.) Until then the bubbles were the only toy that
 * asked, and they asked about the button and not about Ctrl.
 *
 * A finger, the tip of a pen and a mouse's main button are all button 0.
 */
export const isOurs = (e: { button: number; ctrlKey: boolean }): boolean =>
  e.button === 0 && !e.ctrlKey

/**
 * Was this click made by name, with no finger, no mouse and no pen behind it?
 *
 * A screen reader or voice control presses a button by asking the browser to. Chrome passes that on
 * as a mouse would send it, pointer and all, and a toy that listens for a pointer hears it. Firefox
 * passes on a click with no pointer behind it, so the same toy hears nothing (both asked through
 * their own accessibility services, 25 Dec 2026; there was no Mac here to ask Safari on).
 *
 * The click says what kind of pointer made it, and for these it is none. An older browser's click
 * does not say, and there the presses it is made of are counted: a click that nobody pressed has 0.
 */
export const isByName = (e: { detail: number; nativeEvent: Event }): boolean => {
  const by = (e.nativeEvent as Partial<PointerEvent>).pointerType
  return by === undefined ? e.detail === 0 : by === ''
}
