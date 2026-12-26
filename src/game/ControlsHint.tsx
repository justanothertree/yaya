/**
 * The chip over the board that says the game has the keyboard.
 *
 * ⚠️ THE WORDS ARE ONLY THERE WHILE THAT IS TRUE. The chip used to hold its text all the time
 * and only fade in and out, so anything that reads the page rather than looks at it was told
 * "Game controls active" about a board nobody had focused (measured 24 Dec 2026: the text was
 * in the page with `data-captured` absent). And a live region whose text never changes never
 * announces. Now the region stays mounted and empty, and the words arrive when the board takes
 * the keys and go when it lets them go, so a screen reader hears it once each time.
 *
 * `show` is the two-second look for a mouse or keyboard user. It cannot outlast `captured`, or
 * an empty chip would be drawn.
 */
export function ControlsHint({ captured, show }: { captured: boolean; show: boolean }) {
  return (
    <div className="snake-hint" aria-live="polite" data-show={(captured && show) || undefined}>
      {captured ? 'Game controls active — Esc to release' : null}
    </div>
  )
}
