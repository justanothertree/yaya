import { thisBuild } from './thisBuild'

/**
 * Loading the page again by itself, once, when a piece of it is gone from the server.
 *
 * A deploy leaves the files it replaces up for a day (scripts/keep-old-files.mjs). A page older than
 * that, or one from before a deploy that could not read the live site and so kept none, can ask for
 * a room that is no longer there, and only a fresh page has the new addresses. The very first
 * script going missing is the small script in index.html's business, because nothing in here has
 * loaded then; this is for everything after it.
 *
 * ⚠️ IT MUST NOT BE ABLE TO GO ROUND AND ROUND, and there are two locks, because each has a way to
 * fail that the other does not share:
 *
 *   - A MARK IN sessionStorage, written before the reload: never twice for one build, and never
 *     twice in ten minutes for any two, so a host handing out the old page and the new one by
 *     turns cannot keep it going. Storage that refuses means no reload at all.
 *   - AND NOT FROM A PAGE THAT IS ITSELF A FRESH RELOAD, which the browser says and nothing has to
 *     remember. It holds even where storage takes the mark and then forgets it.
 *
 * ⚠️ NEVER CLEAR THE MARK WHEN THE APP STARTS, however tidy that looks. The app starts perfectly
 * well with one room missing: it would reload, start, clear the mark, miss the room, and reload.
 *
 * ⚠️ THE KEY AND THE RULE ARE IN index.html TOO, so the two recoveries cannot take turns either.
 * src/site/landing.meta.test.ts runs them side by side.
 */
export const START_OVER_KEY = 'yaya.startover.v1'

/** how long the host lets a browser keep its copy of the page (Cache-Control: max-age=600) */
export const AGAIN_AFTER = 600_000

export type Mark = { build: string; at: number }

export function mayStartOver(last: Mark | null, build: string, now: number): boolean {
  return !last || (last.build !== build && now - last.at > AGAIN_AFTER)
}

/**
 * Would leaving the page now ask "Leave site?" A take being recorded, a drawing in Paint, and every
 * box that keeps its draft with useKeptDraft answer that on `beforeunload` while something is
 * unsaved. This asks whichever of them are there, without knowing any of them.
 *
 * ⚠️ NOT EVERYTHING SOMEBODY CAN WRITE IN ANSWERS IT. The bug report, the contact form and the box
 * in a call do not, so a "no" from this alone is not leave to go. What covers those is `input` in
 * nav/useJustArrived.ts.
 *
 * ⚠️ IT IS SENT WITHOUT THE PAGE LEAVING, so nothing that hears it may take itself down. Everything
 * here that ends a call, leaves a room or closes a connection waits for `pagehide`; the ones that
 * hear this write their draft down at most (all of them read, 30 Dec 2026).
 */
export function wouldAsk(win: Window = window): boolean {
  const leaving = new Event('beforeunload', { cancelable: true })
  win.dispatchEvent(leaving)
  return leaving.defaultPrevented
}

/**
 * 'going': it is on its way. 'tried': it was just done for this very build, and did not help.
 *
 * ⚠️ "JUST", because the card for 'tried' says to give it a few minutes. A mark from an hour ago
 * still stops a second reload, but it is about something else, and refreshing then may well work.
 */
export function startOver(win: Window = window): 'going' | 'tried' | 'no' {
  const build = thisBuild(win.document)
  if (!build) return 'no'
  try {
    const last = JSON.parse(win.sessionStorage.getItem(START_OVER_KEY) ?? 'null') as Mark | null
    const now = Date.now()
    if (last?.build === build && now - last.at <= AGAIN_AFTER) return 'tried'
    const [load] = win.performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    const fresh = load?.type === 'reload' && win.performance.now() < AGAIN_AFTER
    if (fresh || !mayStartOver(last, build, now)) return 'no'
    win.sessionStorage.setItem(START_OVER_KEY, JSON.stringify({ build, at: now }))
  } catch {
    return 'no' /* it could not remember having done it, so it does not do it */
  }
  win.location.reload()
  return 'going'
}
