import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { goHere } from './followHere'
import {
  isBareHash,
  landingOf,
  sectionOf,
  signInEnds,
  signInFrom,
  type Section,
  type Viewer,
} from './places'

/**
 * Keeps a visit's landing honest: the one move the room on screen may make without anybody
 * asking, which is to be put right once it is known who is looking. Returns `land`, for the one
 * other time a room is chosen for somebody rather than by them — straight after signing in.
 *
 * App owns `active` and starts it at `landingOf(location.hash, viewer)`; this is handed that
 * state on the same first render and treats whatever it started at as the landing.
 *
 * ⚠️ THE STATE STAYS IN App, AND THAT IS FOR THE LINTER'S SAKE AS MUCH AS ANYTHING. A setter that
 * comes out of a custom hook is not one exhaustive-deps can see is stable, so every effect in App
 * that calls `setActive` would have been flagged for leaving it out.
 *
 * ⚠️ A LANDING CAN BE WRONG, WHICH IS WHY THIS EXISTS. App boots from the session stored in this
 * browser (peekPersistedUserId), synchronously, so a returning member's very first paint is
 * already a member's: Feed, with no portfolio before it. But that is a guess until the server
 * answers. The stored token can be dead, the account can turn out to be suspended, and a sign-in
 * link arrives looking like a visitor, its session still in the address bar until supabase-js
 * takes it out and leaves the address bare. Each changes what a bare address means for this
 * person after the room has already been chosen.
 *
 * ⚠️ SO IT IS PUT RIGHT ONLY WHILE IT IS STILL THE LANDING: the room it chose is on screen, nobody
 * has gone anywhere since, and the address is bare or is what the landing itself wrote. The first
 * time the room changes for any other reason the landing is spent, and the address belongs to the
 * person. A typed `#home` is never a landing's to change, and a visitor reading the portfolio —
 * whose address App has already written `#home` into — is not moved by a sign-in in another tab.
 * The same rule means signing out while still on the Feed you landed on goes to the portfolio,
 * which is where a bare address takes a visitor; a Feed you went to yourself stays put.
 *
 * ⚠️ A LANDING REPLACES THE ADDRESS and never adds to history. App writes every other room with
 * `location.hash =`, which pushes, and that is right for a step somebody took. A landing is not a
 * step: pushed, the address somebody opened would sit one Back behind the Feed it turned into.
 *
 * ⚠️ AND SIGNING IN FROM A PARK OR SCRAP LINK GOES BACK TO THE LINK, not to a landing at all
 * (OPEN-DECISIONS §98). It rides in the sign-in page's own address, put there below as somebody
 * arrives on that page and read back by `land`. places.ts says which links and why there.
 */
export function useLanding(
  viewer: Viewer,
  active: Section,
  setActive: Dispatch<SetStateAction<Section>>,
): () => void {
  const [first] = useState(() => ({
    to: active,
    /* only a who-you-are answer needs writing; anything else is the room the hash names, and
       App's own sync leaves that address exactly as it always has */
    writes: active !== sectionOf(window.location.hash),
  }))
  /** the room the landing put on screen and the address it wrote, until somebody goes elsewhere */
  const landing = useRef<{ to: Section; wrote: string | null } | null>({
    to: first.to,
    wrote: null,
  })

  const put = useCallback(
    (to: Section) => {
      const at = '#' + to
      landing.current = { to, wrote: at }
      if (window.location.hash !== at) window.history.replaceState(window.history.state, '', at)
      setActive(to)
    },
    [setActive],
  )

  /* ⚠️ called above App's hash sync, so its effects run first: the address already names the
     landing when the sync looks, and it has nothing to push.
     ⚠️ AND ONLY WHILE THE ADDRESS IS STILL BARE, because "runs once" is not a promise an effect
     makes. React runs it again with App's state kept: StrictMode's second pass, and in dev every
     Fast Refresh of App or of anything it imports. By then the address is the landing's own
     `#feed`, or wherever the person has gone since — and writing the landing again sent them back
     to Feed from that room, over their own history entry, after every saved edit. */
  useEffect(() => {
    if (first.writes && isBareHash(window.location.hash)) put(first.to)
  }, [first, put])

  /** where a bare address takes this viewer now */
  const bare = landingOf('', viewer)

  useEffect(() => {
    const l = landing.current
    if (!l) return
    if (active !== l.to) {
      landing.current = null
      return
    }
    const hash = window.location.hash
    if (!isBareHash(hash) && hash !== l.wrote) return
    if (bare !== l.to) put(bare)
  }, [active, bare, put])

  /* ⚠️ HEARD AS THEY ARRIVE, NOT WRITTEN INTO EACH LINK. There are a dozen ways to the sign-in page
     — the strip, the ⚙, the phone's bar, the arrow keys, a link in each members' room — and they
     get there three different ways. All of them end in a hashchange that says which address was
     left, so one listener covers them and the next one somebody adds.
     ⚠️ ONLY AN ADDRESS THAT IS EXACTLY `#signin`: one that already carries a link is left alone.
     ⚠️ SIGN IN PRESSED AGAIN GOES BACK TO THE PAGE THAT CARRIES THE LINK. The plain address is a
     step of its own, and filled in like the first it would be one more dead Back for every press. */
  useEffect(() => {
    const carry = (e: HashChangeEvent) => {
      if (window.location.hash !== '#signin') return
      const left = e.oldURL.replace(/^[^#]*/, '')
      if (signInEnds(left)) return window.history.back()
      const at = signInFrom(left)
      if (at !== '#signin') window.history.replaceState(window.history.state, '', at)
    }
    window.addEventListener('hashchange', carry)
    return () => window.removeEventListener('hashchange', carry)
  }, [])

  /** the link signing in went back to, for as long as App is still on the sign-in page */
  const returned = useRef<`#${string}` | null>(null)
  useEffect(() => {
    if (active !== 'signin') returned.current = null
  }, [active])

  /**
   * Straight after signing in: back to the park or scrap link they came from, or else wherever a
   * bare address takes this viewer, as a fresh landing.
   *
   * ⚠️ THE ADDRESS IS REPLACED FIRST AND THEN GONE TO. The sign-in page must not stay one Back
   * away, for the reason a landing replaces. And replacing tells nobody, so a Games window already
   * open on the canvas would stay as it was: goHere tells it, and App.
   *
   * ⚠️ ASKED TWICE BEFORE THE ROOM HAS CHANGED, IT GIVES THE SAME ANSWER. App asks from an effect,
   * and in dev StrictMode runs those twice on the way in. By the second run App's own sync has put
   * a plain `#signin` back over the link, so somebody already signed in who opened
   * `#signin?then=…` was sent to the link and then to Feed.
   */
  return useCallback(() => {
    const link = signInEnds(window.location.hash) ?? returned.current
    if (!link) return put(bare)
    returned.current = link
    window.history.replaceState(window.history.state, '', link)
    goHere(link)
  }, [put, bare])
}
