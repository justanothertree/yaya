import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { onSignupFinished } from '../auth/finishSignup'
import { previewMember, PREVIEW_ME } from '../dev/previewMember'
import { getSessionUser, onAuthStateChange } from '../finance/auth'
import { getSupabaseClient } from '../finance/client'
import { hasFinanceSupabaseEnv } from '../finance/env'
import { read } from '../lib/read'

export type Me = { name: string | null; email: string | null; username: string | null }

/** what was read; `name` is worked out from it on the way out, see below */
type Known = {
  first: string | null
  full: string | null
  email: string | null
  username: string | null
}
const NOBODY: Known = { first: null, full: null, email: null, username: null }

/**
 * Who the cog menu greets, and the handle every link to your own page is built from.
 *
 * The email is peeked from the LOCAL session so it paints instantly and can never flash or gate
 * anything; the real name follows from the profile a moment later. An address is not a name — an
 * address starting with an initial made the avatar the wrong letter for the person it belonged to.
 *
 * Its own hook, rather than state inside App, so that what a rename does to it can be asked
 * (useMe.test.tsx) — no test renders App, so state that lives there is asked by nothing.
 */
export function useMe(authed: boolean) {
  const [known, setKnown] = useState<Known>(NOBODY)
  /** your profile's read failed — the menu says so where "My profile" would be */
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  /** whose session `known` was read under — undefined until a read has asked */
  const readFor = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (previewMember) {
      setKnown({
        first: PREVIEW_ME.name,
        full: PREVIEW_ME.name,
        email: PREVIEW_ME.email,
        username: PREVIEW_ME.username,
      })
      return
    }
    if (!hasFinanceSupabaseEnv() || !authed) {
      readFor.current = undefined
      setKnown(NOBODY)
      setFailed(false)
      return
    }
    let live = true
    void (async () => {
      const u = await getSessionUser().catch(() => null)
      if (!live) return
      readFor.current = u?.id ?? null
      setKnown((k) => ({ ...k, email: u?.email ?? null }))
      /* ⚠️ A FAILED READ IS SAID: it used to be caught as "not a member yet", which took "My
         profile" out of the menu with nothing said (Supabase failure audit, App.tsx:808) */
      const r = await read(getSupabaseClient().rpc('get_my_profile'))
      if (!live) return
      setFailed(!r.ok)
      if (!r.ok) return
      const row = (Array.isArray(r.data) ? r.data[0] : r.data) as {
        username?: string | null
        first_name?: string | null
        last_name?: string | null
      } | null
      // no profile row (not a member yet) — the email still greets them
      if (!row) return
      const full = [row.first_name, row.last_name].filter(Boolean).join(' ')
      setKnown((k) => ({
        ...k,
        first: row.first_name || null,
        full: full || null,
        username: row.username ?? null,
      }))
    })()
    return () => {
      live = false
    }
  }, [authed, tries])

  /**
   * ⚠️ ANOTHER MEMBER'S SESSION CAN REPLACE YOURS WITH NO SIGN-OUT BETWEEN. A password-reset or
   * sign-in link opened in another tab of this browser saves that member's session over yours, and
   * supabase-js tells every open tab with `SIGNED_IN` — never `SIGNED_OUT`.
   * The app is signed in before and after, so `authed` never moves, and the read above went out
   * once per sign-in: the menu greeted the old member, and My profile and View my page opened THEIR
   * page, while every call underneath went out as the new one.
   *
   * So the session's own user is listened for, and a different one is read from scratch — with the
   * old name and handle dropped at once, because a link to the wrong member's page is worse than no
   * link for the moment the read takes. Re-asking ends the old read's effect, so an answer about
   * the old member still on its way is dropped (`live`).
   *
   * Only a DIFFERENT user: every load emits the session it already has and a token refresh emits it
   * again, and neither is a reason to ask. Before any read has said whose it was (`undefined`), the
   * read that is out will find the session as it is now, so there is nothing to compare with.
   */
  useEffect(() => {
    if (previewMember) return
    const { data } = onAuthStateChange((_event, session) => {
      const id = session?.user?.id
      if (!id || readFor.current === undefined || id === readFor.current) return
      readFor.current = id
      setKnown(NOBODY)
      setFailed(false)
      setTries((n) => n + 1)
    })
    /* ⚠️ BUT THE SAME MEMBER'S PROFILE CAN APPEAR AFTER IT WAS READ, on their first sign-in: App
       starts finishing the invite and does not wait, so the read above can answer "no profile"
       a moment before `complete_member_signup` writes one, and every event after is the same
       user. So a finished run for the user this was read for asks again. A read for nobody yet
       (`undefined`) is still to go out, and will find the row; a different user's run is not
       this session's. Re-asking ends the effect of a read still out, so its answer
       cannot land after the one that has the profile (`live`). */
    const off = onSignupFinished((id) => {
      if (id === readFor.current) setTries((n) => n + 1)
    })
    return () => {
      data.subscription.unsubscribe()
      off()
    }
  }, [])

  const retry = useCallback(() => setTries((n) => n + 1), [])

  /**
   * ⚠️ A RENAME ON THE ACCOUNT PAGE, TAKEN AS IT CAME. The handle row calls back with the handle
   * `rename_my_handle` has just confirmed, and this used to throw it away and only read your
   * profile again. That read can fail — a 504, a dropped connection — and a failed read changes
   * nothing, so the menu's My profile kept opening the handle you had given up ("No member named
   * …" about your own page), and so did View my page on your next visit to Account. The menu says
   * a failed read only where My profile would be, and the stale handle kept My profile there, so
   * nothing said anything was wrong.
   *
   * The read still goes out, for the rest of what it answers. A read that was already out when
   * the rename landed cannot put the old handle back: re-asking ends its effect, and an ended
   * effect's answer is dropped (`live`).
   */
  const renamed = useCallback((name: string) => {
    setKnown((k) => ({ ...k, username: name }))
    setTries((n) => n + 1)
  }, [])

  /* ⚠️ THE NAME FALLS BACK TO THE HANDLE when the profile has none, and that fallback is worked out
     HERE rather than stored, so a rename moves the greeting with the handle — a stored copy stayed
     on the old handle whenever the read after a rename failed */
  const me = useMemo<Me>(
    () => ({
      name: known.full || known.username || null,
      email: known.email,
      username: known.username,
    }),
    [known],
  )
  /* what other people see you called: the order the server's display_name() resolves in, as far as
     get_my_profile returns it (loadMyName in circuit/chatReads.ts). Never your last name, which the
     greeting has. Null until it is known. */
  const called = known.first || known.username || null
  return { me, called, failed, retry, renamed }
}
