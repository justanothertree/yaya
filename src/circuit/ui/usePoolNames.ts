import { useCallback, useEffect, useState } from 'react'
import { getSupabaseClientOrNull } from '../../finance/client'
import { read } from '../../lib/read'

/**
 * The names behind a shared pool's voters and owner, by account id.
 *
 * ⚠️ A FAILED READ IS SAID, not drawn as nobody: it used to leave the map empty, so every voter and
 * the owner became "Someone" with nothing to say the names had not loaded (Supabase failure
 * audit, Watchlist.tsx:206). pool_names RETURNS TABLE, so no voters is `[]` and null is a failure.
 * A name already known stays when a later read fails: stale, not false.
 */
export function usePoolNames(pool: string | null, voteCount: number) {
  const [names, setNames] = useState<Record<string, string>>({})
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [ask, setAsk] = useState(0)

  useEffect(() => {
    const sb = getSupabaseClientOrNull()
    if (!sb || !pool) return
    let live = true
    void read(sb.rpc('pool_names', { p_pool: pool })).then((r) => {
      if (!live) return
      setRetrying(false)
      setFailed(!r.ok)
      if (!r.ok) return
      const map: Record<string, string> = {}
      for (const row of r.data as { user_id: string; name: string }[]) map[row.user_id] = row.name
      setNames(map)
    })
    return () => {
      live = false
    }
    // a new voter needs a name, so the vote count is a dependency on purpose
  }, [pool, voteCount, ask])

  const retry = useCallback(() => {
    setRetrying(true)
    setAsk((n) => n + 1)
  }, [])

  return { names, failed, retrying, retry }
}
