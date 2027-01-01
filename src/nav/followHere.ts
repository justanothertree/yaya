import { sectionOf, type Section } from './places'

/** A press on a link, as much of it as followHere reads — React's MouseEvent and the DOM's fit. */
export type Press = Pick<
  MouseEvent,
  'button' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'defaultPrevented' | 'preventDefault'
>

/** the event a followed link, or a goHere, sends App, and an open Paint — see whenFollowed */
const FOLLOWED = 'yaya:followed'

/**
 * Following an in-site link the way the nav's own tabs go: the address bar, and App told.
 *
 * ⚠️ ON THE CANVAS THE ADDRESS BAR ONLY NAMES THE LAST SECTION SOMEBODY PRESSED. Paint and Games
 * are windows side by side, and nothing writes the hash back as somebody moves between them, so
 * a link into Games very often starts from a bar that already says Games — `#games` from the
 * nav, `#games?room=…` from a Snake challenge, `#games?play=minions` from this same link the
 * minion before. `active` does not change for any of those, and a closed Games window stayed
 * closed and an open one off the screen stayed off it. The paint note's "🐾 Minions" did nothing
 * visible from the second minion on, which is the "make another one" walk it was put there for.
 *
 * ⚠️ SO APP IS TOLD, NOT LEFT TO WORK IT OUT FROM A HASHCHANGE. It used to infer "asked for" from
 * a hashchange whose two URLs were the same, which is only ONE of those three cases — and a
 * hashchange is a fact about the address bar, while what App needs is the fact that somebody
 * pressed. whenFollowed hands it to goTo, which is what a press on a nav tab does: the same
 * navPing that pans the canvas to a window, or reopens a closed one.
 *
 * ⚠️ THE ADDRESS BAR FIRST, THEN APP. goTo changes `active`, and App answers a changed `active`
 * by rewriting the hash to it whenever the bar names another section — so App told first would
 * write a bare `#games` over the link's `?play=minions` and leave an extra step in Back. Set
 * first, the bar already names the section by the time App looks.
 *
 * ⚠️ AND A HASH THE BAR ALREADY HOLDS IS SENT AGAIN BY HAND. Setting the hash to itself is no
 * navigation, so the browser fires no hashchange — and the games room only hears which game to
 * open through one. So the link sends the hashchange the browser would have sent, from here to
 * here: the games room opens Minions, and the rest of the site re-reads a hash that has not
 * changed, which they all survive.
 *
 * ⚠️ A MODIFIED PRESS IS THE BROWSER'S, NEVER OURS. Ctrl/Cmd-click opens a new tab, Shift-click
 * a new window and Alt-click saves the link in some browsers, all as the click's default action —
 * so cancelling it to move this tab instead swallowed the gesture, and only when the bar already
 * named the place, which nobody can see. Another document is the browser's too.
 */
export function followHere(to: string, e: Press): void {
  if (e.defaultPrevented || e.button !== 0) return
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
  const here = window.location
  /* through URL, so `to` is compared in the address bar's own spelling — percent-encoded */
  const there = new URL(to, here.href)
  if (there.origin + there.pathname + there.search !== here.origin + here.pathname + here.search)
    return
  e.preventDefault()
  arrive(there)
}

/**
 * Going to a place on this page the way a followed link goes there, for a move nobody pressed a
 * link to make — Paint's way back from an errand is one (see pets/errand.ts).
 *
 * ⚠️ THE SAME ARRIVAL, NOT A HASH WRITE, because the bar is just as stale without a press: a
 * write of the hash the bar already holds is no navigation at all, and a write within the
 * section `active` names is one App never hears. Everything followHere's notes say about
 * arriving — the bar first, then App; a hash already there sent again by hand — is `arrive`,
 * and both doors go through it.
 */
export function goHere(hash: `#${string}`): void {
  arrive(new URL(hash, window.location.href))
}

/** the bar set, or its hashchange sent again when it already holds the place; then App told */
function arrive(there: URL): void {
  const here = window.location
  if (there.hash !== here.hash) here.hash = there.hash
  else
    window.dispatchEvent(
      new HashChangeEvent('hashchange', { oldURL: here.href, newURL: here.href }),
    )
  window.dispatchEvent(new CustomEvent<string>(FOLLOWED, { detail: there.hash }))
}

/**
 * Hear every link followHere follows and every goHere, as the section it names. App passes goTo, and
 * PaintRoom listens for an errand pressed while it is open: the bar already names it by then.
 *
 * ⚠️ THE SECTION IS READ HERE, THROUGH sectionOf, so an alias lands where a typed one would and
 * nothing but a section ever reaches goTo. Returns the way to stop listening.
 */
export function whenFollowed(go: (s: Section) => void): () => void {
  const on = (e: Event) => go(sectionOf((e as CustomEvent<string>).detail))
  window.addEventListener(FOLLOWED, on)
  return () => window.removeEventListener(FOLLOWED, on)
}
