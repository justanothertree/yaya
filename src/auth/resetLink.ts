/**
 * What a password-reset email leaves in the address, and whose session it is.
 *
 * ⚠️ NO IMPORTS, ON PURPOSE. The Supabase client asks this before it is made (finance/client.ts),
 * and the gate asks it before anything else runs, so it can depend on neither.
 */

/** One sign-in: the member, and which of their sessions this is. */
export type Who = { uid: string; sid: string | null }

export const sameWho = (a: Who | null | undefined, b: Who | null | undefined): boolean =>
  !!a && !!b && a.uid === b.uid && a.sid === b.sid

export type ResetLink = Who & { access: string; refresh: string }

/** `link` is null for a reset link with no session in it: too old, or opened once already. */
export type Arrived = { link: ResetLink | null }

/**
 * Who an access token is for. Read and not checked: the server checks it on every call, and all
 * this decides is which screen to draw.
 */
export function whoIn(token: string): Who | null {
  try {
    const body = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(atob(body)) as { sub?: unknown; session_id?: unknown }
    if (typeof claims.sub !== 'string' || !claims.sub) return null
    return {
      uid: claims.sub,
      sid: typeof claims.session_id === 'string' ? claims.session_id : null,
    }
  } catch {
    return null
  }
}

/**
 * Was this page opened from a reset email? Null for every other way in.
 *
 * ⚠️ TWO MARKS, AND EITHER IS ENOUGH. `?reset=1` is ours (sendPasswordReset asks for it), and it is
 * the only thing that tells a spent reset link from any other spent link. `type=recovery` is the
 * server's own word, and it is all there is on a link sent from the Supabase dashboard, or when the
 * server drops our address for the site's own.
 *
 * ⚠️ AND NOTHING ELSE IS THIS PAGE'S BUSINESS. A sign-in link and a new member's confirmation carry
 * a session in the same place under another `type`, and have to go on working as they always have.
 */
export function resetIn(href: string): Arrived | null {
  const url = new URL(href)
  const marked = url.searchParams.get('reset') === '1'
  const left = new URLSearchParams(url.hash.slice(1))
  const access = left.get('access_token')
  const refresh = left.get('refresh_token')
  if (access && refresh && (marked || left.get('type') === 'recovery')) {
    const who = whoIn(access)
    if (who) return { link: { ...who, access, refresh } }
  }
  return marked ? { link: null } : null
}
