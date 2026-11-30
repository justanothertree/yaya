/** What this tab knows about who is signed in — one state, so no two flags can disagree. */
export type Who =
  | { state: 'pending' }
  | { state: 'unknown' }
  | { state: 'signed-out' }
  | { state: 'signed-in'; uid: string }

/**
 * Whether the board being shown may be edited from this tab.
 *
 * Signed out is the local demo sandbox, so everything is editable; signed in, only your own board,
 * or any board for an admin — the server's RLS, surfaced so an edit is not silently dropped.
 *
 * ⚠️ ONLY A SESSION THAT HAS ANSWERED EDITS ANYTHING (the Supabase failure audit, useLog.ts:96). A
 * refresh that failed on the network came back as `session: null`, which this read as the
 * sandbox: every board became editable, autosave sent the typed numbers to somebody else's board,
 * RLS refused them and the reload threw them away. And not answered YET is no better: the first
 * version of this fix let Retry put the board back to "pending", which the old rule — `uid == null`
 * — read as the sandbox again for as long as the refresh kept retrying (found in review).
 */
export function mayEditBoard(a: { who: Who; isAdmin: boolean; owner: string | null | undefined }) {
  if (a.who.state === 'signed-out') return true
  if (a.who.state !== 'signed-in') return false
  return a.isAdmin || a.owner === a.who.uid
}
