import { useEffect, useState, type RefObject } from 'react'

/**
 * Is this element where somebody could be looking at it?
 *
 * ⚠️ A RECT AGAINST THE VIEWPORT ON A TIMER, NOT IntersectionObserver — the call HomeSnake,
 * HomeScribble and HomeSequencer each make by hand, for the reason HomeSnake's header gives: in
 * an embedded view the observer reported nothing at all, so a loop that paused on mount had no
 * event that could ever start it again. A rect is one layout read, answers the same question and
 * cannot fail to answer it; the one-second poll guarantees a recovery even if every scroll event
 * were missed.
 *
 * ⚠️ AND A HIDDEN TAB IS OFF SCREEN. Everything that asks this is deciding whether to spend
 * frames, and a tab nobody has in front is the clearest "no" there is.
 *
 * It starts `false`, so nothing animates before the first look — a page of loops that all start
 * and then stop again on the first check is the cold-boot cost this exists to avoid.
 */
export function useOnScreen(ref: RefObject<Element | null>, margin = 80): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const look = () => {
      const el = ref.current
      if (!el || document.hidden) return setOn(false)
      const r = el.getBoundingClientRect()
      const tall = window.innerHeight || document.documentElement.clientHeight
      /* a box with no size is a box nobody can see: `display: none`, or a closed fold */
      setOn(r.width > 0 && r.height > 0 && r.bottom > -margin && r.top < tall + margin)
    }
    look()
    window.addEventListener('scroll', look, { passive: true })
    window.addEventListener('resize', look)
    document.addEventListener('visibilitychange', look)
    const poll = window.setInterval(look, 1000)
    return () => {
      window.removeEventListener('scroll', look)
      window.removeEventListener('resize', look)
      document.removeEventListener('visibilitychange', look)
      window.clearInterval(poll)
    }
  }, [ref, margin])
  return on
}
