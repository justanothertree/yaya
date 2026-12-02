/**
 * Following an in-site link to the place the address bar ALREADY names.
 *
 * ⚠️ THE BROWSER DOES NOTHING, AND THAT IS THE SPEC: hashchange fires only when the fragment
 * changes, so a link to `#games?play=minions` from a page already there is a click that goes
 * nowhere. Outside the canvas that cannot happen — the page you are on IS the hash. On the canvas
 * it is the normal case: Paint and Games are windows side by side, nothing writes the hash back as
 * somebody moves between them, and the paint note's "🐾 Minions" was dead from the second minion
 * on, in exactly the "make another one" walk it was put there for.
 *
 * ⚠️ SO THE LINK ASKS AGAIN, with the hashchange the browser would have sent, from here to here.
 * Every listener on the site hears it as it would hear a real move — the games room opens
 * Minions, the rest re-read a hash that has not changed, presence says where you are again and
 * the bell re-reads — and App reads "from here to here" as a navigation REQUESTED rather than a
 * destination changed (see askedAgain), which is what its navPing is for: the same press that
 * pans a canvas back to the window of a nav tab you are already on.
 *
 * ⚠️ ONLY WHEN THE HASH IS ALREADY THERE. Anywhere else the browser's own navigation sends the
 * event, and sending a second one would be every listener on the site running twice.
 */
export function followHere(to: string, e: { preventDefault(): void }): void {
  const here = window.location
  /* through URL, so `to` is compared in the address bar's own spelling — percent-encoded */
  if (new URL(to, here.href).hash !== here.hash) return
  e.preventDefault()
  window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL: here.href, newURL: here.href }))
}

/**
 * A hashchange that followHere sent — from a page to itself, which the browser never sends.
 *
 * ⚠️ THE TELL IS THE EVENT'S OWN TWO URLS, rather than a flag somewhere, so nothing has to be
 * reset and nothing can go stale between the press and the listener.
 */
export const askedAgain = (e: HashChangeEvent) => !!e.oldURL && e.oldURL === e.newURL
