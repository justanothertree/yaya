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
 *
 * ⚠️ AND A FAILURE BELONGS TO THE POOL IT WAS FOR, so is a Retry: switching to a pool with no
 * people kept the notice, and its Retry stuck on "Retrying…" because nothing was asked (found in
 * review). Both are kept as the pool they were about, and read as false for any other.
 */
export function usePoolNames(pool: string | null, voteCount: number, signedIn: boolean) {
  const [names, setNames] = useState<Record<string, string>>({})
  const [failedFor, setFailedFor] = useState<string | null>(null)
  const [retryingFor, setRetryingFor] = useState<string | null>(null)
  const [ask, setAsk] = useState(0)
  const failed = pool !== null && failedFor === pool
  const retrying = pool !== null && retryingFor === pool

  useEffect(() => {
    /* ⚠️ SIGNED OUT, NOBODY IS ASKED — poolPeople.ts's rule, and for its reason: pool_names is
       members-only, so the sandbox's own pools could only ever be refused, and the notice that
       says so would offer a Retry that could never work (found in review) */
    const sb = signedIn ? getSupabaseClientOrNull() : null
    if (!sb || !pool) return
    let live = true
    void read(sb.rpc('pool_names', { p_pool: pool })).then((r) => {
      if (!live) return
      setRetryingFor(null)
      setFailedFor(r.ok ? null : pool)
      if (!r.ok) return
      const map: Record<string, string> = {}
      for (const row of r.data as { user_id: string; name: string }[]) map[row.user_id] = row.name
      setNames(map)
    })
    return () => {
      live = false
    }
    // a new voter needs a name, so the vote count is a dependency on purpose
  }, [pool, voteCount, ask, signedIn])

  const retry = useCallback(() => {
    setRetryingFor(pool)
    setAsk((n) => n + 1)
  }, [pool])

  return { names, failed, retrying, retry }
}
