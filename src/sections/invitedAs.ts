/**
 * Who each account was invited as: the label typed into "Who's this for?" when the invite was
 * made, keyed by the username that redeemed it.
 *
 * ⚠️ THE ADMIN'S ONLY RECORD OF WHO AN ACCOUNT BELONGS TO, now that a display name is optional.
 * A friend may join as `@pixelfox` with no name at all, and the label Evan typed when he made the
 * link ("Sam from work") is then the one place that says who that is. It was always kept, but it
 * was shown only on the Invites tab, as a row about a link rather than about a person.
 *
 * Joined here rather than in SQL because both halves are already on the page: `list_invites`
 * reports the redeeming member's CURRENT username (a live join through `used_by`, so it follows a
 * rename), and `list_members` reports the same `profiles.username`. Keyed lowercase because the
 * column is citext — unique however it is cased — so case can never be what tells two apart.
 */
export type InviteForLabel = { label: string | null; accepted_username: string | null }

export function invitedAs(invites: readonly InviteForLabel[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const i of invites) {
    const label = i.label?.trim()
    const who = i.accepted_username?.trim().toLowerCase()
    if (label && who && !out.has(who)) out.set(who, label)
  }
  return out
}

/** The label for one member, or null: no username, no invite on record, or a blank label. */
export function labelFor(labels: ReadonlyMap<string, string>, username: string | null) {
  return (username && labels.get(username.trim().toLowerCase())) || null
}

/**
 * Whether the row should repeat the label beside the name. Not when it says the same thing —
 * "Sam · for Sam" is noise — and the edit card shows it regardless.
 */
export function labelAddsSomething(label: string | null, shownName: string | null) {
  if (!label) return false
  return label.trim().toLowerCase() !== (shownName ?? '').trim().toLowerCase()
}
