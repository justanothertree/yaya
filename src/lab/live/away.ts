import { useSyncExternalStore } from 'react'

/**
 * Whether this tab is hidden: the only thing a live table calls "away" (docs/2026-11-23-lab-live-
 * tables.md, step 6). A hidden tab's timers are slowed to a crawl, so a referee there would freeze
 * the round for everybody; useLiveTable says it to the room and hands the game on.
 *
 * Its own module so the hook tests can give each of several tabs in one document its own
 * visibility: a document has one `visibilityState`, and every tab's listener would read it.
 */
const hidden = () => document.visibilityState === 'hidden'
const subscribe = (fn: () => void) => {
  document.addEventListener('visibilitychange', fn)
  return () => document.removeEventListener('visibilitychange', fn)
}

export function useAway(): boolean {
  return useSyncExternalStore(subscribe, hidden, () => false)
}
