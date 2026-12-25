import { useCallback, useEffect, useState, type RefObject } from 'react'

/**
 * Where the keyboard goes when a press takes away the button that was pressed.
 *
 * ⚠️ MOST PRESSES IN A BRANCH'S PANEL DO: they grey the button while they save, or put a question
 * where it was. A browser then puts the keyboard on the page itself, and a person on a keyboard or
 * a screen reader starts again from the top. `land('see')` names the place it goes instead, which
 * an element inside `root` marks with `data-land="see"`; `fallback` is the one used when that has
 * gone too.
 *
 * ⚠️ AROUND THE PANEL IS NOT ELSEWHERE. Safari does not focus a button that is clicked: the focus
 * goes to the nearest thing around it that takes one, which here is the page's <main>. Asked only
 * whether it was the body, that read as somebody who had moved on (WebKit, 24 Dec 2026). Somebody
 * who really has, to another part of the page, is left where they are.
 *
 * `always` moves it even from somewhere else inside `root`: the list of what is filed here, whose
 * rows move under the keyboard. Without it, only a keyboard that is nowhere is moved, so a name
 * saved with Enter leaves the cursor in the name.
 */
export function useLand(
  root: RefObject<HTMLElement | null>,
  fallback: string,
  always = false,
): (at: string) => void {
  const [land, setLand] = useState<{ at: string } | null>(null)
  useEffect(() => {
    const el = root.current
    if (!land || !el) return
    const on = document.activeElement
    if (on && !on.contains(el) && !(el.contains(on) && (always || on.matches(':disabled')))) return
    const spots = [...el.querySelectorAll<HTMLElement>('[data-land]')]
    const at = (name: string) => spots.find((s) => s.dataset.land === name)
    ;(at(land.at) ?? at(fallback))?.focus()
  }, [land, root, fallback, always])
  return useCallback((at: string) => setLand({ at }), [])
}
