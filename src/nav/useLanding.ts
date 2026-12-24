import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { isBareHash, landingOf, sectionOf, type Section, type Viewer } from './places'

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

  /** wherever a bare address takes this viewer, as a fresh landing */
  return useCallback(() => put(bare), [put, bare])
}
