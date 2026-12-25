/**
 * Whether the address on screen is a link somebody has just followed, or a place they came back to.
 *
 * ⚠️ THE ADDRESS ALONE CANNOT SAY, BECAUSE THE LAB WRITES IN IT. A plain `#lab` becomes
 * `#lab?demo=<toy>` as it opens, so that a call can tell which toy you are on; reloaded, it reads
 * exactly like a link that named one. And Back fires the same hashchange a pressed link does. On a
 * phone, where a link brings its toy to the top of the screen, both threw the page two screens down
 * past the place it had just been put back to (measured 24 Dec, 360×800).
 *
 * So the Lab leaves a mark in each history entry it is shown in. A link that is followed makes a
 * new entry, which has none; Back, Forward and a reload return to an entry that has one. Every
 * other rewrite of the Lab's address passes `history.state` along, so the mark stays put.
 *
 * ⚠️ ONE RULE, NO EXCEPTION FOR RELOADING A LINK. There was one, so that a reloaded link went to its
 * toy again, and it needed the mark to say how the entry was opened and in which page load. Both
 * went out of date: after any reload, Back to an older link read as a reload of it, and an entry
 * opened by a link went on being one after another toy was picked. A reload is left to the browser,
 * as it always was.
 */
import { hashParam } from './links'

const seen = () => !!(history.state as { lab?: unknown } | null)?.lab

/** the toy a link just followed names, or null: it names none, or you have been here before */
export const askedFor = (): string | null => (seen() ? null : hashParam('demo'))

/** Mark this entry as one the Lab has been shown in */
export function shown() {
  if (seen() || !/^#lab(\?|$)/.test(location.hash)) return
  history.replaceState({ ...(history.state as object | null), lab: true }, '')
}
