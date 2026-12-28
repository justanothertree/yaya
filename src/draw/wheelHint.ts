/**
 * Whether this device already knows that Paint zooms with Ctrl or Cmd and the wheel.
 *
 * ⚠️ BOTH HALVES ARE GUARDED, because they run inside the wheel handler. Storage throws outright
 * in some private windows, and a throw there would take the zoom down with the hint. Unreadable
 * counts as not learned, so the worst it can do is show one line again.
 */
const KEY = 'paint_wheel_hint_v1'

export const wheelLearned = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export const learnWheel = (): void => {
  try {
    /* asked first: a pinch calls this for every one of its events, and one write is enough */
    if (localStorage.getItem(KEY) !== '1') localStorage.setItem(KEY, '1')
  } catch {
    /* private mode: the line shows again next visit, which is harmless */
  }
}
