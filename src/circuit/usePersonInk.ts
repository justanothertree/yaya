import { useEffect, useState } from 'react'
import { personInk } from './personInk'

/**
 * Re-render when the theme's colours change, so `personInk` is asked again.
 *
 * App already re-renders on a built-in theme switch. A palette somebody made is written as
 * inline properties on <html>, which does not by itself move Circuit or Ratings. The names
 * have to follow that too.
 */
export function usePersonInk(): (color: string) => string {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return
    const seen = new MutationObserver(() => setTick((n) => n + 1))
    seen.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style'],
    })
    return () => seen.disconnect()
  }, [])
  return personInk
}
