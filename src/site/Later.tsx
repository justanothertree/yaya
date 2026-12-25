import { useDeferredValue, type ReactNode } from 'react'

/**
 * What is under the first screen, drawn a moment after it.
 *
 * ⚠️ WHY THE PAGE IS DRAWN IN TWO GOES. A browser shows nothing until it has styled and laid out
 * everything it was handed, and this page is long: everything here to play with, each with its
 * write-up. Handed over whole, a phone worked out where the last of it belonged before it showed
 * the heading. So the top is drawn and shown, and the rest follows while that is being read.
 * docs/2026-12-22-landing-front-door.md has what it was worth on a slow phone.
 *
 * ⚠️ IT WAITS FOR NOTHING. Not a scroll, not an idle moment, not a timer: React starts on the rest
 * as soon as the top is up, in slices a press can come between. So somebody who never scrolls has
 * the whole page, and so does a printer.
 *
 * ⚠️ WHAT THE TOP POINTS AT DOES NOT BELONG IN HERE. "See my work" goes to a heading by its id,
 * and a heading that is not on the page yet is a button that does nothing.
 */
export function Later({
  children,
  meanwhile = null,
}: {
  children: ReactNode
  /** what stands in its place until then */
  meanwhile?: ReactNode
}) {
  /* the first answer is "not yet", and React comes straight back for the second */
  return useDeferredValue(true, false) ? children : meanwhile
}
