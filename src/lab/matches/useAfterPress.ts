import { useCallback, useEffect, useRef } from 'react'

/**
 * How long after a press lets go to wait for the click that ends it, before deciding none is
 * coming (a drag on touch, a long press, a right button). On touch the click is hit-tested after
 * `touchend` — 2-4 ms later in Chromium, measured — and a browser that still holds a tap back for
 * a double tap holds it 300 ms; past both, so the click is never the one that is waited out.
 */
export const CLICK_WAIT = 400

/**
 * ⚠️ A PRESS FINISHES WHERE IT STARTED. `later(fn)` runs `fn` now if no press is under way, and
 * otherwise once every press has ended, its click included. Then everything asked for runs, once
 * each and in the order asked: of a wake and a sleep the later has the last word, and nothing is
 * dropped for coming first. It used to run only the last, which lost what was not a wake or a sleep:
 * a press in the chat's row asks for the end of its rest, the chat's 6 s running out under that
 * press asked for a sleep after it, and the box you had pressed into stayed at rest (found by the
 * recheck of 10 Dec by reading, measured on 11 Dec at 1440 and with touch at 820). A caller that
 * means a later request to replace an earlier one says so itself: ChatHud stops its 6 s when a
 * friend's line arrives, before asking for its wake.
 *
 * It exists for the floating match chat (ChatHud.tsx), which changes whether it takes the pointer
 * on a timer and when a friend's line arrives, neither of which waits for a finger. A press on the
 * toy under the idle chat, with a line arriving before it let go, went nowhere: `pointerup` landed
 * on the chat's line and the click on <body> (a mouse at 1440), or a touch's pointer events stayed
 * with the box and its compat mouse events and click, hit-tested after `touchend`, went to the chat
 * (820 with touch) — 0 moves either way. The other way round was worse: a press begun on the live
 * chat at 5.78 s, let go at 6.31 s, sent its click to the die under it and kept the die. So nothing
 * that changes the panel happens between a press and its click.
 *
 * A press ends at `pointerup` and its click, at `pointercancel` (the finger became a scroll: no
 * click follows), after CLICK_WAIT if no click comes, and when the window loses focus. A new first
 * finger or mouse press forgets any press whose end was never seen, so a lost `pointerup` cannot
 * keep the panel waiting for good.
 */
export function useAfterPress(): (fn: () => void) => void {
  const held = useRef(new Set<number>())
  /** set while a press has let go and its click has not come yet */
  const ending = useRef<number | undefined>(undefined)
  const queued = useRef<(() => void)[]>([])

  const flush = useCallback(() => {
    window.clearTimeout(ending.current)
    ending.current = undefined
    if (held.current.size) return
    const fns = queued.current
    queued.current = []
    for (const fn of fns) fn()
  }, [])

  useEffect(() => {
    const presses = held.current
    const down = (e: PointerEvent) => {
      if (e.isPrimary) presses.clear()
      presses.add(e.pointerId)
      window.clearTimeout(ending.current)
      ending.current = undefined
    }
    const up = (e: PointerEvent) => {
      if (!presses.delete(e.pointerId) || presses.size) return
      window.clearTimeout(ending.current)
      ending.current = window.setTimeout(flush, CLICK_WAIT)
    }
    const cancel = (e: PointerEvent) => {
      if (presses.delete(e.pointerId) && !presses.size) flush()
    }
    // the click's target is chosen before it is dispatched; act once it has been
    const click = () => {
      if (ending.current === undefined) return
      window.clearTimeout(ending.current)
      ending.current = window.setTimeout(flush, 0)
    }
    const away = () => {
      presses.clear()
      flush()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', cancel, true)
    window.addEventListener('click', click, true)
    window.addEventListener('blur', away)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', cancel, true)
      window.removeEventListener('click', click, true)
      window.removeEventListener('blur', away)
      window.clearTimeout(ending.current)
      ending.current = undefined
      presses.clear()
      queued.current = []
    }
  }, [flush])

  return useCallback((fn: () => void) => {
    if (held.current.size || ending.current !== undefined) queued.current.push(fn)
    else fn()
  }, [])
}
