// Which circuit is being viewed: one choice shared by the Circuit and Ratings, '' for every circuit
// you can see. Each room decides for itself whether the choice can be honoured (it may name a
// circuit you have since left); this only holds it.
import { useCallback, useEffect, useState } from 'react'

const KEY = 'circuit_view_group'
const CHANGED = 'circuit-view-group-changed'

function stored(): string {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

/**
 * The shared circuit choice, and the way to change it.
 *
 * ⚠️ BROADCAST AS WELL AS STORED, BECAUSE BOTH ROOMS CAN BE MOUNTED AT ONCE. Each used to read the
 * key once, on mount. With the canvas on, the Circuit stays mounted on every page and Ratings can
 * be a window beside its Board, so a circuit picked in one was not the circuit the other showed
 * until something remounted it. A `storage` event would not have carried it: that fires in OTHER
 * tabs only, never the one that wrote.
 */
export function useViewGroup(): [string, (id: string) => void] {
  const [viewGroup, setViewGroup] = useState(stored)
  useEffect(() => {
    const follow = (e: Event) => {
      if (e instanceof CustomEvent && typeof e.detail === 'string') setViewGroup(e.detail)
    }
    window.addEventListener(CHANGED, follow)
    return () => window.removeEventListener(CHANGED, follow)
  }, [])
  const pick = useCallback((id: string) => {
    setViewGroup(id)
    try {
      localStorage.setItem(KEY, id)
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent(CHANGED, { detail: id }))
  }, [])
  return [viewGroup, pick]
}
