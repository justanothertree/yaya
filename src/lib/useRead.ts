import { useCallback, useEffect, useState, type DependencyList } from 'react'
import { settled, type Read } from './read'

export type Reading<T> =
  | { state: 'loading'; data?: undefined }
  | { state: 'ok'; data: T }
  | { state: 'failed'; data?: undefined }

/**
 * A read, as a screen sees it: loading, an answer, or a failure with Retry.
 *
 * It owns what each of the hand-fixed sites had to build: the loading state, Retry, and NEWEST
 * WINS — a read sent before a dependency changed, or before a Retry, cannot land after the one
 * that replaced it, because the effect that sent it has been cleaned up and its answer is dropped.
 *
 * ⚠️ `data` IS UNDEFINED UNLESS THE STATE IS `ok`, so an empty state cannot be drawn from an error
 * by accident: `reading.data ?? []` is a compile-time `T | undefined`, and the screen has to say
 * which of the three it is in. A failure renders `CouldNotLoad`.
 *
 * `load` returning null means there is nothing to ask yet (no session, no id) and leaves the state
 * at `loading`; the read is sent when the dependencies change to something it can ask about.
 */
export function useRead<T>(
  load: () => Promise<Read<T>> | null,
  deps: DependencyList,
): Reading<T> & { retry: () => void; retrying: boolean } {
  const [reading, setReading] = useState<Reading<T>>({ state: 'loading' })
  const [ask, setAsk] = useState(0)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => {
    /* ⚠️ A LOAD THAT THROWS BEFORE IT HAS A PROMISE IS A FAILED READ, not a crash — getting the
       client throws with no Supabase configured, which is a fact about this read, not the page */
    let p: Promise<Read<T>> | null
    try {
      p = load()
    } catch (e) {
      p = Promise.resolve({ ok: false, why: String(e), transient: false })
    }
    if (!p) return
    let live = true
    void settled(p).then((r) => {
      if (!live) return
      setReading(r.ok ? { state: 'ok', data: r.data } : { state: 'failed' })
      setRetrying(false)
    })
    return () => {
      live = false
    }
    /* `load` is a fresh closure every render; what it reads is named by the caller in `deps` */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, ask])

  const retry = useCallback(() => {
    setRetrying(true)
    setAsk((n) => n + 1)
  }, [])

  return { ...reading, retry, retrying }
}
