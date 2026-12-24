import type { SupabaseClient } from '@supabase/supabase-js'
import { read, type Read } from '../lib/read'

/**
 * Who is in a pool, and who could be — read so that a failure is never an answer.
 *
 * ⚠️ AN EMPTY POOL WAS THE ANSWER TO EVERY FAILURE (the Supabase failure audit, PoolSheet.tsx:70,
 * :83, :84). The owner saw every box unticked, ticking somebody already in it failed on the primary
 * key with a raw message, and removing anybody was impossible — the one control for taking
 * somebody's access away, gone without a word. The directory's failure read "Nobody to add yet".
 */

export type Candidate = { user_id: string; name: string; is_friend: boolean }

/**
 * ⚠️ SIGNED OUT, NOBODY IS ASKED: `list_member_directory` is granted to `authenticated` alone, so
 * asking it from the signed-out sandbox failed every time and drew a "Couldn't load" whose Retry
 * could never work (found in review). There is nobody to add without an account, which is an answer.
 */
export async function loadPoolCandidates(
  sb: SupabaseClient,
  signedIn: boolean,
): Promise<Read<Candidate[]>> {
  if (!signedIn) return { ok: true, data: [] }
  const r = await read<{ user_id: string; name: string; is_friend: boolean }[]>(
    sb.rpc('list_member_directory'),
  )
  if (!r.ok) return r
  return {
    ok: true,
    data: r.data.map((p) => ({ user_id: p.user_id, name: p.name, is_friend: !!p.is_friend })),
  }
}

/**
 * The people in the pool and the names to show them by. `names` is null when only the names
 * failed: the people are still known, so the boxes are right and the roster says "Someone".
 */
export async function loadPoolMembers(
  sb: SupabaseClient,
  poolId: string,
): Promise<Read<{ chosen: string[]; names: Record<string, string> | null }>> {
  const [people, resolved] = await Promise.all([
    read<{ user_id: string }[]>(sb.from('pool_people').select('user_id').eq('pool_id', poolId)),
    read<{ user_id: string; name: string }[]>(sb.rpc('pool_names', { p_pool: poolId })),
  ])
  if (!people.ok) return people
  let names: Record<string, string> | null = null
  if (resolved.ok) {
    names = {}
    for (const r of resolved.data) names[r.user_id] = r.name
  }
  return { ok: true, data: { chosen: people.data.map((r) => r.user_id), names } }
}
