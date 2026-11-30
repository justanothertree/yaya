/**
 * Whether the board being shown may be edited from this tab.
 *
 * Signed out is the local demo sandbox, so everything is editable; signed in, only your own board,
 * or any board for an admin — the server's RLS, surfaced so an edit is not silently dropped.
 *
 * ⚠️ A SESSION THAT COULD NOT BE READ IS NEITHER (the Supabase failure audit, useLog.ts:96). A
 * refresh that failed on the network came back as `session: null`, which this read as the
 * sandbox: every board became editable, autosave sent the typed numbers to somebody else's board,
 * RLS refused them and the reload threw them away. Unknown edits nothing until it is known.
 */
export function mayEditBoard(a: {
  sessionFailed: boolean
  uid: string | null | undefined
  isAdmin: boolean
  owner: string | null | undefined
}): boolean {
  return !a.sessionFailed && (a.uid == null || a.isAdmin || a.owner === a.uid)
}
